import { consumeRateLimit, rateLimitResponse, RateLimitUnavailableError } from "../_shared/rate-limit.ts";
import { bearerToken, isAllowedOrigin, jsonResponse, jwtSubject, optionsResponse } from "../_shared/security.ts";
import { authenticateCurrentAccount } from "../_shared/authorization.ts";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse(request);
  if (!isAllowedOrigin(request)) return jsonResponse(request, { error: "Request origin is not allowed" }, 403);
  if (request.method !== "POST") return jsonResponse(request, { error: "Method not allowed" }, 405);

  const token = bearerToken(request);
  if (!token) return jsonResponse(request, { error: "Unauthorized" }, 401);

  const subject = jwtSubject(token);
  if (!subject) return jsonResponse(request, { error: "Unauthorized" }, 401);
  const authentication = await authenticateCurrentAccount(token);
  if (authentication.status === "unauthorized") return jsonResponse(request, { error: "Unauthorized" }, 401);
  if (authentication.status !== "authenticated") return jsonResponse(request, { error: "Account service is unavailable" }, 503);
  try {
    const limit = await consumeRateLimit({ namespace: "account-me", identity: subject, limit: 60, windowSeconds: 60 });
    if (!limit.allowed) return rateLimitResponse(request, limit);
  } catch (error) {
    if (error instanceof RateLimitUnavailableError) return jsonResponse(request, { error: "Service temporarily unavailable" }, 503);
    throw error;
  }

  // Identity/recovery stays available even after paid access ends. These fields
  // come from the current owner-scoped profile, not cached entitlement claims.
  return jsonResponse(request, authentication.account);
});
