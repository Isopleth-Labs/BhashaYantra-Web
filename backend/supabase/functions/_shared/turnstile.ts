import { consumeRateLimit } from "./rate-limit.ts";

const actions = { "sign-in": "otp_sign_in", create: "otp_signup", reset: "otp_recovery" } as const;
const unavailable = "unavailable";
const denied = "denied";

export async function checkOtpCaptcha(token: unknown, intent: keyof typeof actions) {
  if (typeof token !== "string" || !token || token.length > 2048 || /[^\x21-\x7e]/u.test(token)) return denied;

  const secret = Deno.env.get("TURNSTILE_SECRET_KEY")?.trim();
  const hostname = Deno.env.get("TURNSTILE_EXPECTED_HOSTNAME")?.trim();
  const origin = Deno.env.get("BHASHAYANTRA_WEB_ORIGIN");
  try {
    // CORS permits only the app. The proof must instead name the isolated
    // challenge host, pinned independently of any caller-supplied Origin.
    if (!secret || !hostname || !/^[a-z0-9.-]+$/.test(hostname)
      || !origin || !/^https:\/\/[a-z0-9.-]+$/.test(origin) || new URL(origin).origin !== origin
      || new URL(origin).hostname === hostname || new URL("https://" + hostname).hostname !== hostname) return unavailable;

    // Anonymous callers have no trusted identity. A single atomic budget across
    // instances and intents bounds verifier work even when every proof fails.
    // Match the issuance ceiling's average rate in short, independent windows.
    const admission = await consumeRateLimit({
      namespace: "turnstile-siteverify", identity: "all", limit: 10, windowSeconds: 5,
    });
    if (!admission.allowed) return { retryAfterSeconds: admission.retryAfterSeconds };

    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret, response: token }),
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return unavailable;
    const result = await response.json();
    if (result?.success !== true) {
      const codes: unknown = result?.["error-codes"];
      return Array.isArray(codes) && codes.some(code => code === "invalid-input-response" || code === "timeout-or-duplicate")
        ? denied : unavailable;
    }
    if (result.hostname !== hostname || result.action !== actions[intent]) return denied;
    const issued = typeof result.challenge_ts === "string" ? Date.parse(result.challenge_ts) : NaN;
    const age = Date.now() - issued;
    if (!Number.isFinite(age) || age < 0 || age >= 300_000) return denied;

    // Siteverify decisions can race across regions. Claim once across all
    // recipients and intents, even if two requests receive a success response.
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
    const identity = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    const claim = await consumeRateLimit({ namespace: "turnstile-otp", identity, limit: 1, windowSeconds: 300 });
    return claim.allowed ? "verified" : denied;
  } catch {
    return unavailable;
  }
}
