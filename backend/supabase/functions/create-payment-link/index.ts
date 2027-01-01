import { authenticatePaymentUser, isPurchasePlanId, PURCHASE_PLANS, serviceEnvironment, serviceHeaders } from "../_shared/payment.ts";
import { consumeRateLimit, rateLimitResponse, RateLimitUnavailableError } from "../_shared/rate-limit.ts";
import { bearerToken, isAllowedOrigin, jsonResponse, jwtSubject, optionsResponse, readJsonObject, requestBodyFailure } from "../_shared/security.ts";

const links = "https://api.razorpay.com/v1/payment_links";
const creationEnabled = () => Deno.env.get("RAZORPAY_CHECKOUT_CREATION_ENABLED") === "true";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

type Link = {
  id: string; reference_id: string; amount: number; amount_paid: number; currency: string;
  status: string; short_url: string; expire_by: number; accept_partial: boolean;
  notes: { order_id: string; user_id: string; plan_code: string };
};

async function checkedJson(url: string, init: RequestInit, timeout = 10_000) {
  const response = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(timeout) });
  if (!response.ok) throw new Error("Unconfirmed response");
  return await response.json();
}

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

    const key = body.requestId;
    const cancel = body.cancelOrderId;
    let recover = body.recoverOrderId;
    const identifiers = [key, cancel, recover].filter(value => value !== undefined);
    if (identifiers.length > 1 || identifiers.some(value => typeof value !== "string" || !uuid.test(value))) {
      return jsonResponse(request, { error: "Invalid checkout request" }, 400);
    }
    const headers = serviceHeaders(environment.serviceRoleKey);
    const allowCreation = creationEnabled();
    let pendingConflict;
    if (!allowCreation && !cancel && !recover) {
      // A bare reservation can INSERT. Resolve lost replies read-only, then pin
      // the RPC to the existing order so a concurrent close cannot reserve another.
      const recent = new Date(Date.now() - 10 * 60_000).toISOString();
      const filter = key ? "checkout_key=eq." + key :
        "or=(status.in.(created,link_created),and(status.eq.failed,provider_link_id.is.null),and(status.eq.paid,paid_at.gt." + recent + "))";
      const rows = await checkedJson(environment.restUrl +
        "/payment_orders?select=id,user_id,plan_code,status,amount_paise,duration_days,currency&user_id=eq." +
        encodeURIComponent(subject) + "&" + filter + "&order=created_at.desc&limit=1", { headers });
      const row = Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
      if (row?.user_id !== subject || typeof row.id !== "string" || !uuid.test(row.id)) {
        return jsonResponse(request, { error: "New checkouts are paused", code: "CHECKOUT_DISABLED" }, 503);
      }
      if (!key && row.plan_code !== planId && ["created", "link_created", "failed"].includes(row.status)) {
        pendingConflict = { ...row, error: "PENDING_CHECKOUT" };
      }
      recover = row.id;
    }
    const reservation = pendingConflict ?? await checkedJson(environment.restUrl + "/rpc/reserve_payment_order", {
      method: "POST", headers,
      body: JSON.stringify({ p_user: subject, p_plan: planId, p_amount: plan.amountPaise,
        p_days: plan.durationDays, p_key: recover ? null : key ?? null, p_cancel: cancel ?? null, p_recover: recover ?? null }),
    });
    if (reservation?.error === "ALREADY_PERMANENT_PRO" || reservation?.error === "ALREADY_PERMANENT_INSTITUTION") {
      return jsonResponse(request, { error: "Permanent access is already active", code: reservation.error }, 409);
    }
    const pendingPlan: unknown = reservation?.plan_code;
    if (reservation?.error === "PENDING_CHECKOUT" && !identifiers.length && reservation.user_id === subject &&
        typeof reservation.id === "string" && uuid.test(reservation.id) &&
        isPurchasePlanId(pendingPlan) && pendingPlan !== planId) {
      const pending = PURCHASE_PLANS[pendingPlan];
      if (reservation.amount_paise === pending.amountPaise && reservation.duration_days === pending.durationDays &&
          reservation.currency === "INR") {
        return jsonResponse(request, { error: "Another checkout is pending", code: "PENDING_CHECKOUT",
          pendingOrder: { orderId: reservation.id, planCode: pendingPlan } }, 409);
      }
    }
    const target = cancel ?? recover;
    if (reservation?.error || reservation?.plan_code !== planId || reservation.user_id !== subject ||
        (target && (target !== reservation.id || reservation.fresh !== false)) ||
        (!target && ["cancelled", "expired"].includes(reservation.status))) {
      return jsonResponse(request, { error: "Checkout unavailable", code: "CHECKOUT_CONFLICT" }, 409);
    }
    if (typeof reservation.id !== "string" || !uuid.test(reservation.id) ||
        reservation.amount_paise !== plan.amountPaise || reservation.duration_days !== plan.durationDays ||
        reservation.currency !== "INR") throw new Error("Invalid order");
    const reference = "by_" + reservation.id.replaceAll("-", "");
    if (reservation.provider_reference !== null && reservation.provider_reference !== reference) {
      throw new Error("Invalid reference");
    }
    orderId = reservation.id;
    // The owner-scoped reservation is authoritative if the previous reply was lost.
    if (reservation.status === "paid") {
      return jsonResponse(request, { error: "Check payment status", code: "PAYMENT_RECEIVED", orderId }, 409);
    }
    if (target && (reservation.status === "cancelled" || reservation.status === "expired")) {
      return jsonResponse(request, { orderId, status: reservation.status });
    }

    const providerHeaders = {
      Authorization: "Basic " + btoa(keyId + ":" + keySecret),
      "Content-Type": "application/json",
    };
    const lookup = async (afterCancel = false): Promise<Link | null> => {
      const result = await checkedJson(links + "?reference_id=" + reference, { headers: providerHeaders })
        .catch(error => {
          if (afterCancel) return null;
          throw error;
        });
      if (afterCancel && result === null) return null;
      if (!Array.isArray(result?.payment_links) || result.payment_links.length > 1 ||
          (result.payment_links.length && !result.payment_links[0]?.id)) throw new Error("Ambiguous lookup");
      return result.payment_links[0] ?? null;
    };
    function matches(value: Link | null): value is Link {
      return !!value && typeof value.id === "string" && /^plink_[A-Za-z0-9]+$/u.test(value.id) &&
        (!reservation.provider_link_id || reservation.provider_link_id === value.id) &&
        value.reference_id === reference && value.notes?.order_id === orderId &&
        value.notes.user_id === subject && value.notes.plan_code === planId &&
        value.amount === plan.amountPaise && value.currency === "INR" && value.accept_partial === false &&
        ["created", "paid", "expired", "cancelled"].includes(value.status) &&
        value.amount_paid === (value.status === "paid" ? plan.amountPaise : 0);
    }

    const confirmBinding = async (linkId: string, status: string, checkoutUrl: string | null) => {
      const rows = await checkedJson(environment.restUrl + "/payment_orders?select=id,status,provider_link_id,provider_reference,checkout_url&id=eq." +
        orderId + "&user_id=eq." + encodeURIComponent(subject), { headers });
      const row = Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
      if (row?.id !== orderId || row.provider_reference !== reference || row.provider_link_id !== linkId ||
          row.status !== status || row.checkout_url !== checkoutUrl) throw new Error("Unconfirmed binding");
    };

    // Recover before issuing another POST. Never mint a replacement reference
    // for an uncertain create, even after a process restart.
    let link = reservation.fresh === true && !cancel ? null : await lookup();
    if (!link && !cancel && !reservation.provider_link_id && reservation.provider_reference === reference &&
        (reservation.fresh === true || reservation.retry_create === true)) {
      // Recovery may find an issued link, but a retry POST is still new issuance.
      if (!allowCreation || !creationEnabled()) throw new Error("Creation paused");
      try {
        link = await checkedJson(links + "/", {
          method: "POST", headers: providerHeaders,
          body: JSON.stringify({
            amount: plan.amountPaise, currency: "INR", accept_partial: false,
            reference_id: reference, description: "BhashaYantra " + plan.name,
            expire_by: Math.floor(Date.now() / 1_000) + 86_400,
            customer: user.email ? { email: user.email } : undefined,
            notify: { sms: false, email: false }, reminder_enable: false,
            notes: { order_id: orderId, user_id: subject, plan_code: planId },
          }),
        }, 20_000);
      } catch { link = null; }
      if (!matches(link)) link = await lookup();
    }
    if (!matches(link)) throw new Error("Link not confirmed");
    if (cancel && link.status === "created") {
      const original = link.id;
      // A missing acknowledgement is not evidence of cancellation.
      await checkedJson(links + "/" + original + "/cancel", {
        method: "POST", headers: providerHeaders,
      }).catch(() => null);
      link = await lookup(true);
      if (link && (!matches(link) || original !== link.id)) throw new Error("Cancellation mismatch");
      if (!link || link.status === "created") {
        // A signed webhook may have committed before the provider lookup caught up.
        await confirmBinding(original, "cancelled", null);
        return jsonResponse(request, { orderId, status: "cancelled" });
      }
    }
    if (link.status === "created" && (typeof link.short_url !== "string" ||
        !/^https:\/\/(?:rzp\.io|pages\.razorpay\.com)\/[A-Za-z0-9_/?=&.-]+$/u.test(link.short_url) ||
        !Number.isSafeInteger(link.expire_by) || link.expire_by <= Date.now() / 1000)) {
      throw new Error("Invalid checkout destination");
    }
    const url = link.status === "created" ? link.short_url : null;
    const result = await checkedJson(environment.restUrl + "/rpc/reconcile_payment_link", {
      method: "POST", headers,
      body: JSON.stringify({ p_reference: reference, p_link: link.id, p_status: link.status,
        p_amount: link.amount, p_currency: link.currency, p_paid: link.amount_paid,
        p_notes: link.notes, p_url: url, p_event: null, p_hash: null }),
    }).catch(() => null);
    if (result?.error) throw new Error("Order conflict");
    const expected = link.status === "created" ? "link_created" : link.status;
    if (link.status === "paid") {
      return jsonResponse(request, { error: "Check payment status", code: "PAYMENT_RECEIVED", orderId }, 409);
    }
    if (result?.id !== orderId || result.link !== link.id || result.status !== expected) {
      // A commit can succeed even when PostgREST times out. Read back the
      // exact binding. Never mark it failed or cancel based on transport alone.
      await confirmBinding(link.id, expected, url);
    }
    if (target && (link.status === "cancelled" || link.status === "expired")) {
      return jsonResponse(request, { orderId, status: link.status });
    }
    if (link.status !== "created") return jsonResponse(request, { error: "Checkout closed", orderId, status: link.status }, 409);
    return jsonResponse(request, { orderId, checkoutUrl: url, status: "link_created",
      expiresAt: new Date(link.expire_by * 1000).toISOString() });
  } catch (error) {
    const bodyFailure = requestBodyFailure(request, error);
    if (bodyFailure) return bodyFailure;
    return jsonResponse(request, { error: "Secure checkout is temporarily unavailable",
      code: "CHECKOUT_UNCONFIRMED", orderId: orderId || undefined }, 503);
  }
});
