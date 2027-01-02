import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash, createHmac, webcrypto } from 'node:crypto';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import { backendSourcePaths } from './backend-source-policy.mjs';

// Offline source contracts. The two-session PostgreSQL test is in paid-renewals.spec.txt.
const renewal = readFileSync('backend/supabase/migrations/20261224211500_protect_paid_renewals.sql', 'utf8')
  .replaceAll('\r\n', '\n');
const originalActivation = renewal.split('$function$')[1];
const protection = readFileSync('backend/supabase/migrations/20261228183000_protect_permanent_entitlements.sql', 'utf8')
  .replaceAll('\r\n', '\n');
const activation = protection.split('$function$')[1];

test('paid activation matches the verified production body and remains service-only', () => {
  assert.equal(createHash('sha256').update(originalActivation).digest('hex'),
    '8c78ccbee14886e0a32e83a091c7dd30e08def19387faf1d5a4864564a378e0d');
  assert.match(renewal, /SECURITY DEFINER\s+SET search_path TO ''/);
  assert.match(renewal, /revoke execute .* from public, anon, authenticated;\s+grant execute .* to service_role;\s*$/);
});

test('new checkouts and late payments protect both permanent tiers and record unresolved benefits', () => {
  assert.match(protection, /before insert on public\.payment_orders/);
  assert.match(protection, /select account_status = 'active' and plan_tier in \('pro','institution'\) and trial_ends_at is null/);
  assert.match(protection, /SECURITY DEFINER\s+SET search_path TO ''/);
  assert.match(protection, /revoke execute .* from public, anon, authenticated;\s+grant execute .* to service_role;\s*$/);
  assert.match(activation, /benefit_status = case when permanent_access then 'review_required' else 'applied' end/);
  assert.match(activation, /account_status is not distinct from 'active'\s+and plan_tier in \('pro','institution'\)\s+and trial_ends_at is null/);
  assert.match(activation, /if not permanent_access then\s+next_expiry := greatest\(now\(\), coalesce\(current_expiry, now\(\)\)\)/);
  assert.match(activation, /update public\.payment_orders[\s\S]*if permanent_access then\s+return query select false, null::timestamptz;\s+return;\s+end if;\s+update public\.profiles/);
  assert.doesNotMatch(activation, /device_limit|registered_devices/);
});

test('duplicate activation checks the locked order and returns its recorded expiry before granting', () => {
  assert.match(activation, /where id = p_order_id\s+for update;[\s\S]*provider_link_id is distinct from p_provider_link_id[\s\S]*if target_order.status = 'paid' then\s+return query select false, target_order.entitlement_expires_at;\s+return;[\s\S]*from public\.profiles/);
});

test('concurrent renewals lock the account before calculating additive duration', () => {
  assert.match(activation, /select trial_ends_at,[\s\S]*from public\.profiles\s+where user_id = target_order.user_id\s+for update;[\s\S]*next_expiry := [^;]*\+ make_interval\(days => target_order.duration_days\);[\s\S]*trial_ends_at = next_expiry\s+where user_id = target_order.user_id;/);
});

test('payment recovery requires the exact reviewed forward activation body', () => {
  const guard = readFileSync('backend/supabase/migrations/20261228185500_payment_link_recovery.sql', 'utf8');
  const expected = createHash('sha256').update(activation).digest('hex');
  assert.ok(guard.includes("'" + expected + "'"));
  assert.match(guard, /has_function_privilege\('service_role',p.oid,'EXECUTE'\)/);
});

// Execute the reviewed handlers, never a deployed service. The Redis stand-in
// below models observable protocol responses; it does not execute/certify Lua,
// gateway JWT verification, SQL/RLS or a provider's real acceptance/delivery.
const sdkImport = 'https://esm.sh/@supabase/supabase-js@2.112.0';
const sources = new Map(backendSourcePaths.filter(file => file.endsWith('.ts')).map(file => [
  file, ts.transpileModule(readFileSync(new URL(`../backend/${file}`, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText,
]));
const cacheUrl = 'https://cache.example.invalid';
const serviceUrl = 'https://backend.example.invalid';
const email = 'learner@example.test';
const userId = '11111111-1111-4111-8111-111111111111';
const orderId = '22222222-2222-4222-8222-222222222222';
const syntheticEnvironment = Object.freeze({
  BHASHAYANTRA_WEB_ORIGIN: 'https://login.example.test',
  TURNSTILE_SECRET_KEY: 'synthetic-siteverify-only',
  TURNSTILE_EXPECTED_HOSTNAME: 'captcha.example.test',
  UPSTASH_REDIS_REST_URL: cacheUrl,
  UPSTASH_REDIS_REST_TOKEN: 'synthetic-cache-token',
  OTP_HMAC_SECRET: 'synthetic-test-hmac',
  BREVO_API_KEY: 'synthetic-provider-token',
  BREVO_SENDER_EMAIL: 'sender@example.test',
  BREVO_SENDER_NAME: 'Synthetic test sender',
  SUPABASE_URL: serviceUrl,
  SUPABASE_ANON_KEY: 'synthetic-public-client',
  SUPABASE_SERVICE_ROLE_KEY: 'synthetic-admin-client',
  RAZORPAY_WEBHOOK_SECRET: 'synthetic-webhook-hmac',
  RAZORPAY_KEY_ID: 'synthetic-payment-id',
  RAZORPAY_KEY_SECRET: 'synthetic-payment-token',
});
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const plain = value => JSON.parse(JSON.stringify(value));
const token = (claims = {}) => `synthetic.${Buffer.from(JSON.stringify({ sub: userId, exp: Math.floor(Date.now() / 1000) + 60, ...claims })).toString('base64url')}.unsigned`;

const siteverify = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const validChallenge = (action = 'otp_sign_in') => ({
  success: true, hostname: 'captcha.example.test', challenge_ts: new Date().toISOString(), action,
});

function runtime({ network, environment = {}, sdk, abortSignal = AbortSignal, bodyClock = performance, createHttpClient,
  verify = call => json(validChallenge(JSON.parse(call.body).response === 'fixture-create' ? 'otp_signup' : 'otp_sign_in')) } = {}) {
  const calls = [];
  const sdkCalls = [];
  const httpClientCalls = [];
  const handlers = new Map();
  const modules = new Map();
  const variables = { ...syntheticEnvironment, ...environment };
  let loading = '';
  const context = vm.createContext({
    Request, Response, Headers, URL, TextEncoder, TextDecoder, atob, btoa, AbortSignal: abortSignal, performance: bodyClock,
    crypto: webcrypto,
    Deno: {
      env: { get: name => variables[name] },
      serve: handler => { handlers.set(loading, handler); },
      ...(createHttpClient === undefined ? {} : { createHttpClient: options => {
        httpClientCalls.push(plain(options));
        return createHttpClient(options);
      } }),
    },
    fetch: async (input, init = {}) => {
      const url = typeof input === 'string' ? input : String(input);
      const call = { url, ...init };
      calls.push(call);
      if (url === siteverify) return verify(call);
      assert.ok(network, 'unexpected network operation: the test must provide a mock');
      return network(call);
    },
  });
  function load(file) {
    assert.ok(sources.has(file), `unreviewed module: ${file}`);
    if (modules.has(file)) return modules.get(file).exports;
    const loadedModule = { exports: {} };
    modules.set(file, loadedModule);
    const require = specifier => {
      if (specifier === sdkImport) return {
        createClient: (...args) => {
          sdkCalls.push(args);
          assert.ok(sdk, 'unexpected account SDK operation');
          return sdk(...args);
        },
      };
      assert.ok(specifier.startsWith('.'), `unmocked dependency: ${specifier}`);
      return load(path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier)));
    };
    const previous = loading;
    loading = file;
    new vm.Script(`(function(require, module, exports) {\n${sources.get(file)}\n})`, { filename: file })
      .runInContext(context, { timeout: 1000 })(require, loadedModule, loadedModule.exports);
    loading = previous;
    return loadedModule.exports;
  }
  return {
    calls, sdkCalls, httpClientCalls, load, variables,
    async invokeRequest(name, request) {
      const file = `supabase/functions/${name}/index.ts`;
      load(file);
      return handlers.get(file)(request);
    },
    async invoke(name, body, { method = 'POST', origin = syntheticEnvironment.BHASHAYANTRA_WEB_ORIGIN, authorization, headers = {} } = {}) {
      const file = `supabase/functions/${name}/index.ts`;
      load(file);
      const request = new Request(`https://edge.example.invalid/${name}`, {
        method,
        headers: {
          ...(origin ? { Origin: origin } : {}),
          ...(authorization ? { Authorization: authorization } : {}),
          'Content-Type': 'application/json', ...headers,
        },
        ...(method !== 'OPTIONS' && method !== 'GET' ? { body: typeof body === 'string' ? body : JSON.stringify(body ?? {}) } : {}),
      });
      return handlers.get(file)(request);
    },
  };
}

test('legacy keep-alive rejects unusable server verifier configuration before network access', async t => {
  const cronInput = webcrypto.randomUUID();
  for (const [label, value] of [['missing', undefined], ['empty', ''], ['nonhexadecimal', 'g'.repeat(64)], ['wrong length', '0'.repeat(63)]]) {
    await t.test(label, async () => {
      const app = runtime({ environment: { KEEP_ALIVE_SECRET_HASH: value } });
      const response = await app.invoke('keep-alive', {}, { headers: { 'x-keepalive-secret': cronInput } });
      assert.equal(response.status, 401);
      assert.deepEqual(await response.json(), { error: 'Unauthorized' });
      assert.deepEqual(app.calls, []);
    });
  }
});

test('legacy keep-alive authorizes only the configured original header input', async t => {
  const cronInput = webcrypto.randomUUID();
  const verifier = createHash('sha256').update(cronInput).digest('hex');
  const environment = { KEEP_ALIVE_SECRET_HASH: verifier };
  for (const [label, value] of [['missing header', undefined], ['wrong input', `${cronInput}-different`], ['digest presented as input', verifier]]) {
    await t.test(label, async () => {
      const app = runtime({ environment });
      const headers = value === undefined ? {} : { 'x-keepalive-secret': value };
      const response = await app.invoke('keep-alive', {}, { headers });
      assert.equal(response.status, 401);
      assert.deepEqual(await response.json(), { error: 'Unauthorized' });
      assert.deepEqual(app.calls, []);
    });
  }
  await t.test('authorized request retains the limiter and service PATCH', async () => {
    const app = runtime({ environment, network: call => {
      if (call.url === cacheUrl) return json({ result: [1, 1, 86400] });
      assert.equal(call.url, serviceUrl + '/rest/v1/keepalive_status?id=eq.1');
      assert.equal(call.method, 'PATCH');
      return new Response(null, { status: 204 });
    } });
    const response = await app.invoke('keep-alive', {}, { headers: { 'x-keepalive-secret': cronInput } });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(app.calls.length, 2);
  });
});

function otpNetwork({ providerStatus = 201, outage = false, limited = false, cleanupFailure = false,
  dayUsed = 0, dayUnavailable = false, hourLimited = false } = {}) {
  let verifierUsed = 0;
  const claimed = new Set();
  const seen = new Set();
  let failures = 0;
  const store = new Map();
  const attempts = new Map();
  const messages = [];
  const commands = [];
  const network = call => {
    if (call.url === 'https://api.brevo.com/v3/smtp/email') {
      messages.push(JSON.parse(call.body));
      return json({ messageId: 'synthetic-message' }, providerStatus);
    }
    assert.equal(call.url, cacheUrl, 'only the intercepted cache/provider endpoints are permitted');
    const command = JSON.parse(call.body);
    commands.push(command);
    if (outage) return json({ error: 'synthetic outage' }, 503);
    const [operation, script, keyCount, ...args] = command;
    if (operation === 'SET') {
      const [, key, value] = command;
      if (command.includes('NX') && store.has(key)) return json({ result: null });
      store.set(key, value);
      return json({ result: 'OK' });
    }
    if (operation === 'DEL') {
      if (cleanupFailure) return json({ error: 'synthetic cleanup failure' }, 503);
      for (const key of command.slice(1)) store.delete(key);
      return json({ result: 1 });
    }
    assert.equal(operation, 'EVAL');
    assert.equal(typeof script, 'string');
    if (keyCount === 7) {
      const [budget, preclaim, claim, , , , , phase] = args;
      assert.equal(budget, 'rate:turnstile-siteverify:all');
      if (phase === 'begin') {
        if (seen.has(preclaim)) return json({ result: 'duplicate' });
        if (failures >= 3) return json({ result: 'open' });
        if (verifierUsed >= 10) return json({ result: 'full' });
        verifierUsed++;
        seen.add(preclaim);
        return json({ result: 'admit' });
      }
      if (phase === 'unavailable' && ++failures >= 3) return json({ result: 'open' });
      if (phase === 'verified') {
        if (claimed.has(claim)) return json({ result: 'duplicate' });
        claimed.add(claim);
      }
      return json({ result: phase });
    }
    if (keyCount === 1) {
      const [key, cost, limit, windowSeconds] = args;
      if (key === 'rate:otp-request-day:all') {
        if (dayUnavailable) return json({ error: 'synthetic daily limiter outage' }, 503);
        if (dayUsed + cost > limit) return json({ result: [0, dayUsed, windowSeconds] });
        dayUsed += cost;
        return json({ result: [1, dayUsed, windowSeconds] });
      }
      if (hourLimited && key.startsWith('rate:otp-request-hour:')) return json({ result: [0, 5, 37] });
      return json({ result: limited ? [0, 120, 37] : [1, Number(command[4]), 60] });
    }
    assert.equal(keyCount, 2);
    const [challengeKey, attemptKey, suppliedDigest, maxAttempts] = args;
    if (!store.has(challengeKey)) return json({ result: ['expired'] });
    const stored = store.get(challengeKey);
    if (JSON.parse(stored).digest !== suppliedDigest) {
      const count = (attempts.get(attemptKey) ?? 0) + 1;
      attempts.set(attemptKey, count);
      if (count >= maxAttempts) { store.delete(challengeKey); return json({ result: ['locked'] }); }
      return json({ result: ['invalid', String(count)] });
    }
    store.delete(challengeKey);
    attempts.delete(attemptKey);
    return json({ result: ['verified', stored] });
  };
  return { network, store, commands, messages };
}

// A user obtains a fresh challenge on each new submit, including resends.
const otpRequest = { email, intent: 'sign-in', role: 'student', get captchaToken() { return webcrypto.randomUUID(); } };

test('direct OTP requests require independent proof before challenge creation', async t => {
  for (const [intent, action] of [['create', 'otp_signup'], ['reset', 'otp_recovery'], ['sign-in', 'otp_sign_in']]) {
    await t.test(intent, async () => {
      const fake = otpNetwork();
      const app = runtime({ ...fake, verify: () => json(validChallenge(action)) });
      const body = { email, role: 'student', username: 'learner', intent };
      for (const captchaToken of [undefined, null, false, {}, '', 'a b', 'x'.repeat(2049)]) {
        const denied = await app.invoke('request-email-otp', { ...body, captchaToken }, { origin: null });
        assert.equal(denied.status, 403);
      }
      assert.equal(app.calls.length, 0);
      const response = await app.invoke('request-email-otp', { ...body, captchaToken: 'opaque-proof' });
      assert.equal(response.status, 202);
      const [admission, call] = app.calls;
      assert.equal(admission.url, cacheUrl);
      assert.deepEqual(JSON.parse(admission.body).slice(2, 4), [7, 'rate:turnstile-siteverify:all']);
      assert.equal(call.url, siteverify);
      assert.equal(call.method, 'POST');
      assert.equal(call.redirect, 'error');
      assert.ok(call.signal);
      assert.deepEqual(JSON.parse(call.body), { secret: syntheticEnvironment.TURNSTILE_SECRET_KEY, response: 'opaque-proof' });
      assert.equal(fake.messages.length, 1);
      assert.doesNotMatch(JSON.stringify([fake.commands, fake.messages, await response.json()]), /opaque-proof|synthetic-siteverify-only/);
    });
  }
});

test('the isolated widget cannot call OTP as the app and the app cannot mint accepted proofs', async () => {
  const app = runtime({ ...otpNetwork(), verify: () => json({ ...validChallenge(), hostname: 'login.example.test' }) });
  for (const origin of ['https://captcha.example.test', 'https://other.example.test']) {
    const denied = await app.invoke('request-email-otp', otpRequest, { origin });
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.has('Access-Control-Allow-Origin'), false);
  }
  assert.equal(app.calls.length, 0);
  const denied = await app.invoke('request-email-otp', otpRequest);
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('Access-Control-Allow-Origin'), syntheticEnvironment.BHASHAYANTRA_WEB_ORIGIN);
  assert.deepEqual(app.calls.map(call => call.url), [cacheUrl, siteverify, cacheUrl]);
});

test('Turnstile rejects mismatches and fails closed on verifier failures', async t => {
  const good = validChallenge();
  for (const [label, verify, status, environment] of [
    ['missing secret', null, 503, { TURNSTILE_SECRET_KEY: undefined }],
    ['missing hostname', null, 503, { TURNSTILE_EXPECTED_HOSTNAME: undefined }],
    ['missing origin', null, 503, { BHASHAYANTRA_WEB_ORIGIN: undefined }],
    ['wrong deployment origin', null, 503, { BHASHAYANTRA_WEB_ORIGIN: 'http://other.example.test' }],
    ['same origin', null, 503, { TURNSTILE_EXPECTED_HOSTNAME: 'login.example.test' }],
    ['URL instead of hostname', null, 503, { TURNSTILE_EXPECTED_HOSTNAME: 'https://captcha.example.test' }],
    ['invalid', () => json({ success: false, 'error-codes': ['invalid-input-response'] }), 403],
    ['expired or reused', () => json({ success: false, 'error-codes': ['timeout-or-duplicate'] }), 403],
    ['wrong action', () => json(validChallenge('otp_recovery')), 403],
    ['wrong hostname', () => json({ ...good, hostname: good.hostname + '.invalid' }), 403],
    ['old success', () => json({ ...good, challenge_ts: new Date(Date.now() - 300_000).toISOString() }), 403],
    ['future', () => json({ ...good, challenge_ts: new Date(Date.now() + 60_000).toISOString() }), 403],
    ['missing time', () => json({ ...good, challenge_ts: undefined }), 403],
    ['malformed success', () => json({ ...good, success: 'true' }), 503],
    ['upstream limited', () => json(good, 429), 503],
    ['malformed response', () => new Response('{'), 503],
    ['deadline', () => { throw new Error('private timeout'); }, 503],
  ]) await t.test(label, async () => {
    const fake = otpNetwork();
    const app = runtime({ ...fake, verify, environment });
    const result = await app.invoke('request-email-otp', otpRequest, { origin: null });
    assert.equal(result.status, status);
    assert.deepEqual(app.calls.map(call => call.url), verify ? [cacheUrl, siteverify, cacheUrl] : []);
    assert.deepEqual(fake.commands.map(command => command[3]), verify ? ['rate:turnstile-siteverify:all', 'rate:turnstile-siteverify:all'] : []);
    assert.equal(fake.messages.length + fake.store.size, 0);
    assert.doesNotMatch(await result.text(), /private|synthetic-siteverify-only/);
  });
});

