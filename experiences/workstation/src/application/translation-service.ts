import { supabase } from "@/data/supabase/client";
import { createDeviceRegistration } from "@/domain/accounts/device-license";

export const TRANSLATION_LANGUAGES = [
  { id: "en", name: "English" },
  { id: "hi", name: "Hindi" },
  { id: "mr", name: "Marathi" },
  { id: "pa", name: "Punjabi" },
  { id: "bn", name: "Bengali" },
  { id: "gu", name: "Gujarati" },
] as const;

export const TRANSLATION_PROVIDERS = [
  { id: "cloudflare-ai", name: "Cloudflare AI — cloud free tier" },
  { id: "libretranslate", name: "LibreTranslate — open source / self-hosted" },
  { id: "google-cloud", name: "Google Cloud — Supabase secured" },
] as const;

export type TranslationLanguageId = (typeof TRANSLATION_LANGUAGES)[number]["id"];
export type TranslationProviderId = (typeof TRANSLATION_PROVIDERS)[number]["id"];
type CloudTranslationProviderId = Exclude<TranslationProviderId, "libretranslate">;

export interface TranslationProviderSettings {
  readonly provider: TranslationProviderId;
  readonly libreTranslateUrl: string;
  readonly libreTranslateApiKey: string;
}

export interface TranslationRequest {
  readonly text: string;
  readonly sourceLanguage: TranslationLanguageId;
  readonly targetLanguage: TranslationLanguageId;
}

export interface TranslationResponse {
  readonly translatedText: string;
  readonly detectedSourceLanguage?: string;
  readonly provider: TranslationProviderId;
}

const SETTINGS_KEY = "bhashayantra.translation-provider.v1";
export const DEFAULT_TRANSLATION_PROVIDER_SETTINGS: TranslationProviderSettings = {
  provider: "cloudflare-ai",
  libreTranslateUrl: "http://127.0.0.1:5000",
  libreTranslateApiKey: "",
};

const TARGET_SCRIPT: Partial<Record<TranslationLanguageId, RegExp>> = {
  en: /[A-Za-z]/u,
  hi: /[\u0900-\u097F]/u,
  mr: /[\u0900-\u097F]/u,
  pa: /[\u0A00-\u0A7F]/u,
  bn: /[\u0980-\u09FF]/u,
  gu: /[\u0A80-\u0AFF]/u,
};

export function loadTranslationProviderSettings(): TranslationProviderSettings {
  if (typeof window === "undefined") return DEFAULT_TRANSLATION_PROVIDER_SETTINGS;
  try {
    const saved = JSON.parse(window.localStorage.getItem(SETTINGS_KEY) ?? "null") as Partial<TranslationProviderSettings> | null;
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return DEFAULT_TRANSLATION_PROVIDER_SETTINGS;
    return {
      provider: TRANSLATION_PROVIDERS.some(({ id }) => id === saved.provider)
        ? saved.provider as TranslationProviderId : DEFAULT_TRANSLATION_PROVIDER_SETTINGS.provider,
      libreTranslateUrl: typeof saved.libreTranslateUrl === "string" ? saved.libreTranslateUrl : DEFAULT_TRANSLATION_PROVIDER_SETTINGS.libreTranslateUrl,
      libreTranslateApiKey: typeof saved.libreTranslateApiKey === "string" ? saved.libreTranslateApiKey : "",
    };
  } catch {
    return DEFAULT_TRANSLATION_PROVIDER_SETTINGS;
  }
}

export function saveTranslationProviderSettings(settings: TranslationProviderSettings) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(SETTINGS_KEY, JSON.stringify({
    ...settings,
    // Remote API keys are session-only until OS credential storage is added.
    libreTranslateApiKey: "",
  }));
}

export function normalizeLibreTranslateUrl(value: string) {
  const input = value.trim();
  if (!input) throw new Error("Enter a LibreTranslate server URL");

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error("Enter a valid LibreTranslate server URL");
  }
  if (url.username || url.password) throw new Error("Do not place credentials inside the provider URL");
  if (url.search || url.hash) throw new Error("Use a provider base URL without query parameters or fragments");
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error("LibreTranslate URL must use HTTP or HTTPS");
  const localHosts = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
  if (url.protocol === "http:" && !localHosts.has(url.hostname)) {
    throw new Error("Remote LibreTranslate servers must use HTTPS");
  }
  return url.toString().replace(/\/$/u, "");
}

