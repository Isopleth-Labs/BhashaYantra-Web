import { createClient } from "https://esm.sh/@supabase/supabase-js@2.112.0";
import { OtpCacheUnavailableError, verifyOtpChallenge } from "../_shared/otp-cache.ts";
import { consumeRateLimit, rateLimitResponse, RateLimitUnavailableError } from "../_shared/rate-limit.ts";
import { isAllowedOrigin, jsonResponse, optionsResponse, readJsonObject, requestBodyFailure } from "../_shared/security.ts";

function requiredSecret(name: string) {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Missing server configuration: ${name}`);
  return value;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse(request);
  if (!isAllowedOrigin(request)) return jsonResponse(request, { error: "Request origin is not allowed" }, 403);
  if (request.method !== "POST") return jsonResponse(request, { error: "Method not allowed" }, 405);

  try {
    const body = await readJsonObject(request);
    const challengeId = typeof body.challengeId === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(body.challengeId) ? body.challengeId : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const otp = typeof body.otp === "string" && /^\d{6}$/.test(body.otp) ? body.otp : "";
    if (!challengeId || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email) || !otp) {
      return jsonResponse(request, { error: "Invalid verification request" }, 400);
    }

    try {
      const globalLimit = await consumeRateLimit({ namespace: "otp-verify-global", identity: "all", limit: 600, windowSeconds: 60 });
      if (!globalLimit.allowed) return rateLimitResponse(request, globalLimit);
      const limit = await consumeRateLimit({ namespace: "otp-verify", identity: challengeId, limit: 10, windowSeconds: 300 });
      if (!limit.allowed) return rateLimitResponse(request, limit);
    } catch (error) {
      if (error instanceof RateLimitUnavailableError) return jsonResponse(request, { error: "Service temporarily unavailable" }, 503);
      throw error;
    }

    // OTP validation is Redis-only. Supabase is contacted only after the
    // single-use cache challenge has been cryptographically verified.
    const verified = await verifyOtpChallenge(challengeId, email, otp);
    if (verified.status !== "verified") {
      const status = verified.status === "locked" ? 429 : 400;
      return jsonResponse(request, { error: verified.status === "locked" ? "Too many invalid attempts" : "Code is invalid or expired" }, status);
    }

    const metadata = verified.metadata;
    const admin = createClient(requiredSecret("SUPABASE_URL"), requiredSecret("SUPABASE_SERVICE_ROLE_KEY"), {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { fetch: (input, init) => fetch(input, {
        ...init,
        signal: init?.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000),
      }) },
    });

    if (metadata.intent === "create") {
      const { error: createError } = await admin.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: { account_role: metadata.role, username: metadata.username, display_name: metadata.displayName },
      });
      if (createError && !/already (?:been )?registered|already exists/i.test(createError.message)) {
        return jsonResponse(request, { error: "Account could not be created" }, 409);
      }
    } else {
      const { data: profile } = await admin.from("profiles").select("user_id").eq("login_email", email).maybeSingle();
      if (!profile) return jsonResponse(request, { error: "Account not found" }, 404);
    }

    const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email });
    const tokenHash = link?.properties?.hashed_token;
    if (linkError || !tokenHash) return jsonResponse(request, { error: "Secure session could not be issued" }, 500);
    return jsonResponse(request, { tokenHash, type: "magiclink" });
  } catch (error) {
    const bodyFailure = requestBodyFailure(request, error);
    if (bodyFailure) return bodyFailure;
    if (error instanceof OtpCacheUnavailableError) return jsonResponse(request, { error: "Service temporarily unavailable" }, 503);
    return jsonResponse(request, { error: "Something went wrong" }, 500);
  }
});