test('distributed invalid proofs share one pre-verification budget independent of caller headers and mail limits', async () => {
  const fake = otpNetwork();
  const verify = () => json({ success: false, 'error-codes': ['invalid-input-response'] });
  const nodes = [runtime({ ...fake, verify }), runtime({ ...fake, verify })];
  const results = await Promise.all(Array.from({ length: 14 }, (_, i) => nodes[i % 2].invoke('request-email-otp', {
    ...otpRequest, email: `user${i}@example.test`, username: 'learner', intent: ['sign-in', 'create', 'reset'][i % 3],
  }, { origin: null, headers: { 'X-Forwarded-For': `192.0.2.${i}`, 'CF-Connecting-IP': `198.51.100.${i}` } })));
  assert.equal(results.filter(r => r.status === 403).length, 10);
  const blocked = results.filter(r => r.status === 429);
  assert.equal(blocked.length, 4);
  for (const response of blocked) assert.equal(response.headers.get('Retry-After'), '5');
  const sent = nodes.flatMap(node => node.calls.filter(call => call.url === siteverify));
  assert.equal(sent.length, 10);
  for (const call of sent) assert.equal(Object.hasOwn(JSON.parse(call.body), 'remoteip'), false);
  assert.equal(fake.commands.filter(c => c[10] === 'begin').length, 14);
  assert.equal(fake.commands.filter(c => c[10] === 'denied').length, 10);
  assert.equal(fake.messages.length + fake.store.size, 0);
});

test('simultaneous identical proofs consume one verifier slot and admit only one recipient, including a later replay', async () => {
  const fake = otpNetwork();
  const first = runtime(fake);
  const second = runtime(fake);
  const request = { ...otpRequest, captchaToken: 'single-use-proof' };
  const results = await Promise.all([first.invoke('request-email-otp', request),
    second.invoke('request-email-otp', { ...request, email: 'other@example.test' })]);
  assert.deepEqual(results.map(r => r.status).sort(), [202, 403]);
  assert.equal((await second.invoke('request-email-otp', request)).status, 403);
  assert.equal(fake.messages.length, 1);
  assert.equal(fake.commands.filter(c => c[3] === 'rate:otp-request-day:all').length, 1);
  assert.equal(fake.commands.filter(c => c[10] === 'verified').length, 1);
  assert.equal([...first.calls, ...second.calls].filter(call => call.url === siteverify).length, 1);
});
test('a distributed duplicate burst leaves verifier capacity for fresh requests', async () => {
  const fake = otpNetwork();
  const nodes = Array.from({ length: 4 }, () => runtime({ ...fake, verify: call =>
    JSON.parse(call.body).response === 'duplicate' ? json({ success: false, 'error-codes': ['invalid-input-response'] }) : json(validChallenge()) }));
  const burst = await Promise.all(Array.from({ length: 40 }, (_, i) => nodes[i % 4].invoke('request-email-otp',
    { ...otpRequest, captchaToken: 'duplicate' }, { origin: null })));
  assert.ok(burst.every(response => response.status === 403));
  assert.equal(nodes.flatMap(n => n.calls.filter(c => c.url === siteverify)).length, 1);
  assert.equal(fake.commands.length, 5);
  assert.equal((await nodes[0].invoke('request-email-otp', otpRequest)).status, 202);
});

test('outages back off locally and across instances without issuing an OTP', async () => {
  const fake = otpNetwork();
  const app = runtime({ ...fake, verify: () => new Response('{') });
  for (let i = 0; i < 12; i++) assert.equal((await app.invoke('request-email-otp', otpRequest)).status, 503);
  assert.equal(app.calls.filter(c => c.url === siteverify).length, 3);
  assert.equal(fake.commands.length, 6);
  const cold = runtime(fake);
  assert.equal((await cold.invoke('request-email-otp', otpRequest)).status, 503);
  assert.equal(cold.calls.length, 1);
  assert.equal(fake.messages.length + fake.store.size, 0);
});

test('intermittent failures never retry a proof or cancel a previously issued challenge', async () => {
  const fake = otpNetwork();
  let calls = 0;
  const app = runtime({ ...fake, verify: () => {
    calls++;
    if (calls === 1) throw new Error('timeout');
    if (calls === 3) return new Response('{');
    return json(validChallenge());
  } });
  const interrupted = { ...otpRequest };
  assert.equal((await app.invoke('request-email-otp', interrupted)).status, 503);
  assert.equal((await runtime(fake).invoke('request-email-otp', interrupted)).status, 403);
  const accepted = await app.invoke('request-email-otp', otpRequest);
  assert.equal(accepted.status, 202);
  const stored = Array.from(fake.store);
  assert.equal((await app.invoke('request-email-otp', otpRequest)).status, 503);
  assert.deepEqual(Array.from(fake.store), stored);
  assert.equal(calls, 3);
  assert.equal(fake.messages.length, 1);
});

const deviceHash = 'a'.repeat(64);
const currentProfile = overrides => ({
  user_id: userId, username: 'learner', display_name: 'Learner',
  account_role: 'student', account_status: 'active', plan_tier: 'pro',
  trial_ends_at: null, device_limit: 1, ...overrides,
});
const translationRequest = { text: 'Hello', sourceLanguage: 'en', targetLanguage: 'hi', deviceHash };
function isGoogleTranslationCall(call) {
  const target = new URL(call.url);
  return target.protocol === 'https:' && target.origin === 'https://translation.googleapis.com';
}

test('translation call accounting matches the HTTPS origin, including the default port only', () => {
  assert.ok(isGoogleTranslationCall({ url: 'https://TRANSLATION.googleapis.com:443/language/translate/v2' }));
  for (const url of [
    'https://translation.googleapis.com.example.invalid/',
    'https://translation.googleapis.com@example.invalid/',
    'https://translation.googleapis.com:444/',
    'http://translation.googleapis.com/',
    'blob:https://translation.googleapis.com/test',
  ]) assert.equal(isGoogleTranslationCall({ url }), false);
});

test('Google translation decodes supported entities once and preserves literal and unknown entities', async () => {
  const source = "नमस्ते &amp;&amp; &quot;hi&#39; &lt;x&gt; &amp;lt; &amp;#39; &amp;amp; &other; &lt";
  const app = runtime({ environment: { GOOGLE_CLOUD_TRANSLATE_KEY: 'synthetic-provider-only' },
    network: accountNetwork({ onward: call => {
      assert.ok(isGoogleTranslationCall(call));
      return json({ data: { translations: [{ translatedText: source, detectedSourceLanguage: 'en' }] } });
    } }) });
  const response = await app.invoke('translate-text', translationRequest, { authorization: 'Bearer ' + token() });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), 'application/json');
  assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  const result = await response.json();
  assert.equal(result.detectedSourceLanguage, 'en');
  assert.equal(result.translatedText, "नमस्ते && \"hi' <x> &lt; &#39; &amp; &other; &lt");
});

function accountNetwork({ profile = currentProfile(), devices = [{ user_id: userId, device_hash: deviceHash, revoked_at: null }], deviceCount, countHeader, onward } = {}) {
  return call => {
    if (call.url === `${serviceUrl}/auth/v1/user`) return json({ id: userId, email });
    const url = new URL(call.url);
    if (url.pathname === '/rest/v1/profiles') {
      assert.equal(url.searchParams.get('user_id'), `eq.${userId}`);
      assert.equal(url.searchParams.get('limit'), '1');
      assert.equal(call.headers.Authorization.startsWith('Bearer synthetic.'), true);
      assert.equal(call.headers.apikey, syntheticEnvironment.SUPABASE_ANON_KEY);
      return json([profile]);
    }
    if (url.pathname === '/rest/v1/registered_devices') {
      assert.equal(url.searchParams.get('user_id'), `eq.${userId}`);
      assert.equal(url.searchParams.get('revoked_at'), 'is.null');
      assert.equal(call.headers.apikey, syntheticEnvironment.SUPABASE_ANON_KEY);
      if (call.method === 'HEAD') {
        assert.equal(url.searchParams.get('device_hash'), null);
        assert.equal(url.searchParams.get('limit'), '1');
        assert.equal(call.headers.Prefer, 'count=exact');
        const total = typeof deviceCount === 'function' ? deviceCount()
          : deviceCount ?? devices.filter(device => device.user_id === userId && device.revoked_at === null).length;
        const range = countHeader === undefined ? `${total === 0 ? '*' : '0-0'}/${total}` : countHeader;
        return new Response(null, { status: 200, headers: range === null ? {} : { 'Content-Range': range } });
      }
      assert.equal(url.searchParams.get('device_hash'), `eq.${deviceHash}`);
      return json(devices);
    }
    if (call.url === cacheUrl) return json({ result: [1, Number(JSON.parse(call.body)[4]), 60] });
    assert.ok(onward, 'unexpected private/provider operation');
    return onward(call);
  };
}

test('all browser-facing handlers answer exact-origin preflight without private operations', async t => {
  for (const name of ['account-me', 'register-device', 'translate-text', 'create-payment-link', 'payment-status', 'request-email-otp', 'verify-email-otp', 'login-with-username']) {
    await t.test(name, async () => {
      const app = runtime({ environment: { BHASHAYANTRA_WEB_ORIGIN: undefined } });
      for (const origin of ['http://localhost:5173', 'http://127.0.0.1:5173']) {
        const response = await app.invoke(name, null, { method: 'OPTIONS', origin });
        assert.equal(response.status, 204);
        assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
        assert.equal(response.headers.get('Vary'), 'Origin');
        assert.equal(response.headers.get('Cache-Control'), 'no-store');
      }
      for (const origin of ['https://localhost:5173.evil.test', 'http://localhost:5174', 'null']) {
        const response = await app.invoke(name, {}, { origin });
        assert.equal(response.status, 403);
        assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
      }
      assert.equal(app.calls.length, 0);
      assert.equal(app.sdkCalls.length, 0);
    });
  }
});

test('isolated web deployment restricts browser traffic to one configured HTTPS origin', async () => {
  const origin = 'https://beta.example.test';
  const app = runtime({ environment: { BHASHAYANTRA_WEB_ORIGIN: origin } });
  const preflight = await app.invoke('request-email-otp', null, { origin, method: 'OPTIONS' });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin);
  assert.equal(preflight.headers.get('Vary'), 'Origin');
  const allowed = await app.invoke('request-email-otp', {}, { origin });
  assert.equal(allowed.status, 400);
  assert.equal(allowed.headers.get('Access-Control-Allow-Origin'), origin);

  for (const unrelatedOrigin of ['https://other.example.test', 'http://localhost:5173']) {
    const denied = await app.invoke('request-email-otp', {}, { origin: unrelatedOrigin });
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.get('Access-Control-Allow-Origin'), null);
  }
  for (const invalid of ['', 'http://beta.example.test', `${origin}/workspace`]) {
    const invalidConfig = runtime({ environment: { BHASHAYANTRA_WEB_ORIGIN: invalid } });
    const denied = await invalidConfig.invoke('request-email-otp', null, { origin, method: 'OPTIONS' });
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.get('Access-Control-Allow-Origin'), null);
  }
  assert.deepEqual(app.calls, []);
});

test('invalid registration and translation input is rejected before Auth, database or Redis I/O', async () => {
  for (const name of ['register-device', 'translate-text']) {
    const app = runtime();
    const invalid = await app.invoke(name, {}, { authorization: `Bearer ${token()}` });
    assert.equal(invalid.status, 400);
    const request = new Request('https://edge.example.invalid/control', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json', 'Content-Length': '65537' },
      body: '{}',
    });
    const oversized = await app.invokeRequest(name, request);
    assert.equal(oversized.status, 413);
    assert.deepEqual(app.calls, []);
  }
});

test('missing, malformed and expired bearer credentials are rejected before private calls', async t => {
  // A parsed synthetic token is not a signed JWT. Signature validation remains
  // the hosted gateway's responsibility and is not claimed by this harness.
  for (const name of ['account-me', 'register-device', 'translate-text', 'create-payment-link', 'payment-status']) {
    await t.test(name, async () => {
      const app = runtime();
      for (const authorization of [undefined, 'Basic synthetic', 'Bearer invalid', `Bearer ${token({ exp: 1 })}`, `Bearer ${token({ sub: '' })}`]) {
        const response = await app.invoke(name, {}, { authorization });
        assert.equal(response.status, 401);
        assert.deepEqual(await response.json(), { error: 'Unauthorized' });
      }
      assert.equal(app.calls.length, 0);
      assert.equal(app.sdkCalls.length, 0);
    });
  }
});

test('OTP request validates intent, role, email and signup metadata before creating a challenge', async () => {
  const app = runtime();
  for (const invalid of [
    { ...otpRequest, email: 'not-an-address' }, { ...otpRequest, intent: 'admin' },
    { ...otpRequest, role: 'admin' }, { ...otpRequest, intent: 'create', username: '../root' },
    { ...otpRequest, displayName: 'x'.repeat(81) },
  ]) assert.equal((await app.invoke('request-email-otp', invalid)).status, 400);
  assert.equal(app.calls.length, 0);
});

test('OTP request fails closed on central limiter outage and exposes no provider credentials', async () => {
  const fake = otpNetwork({ outage: true });
  const app = runtime(fake);
  const response = await app.invoke('request-email-otp', otpRequest);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'Service temporarily unavailable' });
  assert.equal(fake.messages.length, 0);
  assert.equal(fake.store.size, 0);
  assert.equal(fake.commands.length, 1);
  assert.deepEqual(app.calls.map(call => call.url), [cacheUrl]);
});

test('a lost replay claim acknowledgement after admission and Siteverify cannot issue a code', async () => {
  const fake = otpNetwork();
  const app = runtime({ network: call => {
    const result = fake.network(call);
    if (fake.commands.at(-1)[10] === 'verified') throw new Error('lost response');
    return result;
  } });
  const request = { ...otpRequest };
  const response = await app.invoke('request-email-otp', request);
  assert.equal(response.status, 503);
  assert.deepEqual(app.calls.map(call => call.url), [cacheUrl, siteverify, cacheUrl]);
  assert.equal((await runtime(fake).invoke('request-email-otp', request)).status, 403);
  assert.equal(fake.messages.length + fake.store.size, 0);
});

test('missing rate-limit credentials fail closed without trying another provider', async () => {
  const app = runtime({ environment: { UPSTASH_REDIS_REST_TOKEN: undefined } });
  const response = await app.invoke('request-email-otp', otpRequest);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'Service temporarily unavailable' });
  assert.deepEqual(app.calls, []);
});

test('OTP global limit returns Retry-After and never reaches sender/challenge writes', async () => {
  const fake = otpNetwork({ limited: true });
  const response = await runtime(fake).invoke('request-email-otp', otpRequest);
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('Retry-After'), '37');
  assert.equal(fake.messages.length, 0);
  assert.equal(fake.commands.length, 3);
  assert.equal(fake.commands[2][3], 'rate:otp-request-global:all');
});

test('synthetic provider acceptance returns only a challenge reference; resending observes cooldown', async () => {
  const fake = otpNetwork();
  const app = runtime(fake);
  const response = await app.invoke('request-email-otp', { ...otpRequest, email: `  ${email.toUpperCase()}  ` });
  assert.equal(response.status, 202);
  const body = await response.json();
  assert.deepEqual(Object.keys(body).sort(), ['challengeId', 'expiresIn']);
  assert.match(body.challengeId, /^[0-9a-f-]{36}$/);
  assert.equal(body.expiresIn, 300);
  assert.equal(fake.messages.length, 1);
  assert.deepEqual(fake.messages[0].to, [{ email }]);
  assert.match(fake.messages[0].subject, /^\d{6} is your BhashaYantra verification code$/);
  assert.equal(JSON.stringify(body).includes(syntheticEnvironment.BREVO_API_KEY), false);
  assert.equal((await app.invoke('request-email-otp', otpRequest)).status, 429);
  assert.equal(fake.messages.length, 1);
});

test('the global 24-hour OTP attempt budget spans recipients and rejects before another challenge or send', async () => {
  const fake = otpNetwork({ dayUsed: 249 });
  const app = runtime(fake);
  const accepted = await app.invoke('request-email-otp', { ...otpRequest, email: 'first@example.test' });
  assert.equal(accepted.status, 202);
  const denied = await app.invoke('request-email-otp', { ...otpRequest, email: 'second@example.test' });
  assert.equal(denied.status, 429);
  assert.equal(denied.headers.get('Retry-After'), '86400');
  assert.deepEqual(await denied.json(), { error: 'Too many codes requested. Try again later.' });
  const reservations = fake.commands.filter(command => command[3] === 'rate:otp-request-day:all');
  assert.equal(reservations.length, 2);
  for (const command of reservations) assert.deepEqual(command.slice(2), [1, 'rate:otp-request-day:all', 1, 250, 86400]);
  assert.equal(fake.messages.length, 1);
  assert.deepEqual(fake.messages[0].to, [{ email: 'first@example.test' }]);
  assert.equal([...fake.store.keys()].filter(key => key.startsWith('otp:challenge:')).length, 1);
});

test('hourly and cooldown rejections do not consume the shared 24-hour send-attempt budget', async t => {
  await t.test('hourly rejection', async () => {
    const fake = otpNetwork({ hourLimited: true });
    const response = await runtime(fake).invoke('request-email-otp', otpRequest);
    assert.equal(response.status, 429);
    assert.equal(fake.commands.some(command => command[3] === 'rate:otp-request-day:all'), false);
    assert.equal(fake.messages.length, 0);
    assert.equal(fake.store.size, 0);
  });
  await t.test('cooldown rejection after one accepted request', async () => {
    const fake = otpNetwork();
    const app = runtime(fake);
    assert.equal((await app.invoke('request-email-otp', otpRequest)).status, 202);
    assert.equal((await app.invoke('request-email-otp', otpRequest)).status, 429);
    assert.equal(fake.commands.filter(command => command[3] === 'rate:otp-request-day:all').length, 1);
    assert.equal(fake.messages.length, 1);
  });
});

