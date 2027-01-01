import { createOtpChallenge, OtpCacheUnavailableError, OTP_TTL_SECONDS, revokeOtpChallenge, sendOtpEmail, type OtpChallengeMetadata } from "../_shared/otp-cache.ts";
import { RateLimitUnavailableError } from "../_shared/rate-limit.ts";
import { checkOtpCaptcha } from "../_shared/turnstile.ts";
import { isAllowedOrigin, jsonResponse, optionsResponse, readJsonObject, requestBodyFailure } from "../_shared/security.ts";

function validEmail(value: unknown): value is string {
  return typeof value === "string" && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse(request);
  if (!isAllowedOrigin(request)) return jsonResponse(request, { error: "Request origin is not allowed" }, 403);
  if (request.method !== "POST") return jsonResponse(request, { error: "Method not allowed" }, 405);

  try {
    const body = await readJsonObject(request) as Partial<OtpChallengeMetadata> & { captchaToken?: unknown };
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!validEmail(email)) return jsonResponse(request, { error: "Enter a valid email address" }, 400);
    if (body.intent !== "sign-in" && body.intent !== "create" && body.intent !== "reset") return jsonResponse(request, { error: "Invalid request" }, 400);
    if (body.role !== "student" && body.role !== "institute") return jsonResponse(request, { error: "Invalid request" }, 400);
    const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
    const displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
    if (body.intent === "create" && !/^[a-z0-9][a-z0-9._-]{2,31}$/.test(username)) return jsonResponse(request, { error: "Invalid username" }, 400);
    if (displayName.length > 80) return jsonResponse(request, { error: "Invalid display name" }, 400);

    const verification = await checkOtpCaptcha(body.captchaToken, body.intent);
    if (typeof verification === "object") return jsonResponse(request, { error: "Too many requests. Try again later." }, 429, {
      "Retry-After": String(verification.retryAfterSeconds),
    });
    if (verification === "unavailable") return jsonResponse(request, { error: "Service temporarily unavailable" }, 503);
    if (verification !== "verified") return jsonResponse(request, { error: "Complete a fresh security check and try again." }, 403);
    const challenge = await createOtpChallenge({ email, intent: body.intent, role: body.role, username, displayName });
    if (challenge.status === "limited") return jsonResponse(request, { error: "Too many codes requested. Try again later." }, 429, { "Retry-After": String(challenge.retryAfterSeconds) });
    if (challenge.status === "cooldown") return jsonResponse(request, { error: "Wait 60 seconds before requesting another code" }, 429);
    try {
      await sendOtpEmail(email, challenge.otp, body.intent === "reset" ? "password reset" : "verification");
    } catch {
      await revokeOtpChallenge(challenge.challengeId);
      return jsonResponse(request, { error: "Verification email could not be sent" }, 503);
    }
    return jsonResponse(request, { challengeId: challenge.challengeId, expiresIn: OTP_TTL_SECONDS }, 202);
  } catch (error) {
    const bodyFailure = requestBodyFailure(request, error);
    if (bodyFailure) return bodyFailure;
    if (error instanceof RateLimitUnavailableError || error instanceof OtpCacheUnavailableError) {
      return jsonResponse(request, { error: "Service temporarily unavailable" }, 503);
    }
    return jsonResponse(request, { error: "Something went wrong" }, 500);
  }
});
