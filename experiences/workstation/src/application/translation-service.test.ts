import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/data/supabase/client", () => ({ supabase: { functions: { invoke: mocks.invoke } } }));

import {
  DEFAULT_TRANSLATION_PROVIDER_SETTINGS,
  describeLibreTranslateConnectionError,
  normalizeLibreTranslateUrl,
  parseTranslationResponse,
  validateTranslationOutput,
  validateTranslationRequest,
  translateText,
  testTranslationProvider,
  loadTranslationProviderSettings,
  saveTranslationProviderSettings,
} from "@/application/translation-service";

describe("translation service boundary", () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks(); });
  it("normalizes valid requests", () => {
    expect(validateTranslationRequest({ text: "  Good morning  ", sourceLanguage: "en", targetLanguage: "hi" })).toEqual({
      text: "Good morning",
      sourceLanguage: "en",
      targetLanguage: "hi",
    });
  });

  it("defaults new browser settings to the cloud free tier without a local server requirement", () => {
    vi.stubGlobal("window", { localStorage: { getItem: () => null } });
    expect(loadTranslationProviderSettings().provider).toBe("cloudflare-ai");
    expect(DEFAULT_TRANSLATION_PROVIDER_SETTINGS.provider).toBe("cloudflare-ai");
    expect(DEFAULT_TRANSLATION_PROVIDER_SETTINGS.libreTranslateApiKey).toBe("");
  });

  it.each(["google-cloud", "libretranslate", "cloudflare-ai"] as const)("preserves an existing %s preference", (provider) => {
    vi.stubGlobal("window", { localStorage: { getItem: () => JSON.stringify({ provider, libreTranslateUrl: "https://private.example.test" }) } });
    expect(loadTranslationProviderSettings()).toMatchObject({ provider, libreTranslateUrl: "https://private.example.test" });
  });

  it.each(["null", "[]", "17", '"invalid"', '{"provider":"unknown"}', "malformed"])("uses the free cloud default for invalid settings %s", (saved) => {
    vi.stubGlobal("window", { localStorage: { getItem: () => saved } });
    expect(loadTranslationProviderSettings().provider).toBe("cloudflare-ai");
  });

  it("stores only the provider preference and local URL, never a translation credential", () => {
    const setItem = vi.fn();
    vi.stubGlobal("window", { localStorage: { setItem } });
    saveTranslationProviderSettings({ provider: "cloudflare-ai", libreTranslateUrl: "http://localhost:5000", libreTranslateApiKey: "synthetic-session-only" });
    const stored = JSON.parse(setItem.mock.calls[0][1]);
    expect(stored).toEqual({ provider: "cloudflare-ai", libreTranslateUrl: "http://localhost:5000", libreTranslateApiKey: "" });
    expect(JSON.stringify(stored)).not.toContain("synthetic-session-only");
  });

  it("rejects empty and same-language requests", () => {
    expect(() => validateTranslationRequest({ text: " ", sourceLanguage: "en", targetLanguage: "hi" })).toThrow("Enter text");
    expect(() => validateTranslationRequest({ text: "Hello", sourceLanguage: "en", targetLanguage: "en" })).toThrow("different languages");
  });

  it("accepts only the selected provider identity", () => {
    expect(parseTranslationResponse({ translatedText: "सुप्रभात", provider: "google-cloud" })).toEqual({
      translatedText: "सुप्रभात",
      detectedSourceLanguage: undefined,
      provider: "google-cloud",
    });
    expect(parseTranslationResponse(
      { translatedText: "सुप्रभात", provider: "libretranslate" },
      "libretranslate",
    ).provider).toBe("libretranslate");
    expect(() => parseTranslationResponse({ translatedText: "" })).toThrow("no text");
    expect(() => parseTranslationResponse({ translatedText: "सुप्रभात", provider: "unknown" })).toThrow("identity");
  });

  it("allows local HTTP but requires HTTPS for remote providers", () => {
    expect(normalizeLibreTranslateUrl("http://127.0.0.1:5000/")).toBe("http://127.0.0.1:5000");
    expect(normalizeLibreTranslateUrl("https://translate.example.com/")).toBe("https://translate.example.com");
    expect(() => normalizeLibreTranslateUrl("http://translate.example.com")).toThrow("must use HTTPS");
    expect(() => normalizeLibreTranslateUrl("file:///tmp/provider")).toThrow("HTTP or HTTPS");
    expect(() => normalizeLibreTranslateUrl("https://translate.example.com/?api_key=synthetic-private")).toThrow("without query");
    expect(() => normalizeLibreTranslateUrl("https://translate.example.com/#fragment")).toThrow("without query");
  });

  it("rejects unchanged and wrong-script provider output", () => {
    const request = { text: "Good morning everyone", sourceLanguage: "en", targetLanguage: "hi" } as const;
    expect(() => validateTranslationOutput(request, {
      translatedText: "Good morning everyone",
      provider: "libretranslate",
    })).toThrow("unchanged");
    expect(() => validateTranslationOutput(request, {
      translatedText: "Buenos días",
      provider: "libretranslate",
    })).toThrow("target-language script");
    expect(validateTranslationOutput(request, {
      translatedText: "सभी को सुप्रभात",
      provider: "libretranslate",
    }).translatedText).toBe("सभी को सुप्रभात");
  });

  it("turns provider network failures into setup guidance", () => {
    expect(describeLibreTranslateConnectionError(
      new TypeError("Failed to fetch"),
      "http://127.0.0.1:5000",
    )).toContain("Start the local Docker provider");
  });

  it("binds cloud translation to the existing hashed browser installation only", async () => {
    const installationId = "12345678-1234-4234-8234-123456789abc";
    vi.stubGlobal("window", { localStorage: { getItem: () => installationId, setItem: vi.fn() } });
    const { hashInstallationId } = await import("@/domain/accounts/device-license");
    mocks.invoke.mockResolvedValue({ data: { translatedText: "सभी को सुप्रभात", provider: "google-cloud" }, error: null });
    const request = { text: "Good morning everyone", sourceLanguage: "en", targetLanguage: "hi" } as const;
    await expect(translateText(request, { provider: "google-cloud", libreTranslateUrl: "", libreTranslateApiKey: "" })).resolves.toMatchObject({ translatedText: "सभी को सुप्रभात" });
    expect(mocks.invoke).toHaveBeenCalledWith("translate-text", { body: { ...request, deviceHash: await hashInstallationId(installationId) }, signal: expect.any(AbortSignal) });
    expect(JSON.stringify(mocks.invoke.mock.calls)).not.toContain(installationId);
    expect(JSON.stringify(mocks.invoke.mock.calls)).not.toContain("deviceLabel");
  });

  it("does not contact the cloud if browser device identity cannot be read", async () => {
    vi.stubGlobal("window", { localStorage: { getItem() { throw new Error("Synthetic storage denial"); }, setItem: vi.fn() } });
    await expect(translateText({ text: "Good morning everyone", sourceLanguage: "en", targetLanguage: "hi" }, { provider: "google-cloud", libreTranslateUrl: "", libreTranslateApiKey: "" })).rejects.toThrow("storage denial");
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("binds free cloud translation to the hashed installation and the selected provider only", async () => {
    const installationId = "12345678-1234-4234-8234-123456789abc";
    vi.stubGlobal("window", { localStorage: { getItem: () => installationId, setItem: vi.fn() } });
    const { hashInstallationId } = await import("@/domain/accounts/device-license");
    mocks.invoke.mockResolvedValue({ data: { translatedText: "सभी को सुप्रभात", provider: "cloudflare-ai" }, error: null });
    const request = { text: "Good morning everyone", sourceLanguage: "en", targetLanguage: "hi" } as const;
    await expect(translateText(request, { provider: "cloudflare-ai", libreTranslateUrl: "", libreTranslateApiKey: "" })).resolves.toMatchObject({ translatedText: "सभी को सुप्रभात", provider: "cloudflare-ai" });
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(mocks.invoke).toHaveBeenCalledWith("translate-text", {
      body: { ...request, deviceHash: await hashInstallationId(installationId), provider: "cloudflare-ai" },
      signal: expect.any(AbortSignal),
    });
    expect(JSON.stringify(mocks.invoke.mock.calls)).not.toContain(installationId);
    expect(JSON.stringify(mocks.invoke.mock.calls)).not.toContain("deviceLabel");
  });

  it("rejects a different cloud provider identity without falling back to Google", async () => {
    vi.stubGlobal("window", { localStorage: { getItem: () => "12345678-1234-4234-8234-123456789abc", setItem: vi.fn() } });
    mocks.invoke.mockResolvedValue({ data: { translatedText: "सभी को सुप्रभात", provider: "google-cloud" }, error: null });
    await expect(translateText({ text: "Good morning everyone", sourceLanguage: "en", targetLanguage: "hi" }, { provider: "cloudflare-ai", libreTranslateUrl: "", libreTranslateApiKey: "" })).rejects.toThrow("identity could not be verified");
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });

  const request = { text: "Good morning everyone", sourceLanguage: "en", targetLanguage: "hi" } as const;
  const localSettings = { provider: "libretranslate", libreTranslateUrl: "http://127.0.0.1:5000", libreTranslateApiKey: "" } as const;
  const cloudSettings = { provider: "google-cloud", libreTranslateUrl: "", libreTranslateApiKey: "" } as const;

  it.each(["probe", "translation", "response-body"])("bounds a stalled %s even when abort is ignored", async (kind) => {
    vi.useFakeTimers();
    const never = new Promise<never>(() => undefined);
    const fetcher = vi.fn().mockImplementation(() => kind === "response-body"
      ? Promise.resolve({ ok: true, json: () => never }) : never);
    vi.stubGlobal("fetch", fetcher);
    const pending = kind === "probe" ? testTranslationProvider(localSettings) : translateText(request, localSettings);
    const failure = expect(pending).rejects.toThrow("within 45 seconds");
    await vi.advanceTimersByTimeAsync(45_000);
    await failure;
    expect(fetcher.mock.calls[0][1].signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["google-cloud", "cloudflare-ai"] as const)("bounds a %s SDK call which never settles and aborts its transport", async (provider) => {
    vi.useFakeTimers();
    vi.stubGlobal("window", { localStorage: { getItem: () => "12345678-1234-4234-8234-123456789abc", setItem: vi.fn() } });
    let started!: () => void;
    const dispatched = new Promise<void>((resolve) => { started = resolve; });
    mocks.invoke.mockImplementation(() => { started(); return new Promise(() => undefined); });
    const failure = expect(translateText(request, { ...cloudSettings, provider })).rejects.toThrow("within 45 seconds");
    await dispatched;
    await vi.advanceTimersByTimeAsync(45_000);
    await failure;
    expect(mocks.invoke.mock.calls[0][1].signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["google-cloud", "cloudflare-ai"] as const)("cancels a pending %s call without accepting a late SDK result", async (provider) => {
    vi.useFakeTimers();
    vi.stubGlobal("window", { localStorage: { getItem: () => "12345678-1234-4234-8234-123456789abc", setItem: vi.fn() } });
    let started!: () => void;
    let resolveCall!: (value: unknown) => void;
    const dispatched = new Promise<void>((resolve) => { started = resolve; });
    mocks.invoke.mockImplementation(() => { started(); return new Promise((resolve) => { resolveCall = resolve; }); });
    const controller = new AbortController();
    const failure = expect(translateText(request, { ...cloudSettings, provider }, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    await dispatched;
    controller.abort();
    await failure;
    resolveCall({ data: { translatedText: "सभी को सुप्रभात", provider }, error: null });
    await Promise.resolve();
    expect(mocks.invoke.mock.calls[0][1].signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["probe", "translation"])("cancels an in-flight %s without waiting for an uncooperative provider", async (kind) => {
    vi.useFakeTimers();
    const fetcher = vi.fn<typeof fetch>().mockImplementation(() => new Promise<Response>(() => undefined));
    vi.stubGlobal("fetch", fetcher);
    const controller = new AbortController();
    const pending = kind === "probe" ? testTranslationProvider(localSettings, controller.signal)
      : translateText(request, localSettings, controller.signal);
    const failure = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await Promise.resolve();
    controller.abort();
    await failure;
    expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not read browser identity or contact providers for already cancelled work", async () => {
    vi.stubGlobal("window", { localStorage: { getItem: () => { throw new Error("Must not read identity"); } } });
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    const controller = new AbortController(); controller.abort();
    await expect(translateText(request, cloudSettings, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    await expect(testTranslationProvider(localSettings, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects a late response after suspended-page time passes before the timer callback", async () => {
    vi.useFakeTimers();
    let resolveFetch!: (value: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => { resolveFetch = resolve; })));
    const pending = testTranslationProvider(localSettings);
    const failure = expect(pending).rejects.toThrow("within 45 seconds");
    await Promise.resolve();
    vi.setSystemTime(Date.now() + 45_001);
    resolveFetch(new Response(JSON.stringify([{ code: "en" }, { code: "hi" }])));
    await failure;
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([401, 403, 429, 503, 502])("does not display arbitrary cloud error data for status %i", async (status) => {
    vi.stubGlobal("window", { localStorage: { getItem: () => "12345678-1234-4234-8234-123456789abc", setItem: vi.fn() } });
    mocks.invoke.mockResolvedValue({ data: null, error: { message: "synthetic-private-provider-detail", context: new Response("synthetic-private-provider-body", { status }) } });
    const error = await translateText(request, cloudSettings).catch((value: unknown) => value);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toContain("synthetic-private");
    expect((error as Error).message).not.toContain("non-2xx");
    if (status === 503) expect((error as Error).message).toContain("temporarily unavailable");
  });

  it("does not expose a remote provider's echoed credentials", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "synthetic-private-key" }), { status: 403 })));
    await expect(testTranslationProvider(localSettings)).rejects.toThrow("rejected this connection");
  });

  it("reports a free cloud quota limit safely without a paid fallback", async () => {
    vi.stubGlobal("window", { localStorage: { getItem: () => "12345678-1234-4234-8234-123456789abc", setItem: vi.fn() } });
    mocks.invoke.mockResolvedValue({ data: null, error: { message: "synthetic-private-provider-detail", context: new Response("synthetic-private-provider-body", { status: 429 }) } });
    await expect(translateText(request, { ...cloudSettings, provider: "cloudflare-ai" })).rejects.toThrow("free cloud translation quota or request limit");
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });

  it("does not display thrown cloud SDK details or retry through another provider", async () => {
    vi.stubGlobal("window", { localStorage: { getItem: () => "12345678-1234-4234-8234-123456789abc", setItem: vi.fn() } });
    mocks.invoke.mockRejectedValue(new Error("synthetic-private-token-and-endpoint"));
    const error = await translateText(request, { ...cloudSettings, provider: "cloudflare-ai" }).catch((value: unknown) => value);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain("could not complete");
    expect((error as Error).message).not.toContain("synthetic-private");
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });

  it.each(["google-cloud", "cloudflare-ai"] as const)("distinguishes public %s configuration from provider readiness without consuming quota", async (provider) => {
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    await expect(testTranslationProvider({ ...cloudSettings, provider })).resolves.toContain("availability is checked when translating");
    expect(fetcher).not.toHaveBeenCalled();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
});