test('an exhausted daily OTP budget writes no OTP challenge and makes no provider request', async () => {
  const fake = otpNetwork({ dayUsed: 250 });
  const app = runtime(fake);
  const response = await app.invoke('request-email-otp', otpRequest);
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('Retry-After'), '86400');
  assert.equal(fake.messages.length, 0);
  assert.equal([...fake.store.keys()].some(key => key.startsWith('otp:challenge:')), false);
  assert.equal(fake.commands.at(-1)[3], 'rate:otp-request-day:all');
  assert.equal(app.sdkCalls.length, 0);
});

test('unavailable or malformed daily OTP budget decisions fail closed before code storage and delivery', async t => {
  for (const malformed of [false, true]) {
    await t.test(malformed ? 'malformed allowance' : 'central limiter unavailable', async () => {
      const fake = otpNetwork({ dayUnavailable: !malformed });
      const network = call => {
        const command = call.url === cacheUrl ? JSON.parse(call.body) : null;
        if (malformed && command?.[3] === 'rate:otp-request-day:all') return json({ result: [1, 251, 86400] });
        return fake.network(call);
      };
      const app = runtime({ network });
      const response = await app.invoke('request-email-otp', otpRequest);
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { error: 'Service temporarily unavailable' });
      assert.equal(fake.messages.length, 0);
      assert.equal([...fake.store.keys()].some(key => key.startsWith('otp:challenge:')), false);
      assert.equal(app.sdkCalls.length, 0);
    });
  }
});

test('failed email attempts retain their daily reservation rather than allowing quota retries', async () => {
  const fake = otpNetwork({ providerStatus: 403, dayUsed: 249 });
  const app = runtime(fake);
  assert.equal((await app.invoke('request-email-otp', { ...otpRequest, email: 'failed@example.test' })).status, 503);
  assert.equal((await app.invoke('request-email-otp', { ...otpRequest, email: 'other@example.test' })).status, 429);
  assert.equal(fake.messages.length, 1);
  assert.equal(fake.commands.filter(command => command[3] === 'rate:otp-request-day:all').length, 2);
  assert.equal([...fake.store.keys()].some(key => key.startsWith('otp:challenge:')), false);
});

test('concurrent OTP callers respect one remaining central daily-budget admission', async () => {
  // This stand-in models central decisions; it does not execute or certify Redis Lua.
  const fake = otpNetwork({ dayUsed: 249 });
  const app = runtime(fake);
  const responses = await Promise.all([
    app.invoke('request-email-otp', { ...otpRequest, email: 'concurrent-one@example.test' }),
    app.invoke('request-email-otp', { ...otpRequest, email: 'concurrent-two@example.test' }),
  ]);
  assert.deepEqual(responses.map(response => response.status).sort(), [202, 429]);
  assert.equal(fake.messages.length, 1);
  assert.equal([...fake.store.keys()].filter(key => key.startsWith('otp:challenge:')).length, 1);
  assert.equal(fake.commands.filter(command => command[3] === 'rate:otp-request-day:all').length, 2);
});

test('provider rejection revokes the challenge and returns the bounded delivery error', async () => {
  const fake = otpNetwork({ providerStatus: 403 });
  const response = await runtime(fake).invoke('request-email-otp', otpRequest);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'Verification email could not be sent' });
  assert.ok(fake.commands.some(command => command[0] === 'DEL'));
  assert.equal([...fake.store.keys()].some(key => key.startsWith('otp:challenge:')), false);
});

test('provider plus cleanup failure stays closed with a generic error rather than issuing a challenge', async () => {
  const fake = otpNetwork({ providerStatus: 503, cleanupFailure: true });
  const response = await runtime(fake).invoke('request-email-otp', otpRequest);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'Service temporarily unavailable' });
});

test('a challenge must be acknowledged by the cache before OTP delivery', async () => {
  const fake = otpNetwork();
  const app = runtime({ ...fake, network: call => {
    if (call.url === cacheUrl) {
      const [operation, key] = JSON.parse(call.body);
      if (operation === 'SET' && key.startsWith('otp:challenge:')) return json({ result: null });
    }
    return fake.network(call);
  } });
  const response = await app.invoke('request-email-otp', otpRequest);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'Service temporarily unavailable' });
  assert.equal(fake.messages.length, 0);
});

test('incomplete cached challenge metadata cannot issue a session', async () => {
  const fake = otpNetwork();
  const app = runtime({ ...fake, network: call => {
    if (call.url === cacheUrl) {
      const [operation, , keyCount] = JSON.parse(call.body);
      if (operation === 'EVAL' && keyCount === 2) return json({ result: ['verified', '{}'] });
    }
    return fake.network(call);
  } });
  const requested = await (await app.invoke('request-email-otp', otpRequest)).json();
  const response = await app.invoke('verify-email-otp', {
    email, challengeId: requested.challengeId, otp: fake.messages[0].subject.slice(0, 6),
  });
  assert.equal(response.status, 503);
  assert.equal(app.sdkCalls.length, 0);
});

test('invalid, expired and locked OTPs cannot create an account or issue a session', async () => {
  const fake = otpNetwork();
  const app = runtime(fake);
  assert.equal((await app.invoke('verify-email-otp', { email, otp: '123', challengeId: 'bad' })).status, 400);
  assert.equal(fake.commands.length, 0);
  const requested = await (await app.invoke('request-email-otp', otpRequest)).json();
  const correctOtp = fake.messages[0].subject.slice(0, 6);
  const wrongOtp = correctOtp === '000000' ? '111111' : '000000';
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const response = await app.invoke('verify-email-otp', { email, challengeId: requested.challengeId, otp: wrongOtp });
    assert.equal(response.status, attempt === 5 ? 429 : 400);
  }
  assert.equal((await app.invoke('verify-email-otp', { email, challengeId: requested.challengeId, otp: correctOtp })).status, 400);
  assert.equal(app.sdkCalls.length, 0);
});

test('a verified signup can issue one synthetic session reference; replay never repeats account operations', async () => {
  const fake = otpNetwork();
  const operations = [];
  const app = runtime({ ...fake, sdk: () => ({ auth: { admin: {
    createUser: async payload => { operations.push(['create', payload]); return { error: null }; },
    generateLink: async payload => { operations.push(['link', payload]); return { data: { properties: { hashed_token: 'synthetic-session-reference' } }, error: null }; },
  } } }) });
  const challenge = await (await app.invoke('request-email-otp', { ...otpRequest, intent: 'create', username: 'learner', displayName: 'Learner', captchaToken: 'fixture-create' })).json();
  const answer = { email, challengeId: challenge.challengeId, otp: fake.messages[0].subject.slice(0, 6) };
  const results = await Promise.all([app.invoke('verify-email-otp', answer), app.invoke('verify-email-otp', answer)]);
  assert.deepEqual(results.map(result => result.status).sort(), [200, 400]);
  const response = results.find(result => result.status === 200);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { tokenHash: 'synthetic-session-reference', type: 'magiclink' });
  assert.deepEqual(operations.map(([name]) => name), ['create', 'link']);
  assert.equal(operations[0][1].email_confirm, true);
  assert.equal(operations[0][1].user_metadata.account_role, 'student');
  assert.equal((await app.invoke('verify-email-otp', answer)).status, 400);
  assert.equal(operations.length, 2);
  assert.equal(app.sdkCalls.length, 1);
});

test('device registration rechecks Auth user and normalizes the RPC result without returning server credentials', async () => {
  const app = runtime({ network: accountNetwork({ onward: call => {
    assert.equal(call.url, `${serviceUrl}/rest/v1/rpc/register_current_device`);
    assert.deepEqual(JSON.parse(call.body), { p_user_id: userId, p_device_hash: 'a'.repeat(64), p_device_label: 'Browser workspace' });
    return json([{ allowed: true, active_devices: 1, allowed_devices: 1, new_registration: false }]);
  } }) });
  const response = await app.invoke('register-device', { deviceHash: 'A'.repeat(64), deviceLabel: ' Browser workspace ' }, { authorization: `Bearer ${token()}` });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body, { allowed: true, activeDevices: 1, allowedDevices: 1, newRegistration: false });
  assert.equal(app.calls.length, 4); // fresh Auth/profile, limiter and registration
  assert.equal(JSON.stringify(body).includes(syntheticEnvironment.SUPABASE_SERVICE_ROLE_KEY), false);
});

test('device registration does not call the service-role RPC after Auth rejection', async () => {
  const app = runtime({ network: call => call.url === cacheUrl ? json({ result: [1, 1, 60] }) : json({ error: 'rejected' }, 401) });
  const response = await app.invoke('register-device', { deviceHash: 'a'.repeat(64), deviceLabel: 'Browser' }, { authorization: `Bearer ${token()}` });
  assert.equal(response.status, 401);
  assert.equal(app.calls.some(call => call.url.includes('/rpc/')), false);
});

test('device verification accommodates normal tabs but exhausts a bounded per-user central budget before RPC', async () => {
  let used = 0;
  let registrations = 0;
  const normal = accountNetwork({ onward: call => {
    assert.equal(new URL(call.url).pathname, '/rest/v1/rpc/register_current_device');
    registrations++;
    return json([{ allowed: true, active_devices: 1, allowed_devices: 1, new_registration: false }]);
  } });
  const app = runtime({ network: call => {
    if (call.url !== cacheUrl) return normal(call);
    const command = JSON.parse(call.body);
    const [operation, , keyCount, key, cost, limit, window] = command;
    assert.equal(operation, 'EVAL');
    assert.equal(keyCount, 1);
    assert.equal(key, `rate:register-device:${userId}`);
    assert.equal(window, 600);
    if (used + cost > limit) return json({ result: [0, used, 71] });
    used += cost;
    return json({ result: [1, used, 71] });
  } });
  const verify = () => app.invoke('register-device', { deviceHash }, { authorization: `Bearer ${token()}` });
  // Two tabs' initial/focus/timer/renewal checks fit without a seat increase.
  for (let check = 0; check < 20; check++) {
    const response = await verify();
    assert.equal(response.status, 200);
    assert.equal((await response.json()).newRegistration, false);
  }
  assert.equal(registrations, 20);
  for (let check = 20; check < 30; check++) assert.equal((await verify()).status, 200);
  const rejected = await verify();
  assert.equal(rejected.status, 429);
  assert.equal(rejected.headers.get('Retry-After'), '71');
  assert.equal(rejected.headers.get('X-RateLimit-Limit'), '30');
  assert.equal(rejected.headers.get('X-RateLimit-Remaining'), '0');
  assert.equal(registrations, 30);
  assert.deepEqual(await rejected.json(), { error: 'Too many requests. Try again later.' });
});

test('device verification fails closed before registration when its central limiter is unavailable', async () => {
  const normal = accountNetwork();
  const app = runtime({ network: call => call.url === cacheUrl ? json({ error: 'Synthetic cache outage' }, 503) : normal(call) });
  const response = await app.invoke('register-device', { deviceHash }, { authorization: `Bearer ${token()}` });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'Service temporarily unavailable' });
  assert.equal(app.calls.some(call => call.url.includes('/rpc/')), false);
});

test('account recovery reads the current profile instead of stale paid JWT claims', async () => {
  const app = runtime({ network: accountNetwork({ profile: currentProfile({ account_status: 'expired', trial_ends_at: '2020-01-01T00:00:00Z' }) }) });
  const response = await app.invoke('account-me', {}, { authorization: `Bearer ${token({ account_status: 'active', plan_tier: 'pro' })}` });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    userId, email, username: 'learner', displayName: 'Learner', accountRole: 'student',
    accountStatus: 'expired', planTier: 'pro', trialEndsAt: '2020-01-01T00:00:00Z', deviceLimit: 1,
  });
  assert.equal(app.calls.length, 3); // Auth/profile plus identity rate limit
  assert.equal(app.calls.some(call => call.url.includes('/rpc/')), false);
});

test('all fresh-account handlers reject a different Auth identity before profile/provider access', async t => {
  for (const name of ['account-me', 'register-device', 'translate-text']) {
    await t.test(name, async () => {
      const app = runtime({ network: () => json({ id: 'another-user', email }) });
      assert.equal((await app.invoke(name, translationRequest, { authorization: `Bearer ${token()}` })).status, 401);
      assert.deepEqual(app.calls.map(call => call.url), [`${serviceUrl}/auth/v1/user`]);
    });
  }
});

test('stale active claims cannot register or translate after current account access ends', async t => {
  const ended = [
    { account_status: 'expired' }, { account_status: 'suspended' },
    { account_status: 'trialing', plan_tier: 'free', trial_ends_at: null },
    { account_status: 'active', plan_tier: 'free', trial_ends_at: null },
    { account_status: 'trialing', trial_ends_at: '2020-01-01T00:00:00Z' },
    { account_status: 'active', plan_tier: 'pro', trial_ends_at: '2020-01-01T00:00:00Z' },
  ];
  for (const profile of ended) {
    await t.test(JSON.stringify(profile), async () => {
      for (const name of ['register-device', 'translate-text']) {
        const app = runtime({ network: accountNetwork({ profile: currentProfile(profile) }) });
        const response = await app.invoke(name, translationRequest, { authorization: `Bearer ${token({ account_status: 'active', plan_tier: 'pro' })}` });
        assert.equal(response.status, 403);
        assert.deepEqual(await response.json(), { error: 'Product access is unavailable for this account' });
        assert.equal(app.calls.length, 2);
      }
    });
  }
});

test('a licensed translation requires the matching current unrevoked installation', async t => {
  const cases = [
    { name: 'not registered', devices: [] },
    { name: 'revoked', devices: [{ user_id: userId, device_hash: deviceHash, revoked_at: '2026-01-01T00:00:00Z' }] },
    { name: 'different user', devices: [{ user_id: 'another-user', device_hash: deviceHash, revoked_at: null }] },
    { name: 'different installation', devices: [{ user_id: userId, device_hash: 'b'.repeat(64), revoked_at: null }] },
    { name: 'missing hash', devices: [], body: { ...translationRequest, deviceHash: undefined } },
  ];
  for (const fixture of cases) {
    await t.test(fixture.name, async () => {
      const app = runtime({ environment: { GOOGLE_CLOUD_TRANSLATE_KEY: 'synthetic-provider-only' }, network: accountNetwork(fixture) });
      const response = await app.invoke('translate-text', fixture.body ?? translationRequest, { authorization: `Bearer ${token()}` });
      assert.equal(response.status, 403);
      assert.deepEqual(await response.json(), { error: 'This device is not authorized for product access' });
      assert.equal(app.calls.some(isGoogleTranslationCall), false);
      assert.equal(app.calls.some(call => call.url === cacheUrl), false);
    });
  }
});

test('unconfigured Google translation rejects missing and blank keys before device or provider operations', async t => {
  for (const fixture of [
    { name: 'unset', value: undefined },
    { name: 'empty', value: '' },
    { name: 'whitespace', value: ' \t\n ' },
  ]) {
    await t.test(fixture.name, async () => {
      const app = runtime({ environment: { GOOGLE_CLOUD_TRANSLATE_KEY: fixture.value }, network: accountNetwork() });
      const response = await app.invoke('translate-text', translationRequest, { authorization: `Bearer ${token()}` });
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { error: 'Translation service is unavailable' });
      assert.ok(app.calls.every(call => ['/auth/v1/user', '/rest/v1/profiles'].includes(new URL(call.url).pathname)));
      assert.equal(app.sdkCalls.length, 0);
    });
  }
});

test('current dated trials and permanent paid access retain licensed translation', async t => {
  for (const profile of [
    { account_status: 'active', plan_tier: 'pro', trial_ends_at: null },
    { account_status: 'active', plan_tier: 'institution', trial_ends_at: null },
    { account_status: 'trialing', plan_tier: 'free', trial_ends_at: '2099-01-01T00:00:00Z' },
    { account_status: 'active', plan_tier: 'pro', trial_ends_at: '2099-01-01T00:00:00Z' },
  ]) {
    await t.test(JSON.stringify(profile), async () => {
      const app = runtime({ environment: { GOOGLE_CLOUD_TRANSLATE_KEY: ' \tsynthetic-provider-only\n ' }, network: accountNetwork({ profile: currentProfile(profile), onward: call => {
        assert.equal(call.url, 'https://translation.googleapis.com/language/translate/v2');
        assert.equal(call.headers['x-goog-api-key'], 'synthetic-provider-only');
        assert.deepEqual(JSON.parse(call.body), { q: 'Hello', source: 'en', target: 'hi', format: 'text' });
        assert.ok(call.signal instanceof AbortSignal);
        return json({ data: { translations: [{ translatedText: 'नमस्ते &amp; स्वागत' }] } });
      } }) });
      const response = await app.invoke('translate-text', translationRequest, { authorization: `Bearer ${token()}` });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { translatedText: 'नमस्ते & स्वागत', provider: 'google-cloud' });
      assert.equal(app.calls.filter(isGoogleTranslationCall).length, 1);
    });
  }
});

const cloudflareAccountId = 'a'.repeat(32);
const cloudflareUrl = `https://api.cloudflare.com/client/v4/accounts/${cloudflareAccountId}/ai/run/@cf/meta/m2m100-1.2b`;
const cloudflareEnvironment = Object.freeze({
  CLOUDFLARE_ACCOUNT_ID: cloudflareAccountId,
  CLOUDFLARE_AI_API_TOKEN: 'synthetic-cloudflare-only',
  GOOGLE_CLOUD_TRANSLATE_KEY: 'synthetic-unused-google',
});
const cloudflareRequest = { ...translationRequest, provider: 'cloudflare-ai' };

function isTranslationProviderCall(call) {
  const target = new URL(call.url);
  return isGoogleTranslationCall(call) || (target.protocol === 'https:' && target.origin === 'https://api.cloudflare.com');
}

test('translation rejects redirects before sending text or credentials to another endpoint', async t => {
  for (const [provider, endpoint] of [
    ['google-cloud', 'https://translation.googleapis.com/language/translate/v2'],
    ['cloudflare-ai', cloudflareUrl],
  ]) {
    await t.test(provider, async () => {
      const outbound = [];
      const app = runtime({ environment: cloudflareEnvironment, network: accountNetwork({ onward: call => {
        outbound.push([call.url, call.redirect]);
        throw new TypeError('synthetic private redirect detail');
      } }) });
      const response = await app.invoke('translate-text', { ...translationRequest, provider }, { authorization: 'Bearer ' + token() });
      assert.deepEqual(outbound, [[endpoint, 'error']]);
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { error: 'Translation service is unavailable' });
    });
  }
});

