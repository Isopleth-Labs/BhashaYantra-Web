import { constantTimeEqual, hmacSha256Hex, serviceEnvironment, serviceHeaders, sha256Hex } from "../_shared/payment.ts";
import { jsonResponse, readRequestBody, requestBodyFailure, WEBHOOK_BODY_MAX_BYTES } from "../_shared/security.ts";

type PaymentLinkEntity = { id?: unknown; reference_id?: unknown; status?: unknown };
type WebhookBody = { event?: unknown; payload?: { payment_link?: { entity?: PaymentLinkEntity } } };

Deno.serve(async (request) => {
  if (request.method !== "POST") return jsonResponse(request, { error: "Method not allowed" }, 405);
  const suppliedSignature = request.headers.get("X-Razorpay-Signature")?.trim().toLowerCase() ?? "";
  const eventId = request.headers.get("X-Razorpay-Event-Id")?.trim() ?? "";
  const secret = Deno.env.get("RAZORPAY_WEBHOOK_SECRET")?.trim() ?? "";
  if (!secret || !/^[a-f0-9]{64}$/u.test(suppliedSignature) || !/^[A-Za-z0-9_-]{3,200}$/u.test(eventId)) {
    return jsonResponse(request, { error: "Unauthorized" }, 401);
  }
  let rawBody: Uint8Array;
  try { rawBody = await readRequestBody(request, WEBHOOK_BODY_MAX_BYTES); }
  catch (error) { return requestBodyFailure(request, error) ?? jsonResponse(request, { error: "Invalid payment event" }, 400); }
  const expectedSignature = await hmacSha256Hex(secret, rawBody);
  if (!constantTimeEqual(expectedSignature, suppliedSignature)) return jsonResponse(request, { error: "Unauthorized" }, 401);

  try {
    const payloadHash = await sha256Hex(rawBody);
    let body: WebhookBody;
    try {
      const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(rawBody));
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid payment event");
      body = value as WebhookBody;
    } catch { return jsonResponse(request, { error: "Invalid payment event" }, 400); }
    const eventType = typeof body.event === "string" ? body.event : "";
    const supported = new Set(["payment_link.paid", "payment_link.cancelled", "payment_link.expired"]);
    if (!supported.has(eventType)) return jsonResponse(request, { received: true });
    const entity = body.payload?.payment_link?.entity;
    const linkId = typeof entity?.id === "string" ? entity.id : "";
    const referenceId = typeof entity?.reference_id === "string" ? entity.reference_id : "";
    if (!linkId || !referenceId) return jsonResponse(request, { error: "Invalid payment event" }, 400);

    const environment = serviceEnvironment();
    const eventInsert = await fetch(`${environment.restUrl}/payment_events?on_conflict=provider_event_id`, {
      signal: AbortSignal.timeout(10_000),
      method: "POST",
      headers: serviceHeaders(environment.serviceRoleKey, "resolution=ignore-duplicates,return=representation"),
      body: JSON.stringify({ provider_event_id: eventId, event_type: eventType, payload_hash: payloadHash }),
    });
    const insertedEvents = await eventInsert.json().catch(() => null) as null | Array<{ provider_event_id?: string }>;
    if (!eventInsert.ok) throw new Error("Event ledger unavailable");
    if (!insertedEvents?.length) {
      const previous = await fetch(`${environment.restUrl}/payment_events?select=payload_hash,processed_at&provider_event_id=eq.${encodeURIComponent(eventId)}&limit=1`, {
        signal: AbortSignal.timeout(10_000),
        headers: serviceHeaders(environment.serviceRoleKey),
      });
      const previousRows = await previous.json().catch(() => null) as null | Array<{ payload_hash?: string; processed_at?: string | null }>;
      if (!previous.ok || previousRows?.[0]?.payload_hash !== payloadHash) return jsonResponse(request, { error: "Invalid payment event" }, 400);
      if (previous.ok && previousRows?.[0]?.processed_at) return jsonResponse(request, { received: true, duplicate: true });
    }

    const orderResponse = await fetch(
      `${environment.restUrl}/payment_orders?select=id,status&provider_link_id=eq.${encodeURIComponent(linkId)}&provider_reference=eq.${encodeURIComponent(referenceId)}&limit=1`,
      { headers: serviceHeaders(environment.serviceRoleKey), signal: AbortSignal.timeout(10_000) },
    );
    const orders = await orderResponse.json().catch(() => null) as null | Array<{ id?: string; status?: string }>;
    const orderId = orders?.[0]?.id ?? "";
    if (!orderResponse.ok || !orderId) throw new Error("Payment order not found");

    if (eventType === "payment_link.paid") {
      const activation = await fetch(`${environment.restUrl}/rpc/activate_paid_plan`, {
        signal: AbortSignal.timeout(10_000),
        method: "POST",
        headers: serviceHeaders(environment.serviceRoleKey),
        body: JSON.stringify({ p_order_id: orderId, p_provider_link_id: linkId, p_paid_at: new Date().toISOString() }),
      });
      if (!activation.ok) throw new Error("Entitlement activation failed");
    } else {
      const status = eventType === "payment_link.cancelled" ? "cancelled" : "expired";
      const update = await fetch(`${environment.restUrl}/payment_orders?id=eq.${encodeURIComponent(orderId)}&status=neq.paid`, {
        signal: AbortSignal.timeout(10_000),
        method: "PATCH",
        headers: serviceHeaders(environment.serviceRoleKey),
        body: JSON.stringify({ status, updated_at: new Date().toISOString() }),
      });
      if (!update.ok) throw new Error("Payment status update failed");
    }

    const eventUpdate = await fetch(`${environment.restUrl}/payment_events?provider_event_id=eq.${encodeURIComponent(eventId)}`, {
      signal: AbortSignal.timeout(10_000),
      method: "PATCH",
      headers: serviceHeaders(environment.serviceRoleKey),
      body: JSON.stringify({ payment_order_id: orderId, processed_at: new Date().toISOString() }),
    });
    if (!eventUpdate.ok) throw new Error("Payment event could not be finalized");
    return jsonResponse(request, { received: true });
  } catch {
    return jsonResponse(request, { error: "Something went wrong" }, 500);
  }
});