export function validateTranslationRequest(request: TranslationRequest) {
  const text = request.text.trim();
  if (!text) throw new Error("Enter text to translate");
  if (text.length > 5_000) throw new Error("Translation is limited to 5,000 characters per request");
  if (request.sourceLanguage === request.targetLanguage) {
    throw new Error("Choose two different languages");
  }
  return { ...request, text };
}

export function parseTranslationResponse(
  value: unknown,
  expectedProvider: TranslationProviderId = "google-cloud",
): TranslationResponse {
  if (!value || typeof value !== "object") throw new Error("Translation provider returned an invalid response");
  const response = value as Partial<TranslationResponse>;
  if (typeof response.translatedText !== "string" || !response.translatedText.trim()) {
    throw new Error("Translation provider returned no text");
  }
  if (response.provider !== expectedProvider) {
    throw new Error("Translation provider identity could not be verified");
  }
  return {
    translatedText: response.translatedText.trim(),
    detectedSourceLanguage: typeof response.detectedSourceLanguage === "string" ? response.detectedSourceLanguage : undefined,
    provider: expectedProvider,
  };
}

export function validateTranslationOutput(request: TranslationRequest, response: TranslationResponse) {
  const source = request.text.trim().normalize("NFC");
  const output = response.translatedText.trim().normalize("NFC");
  if (source.localeCompare(output, undefined, { sensitivity: "base" }) === 0 && source.split(/\s+/u).length > 1) {
    throw new Error("Provider returned the source text unchanged; translation was rejected");
  }

  const script = TARGET_SCRIPT[request.targetLanguage];
  if (script && /\p{L}/u.test(output) && !script.test(output)) {
    throw new Error("Provider output does not match the selected target-language script");
  }
  return { ...response, translatedText: output };
}

function providerFailureMessage(response: Response) {
  // Provider bodies can echo credentials or internal endpoints. Never display them.
  if (response.status === 401 || response.status === 403) return "The translation provider rejected this connection. Check its access settings.";
  if (response.status === 429) return "The translation provider limit has been reached. Please try again later.";
  return `Translation provider failed (${response.status})`;
}

export function describeLibreTranslateConnectionError(error: unknown, baseUrl: string) {
  if (error instanceof DOMException && error.name === "AbortError") {
    return "LibreTranslate did not respond within 45 seconds";
  }
  if (error instanceof TypeError || (error instanceof Error && /failed to fetch|networkerror/iu.test(error.message))) {
    return `LibreTranslate is not reachable at ${baseUrl}. Start the local Docker provider, then check again.`;
  }
  return error instanceof Error ? error.message : "LibreTranslate connection failed";
}

const REQUEST_TIMEOUT_MS = 45_000;

function cancelledRequest() {
  return new DOMException("Translation request was cancelled", "AbortError");
}

/** Bound the whole operation, including SDK calls/body reads which may ignore abort. */
async function boundedRequest<T>(operation: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) throw cancelledRequest();
  const controller = new AbortController();
  const wallDeadline = Date.now() + REQUEST_TIMEOUT_MS;
  const monotonicDeadline = performance.now() + REQUEST_TIMEOUT_MS;
  let timedOut = false;
  const failure = () => timedOut
    ? new Error("Translation provider did not respond within 45 seconds. Please try again.")
    : cancelledRequest();
  let rejectAborted: () => void = () => undefined;
  const aborted = new Promise<never>((_resolve, reject) => { rejectAborted = () => reject(failure()); });
  const cancel = () => controller.abort();
  controller.signal.addEventListener("abort", rejectAborted, { once: true });
  signal?.addEventListener("abort", cancel, { once: true });
  const timeout = globalThis.setTimeout(() => { timedOut = true; controller.abort(); }, REQUEST_TIMEOUT_MS);
  try {
    const result = await Promise.race([
      Promise.resolve().then(() => {
        if (controller.signal.aborted) throw failure();
        return operation(controller.signal);
      }),
      aborted,
    ]);
    // Suspended pages may resume a response before their delayed timeout callback.
    if (Date.now() >= wallDeadline || performance.now() >= monotonicDeadline) {
      timedOut = true;
      controller.abort();
      throw failure();
    }
    if (controller.signal.aborted) throw failure();
    return result;
  } finally {
    globalThis.clearTimeout(timeout);
    signal?.removeEventListener("abort", cancel);
    controller.signal.removeEventListener("abort", rejectAborted);
  }
}