test('Google translation rejects malformed provider data without forwarding provider details', async t => {
  for (const [name, responseFor] of [
    ['invalid JSON', () => new Response('private-detail')],
    ['null envelope', () => json(null)],
    ['keyed object instead of list', () => json({ data: { translations: { 0: { translatedText: 'private-detail' } } } })],
    ['non-string text', () => json({ data: { translations: [{ translatedText: { value: 'private-detail' } }] } })],
    ['blank text', () => json({ data: { translations: [{ translatedText: '  ' }] } })],
    ['invalid language metadata', () => json({ data: { translations: [{ translatedText: 'hi', detectedSourceLanguage: ['private-detail'] }] } })],
  ]) {
    await t.test(name, async () => {
      const app = runtime({ environment: cloudflareEnvironment, network: accountNetwork({ onward: responseFor }) });
      const response = await app.invoke('translate-text', translationRequest, { authorization: 'Bearer ' + token() });
      assert.equal(response.status, 502);
      assert.deepEqual(await response.json(), { error: 'Translation failed' });
    });
  }
});

test('Cloudflare translation is explicit and unknown providers never select a fallback', async t => {
  for (const provider of [null, '', 'google', 'https://other.example.invalid', '@cf/meta/another-model', 1, {}]) {
    await t.test(JSON.stringify(provider), async () => {
      const app = runtime({ environment: cloudflareEnvironment, network: accountNetwork() });
      const response = await app.invoke('translate-text', { ...translationRequest, provider }, { authorization: `Bearer ${token()}` });
      assert.equal(response.status, 400);
      assert.deepEqual(await response.json(), { error: 'Invalid translation request' });
      assert.ok(app.calls.every(call => ['/auth/v1/user', '/rest/v1/profiles'].includes(new URL(call.url).pathname)));
    });
  }
});

test('Cloudflare translation requires a valid account ID and nonblank server token without Google fallback', async t => {
  for (const fixture of [
    { name: 'missing account', environment: { CLOUDFLARE_ACCOUNT_ID: undefined } },
    { name: 'blank account', environment: { CLOUDFLARE_ACCOUNT_ID: ' \t ' } },
    { name: 'short account', environment: { CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(31) } },
    { name: 'nonhex account', environment: { CLOUDFLARE_ACCOUNT_ID: 'g'.repeat(32) } },
    { name: 'path account', environment: { CLOUDFLARE_ACCOUNT_ID: '../another-account' } },
    { name: 'missing token', environment: { CLOUDFLARE_AI_API_TOKEN: undefined } },
    { name: 'empty token', environment: { CLOUDFLARE_AI_API_TOKEN: '' } },
    { name: 'blank token', environment: { CLOUDFLARE_AI_API_TOKEN: ' \t\n ' } },
  ]) {
    await t.test(fixture.name, async () => {
      const app = runtime({ environment: { ...cloudflareEnvironment, ...fixture.environment }, network: accountNetwork() });
      const response = await app.invoke('translate-text', cloudflareRequest, { authorization: `Bearer ${token()}` });
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { error: 'Translation service is unavailable' });
      assert.ok(app.calls.every(call => ['/auth/v1/user', '/rest/v1/profiles'].includes(new URL(call.url).pathname)));
    });
  }
});

test('Cloudflare translation retains fresh identity, expiry and device authorization before inference', async t => {
  const unauthorized = runtime({ environment: cloudflareEnvironment });
  for (const authorization of [undefined, 'Bearer invalid', `Bearer ${token({ exp: 1 })}`]) {
    assert.equal((await unauthorized.invoke('translate-text', cloudflareRequest, { authorization })).status, 401);
  }
  assert.equal(unauthorized.calls.length, 0);
  for (const fixture of [
    { name: 'expired account', profile: currentProfile({ account_status: 'expired' }) },
    { name: 'ended trial', profile: currentProfile({ account_status: 'trialing', plan_tier: 'free', trial_ends_at: '2020-01-01T00:00:00Z' }) },
    { name: 'unregistered device', devices: [] },
    { name: 'revoked device', devices: [{ user_id: userId, device_hash: deviceHash, revoked_at: '2026-01-01T00:00:00Z' }] },
    { name: 'device count exceeds allowance', deviceCount: 2 },
  ]) {
    await t.test(fixture.name, async () => {
      const app = runtime({ environment: cloudflareEnvironment, network: accountNetwork(fixture) });
      assert.equal((await app.invoke('translate-text', cloudflareRequest, { authorization: `Bearer ${token()}` })).status, 403);
      assert.equal(app.calls.some(call => call.url === cacheUrl || isTranslationProviderCall(call)), false);
    });
  }
});

test('Cloudflare inference shares the existing per-user request and daily character limits', async t => {
  for (const deniedCall of [1, 2]) {
    await t.test(deniedCall === 1 ? 'minute limit' : 'daily character limit', async () => {
      const account = accountNetwork();
      let limitCalls = 0;
      const app = runtime({ environment: cloudflareEnvironment, network: call => {
        if (call.url !== cacheUrl) return account(call);
        limitCalls++;
        const command = JSON.parse(call.body);
        return json({ result: limitCalls === deniedCall ? [0, 20, 17] : [1, Number(command[4]), 60] });
      } });
      const response = await app.invoke('translate-text', cloudflareRequest, { authorization: `Bearer ${token()}` });
      assert.equal(response.status, 429);
      assert.equal(response.headers.get('Retry-After'), '17');
      assert.equal(limitCalls, deniedCall);
      assert.equal(app.calls.some(isTranslationProviderCall), false);
    });
  }
});

test('Cloudflare translation uses only the fixed model, trimmed secret and allowed ISO language codes', async t => {
  for (const [source, target] of [['en', 'hi'], ['hi', 'en'], ['en', 'mr'], ['en', 'pa'], ['en', 'bn'], ['en', 'gu']]) {
    await t.test(`${source} to ${target}`, async () => {
      const app = runtime({ environment: { ...cloudflareEnvironment, GOOGLE_CLOUD_TRANSLATE_KEY: undefined, CLOUDFLARE_ACCOUNT_ID: ` \n${cloudflareAccountId}\t `,
        CLOUDFLARE_AI_API_TOKEN: ' \tsynthetic-cloudflare-only\n ' }, network: accountNetwork({ onward: call => {
        assert.equal(call.url, cloudflareUrl);
        assert.equal(call.method, 'POST');
        assert.equal(call.headers.Authorization, 'Bearer synthetic-cloudflare-only');
        assert.equal(call.headers['Content-Type'], 'application/json');
        assert.ok(call.signal instanceof AbortSignal);
        assert.deepEqual(JSON.parse(call.body), { text: 'Hello', source_lang: source, target_lang: target });
        return json({ success: true, result: { translated_text: 'नमस्ते' } });
      } }) });
      const response = await app.invoke('translate-text', { ...cloudflareRequest, sourceLanguage: source, targetLanguage: target,
        url: 'https://other.example.invalid', model: '@cf/another-paid-model' }, { authorization: `Bearer ${token()}` });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { translatedText: 'नमस्ते', provider: 'cloudflare-ai' });
      assert.equal(app.calls.filter(isTranslationProviderCall).length, 1);
    });
  }
});

test('Cloudflare failures, malformed envelopes and exhausted quota expose no provider detail or paid fallback', async t => {
  for (const fixture of [
    { name: 'false success', body: { success: false, result: { translated_text: 'not accepted' }, errors: ['private-detail'] } },
    { name: 'missing success', body: { result: { translated_text: 'not accepted' } } },
    { name: 'nonboolean success', body: { success: 'true', result: { translated_text: 'not accepted' } } },
    { name: 'null envelope', body: null },
    { name: 'array envelope', body: [] },
    { name: 'missing text', body: { success: true, result: {} } },
    { name: 'blank text', body: { success: true, result: { translated_text: ' \t ' } } },
    { name: 'nonstring text', body: { success: true, result: { translated_text: 42 } } },
    { name: 'invalid JSON', raw: 'private-provider-detail' },
    { name: 'provider forbidden', status: 403, body: { errors: ['private-provider-detail'] } },
    { name: 'provider failure', status: 500, body: { errors: ['private-provider-detail'] } },
    { name: 'quota exhausted', status: 429, body: { errors: ['private-provider-detail'] }, expected: 429 },
    { name: 'transport timeout', outage: true, expected: 503 },
  ]) {
    await t.test(fixture.name, async () => {
      const app = runtime({ environment: cloudflareEnvironment, network: accountNetwork({ onward: call => {
        assert.equal(call.url, cloudflareUrl);
        if (fixture.outage) throw new Error('private-provider-detail');
        return fixture.raw ? new Response(fixture.raw) : json(fixture.body, fixture.status ?? 200);
      } }) });
      const response = await app.invoke('translate-text', cloudflareRequest, { authorization: `Bearer ${token()}` });
      assert.equal(response.status, fixture.expected ?? 502);
      const body = await response.text();
      assert.equal(body.includes('private-provider-detail'), false);
      assert.equal(body.includes('synthetic-cloudflare-only'), false);
      assert.equal(body.includes(cloudflareAccountId), false);
      assert.equal(response.headers.get('Retry-After'), null);
      assert.equal(app.calls.filter(isTranslationProviderCall).length, 1);
    });
  }
});

test('a current device allowance reduction denies translation until seats are reconciled', async () => {
  const profile = currentProfile({ device_limit: 2 });
  let activeDevices = 2;
  let providerCalls = 0;
  const app = runtime({
    environment: { GOOGLE_CLOUD_TRANSLATE_KEY: 'synthetic-provider-only' },
    network: accountNetwork({ profile, deviceCount: () => activeDevices, onward: call => {
      assert.equal(new URL(call.url).origin, 'https://translation.googleapis.com');
      providerCalls++;
      return json({ data: { translations: [{ translatedText: 'नमस्ते' }] } });
    } }),
  });
  const invoke = () => app.invoke('translate-text', translationRequest, { authorization: `Bearer ${token()}` });
  assert.equal((await invoke()).status, 200);
  profile.device_limit = 1;
  const readsBeforeDenial = app.calls.filter(call => new URL(call.url).pathname === '/rest/v1/registered_devices' && call.method !== 'HEAD').length;
  const denied = await invoke();
  assert.equal(denied.status, 403);
  assert.deepEqual(await denied.json(), { error: 'This device is not authorized for product access' });
  assert.equal(providerCalls, 1);
  assert.equal(app.calls.filter(call => new URL(call.url).pathname === '/rest/v1/registered_devices' && call.method !== 'HEAD').length, readsBeforeDenial);
  profile.device_limit = 2;
  assert.equal((await invoke()).status, 200);
  profile.device_limit = 1;
  activeDevices = 1; // The server's exact count excludes the explicitly revoked excess seat.
  assert.equal((await invoke()).status, 200);
  assert.equal(providerCalls, 3);
});

test('unavailable or malformed exact device counts never reach the licensed provider', async () => {
  for (const countHeader of [null, '0-0/*', '0-0/not-a-count', '0-0/-1', '0-0/9007199254740992']) {
    const app = runtime({
      environment: { GOOGLE_CLOUD_TRANSLATE_KEY: 'synthetic-provider-only' },
      network: accountNetwork({ countHeader }),
    });
    const response = await app.invoke('translate-text', translationRequest, { authorization: `Bearer ${token()}` });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'Device licensing is unavailable' });
    assert.equal(app.calls.some(isGoogleTranslationCall), false);
    assert.equal(app.calls.some(call => call.url === cacheUrl), false);
  }
});

test('malformed current profile data cannot grant access or reach a provider', async () => {
  for (const profile of [
    { user_id: 'another-user' }, { account_status: ['active'] }, { plan_tier: ['pro'] },
    { trial_ends_at: 'not-a-date' }, { device_limit: '1' }, { device_limit: 0 },
  ]) {
    const app = runtime({ network: accountNetwork({ profile: currentProfile(profile) }) });
    const response = await app.invoke('register-device', { deviceHash }, { authorization: `Bearer ${token()}` });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'Account service is unavailable' });
    assert.equal(app.calls.some(call => call.url.includes('/rpc/')), false);
  }
});

test('device RPC denial is preserved, and malformed results never become an authorization', async () => {
  const decisions = [
    { allowed: false, active_devices: 0, allowed_devices: 1, new_registration: false },
    { allowed: 'false', active_devices: 1, allowed_devices: 1, new_registration: false },
    { allowed: true, active_devices: '1', allowed_devices: 1, new_registration: false },
    { allowed: true, active_devices: -1, allowed_devices: 1, new_registration: true },
  ];
  for (const decision of decisions) {
    const app = runtime({ network: accountNetwork({ onward: call => {
      assert.equal(new URL(call.url).pathname, '/rest/v1/rpc/register_current_device');
      return json([decision]);
    } }) });
    const response = await app.invoke('register-device', { deviceHash }, { authorization: `Bearer ${token()}` });
    if (decision.allowed === false) {
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { allowed: false, activeDevices: 0, allowedDevices: 1, newRegistration: false });
    } else {
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { error: 'Device licence could not be verified' });
    }
  }
});

test('Auth, profile and device transport deadlines fail closed before translation', async t => {
  for (const stalled of ['/auth/v1/user', '/rest/v1/profiles', '/rest/v1/registered_devices']) {
    await t.test(stalled, async () => {
      let stalledSignal;
      const probe = deadlineProbe();
      const normal = accountNetwork();
      const app = runtime({
        environment: { GOOGLE_CLOUD_TRANSLATE_KEY: 'synthetic-provider-only' },
        abortSignal: probe.abortSignal,
        network: call => {
          if (new URL(call.url).pathname !== stalled) return normal(call);
          stalledSignal = call.signal;
          return probe.stall(call, 10_000);
        },
      });
      const response = await app.invoke('translate-text', translationRequest, { authorization: `Bearer ${token()}` });
      assert.equal(response.status, 503);
      assert.ok(stalledSignal instanceof AbortSignal);
      assert.equal(stalledSignal.aborted, true);
      assert.equal(app.calls.some(isGoogleTranslationCall), false);
    });
  }
});

test('device RPC and translation provider outages report bounded service failures', async () => {
  for (const name of ['register-device', 'translate-text']) {
    const app = runtime({ environment: { GOOGLE_CLOUD_TRANSLATE_KEY: 'synthetic-provider-only' }, network: accountNetwork({ onward: () => {
      throw new Error('Synthetic internal transport detail');
    } }) });
    const response = await app.invoke(name, name === 'translate-text' ? translationRequest : { deviceHash }, { authorization: `Bearer ${token()}` });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: name === 'translate-text' ? 'Translation service is unavailable' : 'Device licensing is unavailable' });
  }
});

test('payment order lookup is scoped to the freshly authenticated user', async () => {
  const app = runtime({ network: call => {
    if (call.url === `${serviceUrl}/auth/v1/user`) return json({ id: userId, email });
    if (call.url === cacheUrl) return json({ result: [1, 1, 60] });
    const url = new URL(call.url);
    assert.equal(url.pathname, '/rest/v1/payment_orders');
    assert.equal(url.searchParams.get('id'), `eq.${orderId}`);
    assert.equal(url.searchParams.get('user_id'), `eq.${userId}`);
    return json([]);
  } });
  const response = await app.invoke('payment-status', { orderId }, { authorization: `Bearer ${token()}` });
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'Payment order not found' });
});

test('payment-status distinguishes outstanding review from an applied grant for the owner', async () => {
  for (const benefit of ['review_required', 'applied', 'refunded', 'credited', null]) {
    const app = runtime({ network: call => {
      if (call.url === serviceUrl + '/auth/v1/user') return json({ id: userId, email });
      if (call.url === cacheUrl) return json({ result: [1, 1, 60] });
      const url = new URL(call.url);
      assert.equal(url.searchParams.get('user_id'), 'eq.' + userId);
      assert.ok(url.searchParams.get('select').split(',').includes('benefit_status'));
      return json([{ status: 'paid', benefit_status: benefit, plan_code: 'exam-30' }]);
    } });
    const result = await app.invoke('payment-status', { orderId }, { authorization: 'Bearer ' + token() });
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), { status: 'paid', benefitStatus: benefit, planCode: 'exam-30', entitlementExpiresAt: null });
  }
});

test('billing rejects a mismatched Auth identity before accessing privileged order records', async () => {
  for (const name of ['payment-status', 'create-payment-link']) {
    const app = runtime({ network: () => json({ id: 'another-user', email }) });
    const response = await app.invoke(name, { orderId, planCode: 'exam-30' }, { authorization: `Bearer ${token()}` });
    assert.equal(response.status, 401);
    assert.deepEqual(app.calls.map(call => call.url), [`${serviceUrl}/auth/v1/user`]);
  }
});

const reference = 'by_' + orderId.replaceAll('-', '');
const reservedOrder = {
  id: orderId, user_id: userId, plan_code: 'exam-30', currency: 'INR', amount_paise: 14900,
  status: 'created', provider_reference: reference, provider_link_id: null, fresh: true, duration_days: 30,
};
const issuedLink = {
  id: 'plink_Synthetic', reference_id: reference, status: 'created', amount: 14900, amount_paid: 0,
  currency: 'INR', accept_partial: false, expire_by: Math.floor(Date.now() / 1000) + 86400,
  notes: { order_id: orderId, user_id: userId, plan_code: 'exam-30' }, short_url: 'https://rzp.io/i/fixture',
};
const binding = { id: orderId, link: issuedLink.id, status: 'link_created' };

const creationOn = { RAZORPAY_CHECKOUT_CREATION_ENABLED: 'true' };
function checkoutFixture(reservation, respond, environment = creationOn) {
  const app = runtime({ environment, network: call => {
    if (call.url === serviceUrl + '/auth/v1/user') return json({ id: userId, email });
    if (call.url === cacheUrl) return json({ result: [1, 1, 60] });
    if (call.url.endsWith('/rpc/reserve_payment_order')) return json(reservation);
    return respond(new URL(call.url).pathname, call);
  } });
  const invoke = fields => app.invoke('create-payment-link', { planCode: 'exam-30', ...fields },
    { authorization: 'Bearer ' + token() });
  return { invoke, calls: app.calls };
}

test('paused checkout refuses new reservations even with credentials and client override fields', async () => {
  for (const flag of [undefined, '', 'false', '1', 'TRUE', 'true ']) {
    const fixture = checkoutFixture(reservedOrder, () => json([]), { RAZORPAY_CHECKOUT_CREATION_ENABLED: flag });
    const response = await fixture.invoke({ requestId: orderId, RAZORPAY_CHECKOUT_CREATION_ENABLED: 'true' });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).code, 'CHECKOUT_DISABLED');
    assert.deepEqual(fixture.calls.map(c => new URL(c.url).pathname), ['/auth/v1/user', '/', '/rest/v1/payment_orders']);
    const query = new URL(fixture.calls.at(-1).url).searchParams;
    assert.equal(query.get('user_id'), 'eq.' + userId);
    assert.equal(query.get('checkout_key'), 'eq.' + orderId);
  }
  const fresh = checkoutFixture(reservedOrder, () => json([]), {});
  assert.equal((await fresh.invoke()).status, 503);
  assert.equal(fresh.calls.length, 3);
  assert.equal(new URL(fresh.calls.at(-1).url).pathname, '/rest/v1/payment_orders');
});

