import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';
import { validateRelease } from './v2-release.mjs';
import { assertBuildCloudConfig } from '../experiences/workstation/build-cloud-config.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const argument = process.argv.find(value => value.startsWith('--origin='));
const originValue = argument?.slice('--origin='.length) ?? process.env.BHASHAYANTRA_WEB_ORIGIN ?? 'http://localhost:5173';
const online = process.argv.includes('--online');

async function preflight() {
  const origin = new URL(originValue);
  const localOrigin = origin.protocol === 'http:'
    && ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)
    && origin.port === '5173';
  if ((!localOrigin && origin.protocol !== 'https:') || origin.username || origin.password
    || origin.pathname !== '/' || origin.search || origin.hash) {
    throw new Error('Invalid origin');
  }
  const fileValues = loadEnv('production', path.join(root, 'experiences/workstation'), ['VITE_SUPABASE_', 'VITE_TURNSTILE_']);
  const processValues = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^VITE_(SUPABASE|TURNSTILE)_/.test(key)));
  const values = { ...fileValues, ...processValues };
  const config = assertBuildCloudConfig(values, process.env);
  if (config && origin.origin !== process.env.BHASHAYANTRA_WEB_ORIGIN) throw new Error('Unexpected release origin');
  if (!config) {
    console.log(JSON.stringify({ configured: false, checks: [], status: 'missing-public-backend-configuration' }, null, 2));
    process.exitCode = 1;
    return;
  }
  const phase = process.argv.find(value => value.startsWith('--release='));
  if (phase || process.argv.includes('--release')) {
    if (!phase || online || process.argv.filter(value => value.startsWith('--release')).length !== 1) throw new Error('Invalid mode');
    const mode = phase.slice('--release='.length);
    const result = validateRelease(process.env.BHASHAYANTRA_V2_PACKAGE_ROOT,
      JSON.parse(process.env.BHASHAYANTRA_V2_AUTH_MANIFEST), {
        candidate: process.env.BHASHAYANTRA_V2_CANDIDATE_SHA256,
        rollback: process.env.BHASHAYANTRA_V2_ROLLBACK_SHA256,
      }, mode === 'prepared' ? undefined : mode);
    console.log(JSON.stringify(result));
    return;
  }
  const checks = [];
  if (online) {
    const endpoints = [
      { name: 'auth-settings', path: '/auth/v1/settings', method: 'GET' },
      ...['register-device', 'account-me', 'login-with-username', 'request-email-otp',
        'verify-email-otp', 'translate-text', 'create-payment-link', 'payment-status']
        .map(name => ({ name, path: `/functions/v1/${name}`, method: 'OPTIONS' })),
    ];
    const requiredHeaders = ['authorization', 'apikey', 'content-type', 'x-client-info'];
    checks.push(...await Promise.all(endpoints.map(async endpoint => {
      try {
        const response = await fetch(config.url + endpoint.path, {
          method: endpoint.method,
          headers: {
            apikey: config.publishableKey,
            Origin: origin.origin,
            ...(endpoint.method === 'OPTIONS' ? {
              'Access-Control-Request-Method': 'POST',
              'Access-Control-Request-Headers': requiredHeaders.join(', '),
            } : {}),
          },
          redirect: 'error',
          signal: AbortSignal.timeout(15_000),
        });
        const allowedOrigin = response.headers.get('access-control-allow-origin') === origin.origin;
        const headers = (response.headers.get('access-control-allow-headers') ?? '').toLowerCase().split(',').map(value => value.trim());
        const methods = (response.headers.get('access-control-allow-methods') ?? '').toUpperCase().split(',').map(value => value.trim());
        const preflightAllowed = endpoint.method !== 'OPTIONS'
          || (requiredHeaders.every(header => headers.includes(header)) && methods.includes('POST'));
        return { name: endpoint.name, status: response.status, allowedOrigin,
          passed: response.ok && allowedOrigin && preflightAllowed };
      } catch {
        // URLs, keys, bodies and raw network errors never go into the report.
        return { name: endpoint.name, status: 'network-unavailable', passed: false };
      }
    })));
  }
  const passed = checks.every(check => check.passed);
  console.log(JSON.stringify({ configured: true, clientKeyKind: 'publishable', online,
    checks, activation: 'HOLD', status: passed ? 'configuration-checks-passed' : 'connection-checks-failed',
    limitation: 'Connection and CORS checks only. No account login, OTP, device registration, entitlement, database, translation or payment operation is performed.' }, null, 2));
  if (!passed) process.exitCode = 1;
}

await preflight().catch(() => {
  console.log(JSON.stringify({ status: 'invalid-public-configuration', checks: [],
    limitation: 'Values and raw errors are intentionally omitted.' }));
  process.exitCode = 1;
});
