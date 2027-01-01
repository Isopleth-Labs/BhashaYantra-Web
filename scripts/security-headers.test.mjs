import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
import { prepareV2Headers } from './v2-turnstile-csp.mjs';

test('V2 Turnstile adds only script and frame trust on the Workstation documents', () => {
  const policy = "default-src 'none'; script-src 'self'; frame-src 'self'; frame-ancestors 'self'; connect-src 'self'";
  const policies = { '/workspace': policy, '/workstation/': policy };
  const headers = ['/workstation/', '/workstation/index.html'].map(route => route + '\n  Content-Security-Policy: ' + policy).join('\n');
  const result = prepareV2Headers(policies, headers);
  const host = ' https://challenges.cloudflare.com';
  assert.equal(result.policies['/workspace'], policy);
  assert.equal(result.policies['/workstation/'], policy.replace("script-src 'self'", "script-src 'self'" + host)
    .replace("frame-src 'self'", "frame-src 'self'" + host));
  assert.equal(result.headers, headers.replaceAll(policy, result.policies['/workstation/']));
  assert.throws(() => prepareV2Headers(policies, ''));
  assert.throws(() => prepareV2Headers(result.policies, result.headers));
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