test('paused checkout recovers an existing link but cannot create one from a retryable reservation', async () => {
  for (const fields of [{}, { requestId: orderId }, { recoverOrderId: orderId }]) {
    for (const exists of [true, false]) {
      const saved = { ...reservedOrder, fresh: false, retry_create: true };
      const fixture = checkoutFixture(saved, path => {
        if (path === '/rest/v1/payment_orders') return json([saved]);
        if (path === '/v1/payment_links') return json({ payment_links: exists ? [issuedLink] : [] });
        if (path.endsWith('/reconcile_payment_link')) return json(binding);
        throw new Error('unexpected call');
      }, {});
      const result = await fixture.invoke(fields);
      const body = await result.json();
      assert.equal(result.status, exists ? 200 : 503);
      assert.equal(body.orderId, orderId);
      if (exists) assert.equal(body.checkoutUrl, issuedLink.short_url);
      else assert.equal(body.code, 'CHECKOUT_UNCONFIRMED');
      const rpc = JSON.parse(fixture.calls.find(call => call.url.endsWith('/reserve_payment_order')).body);
      assert.deepEqual([rpc.p_user, rpc.p_recover, rpc.p_key], [userId, orderId, null]);
      assert.deepEqual(fixture.calls.filter(c => new URL(c.url).hostname === 'api.razorpay.com').map(c => c.url),
        ['https://api.razorpay.com/v1/payment_links?reference_id=' + reference]);
    }
  }
});

test('paused checkout exposes only validated owner-scoped plan conflicts without reserving anything', async () => {
  const other = { ...reservedOrder, plan_code: 'exam-90', amount_paise: 34900, duration_days: 90 };
  for (const row of [other, { ...other, user_id: orderId }, { ...other, amount_paise: 1 }]) {
    const fixture = checkoutFixture(reservedOrder, () => json([row]), {});
    const response = await fixture.invoke();
    const body = await response.json();
    assert.equal(fixture.calls.length, 3);
    assert.equal(new URL(fixture.calls.at(-1).url).searchParams.get('user_id'), 'eq.' + userId);
    if (row === other) assert.deepEqual(body.pendingOrder, { orderId, planCode: 'exam-90' });
    else assert.equal(body.pendingOrder, undefined);
  }
});

test('checkout shutdown between reservation and issuance blocks the POST and subsequent reservations', async () => {
  const app = runtime({ environment: creationOn, network: call => {
    if (call.url === serviceUrl + '/auth/v1/user') return json({ id: userId, email });
    if (call.url === cacheUrl) return json({ result: [1, 1, 60] });
    if (call.url.endsWith('/reserve_payment_order')) {
      app.variables.RAZORPAY_CHECKOUT_CREATION_ENABLED = 'false';
      return json(reservedOrder);
    }
    return json([]);
  } });
  const request = () => app.invoke('create-payment-link', { planCode: 'exam-30' }, { authorization: 'Bearer ' + token() });
  const interrupted = await request();
  assert.equal(interrupted.status, 503);
  assert.equal((await interrupted.json()).orderId, orderId);
  assert.equal((await (await request()).json()).code, 'CHECKOUT_DISABLED');
  assert.equal(app.calls.filter(c => c.url.endsWith('/reserve_payment_order')).length, 1);
  assert.equal(app.calls.some(c => new URL(c.url).hostname === 'api.razorpay.com'), false);
});

test('paused checkout still cancels the bound link and acknowledges the original order', async () => {
  let cancels = 0;
  const fixture = checkoutFixture({ ...reservedOrder, fresh: false, provider_link_id: issuedLink.id }, path => {
    if (path === '/v1/payment_links') return json({ payment_links: [cancels ? { ...issuedLink, status: 'cancelled' } : issuedLink] });
    if (path === '/v1/payment_links/' + issuedLink.id + '/cancel') { cancels++; return json({}); }
    if (path.endsWith('/reconcile_payment_link')) return json({ ...binding, status: 'cancelled' });
    throw new Error('unexpected call');
  }, { RAZORPAY_CHECKOUT_CREATION_ENABLED: 'false' });
  const response = await fixture.invoke({ cancelOrderId: orderId });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { orderId, status: 'cancelled' });
  assert.equal(cancels, 1);
  assert.equal(fixture.calls.some(call => call.url.endsWith('/payment_links/')), false);
});

test('the server controls hosted checkout amount and never accepts a client price override', async () => {
  const app = runtime({ environment: creationOn, network: call => {
    if (call.url === `${serviceUrl}/auth/v1/user`) return json({ id: userId, email });
    if (call.url === cacheUrl) return json({ result: [1, 1, 60] });
    if (call.url === `${serviceUrl}/rest/v1/rpc/reserve_payment_order`) {
      const body = JSON.parse(call.body);
      assert.equal(body.p_amount, 14_900);
      assert.equal(body.p_days, 30);
      return json(reservedOrder);
    }
    if (call.url === 'https://api.razorpay.com/v1/payment_links/') {
      const body = JSON.parse(call.body);
      assert.equal(body.amount, 14_900);
      assert.equal(body.currency, 'INR');
      assert.equal(body.notify.email, false);
      return json(issuedLink, 201);
    }
    assert.equal(call.url, `${serviceUrl}/rest/v1/rpc/reconcile_payment_link`);
    return json(binding);
  } });
  const response = await app.invoke('create-payment-link', { planCode: 'exam-30', amountPaise: 1, durationDays: 999 }, { authorization: `Bearer ${token()}` });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(Object.keys(body).sort(), ['checkoutUrl', 'expiresAt', 'orderId', 'status']);
  assert.equal(body.status, 'link_created');
});

test('lost order write response requires exact read-back and never triggers cancellation', async () => {
  const saved = { ...reservedOrder, status: 'link_created', provider_link_id: issuedLink.id, checkout_url: issuedLink.short_url };
  for (const [row, expected] of [[saved, 200], [reservedOrder, 503], [{ ...saved, provider_link_id: 'plink_Other' }, 503]]) {
    const fixture = checkoutFixture(reservedOrder, path => {
      if (path === '/v1/payment_links/') return json(issuedLink);
      if (path.endsWith('/reconcile_payment_link')) throw new Error('lost response');
      return json([row]);
    });
    const result = await fixture.invoke();
    assert.equal(result.status, expected);
    assert.equal(Boolean((await result.json()).checkoutUrl), expected === 200);
    const read = new URL(fixture.calls.at(-1).url);
    assert.equal(read.pathname, '/rest/v1/payment_orders');
    assert.equal(read.searchParams.get('user_id'), 'eq.' + userId);
    assert.equal(fixture.calls.some(c => c.method === 'PATCH' || c.url.endsWith('/cancel')), false);
  }
});

test('provider timeout, interrupted process and duplicate calls recover the original link', async () => {
  for (const fresh of [true, false]) {
    const fixture = checkoutFixture({ ...reservedOrder, fresh }, path => {
      if (path === '/v1/payment_links/') throw new Error('lost provider acknowledgement');
      if (path === '/v1/payment_links') return json({ payment_links: [issuedLink] });
      if (path.endsWith('/reconcile_payment_link')) return json(binding);
      throw new Error('unexpected operation');
    });
    const result = await fixture.invoke({ requestId: orderId });
    assert.equal(result.status, 200);
    assert.equal((await result.json()).checkoutUrl, issuedLink.short_url);
    assert.equal(fixture.calls.filter(c => c.url.endsWith('/payment_links/')).length, Number(fresh));
    assert.equal(fixture.calls.some(c => c.url.endsWith('?reference_id=' + reference)), true);
  }
});

test('only an eligible abandoned reservation with a confirmed empty lookup retries the same reference', async () => {
  for (const retry of [true, false]) {
    const fixture = checkoutFixture({ ...reservedOrder, fresh: false, retry_create: retry }, path => {
      if (path === '/v1/payment_links') return json({ payment_links: [] });
      if (path === '/v1/payment_links/') return json(issuedLink);
      return json(binding);
    });
    assert.equal((await fixture.invoke()).status, retry ? 200 : 503);
    const posts = fixture.calls.filter(c => c.url.endsWith('/payment_links/'));
    assert.deepEqual(posts.map(c => JSON.parse(c.body).reference_id), retry ? [reference] : []);
  }
});

test('settled same-plan reload returns the verification ID without provider traffic or a second grant', async () => {
  const settled = { ...reservedOrder, status: 'paid', fresh: false, provider_link_id: issuedLink.id };
  for (const change of [{}, { id: 'invalid' }, { user_id: orderId }, { plan_code: 'exam-90' },
    { duration_days: 90 }, { amount_paise: 1 }, { currency: 'USD' }, { provider_reference: 'wrong' }]) {
    const fixture = checkoutFixture({ ...settled, ...change }, () => assert.fail());
    const response = await fixture.invoke();
    const body = await response.json();
    if (!Object.keys(change).length) {
      assert.equal(response.status, 409);
      assert.deepEqual([body.code, body.orderId], ['PAYMENT_RECEIVED', orderId]);
    } else {
      assert.notEqual(body.code, 'PAYMENT_RECEIVED');
      assert.equal(body.orderId, undefined);
    }
    assert.equal(body.checkoutUrl, undefined);
    assert.deepEqual(fixture.calls.map(call => call.url), [serviceUrl + '/auth/v1/user', cacheUrl, serviceUrl + '/rest/v1/rpc/reserve_payment_order']);
  }
});

test('explicit order recovery cannot switch orders or allocate a replacement after a lost reply', async () => {
  for (const status of ['cancelled', 'expired', 'paid']) {
    const fixture = checkoutFixture({ ...reservedOrder, fresh: false, status }, () => assert.fail());
    const result = await fixture.invoke({ recoverOrderId: orderId });
    const body = await result.json();
    assert.equal(result.status, status === 'paid' ? 409 : 200);
    assert.equal(body.orderId, orderId);
    assert.equal(body.code ?? body.status, status === 'paid' ? 'PAYMENT_RECEIVED' : status);
    assert.equal(fixture.calls.length, 3);
    const rpc = JSON.parse(fixture.calls.at(-1).body);
    assert.deepEqual([rpc.p_user, rpc.p_recover, rpc.p_cancel, rpc.p_key], [userId, orderId, null, null]);
  }
  for (const change of [{ fresh: true }, { id: userId }, { user_id: orderId }, { error: 'ORDER_NOT_FOUND' }]) {
    const fixture = checkoutFixture({ ...reservedOrder, fresh: false, ...change }, () => assert.fail());
    assert.equal((await fixture.invoke({ recoverOrderId: orderId })).status, 409);
    assert.equal(fixture.calls.length, 3);
  }
  for (const fields of [{ cancelOrderId: orderId }, { requestId: orderId }, { recoverOrderId: null }]) {
    const fixture = checkoutFixture(reservedOrder, () => assert.fail());
    assert.equal((await fixture.invoke({ recoverOrderId: orderId, ...fields })).status, 400);
    assert.equal(fixture.calls.length, 2);
  }
});

test('paid checkout recovery and cancellation return the original verification ID without another provider POST', async () => {
  for (const fields of [{}, { cancelOrderId: orderId }]) {
    const fixture = checkoutFixture({ ...reservedOrder, fresh: false }, path => {
      if (path === '/v1/payment_links') return json({ payment_links: [{ ...issuedLink, status: 'paid', amount_paid: issuedLink.amount }] });
      if (path.endsWith('/reconcile_payment_link')) return json({ ...binding, status: 'paid' });
      assert.fail('Unexpected request');
    });
    const response = await fixture.invoke(fields);
    assert.equal(response.status, 409);
    const body = await response.json();
    assert.deepEqual([body.code, body.orderId, body.checkoutUrl], ['PAYMENT_RECEIVED', orderId, undefined]);
    assert.deepEqual(fixture.calls.filter(c => c.url.includes('/v1/payment_links')).map(c => c.method ?? 'GET'), ['GET']);
  }
});

test('unconfirmed cancellation keeps the order recoverable when the original provider link appears late', async () => {
  let visible = false;
  const fixture = checkoutFixture({ ...reservedOrder, fresh: false, retry_create: true }, path => {
    if (path === '/v1/payment_links') return json({ payment_links: visible ? [issuedLink] : [] });
    if (path.endsWith('/reconcile_payment_link')) return json(binding);
    assert.fail('Unexpected request');
  });
  const cancel = await fixture.invoke({ cancelOrderId: orderId });
  assert.equal(cancel.status, 503);
  const body = await cancel.json();
  assert.deepEqual([body.code, body.orderId], ['CHECKOUT_UNCONFIRMED', orderId]);
  assert.equal(fixture.calls.some(c => c.url.endsWith('/reconcile_payment_link')), false);
  visible = true;
  const retry = await fixture.invoke({ recoverOrderId: orderId });
  assert.equal(retry.status, 200);
  const recovered = await retry.json();
  assert.deepEqual([recovered.orderId, recovered.checkoutUrl], [orderId, issuedLink.short_url]);
  const calls = fixture.calls.filter(c => c.url.includes('/v1/payment_links'));
  assert.equal(calls.length, 2);
  assert.ok(calls.every(c => (c.method ?? 'GET') === 'GET' && c.url.endsWith('?reference_id=' + reference)));
});

test('untrusted, inconsistent or ambiguous provider records cannot be handed out or cancelled', async () => {
  for (const links of [[issuedLink, issuedLink], [{ ...issuedLink, notes: {} }], [{ ...issuedLink, amount: 1 }],
    [{ ...issuedLink, currency: 'USD' }], [{ ...issuedLink, reference_id: 'other' }], null]) {
    const fixture = checkoutFixture({ ...reservedOrder, fresh: false, retry_create: true }, () => json({ payment_links: links }));
    assert.equal((await fixture.invoke({ cancelOrderId: orderId })).status, 503);
    assert.equal(fixture.calls.at(-1).url.endsWith('?reference_id=' + reference), true);
    assert.equal(fixture.calls.some(c => c.url.endsWith('/cancel') || c.url.endsWith('/reconcile_payment_link')), false);
  }
});

test('plan switch discloses only the owner’s pending order and never creates a replacement on conflict', async () => {
  const conflict = { ...reservedOrder, error: 'PENDING_CHECKOUT', duration_days: 30, fresh: false };
  for (const change of [{}, { user_id: orderId }, { amount_paise: 1 }, { currency: 'USD' },
    { duration_days: 90 }, { plan_code: 'institution' }, { id: 'invalid' }]) {
    const fixture = checkoutFixture({ ...conflict, ...change }, () => assert.fail());
    const response = await fixture.invoke({ planCode: 'exam-90' });
    assert.equal(response.status, 409);
    const body = await response.json();
    assert.deepEqual(body.pendingOrder, Object.keys(change).length ? undefined : { orderId, planCode: 'exam-30' });
    assert.equal(body.code, Object.keys(change).length ? 'CHECKOUT_CONFLICT' : 'PENDING_CHECKOUT');
    assert.equal(body.user_id, undefined);
    assert.equal(body.provider_reference, undefined);
    assert.equal(fixture.calls.length, 3);
  }
});

test('cancellation retries return the recorded result without provider traffic only for the matching order', async () => {
  const saved = { ...reservedOrder, status: 'cancelled', fresh: false, provider_link_id: issuedLink.id };
  for (const change of [{}, { user_id: orderId }, { id: userId }, { amount_paise: 1 },
    { currency: 'USD' }, { plan_code: 'exam-90' }, { provider_reference: 'wrong' }, { status: 'paid' }]) {
    const fixture = checkoutFixture({ ...saved, ...change }, () => assert.fail());
    const response = await fixture.invoke({ cancelOrderId: orderId });
    if (Object.keys(change).length) assert.notEqual(response.status, 200);
    else {
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { orderId, status: 'cancelled' });
    }
    assert.equal(fixture.calls.length, 3);
  }
  const ordinary = checkoutFixture(saved, () => assert.fail());
  assert.equal((await ordinary.invoke()).status, 409);
});

test('plan switch waits for recorded cancellation before a new checkout and tolerates a lost reply', async () => {
  const nextId = '33333333-3333-4333-8333-333333333333';
  const replacement = { ...reservedOrder, id: nextId, plan_code: 'exam-90', amount_paise: 34900, duration_days: 90,
    provider_reference: 'by_' + nextId.replaceAll('-', '') };
  let recorded = false;
  let cancelled = false;
  let creates = 0;
  let cancels = 0;
  const app = runtime({ environment: creationOn, network: call => {
    if (call.url === serviceUrl + '/auth/v1/user') return json({ id: userId, email });
    if (call.url === cacheUrl) return json({ result: [1, 1, 60] });
    if (call.url.endsWith('/rpc/reserve_payment_order')) {
      const args = JSON.parse(call.body);
      assert.equal(args.p_user, userId);
      if (args.p_cancel) {
        assert.deepEqual([args.p_cancel, args.p_plan, args.p_amount], [orderId, 'exam-30', 14900]);
        return json({ ...reservedOrder, fresh: false, status: recorded ? 'cancelled' : 'link_created' });
      }
      assert.deepEqual([args.p_plan, args.p_amount, args.p_days], ['exam-90', 34900, 90]);
      return json(recorded ? replacement : { ...reservedOrder, error: 'PENDING_CHECKOUT', duration_days: 30 });
    }
    if (call.url.endsWith('?reference_id=' + reference)) {
      return json({ payment_links: [{ ...issuedLink, status: cancelled ? 'cancelled' : 'created' }] });
    }
    if (call.url.endsWith('/plink_Synthetic/cancel')) {
      cancels++;
      cancelled = true;
      return json({});
    }
    if (call.url.endsWith('/rpc/reconcile_payment_link')) {
      const args = JSON.parse(call.body);
      if (args.p_status === 'cancelled') {
        assert.ok(cancelled);
        recorded = true;
        return json({ ...binding, status: 'cancelled' });
      }
      return json({ id: nextId, link: 'plink_Replacement', status: 'link_created' });
    }
    assert.equal(call.url, 'https://api.razorpay.com/v1/payment_links/');
    assert.ok(recorded);
    creates++;
    const payload = JSON.parse(call.body);
    return json({ ...issuedLink, ...payload, id: 'plink_Replacement' });
  } });
  const request = body => app.invoke('create-payment-link', body, { authorization: 'Bearer ' + token() });
  const selected = { planCode: 'exam-90' };
  const conflict = await request(selected);
  assert.equal(conflict.status, 409);
  const { pendingOrder } = await conflict.json();
  const cancel = { planCode: pendingOrder.planCode, cancelOrderId: pendingOrder.orderId };
  assert.equal((await request(cancel)).status, 200); // discard first response body
  assert.deepEqual(await (await request(cancel)).json(), { orderId, status: 'cancelled' });
  assert.deepEqual([cancels, creates], [1, 0]);
  assert.equal((await (await request(selected)).json()).orderId, nextId);
  assert.deepEqual([cancels, creates], [1, 1]);
});

