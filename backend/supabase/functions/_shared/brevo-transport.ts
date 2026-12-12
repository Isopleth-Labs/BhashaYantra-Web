type BrevoOperation = "account" | "otp";

export class BrevoTransportConfigurationError extends Error {
  constructor() {
    super("Email transport configuration is unavailable");
    this.name = "BrevoTransportConfigurationError";
  }
}

function configurationFailure(): never {
  throw new BrevoTransportConfigurationError();
}

function proxyConfiguration(value: string) {
  if (value.length > 2048 || /[\u0000-\u0020\u007f]/.test(value)) return configurationFailure();
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || (url.port !== "" && url.port !== "443")
      || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.usefixie\.com$/.test(url.hostname)
      || url.pathname !== "/" || url.search || url.hash || /[?#]/.test(value)) return configurationFailure();
    const username = decodeURIComponent(url.username);
    const password = decodeURIComponent(url.password);
    if (!username.trim() || !password.trim() || username.length > 512 || password.length > 512
      || /[\u0000-\u001f\u007f-\u009f]/.test(username + password)) return configurationFailure();
    url.username = "";
    url.password = "";
    return { url: url.origin, basicAuth: { username, password } };
  } catch {
    return configurationFailure();
  }
}

function createProxyClient(): DenoHttpClient | undefined {
  const mode = Deno.env.get("BREVO_EGRESS_MODE")?.trim() ?? "";
  const value = Deno.env.get("FIXIE_URL")?.trim() ?? "";
  if (mode === "" || mode === "direct") {
    if (value) return configurationFailure();
    return undefined;
  }
  if (mode !== "fixie" || !value || typeof Deno.createHttpClient !== "function") return configurationFailure();
  const proxy = proxyConfiguration(value);
  try {
    const client = Deno.createHttpClient({ proxy });
    if (!client || typeof client.close !== "function") return configurationFailure();
    return client;
  } catch {
    return configurationFailure();
  }
}

function discardBody(response: Response) {
  // Account data and provider diagnostic bodies can contain sensitive values.
  // Only the status is required; closing the private client releases its socket.
  try { void response.body?.cancel().catch(() => {}); } catch { /* No body is needed. */ }
}

export async function brevoStatus(operation: BrevoOperation, payload?: Record<string, unknown>): Promise<number> {
  if (operation !== "account" && operation !== "otp") return configurationFailure();
  if ((operation === "account" && payload !== undefined)
    || (operation === "otp" && (payload === undefined || payload === null
      || typeof payload !== "object" || Array.isArray(payload)))) return configurationFailure();
  const apiKey = Deno.env.get("BREVO_API_KEY")?.trim() ?? "";
  if (!apiKey) return configurationFailure();
  let body: string | undefined;
  try { body = operation === "otp" ? JSON.stringify(payload) : undefined; } catch { return configurationFailure(); }
  if (operation === "otp" && body === undefined) return configurationFailure();

  const client = createProxyClient();
  try {
    const options: RequestInit & { client?: DenoHttpClient } = {
      method: operation === "account" ? "GET" : "POST",
      redirect: "error",
      headers: {
        "api-key": apiKey,
        Accept: "application/json",
        ...(operation === "otp" ? { "Content-Type": "application/json" } : {}),
      },
      signal: AbortSignal.timeout(operation === "account" ? 10_000 : 20_000),
      ...(body === undefined ? {} : { body }),
      ...(client === undefined ? {} : { client }),
    };
    const endpoint = operation === "account" ? "https://api.brevo.com/v3/account" : "https://api.brevo.com/v3/smtp/email";
    const response = await fetch(endpoint, options);
    const status = response.status;
    discardBody(response);
    return status;
  } catch {
    // Proxy credentials, destination URLs and provider responses never escape.
    throw new Error("Email transport request failed");
  } finally {
    try { client?.close(); } catch { /* Cleanup cannot change the provider outcome. */ }
  }
}
