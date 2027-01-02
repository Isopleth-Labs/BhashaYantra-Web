const MAX_ERROR_BODY_BYTES = 2_048;
const CAPTCHA_DENIED = "Complete a fresh security check and try again.";
const SAFE_REQUEST_ERRORS = new Set([
  CAPTCHA_DENIED,
  "Enter a valid email address", "Invalid username", "Invalid display name", "Invalid request",
  "Wait 60 seconds before requesting another code", "Verification email could not be sent",
]);

function safeRequestError(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const message = (value as Record<string, unknown>).error;
  return typeof message === "string" && SAFE_REQUEST_ERRORS.has(message) ? message : null;
}

async function readRequestError(response: Response) {
  // Read only the already received function response, without starting another
  // request. Bound the body and return an exact allowlist match, never raw text.
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    reader = response.clone().body?.getReader();
    if (!reader) return null;
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > MAX_ERROR_BODY_BYTES) {
        void reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(chunk.value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return safeRequestError(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    return null;
  } finally {
    reader?.releaseLock();
  }
}

/** Product-safe OTP errors: no provider internals, endpoints or arbitrary text. */
export async function otpRequestFailureMessage(error: unknown, data?: unknown): Promise<string> {
  const context = error && typeof error === "object" ? (error as Record<string, unknown>).context : null;
  const rawStatus = context && typeof context === "object" ? (context as Record<string, unknown>).status : null;
  const status = typeof rawStatus === "number" && Number.isInteger(rawStatus) && rawStatus >= 100 && rawStatus <= 599 ? rawStatus : null;
  const response = context instanceof Response ? context : null;
  const serverError = safeRequestError(data) ?? (response && (status === 400 || status === 403 || status === 429 || status === 503) ? await readRequestError(response) : null);

  if (status === 429) {
    const retryHeader = response?.headers.get("Retry-After")?.trim() ?? "";
    const retry = /^\d{1,4}$/u.test(retryHeader) ? Number(retryHeader) : 0;
    const seconds = retry >= 1 && retry <= 3_600 ? retry : serverError === "Wait 60 seconds before requesting another code" ? 60 : null;
    return seconds === null
      ? "Too many code requests. Please try again later and check your inbox for a code already sent."
      : `Too many code requests. Wait ${seconds} second${seconds === 1 ? "" : "s"} before requesting another code.`;
  }
  if (status === 403 && serverError === CAPTCHA_DENIED) return CAPTCHA_DENIED;
  if (status === 401 || status === 403) return "The verification request was not authorized. Refresh the page and try again, or contact support.";
  if (status === 503) return serverError === "Verification email could not be sent"
    ? "The email service could not send your code. Please try again later or contact support."
    : "The verification service is temporarily unavailable. Please try again later.";
  if (status === 400 || status === null) {
    if (serverError === "Enter a valid email address") return "Enter a valid email address.";
    if (serverError === "Invalid username") return "Enter a username with 3–32 letters, numbers, dots, hyphens or underscores.";
    if (serverError === "Invalid display name") return "Enter a display name with no more than 80 characters.";
    if (serverError === "Invalid request") return "This verification request could not be accepted. Refresh the page and try again.";
  }
  if (status !== null && status >= 500) return "The verification service could not complete this request. Please try again later.";
  if (error instanceof TypeError || (error && typeof error === "object" && (error as Record<string, unknown>).name === "FunctionsFetchError")) {
    return "The verification service could not be reached from this browser. Check your connection and try again.";
  }
  return "A verification code could not be requested. Please try again or contact support.";
}