test('cancellation acknowledges an exact webhook commit when provider read-back lags or fails', async () => {
  const pending = { ...reservedOrder, fresh: false, status: 'link_created', provider_link_id: issuedLink.id };
  const committed = { ...pending, status: 'cancelled', checkout_url: null };
  for (const [lookup, row, expected] of [
    ['stale', committed, 200], ['timeout', committed, 200], ['empty', committed, 200],
    ['stale', pending, 503], ['timeout', null, 503], ['empty', { ...committed, status: 'paid' }, 503],
    ['stale', { ...committed, provider_link_id: 'plink_Other' }, 503],
    ['stale', { ...committed, provider_reference: 'other' }, 503],
    ['stale', { ...committed, checkout_url: issuedLink.short_url }, 503],
  ]) {
    let cancelled = false;
    const fixture = checkoutFixture(pending, path => {
      if (path === '/v1/payment_links/' + issuedLink.id + '/cancel') {
        cancelled = true; // webhook commits before checkout can observe the provider's new status
        throw new Error('lost acknowledgement');
      }
      if (path === '/v1/payment_links') {
        if (cancelled && lookup === 'timeout') throw new Error('lookup timeout');
        return json({ payment_links: cancelled && lookup === 'empty' ? [] : [issuedLink] });
      }
      if (path === '/rest/v1/payment_orders' && cancelled) return json(row ? [row] : []);
      throw new Error('unexpected action');
    });
    const result = await fixture.invoke({ cancelOrderId: orderId });
    const body = await result.json();
    assert.equal(result.status, expected, lookup);
    if (expected === 200) assert.deepEqual(body, { orderId, status: 'cancelled' });
    else assert.equal(body.code, 'CHECKOUT_UNCONFIRMED');
    const read = new URL(fixture.calls.at(-1).url);
    assert.equal(read.pathname, '/rest/v1/payment_orders');
    assert.equal(read.searchParams.get('id'), 'eq.' + orderId);
    assert.equal(read.searchParams.get('user_id'), 'eq.' + userId);
    const links = 'https://api.razorpay.com/v1/payment_links';
    const lookupUrl = links + '?reference_id=' + reference;
    assert.deepEqual(fixture.calls.map(c => c.url), [
      serviceUrl + '/auth/v1/user', cacheUrl, serviceUrl + '/rest/v1/rpc/reserve_payment_order',
      lookupUrl, links + '/' + issuedLink.id + '/cancel', lookupUrl,
      serviceUrl + '/rest/v1/payment_orders' + read.search,
    ]);
  }
});

test('conflicting cancellation lookups cannot fall back to a stored acknowledgement', async () => {
  for (const links of [[issuedLink, issuedLink], [{ ...issuedLink, id: 'plink_Other' }], [{ ...issuedLink, amount: 1 }]]) {
    let cancelled = false;
    const fixture = checkoutFixture({ ...reservedOrder, fresh: false }, path => {
      if (path.endsWith('/cancel')) { cancelled = true; return json({}); }
      return json({ payment_links: cancelled ? links : [issuedLink] });
    });
    const response = await fixture.invoke({ cancelOrderId: orderId });
    assert.equal(response.status, 503);
    assert.equal(cancelled, true);
    assert.equal(fixture.calls.some(c => c.url.includes('/payment_orders?')), false);
  }
});

test('cancellation is confirmed from provider state, even after transport loss', async () => {
  for (const status of ['created', 'cancelled', 'expired', 'paid']) {
    let attempts = 0;
    const fixture = checkoutFixture({ ...reservedOrder, fresh: false }, path => {
      if (path.endsWith('/cancel')) { attempts++; throw new Error('timeout'); }
      if (path === '/v1/payment_links') return json({ payment_links: [attempts
        ? { ...issuedLink, status, amount_paid: status === 'paid' ? 14900 : 0 } : issuedLink] });
      return json({ ...binding, status });
    });
    const result = await fixture.invoke({ cancelOrderId: orderId });
    assert.equal(attempts, 1);
    assert.equal(result.status, { created: 503, cancelled: 200, expired: 200, paid: 409 }[status]);
    const body = await result.json();
    assert.equal(body.checkoutUrl, undefined);
    if (result.status === 200) assert.deepEqual(body, { orderId, status });
  }
});

test('permanent checkout guard blocks provider I/O and mismatched keys cannot cancel', async () => {
  for (const code of ['ALREADY_PERMANENT_PRO', 'ALREADY_PERMANENT_INSTITUTION']) {
    const denied = checkoutFixture({ error: code }, () => assert.fail());
    const response = await denied.invoke();
    assert.equal(response.status, 409);
    assert.equal((await response.json()).code, code);
    assert.deepEqual(denied.calls.map(c => c.url), [serviceUrl + '/auth/v1/user', cacheUrl, serviceUrl + '/rest/v1/rpc/reserve_payment_order']);
  }
  const fixture = checkoutFixture(reservedOrder, () => assert.fail());
  assert.equal((await fixture.invoke({ requestId: orderId, cancelOrderId: orderId })).status, 400);
  assert.deepEqual(fixture.calls.map(c => c.url), [serviceUrl + '/auth/v1/user', cacheUrl]);
});

test('signed webhook requires a matching paid settlement and retries an unconfirmed transaction', async () => {
  for (const [change, expected] of [[{ currency: 'USD' }, 400], [{ amount_paid: 1 }, 400],
    [{ status: 'created' }, 400], [{}, 500], [{}, 200]]) {
    const entity = { ...issuedLink, status: 'paid', amount_paid: 14900, ...change };
    const body = JSON.stringify({ event: 'payment_link.paid', payload: { payment_link: { entity } } });
    const signature = createHmac('sha256', syntheticEnvironment.RAZORPAY_WEBHOOK_SECRET).update(body).digest('hex');
    const app = runtime({ network: call => {
      if (call.url.includes('payment_events?')) return json([{ provider_event_id: 'evt_fixture' }]);
      if (expected === 500) throw new Error('lost commit acknowledgement');
      return json({ ...binding, status: 'paid' });
    } });
    const response = await app.invoke('razorpay-webhook', body, { headers: {
      'X-Razorpay-Signature': signature, 'X-Razorpay-Event-Id': 'evt_fixture',
    } });
    assert.equal(response.status, expected);
    const settlements = app.calls.filter(c => c.url.endsWith('/rpc/reconcile_payment_link'));
    assert.equal(settlements.length, expected === 400 ? 0 : 1);
    if (settlements.length) {
      const args = JSON.parse(settlements[0].body);
      assert.equal(args.p_hash, createHash('sha256').update(body).digest('hex'));
      assert.equal(args.p_event, 'evt_fixture');
      assert.equal(args.p_paid, 14900);
    }
  }
});

test('browser catalogue and server purchase plans retain the same individual IDs and INR prices', () => {
  const payment = runtime().load('supabase/functions/_shared/payment.ts');
  const source = readFileSync(new URL('../experiences/workstation/src/domain/billing/plan-catalog.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, { exports }, { timeout: 1000 });
  const individual = exports.DEVELOPMENT_PLAN_CATALOG.filter(plan => plan.id !== 'institution');
  assert.deepEqual(plain(individual.map(plan => plan.id).sort()), Object.keys(payment.PURCHASE_PLANS).sort());
  for (const plan of individual) {
    assert.equal(plan.priceLabel, `₹${payment.PURCHASE_PLANS[plan.id].amountPaise / 100}`);
    assert.equal(plan.name, payment.PURCHASE_PLANS[plan.id].name);
  }
  assert.equal(payment.isPurchasePlanId('__proto__'), false);
  assert.deepEqual(plain(Object.values(payment.PURCHASE_PLANS).map(plan => plan.durationDays)), [30, 90, 365]);
});

test('webhook rejects missing, malformed and mismatched signatures before accessing the ledger', async () => {
  const app = runtime();
  const body = JSON.stringify({ event: 'payment_link.paid' });
  for (const headers of [{}, { 'X-Razorpay-Signature': 'wrong' }, { 'X-Razorpay-Signature': '0'.repeat(64), 'X-Razorpay-Event-Id': 'synthetic-event' }]) {
    assert.equal((await app.invoke('razorpay-webhook', body, { headers })).status, 401);
  }
  assert.equal(app.calls.length, 0);
});

test('a signed already-processed webhook returns duplicate without repeating entitlement activation', async () => {
  const body = JSON.stringify({ event: 'payment_link.paid', payload: { payment_link: { entity: { id: 'synthetic-link', reference_id: 'synthetic-reference' } } } });
  const signature = createHmac('sha256', syntheticEnvironment.RAZORPAY_WEBHOOK_SECRET).update(body).digest('hex');
  const app = runtime({ network: async call => {
    if (call.method === 'POST') {
      assert.ok(call.url.includes('/payment_events?on_conflict='));
      return json([]);
    }
    assert.ok(call.url.includes('/payment_events?select=payload_hash,processed_at&'));
    const hash = Buffer.from(await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode(body))).toString('hex');
    return json([{ payload_hash: hash, processed_at: '2026-01-01T00:00:00Z' }]);
  } });
  const response = await app.invoke('razorpay-webhook', body, { headers: { 'X-Razorpay-Signature': signature, 'X-Razorpay-Event-Id': 'synthetic-event' } });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { received: true, duplicate: true });
  assert.equal(app.calls.length, 2);
  assert.equal(app.calls.some(call => call.url.includes('/activate_paid_plan')), false);
});

test('retired username endpoint remains a rate-limited compatibility tombstone', async () => {
  const app = runtime(otpNetwork());
  const response = await app.invoke('login-with-username', { username: 'learner', password: 'unused' });
  assert.equal(response.status, 410);
  assert.deepEqual(await response.json(), { error: 'Password login is disabled. Request an email code instead.' });
  assert.equal(app.sdkCalls.length, 0);
  assert.equal(app.calls.every(call => call.url === cacheUrl), true);
});

function streamedRequest(chunks, { headers = {}, onRead = () => {}, onCancel = () => {} } = {}) {
  let index = 0;
  return new Request('https://edge.example.invalid/streamed', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, duplex: 'half',
    body: new ReadableStream({
      pull(controller) {
        onRead();
        if (index === chunks.length) controller.close();
        else controller.enqueue(chunks[index++]);
      },
      cancel: onCancel,
    }, { highWaterMark: 0 }),
  });
}

test('all JSON consumers reject malformed, null, array and scalar roots before business mutations', async t => {
  for (const name of ['request-email-otp', 'verify-email-otp', 'register-device', 'translate-text', 'create-payment-link', 'payment-status']) {
    await t.test(name, async () => {
      const app = runtime({ environment: { GOOGLE_CLOUD_TRANSLATE_KEY: 'synthetic-provider-only' }, network: accountNetwork() });
      for (const body of ['null', '[]', '12', '"scalar"', '{']) {
        assert.equal((await app.invoke(name, body, { authorization: `Bearer ${token()}` })).status, 400);
      }
      assert.equal(app.sdkCalls.length, 0);
      assert.equal(app.calls.some(call => /\/rpc\/|\/payment_orders|api\.brevo|api\.razorpay|translation\.googleapis/.test(call.url)), false);
    });
  }
});

test('control request limits count streamed UTF-8 bytes and ignore a lying small Content-Length', async () => {
  const bytes = new TextEncoder().encode(JSON.stringify({ ...otpRequest, padding: 'न'.repeat(6000) }));
  assert.ok(bytes.length > 16 * 1024);
  for (const headers of [{}, { 'Content-Length': '1' }]) {
    let reads = 0;
    let cancelled = false;
    const request = streamedRequest([bytes.slice(0, 9000), bytes.slice(9000), new Uint8Array(9000)], {
      headers, onRead: () => reads++, onCancel: () => { cancelled = true; },
    });
    const app = runtime();
    const response = await app.invokeRequest('request-email-otp', request);
    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), { error: 'Request body is too large' });
    assert.equal(reads, 2);
    assert.equal(cancelled, true);
    assert.equal(app.calls.length, 0);
  }
});

test('declared oversize bodies are rejected before reading and an exact-size valid body remains accepted', async () => {
  let reads = 0;
  const oversized = streamedRequest([], { headers: { 'Content-Length': String(16 * 1024 + 1) }, onRead: () => reads++ });
  assert.equal((await runtime().invokeRequest('request-email-otp', oversized)).status, 413);
  assert.equal(reads, 0);
  const base = JSON.stringify({ ...otpRequest, padding: '' });
  const body = JSON.stringify({ ...otpRequest, padding: 'x'.repeat(16 * 1024 - new TextEncoder().encode(base).length) });
  assert.equal(new TextEncoder().encode(body).length, 16 * 1024);
  const app = runtime(otpNetwork());
  assert.equal((await app.invoke('request-email-otp', body)).status, 202);
});

test('translation accepts its 5000-character Unicode contract within the larger byte budget and rejects excess bytes', async () => {
  const unicode = JSON.stringify(translationRequest).replace('Hello', '\\u0928'.repeat(5000));
  assert.ok(new TextEncoder().encode(unicode).length > 16 * 1024);
  let providers = 0;
  const app = runtime({ environment: { GOOGLE_CLOUD_TRANSLATE_KEY: 'synthetic-provider-only' }, network: accountNetwork({ onward: call => {
    assert.equal(JSON.parse(call.body).q.length, 5000);
    providers++;
    return json({ data: { translations: [{ translatedText: 'नमस्ते' }] } });
  } }) });
  assert.equal((await app.invoke('translate-text', unicode, { authorization: `Bearer ${token()}` })).status, 200);
  const tooLarge = JSON.stringify({ ...translationRequest, padding: 'x'.repeat(64 * 1024) });
  assert.equal((await app.invoke('translate-text', tooLarge, { authorization: `Bearer ${token()}` })).status, 413);
  assert.equal(providers, 1);
});

test('webhook rejects invalid authentication headers before pulling any request bytes', async () => {
  for (const headers of [{}, { 'X-Razorpay-Signature': 'bad' }, { 'X-Razorpay-Signature': '0'.repeat(64) }]) {
    let reads = 0;
    const request = streamedRequest([new Uint8Array(1024 * 1024 + 1)], { headers, onRead: () => reads++ });
    const app = runtime();
    assert.equal((await app.invokeRequest('razorpay-webhook', request)).status, 401);
    assert.equal(reads, 0);
    assert.equal(app.calls.length, 0);
  }
});

test('webhook caps actual streamed bytes before HMAC/JSON or ledger operations', async () => {
  const headers = { 'X-Razorpay-Signature': '0'.repeat(64), 'X-Razorpay-Event-Id': 'synthetic-large-event', 'Content-Length': '1' };
  const request = streamedRequest([new Uint8Array(1024 * 1024), new Uint8Array(1)], { headers });
  const app = runtime();
  assert.equal((await app.invokeRequest('razorpay-webhook', request)).status, 413);
  assert.equal(app.calls.length, 0);
});

test('webhook verifies exact raw Unicode/whitespace bytes split across UTF-8 boundaries', async () => {
  const text = '  ' + JSON.stringify({ event: 'payment_link.paid', note: 'नमस्ते 😀', payload: { payment_link: { entity: { id: 'synthetic-link', reference_id: 'synthetic-reference' } } } }) + '\n';
  const bytes = new TextEncoder().encode(text);
  const signature = createHmac('sha256', syntheticEnvironment.RAZORPAY_WEBHOOK_SECRET).update(bytes).digest('hex');
  const payloadHash = Buffer.from(await webcrypto.subtle.digest('SHA-256', bytes)).toString('hex');
  const app = runtime({ network: call => {
    if (call.method === 'POST') {
      assert.equal(JSON.parse(call.body).payload_hash, payloadHash);
      return json([]);
    }
    return json([{ payload_hash: payloadHash, processed_at: '2026-01-01T00:00:00Z' }]);
  } });
  const request = streamedRequest(Array.from(bytes, byte => new Uint8Array([byte])), {
    headers: { 'X-Razorpay-Signature': signature, 'X-Razorpay-Event-Id': 'synthetic-unicode-event' },
  });
  const response = await app.invokeRequest('razorpay-webhook', request);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { received: true, duplicate: true });
  assert.equal(app.calls.length, 2);
});

test('stalled and empty-chunk streams cannot hold a public OTP handler open beyond its body deadline', async t => {
  await t.test('stalled transport', async () => {
    let cancelled = false;
    const request = new Request('https://edge.example.invalid/stalled', {
      method: 'POST', duplex: 'half', body: new ReadableStream({ pull() {}, cancel() { cancelled = true; } }, { highWaterMark: 0 }),
    });
    const app = runtime({ abortSignal: { timeout: () => AbortSignal.timeout(1) } });
    const keepAlive = setTimeout(() => {}, 100);
    try {
      assert.equal((await app.invokeRequest('request-email-otp', request)).status, 400);
      assert.equal(cancelled, true);
      assert.equal(app.calls.length, 0);
    } finally { clearTimeout(keepAlive); }
  });
  await t.test('resolved empty chunks cannot starve the abort event', async () => {
    let ticks = 0;
    let reads = 0;
    let cancelled = false;
    const request = new Request('https://edge.example.invalid/empty-chunks', {
      method: 'POST', duplex: 'half', body: new ReadableStream({
        pull(controller) { reads++; controller.enqueue(new Uint8Array()); },
        cancel() { cancelled = true; },
      }, { highWaterMark: 0 }),
    });
    const app = runtime({ bodyClock: { now: () => ticks++ * 2500 } });
    assert.equal((await app.invokeRequest('request-email-otp', request)).status, 400);
    assert.equal(cancelled, true);
    assert.ok(reads <= 2);
    assert.equal(app.calls.length, 0);
  });
});

