const otpActions = {
  "sign-in": "otp_sign_in",
  create: "otp_signup",
  reset: "otp_recovery",
} as const;
export type ChallengeIntent = "password" | keyof typeof otpActions;

type Widget = {
  render(container: HTMLElement, options: Record<string, unknown>): string;
  remove(id: string): void;
};

let loading: Promise<Widget> | undefined;
function loadWidget() {
  if (loading) return loading;
  loading = new Promise<Widget>((resolve, reject) => {
    const script = document.createElement("script");
    function fail() {
      window.clearTimeout(timer);
      script.remove();
      loading = undefined;
      reject(new Error("Security check unavailable"));
    }
    const timer = window.setTimeout(fail, 12_000);
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.onerror = fail;
    script.onload = () => {
      const widget = (window as Window & { turnstile?: Widget }).turnstile;
      if (!widget?.render || !widget.remove) return fail();
      window.clearTimeout(timer);
      resolve(widget);
    };
    document.head.append(script);
  });
  return loading;
}

// Only open on an explicit submit. No persistent token or hidden challenge
// during verification, session restoration, or ordinary editor interaction.
export function requestChallenge(intent: ChallengeIntent, signal: AbortSignal): Promise<string | null> {
  const authKey = import.meta.env.VITE_TURNSTILE_AUTH_SITE_KEY;
  const otpKey = import.meta.env.VITE_TURNSTILE_OTP_SITE_KEY;
  if (!authKey || !otpKey || authKey === otpKey || signal.aborted) return Promise.resolve(null);
  return new Promise(resolve => {
    const trigger = document.activeElement;
    const dialog = document.createElement("dialog");
    dialog.setAttribute("aria-label", "Security check");
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    status.textContent = "Loading security check…";
    const container = document.createElement("div");
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Cancel";
    dialog.className = "workspace-security-check";
    dialog.append(status, container, cancel);

    let widget: Widget | undefined;
    let id: string | undefined;
    let finished = false;
    const stop = () => finish(null);
    const timer = window.setTimeout(stop, 300_000);
    function finish(token: string | null) {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      dialog.close();
      try {
        if (id !== undefined) widget?.remove(id);
      } finally {
        dialog.remove();
        // Native restoration skips the submit button while React disables it.
        // Keep an existing focus target and never refocus a superseded flow.
        if (!signal.aborted && trigger?.isConnected && document.activeElement === document.body) {
          const scope = trigger.closest("form, .workspace-otp-card");
          scope?.querySelector<HTMLInputElement>("input:enabled:not([readonly]):not([type=hidden])")?.focus();
        }
        resolve(token);
      }
    }
    cancel.onclick = stop;
    dialog.oncancel = event => { event.preventDefault(); stop(); };
    dialog.onclose = stop;
    signal.addEventListener("abort", stop, { once: true });
    document.body.append(dialog);
    try { dialog.showModal(); } catch { stop(); return; }
    void loadWidget().then(api => {
      if (finished) return;
      widget = api;
      status.textContent = "Complete the security check";
      id = api.render(container, {
        sitekey: intent === "password" ? authKey : otpKey,
        action: intent === "password" ? intent : otpActions[intent],
        size: "compact",
        tabindex: 0,
        retry: "never",
        "response-field": false,
        callback: (value: unknown) => finish(typeof value === "string" && /^[!-~]{1,2048}$/.test(value) ? value : null),
        "error-callback": () => { stop(); return true; },
        "expired-callback": stop,
        "timeout-callback": stop,
        "unsupported-callback": stop,
      });
      if (finished) api.remove(id);
    }).catch(stop);
  });
}
