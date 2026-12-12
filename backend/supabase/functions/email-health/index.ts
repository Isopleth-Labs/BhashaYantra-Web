import { consumeRateLimit } from "../_shared/rate-limit.ts";
import { readJsonObject, requestBodyFailure } from "../_shared/security.ts";
import { brevoStatus, BrevoTransportConfigurationError } from "../_shared/brevo-transport.ts";

type HealthStatus = "api-authenticated" | "unconfigured" | "provider-rejected" | "rate-limited" | "network-error" | "limiter-unavailable";

const headers = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

function json(status: number, body: Record<string, unknown>, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, ...extraHeaders } });
}

async function matchesSecret(supplied: string, expected: string) {
  if (supplied.length < 32 || supplied.length > 256) return false;
  const [left, right] = await Promise.all([supplied, expected].map((value) =>
    crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
  const a = new Uint8Array(left);
  const b = new Uint8Array(right);
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a[index] ^ b[index];
  return difference === 0;
}

function discardBody(response: Response) {
  // Brevo's account response contains personal data and tracker credentials.
  // Authentication status is sufficient; never inspect or await its body.
  try { void response.body?.cancel().catch(() => {}); } catch { /* No response data is needed. */ }
}

function serverConfiguration() {
  const serviceRole = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() ?? "";
  const value = Deno.env.get("SUPABASE_URL")?.trim() ?? "";
  if (!serviceRole || !value) return null;
  try {
    const url = new URL(value);
    const local = new Set(["localhost", "127.0.0.1", "[::1]", "kong", "host.docker.internal"]);
    if (url.username || url.password || url.search || url.hash || url.pathname !== "/"
      || (url.protocol !== "https:" && !(url.protocol === "http:" && local.has(url.hostname)))) return null;
    return { url: url.origin, serviceRole };
  } catch { return null; }
}

async function recordHealth(config: NonNullable<ReturnType<typeof serverConfiguration>>, status: HealthStatus, httpStatus: number | null) {
  try {
    const response = await fetch(`${config.url}/rest/v1/rpc/record_email_provider_health`, {
      method: "POST",
      redirect: "error",
      headers: {
        apikey: config.serviceRole,
        Authorization: `Bearer ${config.serviceRole}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ p_status: status, p_http_status: httpStatus }),
      signal: AbortSignal.timeout(10_000),
    });
    const recorded = response.ok;
    discardBody(response);
    return recorded;
  } catch { return false; }
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json(405, { error: "Method not allowed" });
  const expected = Deno.env.get("EMAIL_HEALTH_SECRET")?.trim() ?? "";
  if (expected.length < 32 || expected.length > 256) return json(503, { error: "Email health monitoring is unavailable" });
  const supplied = request.headers.get("x-email-health-secret") ?? "";
  if (!await matchesSecret(supplied, expected)) return json(401, { error: "Unauthorized" });

  try {
    const body = await readJsonObject(request);
    if (Object.keys(body).length !== 0) return json(400, { error: "Invalid request" });
  } catch (error) {
    return json(requestBodyFailure(request, error)?.status ?? 400, { error: "Invalid request" });
  }
  const config = serverConfiguration();
  if (!config) return json(503, { error: "Email health monitoring is unavailable" });

  const finish = async (status: HealthStatus, httpStatus: number | null, responseStatus = 503, extraHeaders: Record<string, string> = {}) => {
    if (!await recordHealth(config, status, httpStatus)) return json(503, { error: "Email health monitoring is unavailable" });
    return json(responseStatus, { status }, extraHeaders);
  };

  try {
    const limit = await consumeRateLimit({ namespace: "email-health", identity: "backend-maintenance", limit: 6, windowSeconds: 3_600 });
    if (!limit.allowed) return finish("rate-limited", null, 429, { "Retry-After": String(limit.retryAfterSeconds) });
  } catch {
    return finish("limiter-unavailable", null);
  }

  const apiKey = Deno.env.get("BREVO_API_KEY")?.trim() ?? "";
  if (!apiKey) return finish("unconfigured", null);

  let status: HealthStatus;
  let httpStatus: number | null = null;
  try {
    httpStatus = await brevoStatus("account");
    status = httpStatus === 200 ? "api-authenticated" : httpStatus === 429 ? "rate-limited" : "provider-rejected";
  } catch (error) { status = error instanceof BrevoTransportConfigurationError ? "unconfigured" : "network-error"; }
  return finish(status, httpStatus, status === "api-authenticated" ? 200 : 503);
});