test('malformed central limiter decisions never grant OTP sends or service-role registration', async t => {
  const malformed = [null, {}, [1], [1, 0, 60], [1, 1, -1], [1, 1, 999999], [1, 'NaN', 60], ['true', 1, 60], [1, 999999, 60]];
  for (const name of ['request-email-otp', 'register-device']) {
    await t.test(name, async () => {
      for (const result of malformed) {
        const otp = name === 'request-email-otp';
        const normal = otp ? otpNetwork().network : accountNetwork();
        let targets = 0;
        const record = call => {
          if (call.url === cacheUrl) {
            const command = JSON.parse(call.body);
            if (command[0] === 'EVAL' && command[2] === 1) {
              targets++;
              return json({ result });
            }
          }
          return normal(call);
        };
        const app = runtime({ network: record });
        const response = await app.invoke(name, name === 'request-email-otp' ? otpRequest : { deviceHash }, { authorization: `Bearer ${token()}` });
        assert.equal(targets, 1);
        assert.equal(response.status, 503);
        assert.deepEqual(await response.json(), { error: 'Service temporarily unavailable' });
        assert.equal(app.calls.filter(call => call.url === siteverify).length, otp ? 1 : 0);
        assert.equal(app.calls.some(call => /api\.brevo|\/rpc\//.test(call.url)), false);
        assert.equal(app.sdkCalls.length, 0);
      }
    });
  }
});

test('integer-string central limiter results retain the existing Redis protocol compatibility', async () => {
  const fake = otpNetwork();
  const app = runtime({ network: call => {
    if (call.url === cacheUrl) {
      const command = JSON.parse(call.body);
      if (command[0] === 'EVAL' && command[2] === 1) return json({ result: ['1', String(command[4]), String(command[6])] });
    }
    return fake.network(call);
  } });
  assert.equal((await app.invoke('request-email-otp', otpRequest)).status, 202);
  assert.equal(fake.messages.length, 1);
});

function deadlineProbe(onCall) {
  const records = new Map();
  const abortSignal = {
    timeout(milliseconds) {
      const controller = new AbortController();
      records.set(controller.signal, { milliseconds, controller });
      return controller.signal;
    },
    any: AbortSignal.any,
  };
  const stall = (call, milliseconds) => {
    const deadline = records.get(call.signal);
    assert.ok(deadline, 'the actual source must attach a deadline signal');
    assert.equal(deadline.milliseconds, milliseconds);
    onCall?.(call);
    return new Promise((resolve, reject) => {
      call.signal.addEventListener('abort', () => reject(new Error('Synthetic upstream deadline')), { once: true });
      queueMicrotask(() => deadline.controller.abort());
    });
  };
  return { records, abortSignal, stall };
}

test('OTP cache and sender deadline failures stay closed without issuing a challenge', async t => {
  for (const stalled of ['central limiter', 'OTP cache', 'Brevo sender']) {
    await t.test(stalled, async () => {
      const fake = otpNetwork();
      const probe = deadlineProbe();
      const app = runtime({ abortSignal: probe.abortSignal, network: call => {
        if (stalled === 'Brevo sender' && call.url === 'https://api.brevo.com/v3/smtp/email') return probe.stall(call, 20_000);
        if (call.url === cacheUrl) {
          const operation = JSON.parse(call.body)[0];
          if ((stalled === 'central limiter' && operation === 'EVAL') || (stalled === 'OTP cache' && operation === 'SET')) return probe.stall(call, 10_000);
        }
        return fake.network(call);
      } });
      const response = await app.invoke('request-email-otp', otpRequest);
      assert.equal(response.status, 503);
      const body = await response.json();
      assert.equal(Object.hasOwn(body, 'challengeId'), false);
      assert.equal(JSON.stringify(body).includes('Synthetic'), false);
      assert.equal(app.sdkCalls.length, 0);
      if (stalled === 'Brevo sender') {
        assert.ok(fake.commands.some(command => command[0] === 'DEL'));
        assert.equal([...fake.store.keys()].some(key => key.startsWith('otp:challenge:')), false);
      } else assert.equal(fake.messages.length, 0);
    });
  }
});

test('billing and webhook transport deadlines return only safe failures without activation', async t => {
  const webhookText = JSON.stringify({ event: 'payment_link.paid', payload: { payment_link: { entity: { id: 'synthetic-link', reference_id: 'synthetic-reference' } } } });
  const signature = createHmac('sha256', syntheticEnvironment.RAZORPAY_WEBHOOK_SECRET).update(webhookText).digest('hex');
  for (const fixture of [
    { name: 'payment-status', path: '/auth/v1/user', expected: 503, milliseconds: 10_000 },
    { name: 'payment-status', path: '/rest/v1/payment_orders', expected: 500, milliseconds: 10_000 },
    { name: 'create-payment-link', path: '/v1/payment_links/', expected: 503, milliseconds: 20_000 },
    { name: 'razorpay-webhook', path: '/rest/v1/payment_events', expected: 500, milliseconds: 10_000 },
  ]) {
    await t.test(`${fixture.name}:${fixture.path}`, async () => {
      const probe = deadlineProbe();
      const app = runtime({ environment: fixture.name === 'create-payment-link' ? creationOn : {}, abortSignal: probe.abortSignal, network: call => {
        const pathname = new URL(call.url).pathname;
        if (pathname === fixture.path) return probe.stall(call, fixture.milliseconds);
        if (pathname === '/auth/v1/user') return json({ id: userId, email });
        if (call.url === cacheUrl) return json({ result: [1, 1, 60] });
        if (pathname === '/rest/v1/rpc/reserve_payment_order') return json(reservedOrder);
        if (pathname === '/v1/payment_links') return json({ payment_links: [] });
        assert.fail('unexpected network operation');
      } });
      const response = await app.invoke(fixture.name, fixture.name === 'razorpay-webhook' ? webhookText : { orderId, planCode: 'exam-30' }, {
        authorization: `Bearer ${token()}`,
        headers: { 'X-Razorpay-Signature': signature, 'X-Razorpay-Event-Id': 'synthetic-deadline-event' },
      });
      assert.equal(response.status, fixture.expected);
      assert.ok(app.calls.some(call => new URL(call.url).pathname === fixture.path));
      assert.equal(JSON.stringify(await response.json()).includes('Synthetic'), false);
      assert.equal(app.calls.some(call => call.url.includes('/activate_paid_plan')), false);
    });
  }
});

test('OTP admin SDK requests use a bounded fetch and preserve a supplied abort signal', async () => {
  const fake = otpNetwork();
  const probe = deadlineProbe();
  let sdkSignal;
  const app = runtime({ abortSignal: probe.abortSignal, network: call => {
    if (call.url === 'https://sdk.example.invalid/probe') {
      sdkSignal = call.signal;
      return new Promise((resolve, reject) => {
        call.signal.addEventListener('abort', () => reject(new Error('Synthetic SDK cancellation')), { once: true });
      });
    }
    return fake.network(call);
  }, sdk: () => ({ auth: { admin: {
    createUser: async () => ({ error: null }),
    generateLink: async () => ({ data: { properties: { hashed_token: 'synthetic-session-reference' } }, error: null }),
  } } }) });
  const requested = await (await app.invoke('request-email-otp', { ...otpRequest, intent: 'create', username: 'learner', captchaToken: 'fixture-create' })).json();
  assert.equal((await app.invoke('verify-email-otp', { email, challengeId: requested.challengeId, otp: fake.messages[0].subject.slice(0, 6) })).status, 200);
  const sdkFetch = app.sdkCalls[0][2].global.fetch;
  const external = new AbortController();
  const pending = sdkFetch('https://sdk.example.invalid/probe', { signal: external.signal });
  assert.ok(sdkSignal instanceof AbortSignal);
  external.abort(new Error('Synthetic caller cancellation'));
  await assert.rejects(pending, /Synthetic SDK cancellation/);
  assert.equal(sdkSignal.reason, external.signal.reason);
  const deadlinePending = sdkFetch('https://sdk.example.invalid/probe');
  const sdkDeadline = probe.records.get(sdkSignal);
  assert.equal(sdkDeadline.milliseconds, 10_000);
  sdkDeadline.controller.abort();
  await assert.rejects(deadlinePending, /Synthetic SDK cancellation/);
});

const emailHealthSecret = 'synthetic-maintenance-header-' + 'not-real'.repeat(6);
const emailHealthHeaders = { 'x-email-health-secret': emailHealthSecret };
const emailHealthProvider = 'https://api.brevo.com/v3/account';
const emailHealthRecorder = `${serviceUrl}/rest/v1/rpc/record_email_provider_health`;

function emailHealthFixture({ providerStatus = 200, recordStatus = 204, limiterResult = [1, 1, 3600],
  environment = {}, intercept, abortSignal = AbortSignal, createHttpClient } = {}) {
  const records = [];
  let providerBodyReads = 0;
  let providerBodyCancellations = 0;
  const app = runtime({ environment: { EMAIL_HEALTH_SECRET: emailHealthSecret, ...environment }, abortSignal, createHttpClient, network: async call => {
    const intercepted = intercept?.(call);
    if (intercepted !== undefined) return intercepted;
    if (call.url === cacheUrl) {
      const command = JSON.parse(call.body);
      assert.equal(command[0], 'EVAL');
      assert.deepEqual(command.slice(2), [1, 'rate:email-health:backend-maintenance', 1, 6, 3600]);
      return json({ result: limiterResult });
    }
    if (call.url === emailHealthProvider) {
      assert.equal(call.method, 'GET');
      assert.equal(call.redirect, 'error');
      assert.equal(call.headers['api-key'], 'synthetic-provider-token');
      assert.equal(call.headers.Accept, 'application/json');
      assert.equal(call.body, undefined);
      return {
        status: providerStatus,
        json() { providerBodyReads++; throw new Error('Must not inspect synthetic-private-account-data'); },
        text() { providerBodyReads++; throw new Error('Must not inspect synthetic-private-tracker-secret'); },
        body: { cancel() { providerBodyCancellations++; return new Promise(() => undefined); } },
      };
    }
    if (call.url === emailHealthRecorder) {
      assert.equal(call.method, 'POST');
      assert.equal(call.redirect, 'error');
      assert.equal(call.headers.apikey, syntheticEnvironment.SUPABASE_SERVICE_ROLE_KEY);
      assert.equal(call.headers.Authorization, `Bearer ${syntheticEnvironment.SUPABASE_SERVICE_ROLE_KEY}`);
      const record = JSON.parse(call.body);
      assert.deepEqual(Object.keys(record).sort(), ['p_http_status', 'p_status']);
      records.push(record);
      return recordStatus === 204 ? new Response(null, { status: 204 }) : json({ error: 'synthetic-private-database-detail' }, recordStatus);
    }
    assert.fail('email health must use only the intercepted limiter, account probe and status RPC');
  } });
  return { app, records, bodyReads: () => providerBodyReads, bodyCancellations: () => providerBodyCancellations };
}

test('private email health does not accept methods, browser preflight or bearer-only authentication', async t => {
  for (const method of ['GET', 'OPTIONS', 'DELETE']) {
    await t.test(method, async () => {
      const fixture = emailHealthFixture();
      const response = await fixture.app.invoke('email-health', {}, { method, headers: emailHealthHeaders });
      assert.equal(response.status, 405);
      assert.equal(response.headers.has('Access-Control-Allow-Origin'), false);
      assert.equal(response.headers.has('Access-Control-Allow-Headers'), false);
      assert.equal(fixture.app.calls.length, 0);
    });
  }
  for (const supplied of ['', 'short', 'x'.repeat(emailHealthSecret.length), 'x'.repeat(257)]) {
    const fixture = emailHealthFixture();
    const response = await fixture.app.invoke('email-health', {}, {
      authorization: `Bearer ${token()}`, headers: { 'x-email-health-secret': supplied },
    });
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: 'Unauthorized' });
    assert.equal(fixture.app.calls.length, 0);
  }
});

test('email health rejects missing or invalid authentication configuration before network calls', async t => {
  for (const expected of [undefined, '', ' ', 'short', 'x'.repeat(257)]) {
    await t.test(String(expected?.length ?? 'missing'), async () => {
      const fixture = emailHealthFixture({ environment: { EMAIL_HEALTH_SECRET: expected } });
      const response = await fixture.app.invoke('email-health', {}, { headers: emailHealthHeaders });
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { error: 'Email health monitoring is unavailable' });
      assert.equal(fixture.app.calls.length, 0);
    });
  }
});

test('email health rejects private request data, malformed JSON and oversized streamed bodies before onward calls', async t => {
  for (const body of ['null', '[]', '{', { email: 'never-send@example.test' }, { action: 'send' }]) {
    await t.test(JSON.stringify(body), async () => {
      const fixture = emailHealthFixture();
      const response = await fixture.app.invoke('email-health', body, { headers: emailHealthHeaders });
      assert.equal(response.status, 400);
      assert.deepEqual(await response.json(), { error: 'Invalid request' });
      assert.equal(fixture.app.calls.length, 0);
    });
  }
  const fixture = emailHealthFixture();
  const request = streamedRequest([new Uint8Array(16 * 1024), new Uint8Array(1)], {
    headers: { ...emailHealthHeaders, 'Content-Length': '1' },
  });
  const response = await fixture.app.invokeRequest('email-health', request);
  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), { error: 'Invalid request' });
  assert.equal(fixture.app.calls.length, 0);
});

test('email health never reads request bytes before authenticating its private header', async () => {
  let reads = 0;
  const fixture = emailHealthFixture();
  const request = streamedRequest([new Uint8Array(16 * 1024 + 1)], { onRead: () => reads++ });
  const response = await fixture.app.invokeRequest('email-health', request);
  assert.equal(response.status, 401);
  assert.equal(reads, 0);
  assert.equal(fixture.app.calls.length, 0);
});

test('email health requires a safe server destination and service role before attempting the provider', async t => {
  for (const environment of [
    { SUPABASE_URL: undefined }, { SUPABASE_SERVICE_ROLE_KEY: undefined },
    { SUPABASE_URL: ['https://', 'user:', 'synthetic-password', '@backend.example.invalid'].join('') },
    { SUPABASE_URL: 'https://backend.example.invalid/?credential=synthetic-private' },
    { SUPABASE_URL: 'https://backend.example.invalid/private' },
    { SUPABASE_URL: 'http://backend.example.invalid' },
  ]) {
    await t.test(Object.keys(environment)[0], async () => {
      const fixture = emailHealthFixture({ environment });
      const response = await fixture.app.invoke('email-health', {}, { headers: emailHealthHeaders });
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { error: 'Email health monitoring is unavailable' });
      assert.equal(fixture.app.calls.length, 0);
    });
  }
});

test('a successful email API probe records only authentication status without reading its sensitive body or sending mail', async () => {
  const fixture = emailHealthFixture({ environment: { BREVO_API_KEY: '  synthetic-provider-token  ' } });
  const response = await fixture.app.invoke('email-health', {}, { headers: emailHealthHeaders });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'api-authenticated' });
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal(response.headers.has('Access-Control-Allow-Origin'), false);
  assert.deepEqual(fixture.records, [{ p_status: 'api-authenticated', p_http_status: 200 }]);
  assert.equal(fixture.bodyReads(), 0);
  assert.equal(fixture.bodyCancellations(), 1);
  assert.deepEqual(fixture.app.calls.map(call => call.url), [cacheUrl, emailHealthProvider, emailHealthRecorder]);
  assert.equal(fixture.app.calls.some(call => call.url.includes('/smtp/email')), false);
  assert.equal(JSON.stringify(fixture.records).includes('synthetic'), false);
  assert.equal(fixture.app.sdkCalls.length, 0);
});

test('email health records missing API configuration without issuing a provider request', async t => {
  for (const apiKey of [undefined, '', ' ']) {
    await t.test(String(apiKey), async () => {
      const fixture = emailHealthFixture({ environment: { BREVO_API_KEY: apiKey } });
      const response = await fixture.app.invoke('email-health', {}, { headers: emailHealthHeaders });
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { status: 'unconfigured' });
      assert.deepEqual(fixture.records, [{ p_status: 'unconfigured', p_http_status: null }]);
      assert.equal(fixture.app.calls.some(call => call.url === emailHealthProvider), false);
    });
  }
});

test('email health classifies provider rejection, quota and outage without exposing its body', async t => {
  for (const upstream of [201, 400, 401, 403, 429, 500, 503]) {
    await t.test(String(upstream), async () => {
      const fixture = emailHealthFixture({ providerStatus: upstream });
      const response = await fixture.app.invoke('email-health', {}, { headers: emailHealthHeaders });
      const expected = upstream === 429 ? 'rate-limited' : 'provider-rejected';
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { status: expected });
      assert.deepEqual(fixture.records, [{ p_status: expected, p_http_status: upstream }]);
      assert.equal(fixture.bodyReads(), 0);
      assert.equal(fixture.bodyCancellations(), 1);
    });
  }
});

test('local email-health quota denial is recorded but makes no provider request', async () => {
  const fixture = emailHealthFixture({ limiterResult: [0, 6, 123] });
  const response = await fixture.app.invoke('email-health', {}, { headers: emailHealthHeaders });
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('Retry-After'), '123');
  assert.equal(response.headers.has('Access-Control-Allow-Origin'), false);
  assert.deepEqual(await response.json(), { status: 'rate-limited' });
  assert.deepEqual(fixture.records, [{ p_status: 'rate-limited', p_http_status: null }]);
  assert.equal(fixture.app.calls.some(call => call.url === emailHealthProvider), false);
});

test('unavailable or malformed email-health limiter decisions fail closed and are recorded', async t => {
  for (const result of [null, [], [1, 1], [true, 1, 1], [1, 1, 3601]]) {
    await t.test(JSON.stringify(result), async () => {
      const fixture = emailHealthFixture({ limiterResult: result });
      const response = await fixture.app.invoke('email-health', {}, { headers: emailHealthHeaders });
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { status: 'limiter-unavailable' });
      assert.deepEqual(fixture.records, [{ p_status: 'limiter-unavailable', p_http_status: null }]);
      assert.equal(fixture.app.calls.some(call => call.url === emailHealthProvider), false);
    });
  }
});

test('an email health status-write failure never claims successful monitoring or exposes database errors', async () => {
  const fixture = emailHealthFixture({ recordStatus: 500 });
  const response = await fixture.app.invoke('email-health', {}, { headers: emailHealthHeaders });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'Email health monitoring is unavailable' });
  assert.equal(fixture.bodyReads(), 0);
  assert.deepEqual(fixture.records, [{ p_status: 'api-authenticated', p_http_status: 200 }]);
});

