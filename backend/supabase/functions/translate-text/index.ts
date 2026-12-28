import { consumeRateLimit, rateLimitResponse, RateLimitUnavailableError } from "../_shared/rate-limit.ts";
import { bearerToken, isAllowedOrigin, jsonResponse, jwtSubject, optionsResponse, readJsonObject, requestBodyFailure, TRANSLATION_BODY_MAX_BYTES } from "../_shared/security.ts";
import { authenticateCurrentAccount, hasCurrentDevice, hasCurrentProductAccess } from "../_shared/authorization.ts";

const ALLOWED_LANGUAGES = new Set(["en", "hi", "mr", "pa", "bn", "gu"]);

const translationEntities: Record<string, string> = {
  "&amp;": "&", "&quot;": '"', "&#39;": "'", "&lt;": "<", "&gt;": ">",
};

// Decode one provider encoding layer. A replacement must never become new input.
function decodeEntities(value: string) {
  return value.replace(/&(?:amp|quot|#39|lt|gt);/gu, entity => translationEntities[entity]);
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse(request);
  if (!isAllowedOrigin(request)) return jsonResponse(request, { error: "Request origin is not allowed" }, 403);
  if (request.method !== "POST") return jsonResponse(request, { error: "Method not allowed" }, 405);
  const token = bearerToken(request);
  if (!token) return jsonResponse(request, { error: "Unauthorized" }, 401);
  const subject = jwtSubject(token);
  if (!subject) return jsonResponse(request, { error: "Unauthorized" }, 401);
  let body: Record<string, unknown>;
  try { body = await readJsonObject(request, TRANSLATION_BODY_MAX_BYTES); }
  catch (error) { return requestBodyFailure(request, error) ?? jsonResponse(request, { error: "Invalid translation request" }, 400); }
  const provider = body.provider === undefined ? "google-cloud" : body.provider;
  const text = typeof body.text === "string" ? body.text.trim() : "";
  const source = typeof body.sourceLanguage === "string" ? body.sourceLanguage : "";
  const target = typeof body.targetLanguage === "string" ? body.targetLanguage : "";
  if ((provider !== "google-cloud" && provider !== "cloudflare-ai") || !text || text.length > 5_000
    || !ALLOWED_LANGUAGES.has(source) || !ALLOWED_LANGUAGES.has(target) || source === target) {
    return jsonResponse(request, { error: "Invalid translation request" }, 400);
  }

  const authentication = await authenticateCurrentAccount(token);
  if (authentication.status === "unauthorized") return jsonResponse(request, { error: "Unauthorized" }, 401);
  if (authentication.status !== "authenticated") return jsonResponse(request, { error: "Account service is unavailable" }, 503);
  if (!hasCurrentProductAccess(authentication.account)) return jsonResponse(request, { error: "Product access is unavailable for this account" }, 403);

  try {
    let apiKey = "";
    let cloudflareAccountId = "";
    let cloudflareToken = "";
    if (provider === "google-cloud") {
      apiKey = Deno.env.get("GOOGLE_CLOUD_TRANSLATE_KEY")?.trim() ?? "";
      if (!apiKey) return jsonResponse(request, { error: "Translation service is unavailable" }, 503);
    } else {
      cloudflareAccountId = Deno.env.get("CLOUDFLARE_ACCOUNT_ID")?.trim() ?? "";
      cloudflareToken = Deno.env.get("CLOUDFLARE_AI_API_TOKEN")?.trim() ?? "";
      if (!/^[a-f0-9]{32}$/i.test(cloudflareAccountId) || !cloudflareToken) return jsonResponse(request, { error: "Translation service is unavailable" }, 503);
    }
    const deviceHash = typeof body.deviceHash === "string" ? body.deviceHash : "";
    const device = await hasCurrentDevice(token, deviceHash, authentication);
    if (device === "unavailable") return jsonResponse(request, { error: "Device licensing is unavailable" }, 503);
    if (device !== "allowed") return jsonResponse(request, { error: "This device is not authorized for product access" }, 403);

    try {
      const minuteLimit = await consumeRateLimit({ namespace: "translate-minute", identity: subject, limit: 20, windowSeconds: 60 });
      if (!minuteLimit.allowed) return rateLimitResponse(request, minuteLimit);
      const dailyLimit = await consumeRateLimit({ namespace: "translate-chars-day", identity: subject, limit: 50_000, windowSeconds: 86_400, cost: text.length });
      if (!dailyLimit.allowed) return rateLimitResponse(request, dailyLimit);
    } catch (error) {
      if (error instanceof RateLimitUnavailableError) return jsonResponse(request, { error: "Service temporarily unavailable" }, 503);
      throw error;
    }

    if (provider === "cloudflare-ai") {
      const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${cloudflareAccountId}/ai/run/@cf/meta/m2m100-1.2b`, {
        method: "POST", redirect: "error",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${cloudflareToken}` },
        body: JSON.stringify({ text, source_lang: source, target_lang: target }),
        signal: AbortSignal.timeout(20_000),
      });
      if (response.status === 429) return jsonResponse(request, { error: "Translation limit reached. Try again later." }, 429);
      if (!response.ok) return jsonResponse(request, { error: "Translation failed" }, 502);
      let payload: { success?: unknown; result?: { translated_text?: unknown } } | null;
      try { payload = await response.json(); }
      catch { return jsonResponse(request, { error: "Translation failed" }, 502); }
      const translation = payload?.result?.translated_text;
      if (payload?.success !== true || typeof translation !== "string" || !translation.trim()) return jsonResponse(request, { error: "Translation failed" }, 502);
      return jsonResponse(request, { translatedText: translation, provider: "cloudflare-ai" });
    }

    const response = await fetch("https://translation.googleapis.com/language/translate/v2", {
      method: "POST", redirect: "error",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({ q: text, source, target, format: "text" }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) return jsonResponse(request, { error: "Translation failed" }, 502);
    let payload: { data?: { translations?: unknown } } | null;
    try { payload = await response.json(); }
    catch { return jsonResponse(request, { error: "Translation failed" }, 502); }
    const entries = payload?.data?.translations;
    const translation = Array.isArray(entries) ? entries[0] : undefined;
    if (typeof translation?.translatedText !== "string" || !translation.translatedText.trim()
      || (translation.detectedSourceLanguage !== undefined && typeof translation.detectedSourceLanguage !== "string")) {
      return jsonResponse(request, { error: "Translation failed" }, 502);
    }
    return jsonResponse(request, {
      translatedText: decodeEntities(translation.translatedText),
      detectedSourceLanguage: translation.detectedSourceLanguage,
      provider: "google-cloud",
    });
  } catch {
    return jsonResponse(request, { error: "Translation service is unavailable" }, 503);
  }
});
