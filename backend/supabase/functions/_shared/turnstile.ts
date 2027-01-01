import { verifierCommand } from "./rate-limit.ts";

const actions = { "sign-in": "otp_sign_in", create: "otp_signup", reset: "otp_recovery" } as const;
const unavailable = "unavailable";
const denied = "denied";

// All decisions use the existing, shared security store. A duplicate takes
// neither a slot nor a provider call. Only admitted proofs allocate keys.
// Keep explicit positional keys: the private adapter appends an ownership key.
const verifierScript = `
local budget, seen, claimed, leases, failures, open, probe = unpack(KEYS, 1, 7)
local op, id = ARGV[1], ARGV[2]
local clock = redis.call('TIME')
local now = clock[1] * 1000 + math.floor(clock[2] / 1000)
redis.call('ZREMRANGEBYSCORE', leases, '-inf', now)
if op == 'begin' then
  if redis.call('EXISTS', seen) == 1 or redis.call('EXISTS', claimed) == 1 then return 'duplicate' end
  local recovering = redis.call('EXISTS', open) == 1
  if recovering and redis.call('EXISTS', probe) == 1 then return 'open' end
  if tonumber(redis.call('GET', budget) or '0') >= 10 or redis.call('ZCARD', leases) >= 10 then return 'full' end
  if redis.call('INCR', budget) == 1 then redis.call('EXPIRE', budget, 5) end
  redis.call('SET', seen, id, 'EX', 300)
  redis.call('ZADD', leases, now + 8000, id)
  redis.call('EXPIRE', leases, 9)
  if recovering then redis.call('SET', probe, id, 'EX', 9) end
  return 'admit'
end
if redis.call('ZREM', leases, id) ~= 1 or redis.call('GET', seen) ~= id then return 'stale' end
local testing = redis.call('GET', probe) == id
if op == 'unavailable' then
  local count = redis.call('INCR', failures)
  if count == 1 then redis.call('EXPIRE', failures, 10) end
  if testing or (count >= 3 and redis.call('EXISTS', open) == 0) then
    redis.call('SET', open, '1', 'EX', 120)
    redis.call('SET', probe, 'cooldown', 'EX', 15)
    redis.call('DEL', failures)
    return 'open'
  end
  return 'unavailable'
end
if testing then redis.call('DEL', open, probe, failures) end
if op == 'verified' then
  if redis.call('SET', claimed, '1', 'NX', 'EX', 300) then return 'verified' end
  return 'duplicate'
end
return 'denied'
`;

async function verify(token: string, secret: string, hostname: string, action: string) {
  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret, response: token }),
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined);
      return unavailable;
    }
    const result = await response.json();
    if (result?.success !== true) {
      const codes: unknown = result?.["error-codes"];
      // An ordinary invalid proof is evidence of a reachable provider, not an outage.
      return result?.success === false && Array.isArray(codes) && codes.length > 0
        && codes.every(code => code === "invalid-input-response" || code === "timeout-or-duplicate")
        ? denied : unavailable;
    }
    if (result.hostname !== hostname || result.action !== action) return denied;
    const issued = typeof result.challenge_ts === "string" ? Date.parse(result.challenge_ts) : NaN;
    const age = Date.now() - issued;
    return Number.isFinite(age) && age >= 0 && age < 300_000 ? "verified" : denied;
  } catch {
    return unavailable;
  }
}

// Local hints only reject. Cold isolates always consult the authoritative gate.
let backoffUntil = 0;
let limitedUntil = 0;
let active = 0;
const recent = new Map<string, number>();

export async function checkOtpCaptcha(token: unknown, intent: keyof typeof actions) {
  if (typeof token !== "string" || !token || token.length > 2048 || /[^\x21-\x7e]/u.test(token)) return denied;
  const secret = Deno.env.get("TURNSTILE_SECRET_KEY")?.trim();
  const hostname = Deno.env.get("TURNSTILE_EXPECTED_HOSTNAME")?.trim();
  const origin = Deno.env.get("BHASHAYANTRA_WEB_ORIGIN");
  if (Date.now() < backoffUntil) return unavailable;
  if (Date.now() < limitedUntil) return { retryAfterSeconds: 5 };
  if (active >= 16) return { retryAfterSeconds: 1 };
  active++;
  try {
    if (!secret || !hostname || !/^[a-z0-9.-]+$/.test(hostname)
      || !origin || !/^https:\/\/[a-z0-9.-]+$/.test(origin) || new URL(origin).origin !== origin
      || new URL(origin).hostname === hostname || new URL("https://" + hostname).hostname !== hostname) return unavailable;

    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
    const identity = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    const start = Date.now();
    if ((recent.get(identity) ?? 0) > start) return denied;
    if (recent.size >= 128) recent.delete(recent.keys().next().value!);
    recent.set(identity, start + 5_000);
    const id = crypto.randomUUID();
    const decide = (op: string) => verifierCommand([
      "EVAL", verifierScript, 7, "rate:turnstile-siteverify:all", "rate:turnstile-seen:" + identity,
      "rate:turnstile-otp:" + identity, "rate:turnstile-leases", "rate:turnstile-failures",
      "rate:turnstile-open", "rate:turnstile-probe", op, id,
    ]);
    const admission = await decide("begin");
    if (admission === "duplicate") return denied;
    if (admission === "full") {
      limitedUntil = Date.now() + 500;
      return { retryAfterSeconds: 5 };
    }
    if (admission !== "admit" || Date.now() - start >= 2_000) {
      backoffUntil = Date.now() + 1_000;
      return unavailable;
    }
    const outcome = await verify(token, secret, hostname, actions[intent]);
    const final = await decide(outcome);
    if (final === "open") backoffUntil = Date.now() + 1_000;
    if (outcome === "verified" && final === "verified") return "verified";
    if ((outcome === denied && final === denied) || final === "duplicate") return denied;
    return unavailable;
  } catch {
    backoffUntil = Date.now() + 1_000;
    return unavailable;
  } finally {
    active--;
  }
}
