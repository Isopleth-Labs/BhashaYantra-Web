import { readFileSync } from 'node:fs';

function captchaAssets({ target, origin, captchaOrigin, supabaseOrigin, authSiteKey, otpSiteKey }) {
  const valid = value => typeof value === 'string' && /^https:\/\/[a-z0-9.-]+$/.test(value)
    && new URL(value).origin === value;
  if (target !== 'v2' || !valid(origin) || !valid(captchaOrigin) || origin === captchaOrigin
    || captchaOrigin === supabaseOrigin || captchaOrigin === 'https://challenges.cloudflare.com'
    || authSiteKey === otpSiteKey || ![authSiteKey, otpSiteKey].every(key =>
      typeof key === 'string' && /^0x[0-9a-zA-Z_-]{18,26}$/.test(key))) {
    throw new Error('Invalid V2 challenge origin or public widget configuration');
  }
  return {
    'index.html': `<!doctype html>
<html lang="en" data-app="${origin}" data-captcha="${captchaOrigin}" data-auth-key="${authSiteKey}" data-otp-key="${otpSiteKey}">
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Security check</title><script src="/challenge.js" defer></script>
<body><div id="widget"></div></body></html>`,
    'challenge.js': readFileSync(new URL('./v2-captcha-frame.js', import.meta.url), 'utf8'),
    '_headers': `/*
  Content-Security-Policy: default-src 'none'; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; frame-ancestors ${origin}; base-uri 'none'; form-action 'none'
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
  Cache-Control: no-store
`,
  };
}

function withTurnstile(policy, captchaOrigin) {
  const segments = policy.split(';');
  const name = part => part.trim().split(/\s+/, 1)[0].toLowerCase();
  // Check the full effective source lists, including case-insensitive
  // duplicates and the directive that would override script-src for elements.
  if (segments.some(part => name(part) === 'script-src-elem')) {
    throw new Error('Unexpected V2 Workstation CSP');
  }
  for (const directive of ['script-src', 'frame-src']) {
    const matches = segments.filter(part => name(part) === directive);
    if (matches.length !== 1 || matches[0].trim() !== directive + " 'self'") {
      throw new Error('Unexpected V2 Workstation CSP: ' + directive);
    }
  }
  return segments.map(part => name(part) === 'frame-src' ? part + ' ' + captchaOrigin : part).join(';');
}

export function prepareV2Headers(policies, headers, manifest) {
  const captcha = captchaAssets(manifest);
  const original = policies['/workstation/'];
  if (!original) throw new Error('Missing Workstation policy');
  const updated = withTurnstile(original, manifest.captchaOrigin);
  for (const route of ['/workstation/', '/workstation/index.html']) {
    const match = route + '\n  Content-Security-Policy: ' + original;
    const lines = headers.split('\n');
    const index = lines.indexOf(route);
    if (index < 0 || index !== lines.lastIndexOf(route) || lines.slice(index, index + 2).join('\n') !== match) {
      throw new Error('Unexpected V2 static header policy');
    }
    lines[index + 1] = '  Content-Security-Policy: ' + updated;
    headers = lines.join('\n');
  }
  return { policies: { ...policies, '/workstation/': updated }, headers, captcha };
}
