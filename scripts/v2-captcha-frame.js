// Served only on the dedicated static origin. No app dependencies or storage.
const { app, captcha, authKey, otpKey } = document.documentElement.dataset;
const actions = new Set(['password', 'otp_sign_in', 'otp_signup', 'otp_recovery']);

function start(event) {
  if (window.parent === window || location.origin !== captcha || app === captcha
    || event.source !== window.parent || event.origin !== app) return;
  const data = event.data;
  if (!data || typeof data !== 'object' || Object.getPrototypeOf(data) !== Object.prototype
    || Object.keys(data).length !== 2 || !Object.hasOwn(data, 'action') || !actions.has(data.action)
    || !Object.hasOwn(data, 'nonce') || typeof data.nonce !== 'string'
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(data.nonce)) return;
  window.removeEventListener('message', start);
  const { action, nonce } = data;
  let done = false;
  const cancel = () => finish(null);
  const timer = window.setTimeout(cancel, 12000);
  function finish(value) {
    if (done) return;
    done = true;
    window.clearTimeout(timer);
    const proof = typeof value === 'string' && /^[!-~]{1,2048}$/.test(value) ? value : null;
    window.parent.postMessage({ nonce, proof }, app);
  }
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape') cancel();
  });
  const script = document.createElement('script');
  script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  script.onerror = cancel;
  script.onload = () => {
    if (done) return;
    window.clearTimeout(timer);
    try {
      window.turnstile.render(document.getElementById('widget'), {
        sitekey: action === 'password' ? authKey : otpKey,
        action, size: 'compact', tabindex: 0, retry: 'never', 'response-field': false,
        callback: finish,
        'error-callback': () => { cancel(); return true; },
        'expired-callback': cancel,
        'timeout-callback': cancel,
        'unsupported-callback': cancel,
      });
    } catch { cancel(); }
  };
  document.head.append(script);
}

window.addEventListener('message', start);
