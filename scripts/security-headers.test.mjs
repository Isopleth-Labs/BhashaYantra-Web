import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir, mkdtemp, writeFile, rm, cp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateRelease, packageDigest, bindV2Verifier, bindV2Handler } from './v2-release.mjs';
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

test('paired V2 artifacts, independent settings, drift and restoration', async t => {
  const root = await mkdtemp(join(tmpdir(), 'v2-release-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const policy = "default-src 'none'; script-src 'self'; frame-src 'self'";
  const policies = { '/workstation/': policy };
  const headers = ['/workstation/', '/workstation/index.html'].map(route => route + '\n  Content-Security-Policy: ' + policy).join('\n');
  const prepared = prepareV2Headers(policies, headers, manifest);
  const { target, origin, supabaseOrigin, authSiteKey, otpSiteKey } = manifest;
  const next = join(root, 'candidate');
  const previous = join(root, 'rollback');
  const put = (dir, file, data) => writeFile(join(dir, file), typeof data === 'string' ? data : JSON.stringify(data));
  let settings;
  const chunkFile = 'app/assets/chunk.js';
  const appSource = (app, captcha) => "import './chunk.js';const origins = "
    + JSON.stringify({ app, captcha }) + ';' + JSON.stringify([supabaseOrigin, manifest.publishableKey]);
  const chunkSource = 'export const fixture = true;';
  for (const dir of [previous, next]) {
    const active = dir === next;
    const host = new URL(active ? manifest.captchaOrigin : origin).hostname;
    for (const sub of ['app/assets', 'app/.vite', 'functions/request-email-otp', 'functions/_shared']) await mkdir(join(dir, sub), { recursive: true });
    await put(dir, 'app/index.html', '<script src="/workstation/assets/app.js"></script>');
    await put(dir, 'app/assets/app.js', appSource(origin, manifest.captchaOrigin));
    await put(dir, chunkFile, chunkSource);
    await put(dir, 'app/assets/style.css', 'body {}');
    await put(dir, 'app/.vite/manifest.json', {
      'index.html': { file: 'assets/app.js', isEntry: true, imports: ['_chunk.js'], css: ['assets/style.css'] },
      '_chunk.js': { file: 'assets/chunk.js' },
    });
    const adapter = 'import { betaSecurityCommand } from "./beta-security-store.ts";';
    await put(dir, 'functions/_shared/rate-limit.ts', active ? bindV2Verifier(adapter) : adapter);
    const handler = 'import "../_shared/security.ts";\n    const body = input as Partial<OtpChallengeMetadata>;\n    if (!isBetaOtpRecipient(email)) return;\n    const challenge = await createOtpChallenge({});';
    await put(dir, 'functions/request-email-otp/index.ts', active ? bindV2Handler(handler) : handler);
    const helpers = ['security', 'otp-cache', 'beta-security-store', 'valkey-tls', 'resend-beta-transport', 'brevo-transport'];
    for (const file of ['worker.mjs', ...helpers.map(n => 'functions/_shared/' + n + '.ts')]) {
      await put(dir, file, 'synthetic-' + file);
    }
    await put(dir, 'policies.json', active ? prepared.policies : policies);
    await put(dir, 'functions/_shared/security.ts', 'export * from "./required-guard.ts";');
    await put(dir, 'functions/_shared/required-guard.ts', 'export const guard = true;');
    await put(dir, '_headers', active ? prepared.headers : headers);
    const widget = siteKey => ({ siteKey, domains: [host], mode: 'managed' });
    settings = { target, origin, supabaseOrigin, authWidget: widget(authSiteKey), otpWidget: widget(otpSiteKey),
      nativeCaptcha: active ? 'turnstile' : null, otpExpectedHostname: active ? host : null,
      nativeWidgetKey: active ? authSiteKey : null, otpWidgetKey: active ? otpSiteKey : null };
    await put(dir, 'settings.json', settings);
  }
  await mkdir(join(next, 'captcha'));
  for (const [name, data] of Object.entries(prepared.captcha)) await put(next, 'captcha/' + name, data);
  await cp('backend/supabase/functions/_shared/turnstile.ts', join(next, 'functions/_shared/turnstile.ts'));
  const pins = { candidate: packageDigest(next), rollback: packageDigest(previous) };
  assert.equal(validateRelease(root, manifest, pins).activation, 'HOLD');
  for (const value of [supabaseOrigin, manifest.publishableKey]) {
    await put(previous, 'app/assets/app.js', appSource(origin, manifest.captchaOrigin).replace(value, value + '-wrong'));
    const mixed = { ...pins, rollback: packageDigest(previous) };
    await cp(previous, join(root, 'observed'), { recursive: true });
    assert.throws(() => validateRelease(root, manifest, mixed), /Incomplete or mismatched V2 release evidence/);
    assert.throws(() => validateRelease(root, manifest, mixed, 'rollback'), /Incomplete or mismatched V2 release evidence/);
    await rm(join(root, 'observed'), { recursive: true });
  }
  await put(previous, 'app/assets/app.js', appSource(origin, manifest.captchaOrigin));
  await put(next, 'app/assets/app.js', appSource(manifest.captchaOrigin, origin));
  const swapped = { ...pins, candidate: packageDigest(next) };
  await cp(next, join(root, 'observed'), { recursive: true });
  assert.throws(() => validateRelease(root, manifest, swapped), /Incomplete or mismatched V2 release evidence/);
  assert.throws(() => validateRelease(root, manifest, swapped, 'candidate'), /Incomplete or mismatched V2 release evidence/);
  await rm(join(root, 'observed'), { recursive: true });
  await put(next, 'app/assets/app.js', appSource(origin, manifest.captchaOrigin));
  const guard = 'functions/_shared/required-guard.ts';
  for (const dir of [previous, next]) await rm(join(dir, guard));
  const repin = () => ({ candidate: packageDigest(next), rollback: packageDigest(previous) });
  assert.throws(() => validateRelease(root, manifest, repin()));
  for (const dir of [previous, next]) await put(dir, guard, 'export const guard = true;');
  await put(next, guard, 'export const guard = false;');
  assert.throws(() => validateRelease(root, manifest, repin()));
  await put(next, guard, 'export const guard = true;');
  for (const [role, dir] of [['candidate', next], ['rollback', previous]]) {
    await rm(join(dir, chunkFile));
    const incompletePins = { ...pins, [role]: packageDigest(dir) };
    assert.throws(() => validateRelease(root, manifest, incompletePins), /Incomplete or mismatched V2 release evidence/);
    await cp(dir, join(root, 'observed'), { recursive: true });
    assert.throws(() => validateRelease(root, manifest, incompletePins, role), /Incomplete or mismatched V2 release evidence/);
    await rm(join(root, 'observed'), { recursive: true });
    await put(dir, chunkFile, chunkSource);
  }
  await rm(join(next, 'app/assets/style.css'));
  assert.throws(() => validateRelease(root, manifest, { ...pins, candidate: packageDigest(next) }), /Incomplete or mismatched V2 release evidence/);
  await put(next, 'app/assets/style.css', 'body {}');
  assert.throws(() => validateRelease(root, manifest, pins, 'rollback'));
  await cp(previous, join(root, 'observed'), { recursive: true });
  assert.equal(validateRelease(root, manifest, pins, 'rollback').compared, 'rollback');
  assert.throws(() => validateRelease(root, manifest, pins, 'candidate'));
  await put(root, 'observed/settings.json', settings);
  assert.throws(() => validateRelease(root, manifest, pins, 'rollback'));
  for (const drift of [{ target: 'v1' }, { origin: manifest.captchaOrigin }, { nativeCaptcha: null },
    { otpExpectedHostname: 'login.example.test' }, { otpWidgetKey: authSiteKey }, { authWidget: settings.otpWidget }]) {
    await put(next, 'settings.json', { ...settings, ...drift });
    assert.throws(() => validateRelease(root, manifest, { ...pins, candidate: packageDigest(next) }));
  }
  await put(next, 'settings.json', settings);
  const bundle = 'app/assets/app.js';
  const contents = await readFile(join(next, bundle), 'utf8');
  await put(next, bundle, contents + "; import('./unlisted.js');");
  assert.throws(() => validateRelease(root, manifest, { ...pins, candidate: packageDigest(next) }), /Incomplete or mismatched V2 release evidence/);
  for (const literal of ['"//CHALLENGES.CLOUDFLARE.COM/turnstile/v0/api.js"',
    '"https://challenges\\u002ecloudflare.com/turnstile/v0/api.js"']) {
    await put(next, bundle, contents + ';' + literal);
    assert.throws(() => validateRelease(root, manifest, { ...pins, candidate: packageDigest(next) }));
  }
  await put(next, bundle, contents.replace(manifest.captchaOrigin, manifest.captchaOrigin + '.invalid'));
  assert.throws(() => validateRelease(root, manifest, { ...pins, candidate: packageDigest(next) }));
  await put(next, bundle, contents);
  await put(next, '_headers', headers);
  assert.throws(() => validateRelease(root, manifest, { ...pins, candidate: packageDigest(next) }));
  await put(next, '_headers', prepared.headers);
  await put(next, 'functions/_shared/valkey-tls.ts', 'adapter drift');
  assert.throws(() => validateRelease(root, manifest, { ...pins, candidate: packageDigest(next) }));
  await cp(join(previous, 'functions/_shared/valkey-tls.ts'), join(next, 'functions/_shared/valkey-tls.ts'));
  await put(previous, 'worker.mjs', 'drift');
  assert.throws(() => validateRelease(root, manifest, pins));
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