test('all email maintenance network stages have deadlines and never send SMTP email on failure', async t => {
  for (const stage of ['limiter', 'provider', 'recorder']) {
    await t.test(stage, async () => {
      const probe = deadlineProbe();
      const path = stage === 'limiter' ? cacheUrl : stage === 'provider' ? emailHealthProvider : emailHealthRecorder;
      const fixture = emailHealthFixture({ abortSignal: probe.abortSignal,
        intercept: call => call.url === path ? probe.stall(call, 10_000) : undefined });
      const response = await fixture.app.invoke('email-health', {}, { headers: emailHealthHeaders });
      assert.equal(response.status, 503);
      const body = await response.json();
      assert.deepEqual(body, stage === 'recorder' ? { error: 'Email health monitoring is unavailable' }
        : { status: stage === 'limiter' ? 'limiter-unavailable' : 'network-error' });
      if (stage !== 'recorder') assert.deepEqual(fixture.records, [{ p_status: stage === 'limiter' ? 'limiter-unavailable' : 'network-error', p_http_status: null }]);
      assert.equal(fixture.app.calls.some(call => call.url.includes('/smtp/email')), false);
      assert.equal(JSON.stringify(body).includes('Synthetic'), false);
    });
  }
});

const brevoTransportPath = 'supabase/functions/_shared/brevo-transport.ts';
const syntheticProxyPassword = 'synthetic-proxy-password';
const encodedSyntheticCredential = 'synthetic%3Aproxy-password';
const decodedSyntheticCredential = 'synthetic:proxy-password';
const controlSyntheticCredential = 'synthetic%0Aprivate';
const syntheticProxyUrl = ({ scheme = 'https', username = 'synthetic-user', password = syntheticProxyPassword,
  host = 'synthetic.usefixie.com', port = '', pathname = '/', suffix = '' } = {}) =>
  [scheme, '://', username, ':', password, '@', host, port ? `:${port}` : '', pathname, suffix].join('');
const fixedEgressEnvironment = { BREVO_EGRESS_MODE: 'fixie', FIXIE_URL: syntheticProxyUrl() };

function trackedProxyClient({ closeThrows = false } = {}) {
  let closes = 0;
  const client = { close() {
    closes++;
    if (closeThrows) throw new Error(`Synthetic close detail ${syntheticProxyPassword}`);
  } };
  return { client, closes: () => closes };
}

test('the legacy email transport stays direct only when no fixed-egress credentials are configured', async t => {
  for (const mode of [undefined, 'direct']) {
    await t.test(mode ?? 'unset', async () => {
      const app = runtime({ environment: { BREVO_EGRESS_MODE: mode }, network: () => new Response(null, { status: 200 }) });
      const transport = app.load(brevoTransportPath);
      assert.equal(await transport.brevoStatus('account'), 200);
      assert.equal(app.calls.length, 1);
      assert.equal(app.calls[0].url, emailHealthProvider);
      assert.equal(Object.hasOwn(app.calls[0], 'client'), false);
      assert.equal(app.httpClientCalls.length, 0);
    });
  }
});

test('fixed email egress uses a TLS proxy with separate credentials and keeps the Brevo destination pinned', async t => {
  for (const operation of ['account', 'otp']) {
    await t.test(operation, async () => {
      const tracked = trackedProxyClient();
      const probe = deadlineProbe();
      let cancellations = 0;
      const app = runtime({ abortSignal: probe.abortSignal,
        environment: { ...fixedEgressEnvironment, FIXIE_URL: syntheticProxyUrl({ username: 'synthetic%2Duser', password: encodedSyntheticCredential, port: '443' }) },
        createHttpClient: () => tracked.client,
        network: () => ({ status: operation === 'account' ? 200 : 201,
          json() { assert.fail('provider JSON must never be inspected'); },
          text() { assert.fail('provider text must never be inspected'); },
          body: { cancel() { cancellations++; return Promise.resolve(); } },
        }),
      });
      const payload = operation === 'otp' ? { subject: 'Synthetic verification code', to: [{ email }] } : undefined;
      const status = await app.load(brevoTransportPath).brevoStatus(operation, payload);
      assert.equal(status, operation === 'account' ? 200 : 201);
      assert.deepEqual(app.httpClientCalls, [{ proxy: {
        url: 'https://synthetic.usefixie.com',
        basicAuth: { username: 'synthetic-user', password: decodedSyntheticCredential },
      } }]);
      assert.equal(app.calls.length, 1);
      const call = app.calls[0];
      assert.equal(call.url, operation === 'account' ? emailHealthProvider : 'https://api.brevo.com/v3/smtp/email');
      assert.equal(call.method, operation === 'account' ? 'GET' : 'POST');
      assert.equal(call.client, tracked.client);
      assert.equal(call.redirect, 'error');
      assert.equal(call.headers['api-key'], syntheticEnvironment.BREVO_API_KEY);
      assert.equal(call.headers.Accept, 'application/json');
      assert.equal(call.headers['Content-Type'], operation === 'otp' ? 'application/json' : undefined);
      assert.equal(Object.keys(call.headers).some(key => /authorization|proxy/i.test(key)), false);
      assert.equal(JSON.stringify(call.headers).includes('synthetic-user'), false);
      assert.equal(probe.records.get(call.signal).milliseconds, operation === 'account' ? 10_000 : 20_000);
      assert.deepEqual(call.body === undefined ? undefined : JSON.parse(call.body), payload);
      assert.equal(cancellations, 1);
      assert.equal(tracked.closes(), 1);
    });
  }
});

test('fixed egress rejects unsafe destinations, partial configuration and malformed credentials before creating a client', async t => {
  const invalid = [
    ['proxy without mode', { FIXIE_URL: syntheticProxyUrl() }],
    ['direct with proxy', { ...fixedEgressEnvironment, BREVO_EGRESS_MODE: 'direct' }],
    ['unknown mode', { ...fixedEgressEnvironment, BREVO_EGRESS_MODE: 'automatic' }],
    ['missing proxy', { BREVO_EGRESS_MODE: 'fixie' }],
    ['HTTP proxy', { ...fixedEgressEnvironment, FIXIE_URL: syntheticProxyUrl({ scheme: 'http', port: '80' }) }],
    ['unrelated domain', { ...fixedEgressEnvironment, FIXIE_URL: syntheticProxyUrl({ host: 'proxy.example.invalid' }) }],
    ['hostname suffix trick', { ...fixedEgressEnvironment, FIXIE_URL: syntheticProxyUrl({ host: 'synthetic.usefixie.com.evil.test' }) }],
    ['IP literal', { ...fixedEgressEnvironment, FIXIE_URL: syntheticProxyUrl({ host: '192.0.2.10' }) }],
    ['parent domain', { ...fixedEgressEnvironment, FIXIE_URL: syntheticProxyUrl({ host: 'usefixie.com' }) }],
    ['wrong proxy port', { ...fixedEgressEnvironment, FIXIE_URL: syntheticProxyUrl({ port: '8443' }) }],
    ['proxy path', { ...fixedEgressEnvironment, FIXIE_URL: syntheticProxyUrl({ pathname: '/private' }) }],
    ['proxy query', { ...fixedEgressEnvironment, FIXIE_URL: syntheticProxyUrl({ suffix: '?region=synthetic' }) }],
    ['empty query marker', { ...fixedEgressEnvironment, FIXIE_URL: syntheticProxyUrl({ suffix: '?' }) }],
    ['proxy fragment', { ...fixedEgressEnvironment, FIXIE_URL: syntheticProxyUrl({ suffix: '#synthetic' }) }],
    ['empty fragment marker', { ...fixedEgressEnvironment, FIXIE_URL: syntheticProxyUrl({ suffix: '#' }) }],
    ['missing username', { ...fixedEgressEnvironment, FIXIE_URL: syntheticProxyUrl({ username: '' }) }],
    ['missing password', { ...fixedEgressEnvironment, FIXIE_URL: syntheticProxyUrl({ password: '' }) }],
    ['encoded control', { ...fixedEgressEnvironment, FIXIE_URL: syntheticProxyUrl({ password: controlSyntheticCredential }) }],
    ['broken percent encoding', { ...fixedEgressEnvironment, FIXIE_URL: syntheticProxyUrl({ username: 'synthetic%GGuser' }) }],
    ['oversized credentials', { ...fixedEgressEnvironment, FIXIE_URL: syntheticProxyUrl({ password: 'x'.repeat(513) }) }],
    ['oversized URL', { ...fixedEgressEnvironment, FIXIE_URL: syntheticProxyUrl({ host: 'x'.repeat(2100) + '.usefixie.com' }) }],
    ['missing Brevo key', { ...fixedEgressEnvironment, BREVO_API_KEY: undefined }],
  ];
  for (const [label, environment] of invalid) {
    await t.test(label, async () => {
      const app = runtime({ environment, createHttpClient: () => { assert.fail('invalid config must not create a proxy client'); } });
      const transport = app.load(brevoTransportPath);
      await assert.rejects(transport.brevoStatus('account'), error => {
        assert.ok(error instanceof transport.BrevoTransportConfigurationError);
        assert.equal(error.message, 'Email transport configuration is unavailable');
        assert.equal(error.message.includes(syntheticProxyPassword), false);
        return true;
      });
      assert.equal(app.calls.length, 0);
      assert.equal(app.httpClientCalls.length, 0);
    });
  }
});

test('fixed egress has no direct fallback if the runtime cannot create a usable proxy client', async t => {
  for (const [label, createHttpClient] of [
    ['missing native API', undefined],
    ['native API rejection', () => { throw new Error(`Synthetic private proxy detail ${syntheticProxyPassword}`); }],
    ['empty client', () => undefined],
    ['unclosable client', () => ({})],
  ]) {
    await t.test(label, async () => {
      const app = runtime({ environment: fixedEgressEnvironment, createHttpClient });
      const transport = app.load(brevoTransportPath);
      await assert.rejects(transport.brevoStatus('account'), error => {
        assert.ok(error instanceof transport.BrevoTransportConfigurationError);
        assert.equal(error.message.includes(syntheticProxyPassword), false);
        return true;
      });
      assert.equal(app.calls.length, 0);
    });
  }
});

test('the private email transport cannot become an arbitrary URL, method or body forwarding endpoint', async t => {
  for (const [label, operation, payload] of [
    ['arbitrary URL', 'https://example.invalid/private', undefined],
    ['unknown operation', 'DELETE', undefined],
    ['account payload', 'account', { headers: { private: 'synthetic' } }],
    ['missing OTP payload', 'otp', undefined],
    ['null OTP payload', 'otp', null],
    ['array OTP payload', 'otp', []],
    ['string OTP payload', 'otp', 'synthetic'],
  ]) {
    await t.test(label, async () => {
      const app = runtime({ environment: fixedEgressEnvironment, createHttpClient: () => trackedProxyClient().client });
      const transport = app.load(brevoTransportPath);
      await assert.rejects(transport.brevoStatus(operation, payload), error => error instanceof transport.BrevoTransportConfigurationError);
      assert.equal(app.calls.length, 0);
      assert.equal(app.httpClientCalls.length, 0);
    });
  }
  const cyclic = {};
  cyclic.self = cyclic;
  const app = runtime({ environment: fixedEgressEnvironment, createHttpClient: () => trackedProxyClient().client });
  const transport = app.load(brevoTransportPath);
  await assert.rejects(transport.brevoStatus('otp', cyclic), error => error instanceof transport.BrevoTransportConfigurationError);
  await assert.rejects(transport.brevoStatus('otp', { toJSON() { return undefined; } }),
    error => error instanceof transport.BrevoTransportConfigurationError);
  assert.equal(app.calls.length, 0);
  assert.equal(app.httpClientCalls.length, 0);
});

test('proxy errors and provider quotas do not retry directly or reveal transport diagnostics', async t => {
  for (const outcome of ['network failure', 200, 201, 401, 407, 429, 502]) {
    await t.test(String(outcome), async () => {
      const tracked = trackedProxyClient();
      const app = runtime({ environment: fixedEgressEnvironment, createHttpClient: () => tracked.client, network: () => {
        if (outcome === 'network failure') throw new Error(`${syntheticProxyUrl()} ${syntheticEnvironment.BREVO_API_KEY}`);
        return { status: outcome,
          json() { assert.fail('private provider diagnostics must not be parsed'); },
          text() { assert.fail('private provider diagnostics must not be read'); },
          body: { cancel: () => Promise.resolve() },
        };
      } });
      const pending = app.load(brevoTransportPath).brevoStatus('account');
      if (outcome === 'network failure') await assert.rejects(pending, error => {
        assert.equal(error.message, 'Email transport request failed');
        return true;
      });
      else assert.equal(await pending, outcome);
      assert.equal(app.calls.length, 1);
      assert.equal(app.calls[0].client, tracked.client);
      assert.equal(tracked.closes(), 1);
    });
  }
});

test('provider-body disposal and proxy cleanup cannot hang or change an already returned provider outcome', { timeout: 2000 }, async t => {
  for (const cleanup of ['hanging cancellation', 'rejected cancellation', 'throwing cancellation', 'missing body', 'throwing close']) {
    await t.test(cleanup, async () => {
      const tracked = trackedProxyClient({ closeThrows: cleanup === 'throwing close' });
      const app = runtime({ environment: fixedEgressEnvironment, createHttpClient: () => tracked.client, network: () => ({ status: 201,
        body: cleanup === 'missing body' ? null : { cancel() {
          if (cleanup === 'hanging cancellation') return new Promise(() => undefined);
          if (cleanup === 'rejected cancellation') return Promise.reject(new Error('Synthetic cancellation failure'));
          if (cleanup === 'throwing cancellation') throw new Error('Synthetic cancellation exception');
          return Promise.resolve();
        } },
      }) });
      assert.equal(await app.load(brevoTransportPath).brevoStatus('otp', { subject: 'Synthetic message' }), 201);
      assert.equal(tracked.closes(), 1);
      assert.equal(app.calls.length, 1);
    });
  }
});

test('OTP delivery sends only its Brevo request through fixed egress and preserves cache isolation', async () => {
  const fake = otpNetwork();
  const tracked = trackedProxyClient();
  const app = runtime({ environment: fixedEgressEnvironment, createHttpClient: () => tracked.client, network: fake.network });
  const response = await app.invoke('request-email-otp', otpRequest);
  assert.equal(response.status, 202);
  assert.equal(typeof (await response.json()).challengeId, 'string');
  assert.equal(fake.messages.length, 1);
  assert.equal(fake.messages[0].to[0].email, email);
  assert.equal(app.calls.filter(call => call.client === tracked.client).length, 1);
  assert.equal(app.calls.find(call => call.client === tracked.client).url, 'https://api.brevo.com/v3/smtp/email');
  for (const call of app.calls.filter(call => call.url === cacheUrl)) assert.equal(Object.hasOwn(call, 'client'), false);
  assert.equal(app.httpClientCalls.length, 1);
  assert.equal(tracked.closes(), 1);
});

test('OTP proxy failures revoke the pending challenge without bypassing the relay or exposing its credentials', async t => {
  for (const failure of ['missing proxy API', 'network failure', 407, 429]) {
    await t.test(String(failure), async () => {
      const fake = otpNetwork();
      const tracked = trackedProxyClient();
      const app = runtime({ environment: fixedEgressEnvironment,
        createHttpClient: failure === 'missing proxy API' ? undefined : () => tracked.client,
        network: call => {
          if (call.url !== 'https://api.brevo.com/v3/smtp/email') return fake.network(call);
          if (failure === 'network failure') throw new Error(`Synthetic private proxy ${syntheticProxyPassword}`);
          return json({ private: syntheticProxyPassword }, failure);
        },
      });
      const response = await app.invoke('request-email-otp', otpRequest);
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { error: 'Verification email could not be sent' });
      assert.equal(fake.commands.some(command => command[0] === 'DEL'), true);
      assert.equal([...fake.store.keys()].some(key => key.startsWith('otp:challenge:')), false);
      const providerCalls = app.calls.filter(call => call.url === 'https://api.brevo.com/v3/smtp/email');
      assert.equal(providerCalls.length, failure === 'missing proxy API' ? 0 : 1);
      for (const call of providerCalls) assert.equal(call.client, tracked.client);
      assert.equal(tracked.closes(), failure === 'missing proxy API' ? 0 : 1);
    });
  }
});

test('scheduled email health proxies only Brevo while its limiter and safe status RPC remain direct', async () => {
  const tracked = trackedProxyClient();
  const fixture = emailHealthFixture({ environment: fixedEgressEnvironment, createHttpClient: () => tracked.client });
  const response = await fixture.app.invoke('email-health', {}, { headers: emailHealthHeaders });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'api-authenticated' });
  assert.deepEqual(fixture.records, [{ p_status: 'api-authenticated', p_http_status: 200 }]);
  assert.equal(fixture.app.calls.find(call => call.url === emailHealthProvider).client, tracked.client);
  for (const call of fixture.app.calls.filter(call => call.url !== emailHealthProvider)) assert.equal(Object.hasOwn(call, 'client'), false);
  assert.equal(tracked.closes(), 1);
  assert.equal(fixture.bodyReads(), 0);
  assert.equal(fixture.bodyCancellations(), 1);
  assert.equal(fixture.app.calls.some(call => call.url.includes('/smtp/email')), false);
});

test('health records unusable fixed-egress configuration without attempting direct Brevo access', async () => {
  const fixture = emailHealthFixture({ environment: fixedEgressEnvironment });
  const response = await fixture.app.invoke('email-health', {}, { headers: emailHealthHeaders });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { status: 'unconfigured' });
  assert.deepEqual(fixture.records, [{ p_status: 'unconfigured', p_http_status: null }]);
  assert.equal(fixture.app.calls.some(call => call.url === emailHealthProvider), false);
});

test('health records proxy failures and quota exhaustion without direct retries or private diagnostics', async t => {
  for (const upstream of ['network failure', 407, 429]) {
    await t.test(String(upstream), async () => {
      const tracked = trackedProxyClient();
      const fixture = emailHealthFixture({ environment: fixedEgressEnvironment,
        createHttpClient: () => tracked.client,
        intercept: call => {
          if (call.url !== emailHealthProvider) return undefined;
          if (upstream === 'network failure') return Promise.reject(new Error(`Synthetic proxy detail ${syntheticProxyPassword}`));
          return json({ private: syntheticProxyPassword }, upstream);
        },
      });
      const response = await fixture.app.invoke('email-health', {}, { headers: emailHealthHeaders });
      const expected = upstream === 'network failure' ? 'network-error' : upstream === 429 ? 'rate-limited' : 'provider-rejected';
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { status: expected });
      assert.deepEqual(fixture.records, [{ p_status: expected, p_http_status: upstream === 'network failure' ? null : upstream }]);
      const providerCalls = fixture.app.calls.filter(call => call.url === emailHealthProvider);
      assert.equal(providerCalls.length, 1);
      assert.equal(providerCalls[0].client, tracked.client);
      assert.equal(tracked.closes(), 1);
      assert.equal(fixture.app.calls.some(call => call.url.includes('/smtp/email')), false);
    });
  }
});
