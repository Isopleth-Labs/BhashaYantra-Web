import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
import { prepareV2Headers } from './v2-turnstile-csp.mjs';

const manifest = {
  target: 'v2', origin: 'https://login.example.test', captchaOrigin: 'https://captcha.example.test',
  supabaseOrigin: 'https://backend.example.test', publishableKey: 'must-not-be-copied',
  authSiteKey: '0x' + 'A'.repeat(22), otpSiteKey: '0x' + 'B'.repeat(22),
};

test('V2 Workstation grants only frame access to an isolated static CAPTCHA origin', () => {
  const policy = "default-src 'none'; script-src 'self'; frame-src 'self'; frame-ancestors 'self'; connect-src 'self'";
  const policies = { '/workspace': policy, '/workstation/': policy };
  const headers = ['/workstation/', '/workstation/index.html'].map(route => route + '\n  Content-Security-Policy: ' + policy).join('\n');
  const result = prepareV2Headers(policies, headers, manifest);
  assert.equal(result.policies['/workspace'], policy);
  assert.equal(result.policies['/workstation/'], policy.replace("frame-src 'self'", "frame-src 'self' " + manifest.captchaOrigin));
  assert.equal(result.headers, headers.replaceAll(policy, result.policies['/workstation/']));
  assert.throws(() => prepareV2Headers(policies, '', manifest));
  assert.throws(() => prepareV2Headers(result.policies, result.headers, manifest));
  for (const extra of [
    "ScRiPt-SrC 'unsafe-inline'", "FRAME-SRC *", 'script-src-elem https://challenges.cloudflare.com',
    "SCRIPT-SRC-ELEM 'self'", 'script-src-elem',
  ]) {
    const changed = policy + '; ' + extra;
    assert.throws(() => prepareV2Headers({ '/workstation/': changed }, headers.replaceAll(policy, changed), manifest),
      /Unexpected V2 Workstation CSP/);
  }
  for (const directive of ['script-src', 'frame-src']) {
    const changed = policy.replace(directive + " 'self'", directive + " 'self' https://challenges.cloudflare.com");
    assert.throws(() => prepareV2Headers({ '/workstation/': changed }, headers.replaceAll(policy, changed), manifest),
      /Unexpected V2 Workstation CSP/);
  }
  for (const captchaOrigin of [manifest.origin, manifest.supabaseOrigin, '*', 'http://captcha.test', 'https://captcha.test/path']) {
    assert.throws(() => prepareV2Headers(policies, headers, { ...manifest, captchaOrigin }));
  }
  assert.deepEqual(Object.keys(result.captcha).sort(), ['_headers', 'challenge.js', 'index.html']);
  assert.doesNotMatch(JSON.stringify(result.captcha), /must-not-be-copied|backend\.example/);
  assert.match(result.captcha._headers, /frame-ancestors https:\/\/login\.example\.test;/);
  assert.match(result.captcha._headers, /default-src 'none'; script-src 'self' https:\/\/challenges\.cloudflare\.com;/);
  assert.doesNotMatch(result.headers, /challenges\.cloudflare\.com/);
});

test('challenge accepts one parent request and returns only the matching proof to that origin', async () => {
  const source = await readFile(new URL('./v2-captcha-frame.js', import.meta.url), 'utf8');
  const nonce = crypto.randomUUID();
  for (const action of ['password', 'otp_signup', 'otp_sign_in', 'otp_recovery']) {
    const events = new Map(), replies = [], scripts = [];
    const parent = { postMessage: (data, target) => replies.push([{ ...data }, target]) };
    let rendered;
    const context = vm.createContext({
      window: {
        parent, addEventListener: (key, fn) => events.set(key, fn), removeEventListener: key => events.delete(key),
        setTimeout: () => 1, clearTimeout() {}, turnstile: { render: (_, options) => { rendered = options; } },
      },
      location: { origin: manifest.captchaOrigin },
      document: {
        documentElement: { dataset: { app: manifest.origin, captcha: manifest.captchaOrigin,
          authKey: manifest.authSiteKey, otpKey: manifest.otpSiteKey } },
        head: { append: script => scripts.push(script) }, createElement: () => ({}), getElementById: () => ({}),
      },
    });
    vm.runInContext(source, context, { timeout: 1000 });
    const message = (body, origin = manifest.origin, source = parent) => {
      context.payload = JSON.stringify(body);
      events.get('message')?.({ origin, source, data: vm.runInContext('JSON.parse(payload)', context) });
    };
    message({ nonce, action }, 'https://other.example.test');
    message({ nonce, action }, manifest.origin, {});
    message({ nonce, action, extra: true });
    message({ nonce, action: 'unknown' });
    message({ nonce: 'bad', action });
    assert.equal(scripts.length, 0);
    message({ nonce, action });
    message({ nonce, action });
    assert.equal(scripts.length, 1);
    scripts[0].onload();
    assert.equal(rendered.sitekey, action === 'password' ? manifest.authSiteKey : manifest.otpSiteKey);
    assert.equal(rendered.action, action);
    rendered.callback('example-proof');
    rendered.callback('late');
    events.get('keydown')({ key: 'Escape' });
    assert.deepEqual(replies, [[{ nonce, proof: 'example-proof' }, manifest.origin]]);
  }
});

const source = await readFile(new URL('../next.config.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
} }).outputText;
const moduleExports = {};
vm.runInNewContext(compiled, { exports: moduleExports }, { timeout: 1000 });
const config = moduleExports.default;

test('production client source maps and framework fingerprint header stay off', () => {
  assert.equal(config.poweredByHeader, false);
  assert.equal(config.productionBrowserSourceMaps, false);
});

test('every route receives the reviewed browser security baseline', async () => {
  const rules = await config.headers();
  assert.equal(rules.length, 4);
  assert.deepEqual(Array.from(rules, rule => rule.source), ['/', '/:path*', '/workstation/:path*', '/workspace']);
  for (const rule of rules) {
    const headers = Object.fromEntries(rule.headers.map(item => [item.key.toLowerCase(), item.value]));
    assert.equal(headers['x-content-type-options'], 'nosniff');
    assert.equal(headers['referrer-policy'], 'strict-origin-when-cross-origin');
    assert.equal(headers['x-frame-options'], 'SAMEORIGIN');
    assert.equal(headers['permissions-policy'], ['/workstation/:path*', '/workspace'].includes(rule.source)
      ? 'camera=(), microphone=(self), geolocation=()'
      : 'camera=(), microphone=(), geolocation=()');
    // A static CSP/HSTS guess can break the current framework/dev host or lock
    // an unreviewed domain. Treat those as separately validated release policy.
    assert.equal(headers['content-security-policy'], undefined);
    assert.equal(headers['strict-transport-security'], undefined);
  }
});

test('the static Workstation entry has security headers independent of the rendered routes', async () => {
  const source = await readFile(new URL('../public/_headers', import.meta.url), 'utf8');
  assert.match(source, /^\/workstation\/\*$/mu);
  assert.match(source, /^\s+X-Content-Type-Options: nosniff$/mu);
  assert.match(source, /^\s+X-Frame-Options: SAMEORIGIN$/mu);
  assert.match(source, /^\s+Permissions-Policy: camera=\(\), microphone=\(self\), geolocation=\(\)$/mu);
  assert.match(source, /^\/_next\/static\/\*\r?\n +Cache-Control: public, max-age=31536000, immutable$/mu);
});