async function translateWithLibreTranslate(
  request: TranslationRequest,
  settings: TranslationProviderSettings,
  signal?: AbortSignal,
): Promise<TranslationResponse> {
  const baseUrl = normalizeLibreTranslateUrl(settings.libreTranslateUrl);
  return boundedRequest(async (requestSignal) => {
    try {
      const response = await fetch(`${baseUrl}/translate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: requestSignal,
        body: JSON.stringify({
          q: request.text,
          source: request.sourceLanguage,
          target: request.targetLanguage,
          format: "text",
          ...(settings.libreTranslateApiKey.trim() ? { api_key: settings.libreTranslateApiKey.trim() } : {}),
        }),
      });
      if (!response.ok) throw new Error(providerFailureMessage(response));
      const payload = await response.json() as { translatedText?: unknown; detectedLanguage?: { language?: unknown } };
      return parseTranslationResponse({
        translatedText: payload.translatedText,
        detectedSourceLanguage: payload.detectedLanguage?.language,
        provider: "libretranslate",
      }, "libretranslate");
    } catch (error) {
      if (requestSignal.aborted) throw error;
      throw new Error(describeLibreTranslateConnectionError(error, baseUrl));
    }
  }, signal);
}

function cloudFailureMessage(error: unknown, provider: CloudTranslationProviderId) {
  const context = error && typeof error === "object" ? (error as Record<string, unknown>).context : null;
  const status = context instanceof Response ? context.status : null;
  if (status === 401) return "Sign in again before using cloud translation.";
  if (status === 403) return "Cloud translation is not available for this account or device.";
  if (status === 429) return provider === "cloudflare-ai"
    ? "The free cloud translation quota or request limit has been reached. Please try again later."
    : "The translation limit has been reached. Please try again later.";
  if (status === 503) return "Cloud translation is temporarily unavailable. Contact support or choose a configured provider.";
  return "Cloud translation could not complete this request. Please try again later.";
}

async function translateWithCloud(request: TranslationRequest, provider: CloudTranslationProviderId, signal?: AbortSignal): Promise<TranslationResponse> {
  const client = supabase;
  if (!client) throw new Error("Connect your workspace to use cloud translation");
  return boundedRequest(async (requestSignal) => {
    const { deviceHash } = await createDeviceRegistration();
    if (requestSignal.aborted) throw cancelledRequest();
    const { data, error } = await client.functions.invoke("translate-text", {
      body: { ...request, deviceHash, ...(provider === "cloudflare-ai" ? { provider } : {}) },
      signal: requestSignal,
    }).catch((error: unknown) => {
      if (requestSignal.aborted) throw cancelledRequest();
      throw new Error(cloudFailureMessage(error, provider));
    });
    if (error) throw new Error(cloudFailureMessage(error, provider));
    return parseTranslationResponse(data, provider);
  }, signal);
}

export async function testTranslationProvider(settings: TranslationProviderSettings, signal?: AbortSignal) {
  if (signal?.aborted) throw cancelledRequest();
  if (settings.provider !== "libretranslate") {
    if (!supabase) throw new Error("Supabase is not configured");
    return settings.provider === "cloudflare-ai"
      ? "Cloud connection configured. Cloudflare provider availability is checked when translating; this check does not verify free-tier quota."
      : "Cloud connection configured. Google provider availability is checked when translating.";
  }

  const baseUrl = normalizeLibreTranslateUrl(settings.libreTranslateUrl);
  return boundedRequest(async (requestSignal) => {
    try {
      const response = await fetch(`${baseUrl}/languages`, { signal: requestSignal });
      if (!response.ok) throw new Error(providerFailureMessage(response));
      const languages = await response.json() as Array<{ code?: unknown }>;
      if (!Array.isArray(languages)) throw new Error("LibreTranslate returned an invalid language list");
      const codes = new Set(languages.filter((language) => language !== null && typeof language === "object")
        .map((language) => language.code).filter((code): code is string => typeof code === "string"));
      if (!codes.has("en") || !codes.has("hi")) {
        throw new Error("This LibreTranslate server does not have both English and Hindi models installed");
      }
      return `LibreTranslate connected — ${codes.size} languages available`;
    } catch (error) {
      if (requestSignal.aborted) throw error;
      throw new Error(describeLibreTranslateConnectionError(error, baseUrl));
    }
  }, signal);
}

export async function translateText(
  request: TranslationRequest,
  settings: TranslationProviderSettings = loadTranslationProviderSettings(),
  signal?: AbortSignal,
): Promise<TranslationResponse> {
  const validated = validateTranslationRequest(request);
  const response = settings.provider === "libretranslate"
    ? await translateWithLibreTranslate(validated, settings, signal)
    : await translateWithCloud(validated, settings.provider, signal);
  return validateTranslationOutput(validated, response);
}
