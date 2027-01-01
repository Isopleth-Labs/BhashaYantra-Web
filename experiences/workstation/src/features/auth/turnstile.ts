const otpActions = {
  "sign-in": "otp_sign_in",
  create: "otp_signup",
  reset: "otp_recovery",
} as const;
export type ChallengeIntent = "password" | keyof typeof otpActions;

// The frame's WindowProxy survives navigation. Check origin AND source for
// each response, and bind it to the one request that opened this dialog.
export function readChallenge(event: MessageEvent, origin: string, source: Window | null, nonce: string) {
  if (!source || event.source !== source || event.origin !== origin) return undefined;
  const data = event.data;
  if (!data || typeof data !== "object" || Object.getPrototypeOf(data) !== Object.prototype
    || Object.keys(data).length !== 2 || !Object.hasOwn(data, "nonce") || data.nonce !== nonce
    || !Object.hasOwn(data, "proof")) return undefined;
  const proof: unknown = data.proof;
  if (proof === null) return null;
  return typeof proof === "string" && /^[!-~]{1,2048}$/.test(proof) ? proof : undefined;
}

export function requestChallenge(intent: ChallengeIntent, signal: AbortSignal): Promise<string | null> {
  const origins = __TURNSTILE_ORIGINS__;
  if (signal.aborted || !origins || location.origin !== origins.app || origins.app === origins.captcha
    || (intent !== "password" && !Object.hasOwn(otpActions, intent))) return Promise.resolve(null);
  const action = intent === "password" ? intent : otpActions[intent];
  return new Promise(resolve => {
    const nonce = crypto.randomUUID();
    const trigger = document.activeElement;
    const dialog = document.createElement("dialog");
    dialog.setAttribute("aria-label", "Security check");
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    status.textContent = "Loading security check…";
    const frame = document.createElement("iframe");
    frame.title = "Turnstile security check";
    frame.referrerPolicy = "no-referrer";
    // The dedicated host needs its own origin for exact postMessage checks.
    frame.sandbox.add("allow-scripts", "allow-same-origin");
    frame.width = "180";
    frame.height = "160";
    frame.src = origins.captcha + "/";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Cancel";
    dialog.className = "workspace-security-check";
    dialog.append(status, frame, cancel);

    let started = false;
    let finished = false;
    const stop = () => finish(null);
    let timer = window.setTimeout(stop, 12_000);
    function finish(token: string | null) {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      window.removeEventListener("message", receive);
      signal.removeEventListener("abort", stop);
      dialog.close();
      dialog.remove();
      // Native restoration skips the submit button while React disables it.
      if (!signal.aborted && trigger?.isConnected && document.activeElement === document.body) {
        const scope = trigger.closest("form, .workspace-otp-card");
        scope?.querySelector<HTMLInputElement>("input:enabled:not([readonly]):not([type=hidden])")?.focus();
      }
      resolve(token);
    }
    function receive(event: MessageEvent) {
      if (!started || finished || !origins) return;
      const proof = readChallenge(event, origins.captcha, frame.contentWindow, nonce);
      if (proof !== undefined) finish(proof);
    }
    frame.onload = () => {
      if (finished || started || !frame.contentWindow) return stop();
      started = true;
      window.clearTimeout(timer);
      timer = window.setTimeout(stop, 300_000);
      status.textContent = "Complete the security check";
      frame.contentWindow.postMessage({ action, nonce }, origins.captcha);
    };
    frame.onerror = stop;
    cancel.onclick = stop;
    dialog.oncancel = event => { event.preventDefault(); stop(); };
    dialog.onclose = stop;
    signal.addEventListener("abort", stop, { once: true });
    window.addEventListener("message", receive);
    document.body.append(dialog);
    try { dialog.showModal(); } catch { stop(); }
  });
}
