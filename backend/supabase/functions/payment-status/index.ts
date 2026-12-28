import { authenticatePaymentUser, serviceEnvironment, serviceHeaders } from "../_shared/payment.ts";
import { consumeRateLimit, rateLimitResponse, RateLimitUnavailableError } from "../_shared/rate-limit.ts";
import { bearerToken, isAllowedOrigin, jsonResponse, jwtSubject, optionsResponse, readJsonObject, requestBodyFailure } from "../_shared/security.ts";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse(request);
  if (!isAllowedOrigin(request)) return jsonResponse(request, { error: "Request origin is not allowed" }, 403);
  if (request.method !== "POST") return jsonResponse(request, { error: "Method not allowed" }, 405);
  const token = bearerToken(request);
  const tokenSubject = token ? jwtSubject(token) : "";
  if (!tokenSubject) return jsonResponse(request, { error: "Unauthorized" }, 401);

  let user: { id: string; email: string } | null = null;
  try {
    user = await authenticatePaymentUser(token);
  } catch {
    return jsonResponse(request, { error: "Service temporarily unavailable" }, 503);
  }
  if (!user || user.id !== tokenSubject) return jsonResponse(request, { error: "Unauthorized" }, 401);
  const subject = user.id;

  try {
    const limit = await consumeRateLimit({ namespace: "payment-status", identity: subject, limit: 30, windowSeconds: 600 });
    if (!limit.allowed) return rateLimitResponse(request, limit);
  } catch (error) {
    if (error instanceof RateLimitUnavailableError) return jsonResponse(request, { error: "Service temporarily unavailable" }, 503);
    return jsonResponse(request, { error: "Something went wrong" }, 500);
  }

  try {
    const body = await readJsonObject(request);
    const orderId = typeof body.orderId === "string" ? body.orderId : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(orderId)) {
      return jsonResponse(request, { error: "Invalid payment order" }, 400);
    }
    const environment = serviceEnvironment();
    const response = await fetch(
      `${environment.restUrl}/payment_orders?select=id,plan_code,status,entitlement_expires_at,benefit_status&id=eq.${encodeURIComponent(orderId)}&user_id=eq.${encodeURIComponent(subject)}&limit=1`,
      { headers: serviceHeaders(environment.serviceRoleKey), signal: AbortSignal.timeout(10_000) },
    );
    const rows = await response.json().catch(() => null) as null | Array<{ plan_code?: string; status?: string; entitlement_expires_at?: string | null; benefit_status?: string | null }>;
    if (!response.ok) throw new Error("Payment order lookup failed");
    if (!rows?.[0]) return jsonResponse(request, { error: "Payment order not found" }, 404);
    return jsonResponse(request, {
      status: rows[0].status,
      planCode: rows[0].plan_code,
      benefitStatus: rows[0].benefit_status ?? null,
      entitlementExpiresAt: rows[0].entitlement_expires_at ?? null,
    });
  } catch (error) {
    const bodyFailure = requestBodyFailure(request, error);
    if (bodyFailure) return bodyFailure;
    return jsonResponse(request, { error: "Something went wrong" }, 500);
  }
});
