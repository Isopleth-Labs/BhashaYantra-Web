import { constantTimeEqual, hmacSha256Hex, serviceEnvironment, serviceHeaders, sha256Hex } from "../_shared/payment.ts";
import { jsonResponse, readRequestBody, requestBodyFailure, WEBHOOK_BODY_MAX_BYTES } from "../_shared/security.ts";

type PaymentLinkEntity = { id?: unknown; reference_id?: unknown; status?: unknown; amount?: number; amount_paid?: number; currency?: string; notes?: unknown };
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
    if (!eventInsert.ok || !Array.isArray(insertedEvents)) throw new Error("Event ledger unavailable");
    if (!insertedEvents?.length) {
      const previous = await fetch(`${environment.restUrl}/payment_events?select=payload_hash,processed_at&provider_event_id=eq.${encodeURIComponent(eventId)}&limit=1`, {
        signal: AbortSignal.timeout(10_000),
        headers: serviceHeaders(environment.serviceRoleKey),
      });
      const previousRows = await previous.json().catch(() => null) as null | Array<{ payload_hash?: string; processed_at?: string | null }>;
      if (!previous.ok || !previousRows?.[0]) throw new Error("Event ledger unavailable");
      if (previousRows[0].payload_hash !== payloadHash) return jsonResponse(request, { error: "Invalid payment event" }, 400);
      if (previousRows[0].processed_at) return jsonResponse(request, { received: true, duplicate: true });
    }

    const status = eventType.slice("payment_link.".length);
    if (!entity || entity.status !== status || entity.currency !== "INR" ||
        typeof entity.amount !== "number" || !Number.isSafeInteger(entity.amount) || entity.amount <= 0 ||
        entity.amount_paid !== (status === "paid" ? entity.amount : 0)) {
      return jsonResponse(request, { error: "Invalid settlement" }, 400);
    }
    const settled = await fetch(environment.restUrl + "/rpc/reconcile_payment_link", {
      signal: AbortSignal.timeout(10_000), redirect: "error",
      method: "POST", headers: serviceHeaders(environment.serviceRoleKey),
      body: JSON.stringify({ p_event: eventId, p_hash: payloadHash, p_reference: referenceId,
        p_link: linkId, p_status: status, p_amount: entity.amount, p_currency: entity.currency,
        p_paid: entity.amount_paid, p_notes: entity.notes ?? null, p_url: null }),
    });
    if (!settled.ok) throw new Error("Settlement unavailable");
    const result = await settled.json();
    if (result?.duplicate === true) return jsonResponse(request, { received: true, duplicate: true });
    if (!result?.id || result.link !== linkId || (result.status !== status && result.status !== "paid")) {
      throw new Error("Settlement not confirmed");
    }
    return jsonResponse(request, { received: true });
  } catch {
    return jsonResponse(request, { error: "Something went wrong" }, 500);
  }
});
