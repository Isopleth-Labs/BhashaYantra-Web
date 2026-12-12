const ALLOWED_ORIGINS = new Set([
  // Vite serves the Tauri development UI from this exact origin.
  "http://127.0.0.1:5173",
  "http://localhost:5173",
  "http://127.0.0.1:1420",
  "http://localhost:1420",
  "http://localhost:3000",
  "tauri://localhost",
  "http://tauri.localhost",
  "https://tauri.localhost",
]);

// An isolated web deployment can restrict browser calls to its single HTTPS
// origin. An explicitly configured but invalid value must fail closed.
const configuredWebOrigin = Deno.env.get("BHASHAYANTRA_WEB_ORIGIN");
const restrictedWebOrigin = (() => {
  if (configuredWebOrigin === undefined) return null;
  try {
    const url = new URL(configuredWebOrigin);
    return url.protocol === "https:" && url.origin === configuredWebOrigin ? url.origin : null;
  } catch {
    return null;
  }
})();

function isAllowedBrowserOrigin(origin: string) {
  return configuredWebOrigin === undefined ? ALLOWED_ORIGINS.has(origin) : origin === restrictedWebOrigin;
}

const BASE_HEADERS = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
} as const;

export function responseHeaders(request: Request) {
  const origin = request.headers.get("Origin");
  return {
    ...BASE_HEADERS,
    "Content-Type": "application/json",
    Vary: "Origin",
    ...(origin && isAllowedBrowserOrigin(origin)
      ? { "Access-Control-Allow-Origin": origin }
      : {}),
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
}

export function isAllowedOrigin(request: Request) {
  const origin = request.headers.get("Origin");
  return origin === null || isAllowedBrowserOrigin(origin);
}

export function jsonResponse(request: Request, body: unknown, status = 200, extraHeaders: HeadersInit = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...responseHeaders(request), ...Object.fromEntries(new Headers(extraHeaders)) },
  });
}

export function optionsResponse(request: Request) {
  if (!isAllowedOrigin(request)) return jsonResponse(request, { error: "Request origin is not allowed" }, 403);
  return new Response(null, { status: 204, headers: responseHeaders(request) });
}

export const CONTROL_BODY_MAX_BYTES = 16 * 1024;
export const TRANSLATION_BODY_MAX_BYTES = 64 * 1024;
export const WEBHOOK_BODY_MAX_BYTES = 1024 * 1024;

class RequestBodyError extends Error {
  constructor(readonly status: 400 | 413) {
    super(status === 413 ? "Request body is too large" : "Invalid request body");
    this.name = "RequestBodyError";
  }
}

/** Count actual bytes even when Content-Length is missing or deliberately false. */
export async function readRequestBody(request: Request, maximumBytes = CONTROL_BODY_MAX_BYTES): Promise<Uint8Array> {
  const declared = request.headers.get("Content-Length");
  if (declared !== null && (!/^\d+$/.test(declared) || !Number.isSafeInteger(Number(declared)))) throw new RequestBodyError(400);
  if (declared !== null && Number(declared) > maximumBytes) throw new RequestBodyError(413);
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const deadline = AbortSignal.timeout(10_000);
  const startedAt = performance.now();
  const startedWallAt = Date.now();
  const isExpired = () => deadline.aborted || request.signal.aborted
    || performance.now() - startedAt >= 10_000 || Date.now() - startedWallAt >= 10_000;
  let finished = false;
  const onDeadline = () => { void reader.cancel().catch(() => {}); };
  deadline.addEventListener("abort", onDeadline, { once: true });
  request.signal.addEventListener("abort", onDeadline, { once: true });
  try {
    let body = new Uint8Array();
    let length = 0;
    while (true) {
      if (isExpired()) throw new RequestBodyError(400);
      const { value, done } = await reader.read();
      if (isExpired()) throw new RequestBodyError(400);
      if (done) { finished = true; break; }
      if (value.byteLength === 0) continue;
      const required = length + value.byteLength;
      if (required > maximumBytes) throw new RequestBodyError(413);
      if (required > body.byteLength) {
        const capacity = Math.min(maximumBytes, Math.max(4_096, body.byteLength * 2, required));
        const grown = new Uint8Array(capacity);
        grown.set(body.subarray(0, length));
        body = grown;
      }
      body.set(value, length);
      length = required;
    }
    return body.subarray(0, length);
  } catch (error) {
    throw error instanceof RequestBodyError ? error : new RequestBodyError(400);
  } finally {
    deadline.removeEventListener("abort", onDeadline);
    request.signal.removeEventListener("abort", onDeadline);
    if (!finished) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function readJsonObject(request: Request, maximumBytes = CONTROL_BODY_MAX_BYTES): Promise<Record<string, unknown>> {
  const bytes = await readRequestBody(request, maximumBytes);
  try {
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new RequestBodyError(400);
    return value as Record<string, unknown>;
  } catch { throw new RequestBodyError(400); }
}

export function requestBodyFailure(request: Request, error: unknown) {
  return error instanceof RequestBodyError ? jsonResponse(request, { error: error.message }, error.status) : null;
}

export function bearerToken(request: Request) {
  const authorization = request.headers.get("Authorization") ?? "";
  return authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
}

export function jwtSubject(token: string) {
  const payload = token.split(".")[1];
  if (!payload) return "";
  try {
    const base64 = payload.replaceAll("-", "+").replaceAll("_", "/").padEnd(Math.ceil(payload.length / 4) * 4, "=");
    const claims = JSON.parse(atob(base64)) as { sub?: unknown; exp?: unknown };
    if (typeof claims.sub !== "string" || !claims.sub) return "";
    if (typeof claims.exp !== "number" || claims.exp * 1_000 <= Date.now()) return "";
    return claims.sub;
  } catch {
    return "";
  }
}
