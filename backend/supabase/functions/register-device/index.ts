import { consumeRateLimit, rateLimitResponse, RateLimitUnavailableError } from "../_shared/rate-limit.ts";
import { bearerToken, isAllowedOrigin, jsonResponse, jwtSubject, optionsResponse, readJsonObject, requestBodyFailure } from "../_shared/security.ts";
import { authenticateCurrentAccount, hasCurrentProductAccess } from "../_shared/authorization.ts";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse(request);
  if (!isAllowedOrigin(request)) return jsonResponse(request, { error: "Request origin is not allowed" }, 403);
  if (request.method !== "POST") return jsonResponse(request, { error: "Method not allowed" }, 405);

  const token = bearerToken(request);
  if (!token) return jsonResponse(request, { error: "Unauthorized" }, 401);
  const subject = jwtSubject(token);
  if (!subject) return jsonResponse(request, { error: "Unauthorized" }, 401);

  let payload: Record<string, unknown>;
  try { payload = await readJsonObject(request); }
  catch (error) { return requestBodyFailure(request, error) ?? jsonResponse(request, { error: "Invalid device registration" }, 400); }
  const deviceHash = typeof payload.deviceHash === "string" ? payload.deviceHash.toLowerCase() : "";
  const deviceLabel = typeof payload.deviceLabel === "string" ? payload.deviceLabel.trim() : "Windows device";
  if (!/^[a-f0-9]{64}$/u.test(deviceHash) || deviceLabel.length < 1 || deviceLabel.length > 80) {
    return jsonResponse(request, { error: "Invalid device registration" }, 400);
  }

  const authentication = await authenticateCurrentAccount(token);
  if (authentication.status === "unauthorized") return jsonResponse(request, { error: "Unauthorized" }, 401);
  if (authentication.status !== "authenticated") return jsonResponse(request, { error: "Account service is unavailable" }, 503);
  if (!hasCurrentProductAccess(authentication.account)) return jsonResponse(request, { error: "Product access is unavailable for this account" }, 403);
  try {
    // Verification also runs on focus, token renewal and a bounded timer. This
    // budget accommodates normal tabs; SQL still enforces seats and revocation.
    const limit = await consumeRateLimit({ namespace: "register-device", identity: subject, limit: 30, windowSeconds: 600 });
    if (!limit.allowed) return rateLimitResponse(request, limit);
  } catch (error) {
    if (error instanceof RateLimitUnavailableError) return jsonResponse(request, { error: "Service temporarily unavailable" }, 503);
    throw error;
  }

  try {
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!serviceRoleKey) return jsonResponse(request, { error: "Device licensing is unavailable" }, 503);
    const restUrl = authentication.environment.restUrl;
    const registration = await fetch(`${restUrl}/rpc/register_current_device`, {
      method: "POST",
      headers: { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_user_id: authentication.account.userId, p_device_hash: deviceHash, p_device_label: deviceLabel }),
      signal: AbortSignal.timeout(10_000),
    });
    const result: unknown = await registration.json().catch(() => null);
    const decision = Array.isArray(result) && result.length === 1 ? result[0] as Record<string, unknown> | null : null;
    if (!registration.ok || !decision || typeof decision.allowed !== "boolean" || typeof decision.new_registration !== "boolean"
      || typeof decision.active_devices !== "number" || !Number.isSafeInteger(decision.active_devices) || decision.active_devices < 0
      || typeof decision.allowed_devices !== "number" || !Number.isSafeInteger(decision.allowed_devices) || decision.allowed_devices < 1 || decision.allowed_devices > 5000) {
      return jsonResponse(request, { error: "Device licence could not be verified" }, registration.status === 401 ? 401 : 503);
    }
    return jsonResponse(request, {
      allowed: decision.allowed,
      activeDevices: decision.active_devices,
      allowedDevices: decision.allowed_devices,
      newRegistration: decision.new_registration,
    });
  } catch {
    return jsonResponse(request, { error: "Device licensing is unavailable" }, 503);
  }
});
