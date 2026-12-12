import { authenticatePaymentUser, isPurchasePlanId, PURCHASE_PLANS, serviceEnvironment, serviceHeaders } from "../_shared/payment.ts";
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

  const keyId = Deno.env.get("RAZORPAY_KEY_ID")?.trim() ?? "";
  const keySecret = Deno.env.get("RAZORPAY_KEY_SECRET")?.trim() ?? "";
  if (!keyId || !keySecret) {
    return jsonResponse(request, { error: "Payment provider is not configured" }, 503);
  }

  try {
    const limit = await consumeRateLimit({ namespace: "payment-link", identity: subject, limit: 5, windowSeconds: 3600 });
    if (!limit.allowed) return rateLimitResponse(request, limit);
  } catch (error) {
    if (error instanceof RateLimitUnavailableError) return jsonResponse(request, { error: "Service temporarily unavailable" }, 503);
    return jsonResponse(request, { error: "Something went wrong" }, 500);
  }

  let orderId = "";
  try {
    const body = await readJsonObject(request);
    if (!isPurchasePlanId(body.planCode)) return jsonResponse(request, { error: "Invalid purchase plan" }, 400);
    const planId = body.planCode;
    const plan = PURCHASE_PLANS[planId];
    const environment = serviceEnvironment();

    const insertResponse = await fetch(`${environment.restUrl}/payment_orders`, {
      signal: AbortSignal.timeout(10_000),
      method: "POST",
      headers: serviceHeaders(environment.serviceRoleKey, "return=representation"),
      body: JSON.stringify({
        user_id: subject,
        plan_code: planId,
        amount_paise: plan.amountPaise,
        duration_days: plan.durationDays,
      }),
    });
    const inserted = await insertResponse.json().catch(() => null) as null | Array<{ id?: string }>;
    orderId = inserted?.[0]?.id ?? "";
    if (!insertResponse.ok || !orderId) throw new Error("Payment order could not be created");

    const referenceId = `by_${orderId.replaceAll("-", "")}`;
    const providerResponse = await fetch("https://api.razorpay.com/v1/payment_links/", {
      signal: AbortSignal.timeout(20_000),
      method: "POST",
      headers: {
        Authorization: `Basic ${btoa(`${keyId}:${keySecret}`)}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: plan.amountPaise,
        currency: "INR",
        accept_partial: false,
        reference_id: referenceId,
        description: `BhashaYantra ${plan.name}`,
        expire_by: Math.floor(Date.now() / 1_000) + 86_400,
        customer: user.email ? { email: user.email } : undefined,
        notify: { sms: false, email: false },
        reminder_enable: false,
        notes: { order_id: orderId, user_id: subject, plan_code: planId },
      }),
    });
    const provider = await providerResponse.json().catch(() => null) as null | { id?: string; short_url?: string; status?: string };
    if (!providerResponse.ok || !provider?.id || !provider.short_url) throw new Error("Payment provider rejected the request");

    const updateResponse = await fetch(`${environment.restUrl}/payment_orders?id=eq.${encodeURIComponent(orderId)}&user_id=eq.${encodeURIComponent(subject)}`, {
      signal: AbortSignal.timeout(10_000),
      method: "PATCH",
      headers: serviceHeaders(environment.serviceRoleKey),
      body: JSON.stringify({
        provider_reference: referenceId,
        provider_link_id: provider.id,
        checkout_url: provider.short_url,
        status: "link_created",
        updated_at: new Date().toISOString(),
      }),
    });
    if (!updateResponse.ok) throw new Error("Payment order could not be finalized");
    return jsonResponse(request, {
      orderId,
      checkoutUrl: provider.short_url,
      status: "link_created",
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
  } catch (error) {
    const bodyFailure = requestBodyFailure(request, error);
    if (bodyFailure) return bodyFailure;
    if (orderId) {
      try {
        const environment = serviceEnvironment();
        await fetch(`${environment.restUrl}/payment_orders?id=eq.${encodeURIComponent(orderId)}&status=eq.created`, {
          signal: AbortSignal.timeout(10_000),
          method: "PATCH",
          headers: serviceHeaders(environment.serviceRoleKey),
          body: JSON.stringify({ status: "failed", updated_at: new Date().toISOString() }),
        });
      } catch { /* The generic response below is authoritative. */ }
    }
    return jsonResponse(request, { error: "Secure checkout is not available yet" }, 503);
  }
});
