import { consumeRateLimit, rateLimitResponse, RateLimitUnavailableError } from "../_shared/rate-limit.ts";

const jsonHeaders = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: jsonHeaders });
}

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function constantTimeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) {
    difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }
  return difference === 0;
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return json(405, { error: "Method not allowed" });

  const expectedSecretHash = Deno.env.get("KEEP_ALIVE_SECRET_HASH");
  const suppliedSecret = request.headers.get("x-keepalive-secret");
  if (!expectedSecretHash || !/^[a-f0-9]{64}$/u.test(expectedSecretHash) ||
    !suppliedSecret || !constantTimeEqual(await sha256Hex(suppliedSecret), expectedSecretHash)) {
    return json(401, { error: "Unauthorized" });
  }

  try {
    const limit = await consumeRateLimit({ namespace: "keep-alive", identity: "cloudflare-cron", limit: 10, windowSeconds: 86_400 });
    if (!limit.allowed) return rateLimitResponse(request, limit);
  } catch (error) {
    if (error instanceof RateLimitUnavailableError) return json(503, { error: "Service temporarily unavailable" });
    return json(500, { error: "Something went wrong" });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) return json(500, { error: "Something went wrong" });

  try {
    const response = await fetch(`${supabaseUrl}/rest/v1/keepalive_status?id=eq.1`, {
      method: "PATCH",
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify({ last_ping_at: new Date().toISOString() }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      console.error("Keep-alive database update failed", response.status);
      return json(500, { error: "Something went wrong" });
    }

    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  } catch { return json(500, { error: "Something went wrong" }); }
});
