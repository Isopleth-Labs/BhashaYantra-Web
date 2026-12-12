import { isAllowedOrigin, jsonResponse, optionsResponse } from "../_shared/security.ts";
import { consumeRateLimit, rateLimitResponse, RateLimitUnavailableError } from "../_shared/rate-limit.ts";

// Kept as a non-secret compatibility tombstone so older beta clients fail
// closed instead of silently retaining password authentication.
Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse(request);
  if (!isAllowedOrigin(request)) return jsonResponse(request, { error: "Request origin is not allowed" }, 403);
  if (request.method !== "POST") return jsonResponse(request, { error: "Method not allowed" }, 405);
  try {
    const limit = await consumeRateLimit({ namespace: "retired-password-route", identity: "global", limit: 30, windowSeconds: 60 });
    if (!limit.allowed) return rateLimitResponse(request, limit);
  } catch (error) {
    if (error instanceof RateLimitUnavailableError) return jsonResponse(request, { error: "Service temporarily unavailable" }, 503);
    throw error;
  }
  return jsonResponse(request, { error: "Password login is disabled. Request an email code instead." }, 410);
});
