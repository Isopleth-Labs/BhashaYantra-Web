// node scripts/workstation-checkout.browser.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { build, normalizePath } from 'vite';

const orderId = '22222222-2222-4222-8222-222222222222';
const original = { planCode: 'exam-30', cancelOrderId: orderId };
const conflict = { code: 'PENDING_CHECKOUT', pendingOrder: { planCode: 'exam-30', orderId } };
const received = { code: 'PAYMENT_RECEIVED', orderId };
const uncertain = { code: 'CHECKOUT_UNCONFIRMED', orderId };

// Bundle the real entry gate and pricing component with synthetic auth and devices.
// No Supabase configuration, device state, provider account or server is used.
async function bundle() {
  const root = path.resolve('experiences/workstation');
  const entry = normalizePath(path.join(root, 'checkout-fixture.tsx'));
  const result = await build({
    root, configFile: false, envFile: false, publicDir: false, logLevel: 'error',
    define: { 'process.env.NODE_ENV': '"production"' },
    resolve: { alias: { '@': path.join(root, 'src') } },
    build: { write: false, lib: { entry, formats: ['iife'], name: 'CheckoutFixture' } },
    plugins: [{
      name: 'offline-checkout',
      resolveId(id) { if (normalizePath(id) === entry) return entry; },
      load(id) {
        if (normalizePath(id) === entry) return `
          import { createRoot } from 'react-dom/client';
          import { setAccountStorageScope } from '@/data/browser-storage';
          import { AppEntryGate } from '@/features/auth/AppEntryGate';
          import { PricingWorkspace } from '@/features/billing/PricingWorkspace';
          window.switchAccount = id => { window.sessionOwner = id; setAccountStorageScope(id); };
          window.switchAccount('fixture-a');
          const root = createRoot(document.getElementById('root'));
          const back = () => root.render(<button onClick={showPlans}>Reopen Plans</button>);
          function showPlans() {
            const plans = <PricingWorkspace deviceVerified onBack={back} />;
            root.render(window.identity ? <AppEntryGate>{plans}</AppEntryGate> : plans);
          }
          showPlans();
        `;
        if (id.endsWith('/features/settings/useWorkspaceAuth.tsx')) return 'export const useWorkspaceAuth = () => ({ identity: window.identity });';
        if (id.endsWith('/features/settings/WorkspaceLoginPanel.tsx')) return 'export const WorkspaceLoginPanel = () => null;';
        if (id.endsWith('/features/auth/BhashaYantraSplash.tsx')) return 'export const BhashaYantraSplash = () => null;';
        if (id.endsWith('.webp')) return 'export default "";';
        if (id.endsWith('/data/supabase/client.ts')) return `
          export const isSupabaseConfigured = true;
          const session = () => ({ data: { session: { user: { id: window.sessionOwner } } }, error: null });
          window.refreshes = [];
          export const supabase = { auth: {
            getSession: async () => session(),
            refreshSession: async () => {
              window.refreshes.push(window.sessionOwner);
              if (window.delayRefresh) await new Promise(resolve => { window.releaseReply = resolve; });
              return window.failRefresh ? { data: { session: null }, error: new Error('offline') } : session();
            },
          } };
        `;
        if (id.endsWith('/data/supabase/authenticated-api.ts')) return 'export const invokeAuthenticatedFunction = window.fixture;';
      },
    }],
  });
  return (Array.isArray(result) ? result[0] : result).output[0].code;
}

test('checkout recovery in Chrome', async t => {
  const script = await bundle();
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  async function setup(context, responses, identity) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    let requests = 0;
    context.after(async () => { await page.close(); assert.equal(requests, 0); });
    page.setDefaultTimeout(3000);
    const origin = 'https://checkout.example.invalid/';
    await page.route('**/*', route => {
      if (route.request().url() === origin) return route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' });
      requests++;
      return route.abort();
    });
    const history = [];
    await page.exposeFunction('record', (method, body) => {
      history.push([method, body]);
      if (method !== 'open') return typeof responses === 'function' ? responses(method, body) : responses.shift();
    });
    await page.addInitScript(() => {
      window.open = url => window.record('open', url);
      window.fixture = async (method, body) => {
        const [status, data, delayed] = await window.record(method, body);
        if (delayed) await new Promise(resolve => { window.releaseReply = resolve; });
        if (status === 0) throw new Error('Response lost');
        if (status === -1) return new Promise(() => {});
        if (status !== 200) throw Object.assign(new Error('HTTP error'), { context: Response.json(data, { status }) });
        return data;
      };
    });
    await page.goto(origin);
    if (identity) {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.evaluate(async () => {
        const nonce = crypto.randomUUID();
        sessionStorage.setItem('bhashayantra:buy-now', JSON.stringify({ nonce, plan: 'exam-pass-30', created: Date.now() }));
        history.replaceState(null, '', '/workspace#plan=exam-pass-30&buy=' + nonce);
        const frame = document.createElement('iframe');
        frame.name = 'workstation';
        frame.src = '/';
        await new Promise(resolve => {
          frame.onload = resolve;
          document.body.append(frame);
        });
      });
      const child = page.frame({ name: 'workstation' });
      await child.evaluate(value => { window.identity = value; }, identity);
      await child.addScriptTag({ content: script });
      return { page, child, calls: () => history };
    }
    await page.addScriptTag({ content: script });
    const button = name => page.getByRole('button', { name, exact: true });
    await button('Open secure checkout').click();
    const reload = async () => {
      await page.reload();
      await page.addScriptTag({ content: script });
    };
    const leave = async () => {
      await page.waitForFunction(() => !!window.releaseReply);
      await button('Back to settings').click();
      await button('Reopen Plans').waitFor();
    };
    const release = () => page.evaluate(async () => {
      window.releaseReply();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    return { page, button, calls: () => history, reload, leave, release };
  }

  const otherId = '33333333-3333-4333-8333-333333333333';
  const link = {
    orderId, status: 'link_created', checkoutUrl: 'https://rzp.io/i/fixture',
    expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
  };
  const applied = { status: 'paid', benefitStatus: 'applied', entitlementExpiresAt: '2030-01-01T00:00:00Z' };

  await t.test('a late link for A stays private while B is signed in and verifies on return to A', async context => {
    const { page, button, calls, leave, release } = await setup(context, [[200, link, true], [200, applied]]);
    await leave();
    await page.evaluate(() => window.switchAccount('fixture-b'));
    await button('Reopen Plans').click();
    await button('Open secure checkout').waitFor();
    await release();
    assert.equal(await button('Verify payment').count(), 0);
    assert.equal(await page.getByRole('link', { name: 'Continue to secure checkout' }).count(), 0);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('bhashayantra:checkout:account:fixture-b')), null);
    assert.deepEqual(await page.evaluate(() => JSON.parse(sessionStorage.getItem('bhashayantra:checkout:account:fixture-a'))),
      { orderId, planCode: 'exam-90' });
    await page.evaluate(() => window.switchAccount('fixture-a'));
    await button('Verify payment').click();
    await page.getByText(/has been activated/).waitFor();
    assert.deepEqual(calls(), [
      ['create-payment-link', { planCode: 'exam-90' }], ['payment-status', { orderId }],
    ]);
  });

  await t.test('Buy Now continues once after device approval', async context => {
    const { child, calls } = await setup(context, [
      [200, { allowed: true, activeDevices: 1, allowedDevices: 1, newRegistration: false }], [409, received],
    ], { userId: 'fixture-a', status: 'active', hasAccess: true, deviceLimit: 1 });
    await child.getByRole('button', { name: 'Verify payment' }).waitFor();
    assert.deepEqual(calls().map(([name]) => name), ['register-device', 'create-payment-link']);
    assert.deepEqual(calls()[1][1], { planCode: 'exam-30' });
  });

  for (const [reason, activeDevices, status] of [['revoked', 0, 'trialing'], ['device limit reached', 1, 'active']]) {
    const denied = { allowed: false, activeDevices, allowedDevices: 1, newRegistration: false };
    await t.test(reason + ' blocks Buy Now for an active account', async context => {
      const { child, calls } = await setup(context, [[200, denied]], {
        userId: 'fixture-a', status: 'active', hasAccess: true, deviceLimit: 1,
      });
      await child.getByText(/access was not approved/).waitFor();
      assert.deepEqual(calls().map(([name]) => name), ['register-device']);
    });

    await t.test(reason + ' is unchecked after expiry and requires confirmation', async context => {
      const { page, child, calls } = await setup(context, method =>
        method === 'register-device' ? [200, denied] : [409, received], {
        userId: 'fixture-a', status, hasAccess: false, deviceLimit: 1,
      });
      await page.waitForFunction(() => !sessionStorage.getItem('bhashayantra:buy-now'));
      await child.getByRole('radio', { name: /30-day Exam Pass/, checked: true }).waitFor();
      const confirm = child.getByRole('button', { name: 'Confirm checkout' });
      assert.match(await child.locator('#checkout-device-warning').innerText(), /not been checked.*revoked.*device limit/);
      assert.deepEqual(calls(), []);
      await confirm.click();
      await child.getByRole('button', { name: 'Verify payment' }).waitFor();
      assert.deepEqual(calls(), [['create-payment-link', { planCode: 'exam-30' }]]);
    });
  }

  await t.test('leaving Plans during verification still refreshes the same account exactly once', async context => {
    const { page, button, leave, release } = await setup(context, [[409, received], [200, applied, true]]);
    await button('Verify payment').click();
    await leave();
    await release();
    assert.deepEqual(await page.evaluate(() => window.refreshes), ['fixture-a']);
    await button('Reopen Plans').click();
    await button('Open secure checkout').waitFor();
    assert.equal(await button('Verify payment').count(), 0);
  });

  await t.test('switching accounts before a paid reply cannot refresh B or lose A’s verification', async context => {
    const { page, button, leave, release } = await setup(context, [[409, received], [200, applied, true]]);
    await button('Verify payment').click();
    await leave();
    await page.evaluate(() => window.switchAccount('fixture-b'));
    await button('Reopen Plans').click();
    await button('Open secure checkout').waitFor();
    await release();
    assert.deepEqual(await page.evaluate(() => window.refreshes), []);
    assert.equal(await button('Verify payment').count(), 0);
    await page.evaluate(() => window.switchAccount('fixture-a'));
    await button('Verify payment').waitFor();
  });

  await t.test('refresh failure retains verification across reload and a retry never opens another checkout', async context => {
    const { page, button, calls, reload } = await setup(context, [[409, received], [200, applied], [200, applied]]);
    await page.evaluate(() => { window.failRefresh = true; });
    await button('Verify payment').click();
    await page.getByText(/refresh your account/).waitFor();
    assert.equal(await button('Open secure checkout').count(), 0);
    await reload();
    await button('Verify payment').click();
    await page.getByText(/has been activated/).waitFor();
    assert.deepEqual(await page.evaluate(() => window.refreshes), ['fixture-a']);
    assert.deepEqual(calls().slice(1), Array(2).fill(['payment-status', { orderId }]));
  });

  await t.test('a session change ahead of the account scope cannot refresh the wrong user', async context => {
    const { page, button, leave, release } = await setup(context, [[409, received], [200, applied, true]]);
    await button('Verify payment').click();
    await leave();
    await page.evaluate(() => { window.sessionOwner = 'fixture-b'; });
    await release();
    assert.deepEqual(await page.evaluate(() => window.refreshes), []);
    await button('Reopen Plans').click();
    await button('Verify payment').waitFor();
    assert.equal(await button('Open secure checkout').count(), 0);
  });

  await t.test('switching accounts during refresh preserves the original verification route', async context => {
    const { page, button, leave, release } = await setup(context, [[409, received], [200, applied]]);
    await page.evaluate(() => { window.delayRefresh = true; });
    await button('Verify payment').click();
    await leave();
    await page.evaluate(() => window.switchAccount('fixture-b'));
    await release();
    assert.deepEqual(await page.evaluate(() => window.refreshes), ['fixture-a']);
    await button('Reopen Plans').click();
    await button('Open secure checkout').waitFor();
    await page.evaluate(() => window.switchAccount('fixture-a'));
    await button('Verify payment').waitFor();
    assert.equal(await button('Open secure checkout').count(), 0);
  });

  await t.test('late refresh completion cannot clear a newer checkout after remount', async context => {
    const { page, button, leave, release, reload, calls } = await setup(context, [
      [409, received], [200, applied], [200, applied], [200, { ...link, orderId: otherId }], [200, { status: 'link_created' }],
    ]);
    await page.evaluate(() => { window.delayRefresh = true; });
    await button('Verify payment').click();
    await leave();
    await page.evaluate(() => { window.delayRefresh = false; });
    await button('Reopen Plans').click();
    await button('Verify payment').click();
    await button('Open secure checkout').click();
    await button('Verify payment').waitFor();
    await release();
    await reload();
    await button('Verify payment').click();
    await page.getByText(/Waiting for payment/).waitFor();
    assert.deepEqual(calls().at(-1), ['payment-status', { orderId: otherId }]);
  });

  for (const [label, delayed] of [['clear', [200, { orderId, status: 'cancelled' }]], ['overwrite', [409, received]]]) {
    await t.test('a previous mount cannot ' + label + ' a newer checkout', async context => {
      const { button, calls, reload, leave, release } = await setup(context, [
        [409, conflict], [...delayed, true], [200, { orderId, status: 'cancelled' }],
        [200, { ...link, orderId: otherId }], [200, { status: 'link_created' }],
      ]);
      await button('Cancel previous checkout').click();
      await leave();
      await button('Reopen Plans').click();
      await button('Retry cancellation').click();
      await button('Open secure checkout').click();
      await button('Verify payment').waitFor();
      await release();
      await reload();
      await button('Verify payment').click();
      assert.deepEqual(calls().at(-1), ['payment-status', { orderId: otherId }]);
    });
  }

  await t.test('an old verification cannot erase a newer cancellation for the same ID', async context => {
    const { page, button, reload, leave, release } = await setup(context, [
      [200, link], [200, { status: 'expired' }, true], [503, uncertain],
    ]);
    await button('Verify payment').click();
    await leave();
    await button('Reopen Plans').click();
    await page.getByRole('radio', { name: /^30-day Exam Pass/ }).click();
    await button('Cancel previous checkout').click();
    await page.getByText(/Cancellation could not be confirmed/).waitFor();
    await release();
    await reload();
    await button('Retry cancellation').waitFor();
  });

  await t.test('an unsuperseded late link survives navigation without opening a popup', async context => {
    const { button, calls, leave, release } = await setup(context, [[200, link, true]]);
    await leave();
    await release();
    await button('Reopen Plans').click();
    await button('Verify payment').waitFor();
    assert.deepEqual(calls(), [['create-payment-link', { planCode: 'exam-90' }]]);
  });

  await t.test('an older reply cannot supersede a retry with an identical stored cancellation marker', async context => {
    const { page, button, leave, release, reload } = await setup(context, [
      [409, conflict], [409, received, true], [503, uncertain],
    ]);
    await button('Cancel previous checkout').click();
    await leave();
    await button('Reopen Plans').click();
    await button('Retry cancellation').click();
    await page.getByText(/Cancellation could not be confirmed/).waitFor();
    await release();
    await reload();
    await button('Retry cancellation').waitFor();
  });

  await t.test('empty lookup allows explicit recovery and cancellation of only the aged reservation', async context => {
    const reservedAt = Date.now() - 46_000;
    let providerLink = null;
    const recover = { planCode: original.planCode, recoverOrderId: orderId };
    const { page, button, calls, reload } = await setup(context, (method, body) => {
      if (body.planCode === 'exam-90') return [409, conflict];
      if (body.cancelOrderId === orderId) return providerLink ? [200, { orderId, status: 'cancelled' }] : [503, uncertain];
      if (body.recoverOrderId === orderId && Date.now() - reservedAt > 45_000) {
        providerLink = link;
        return [200, providerLink];
      }
      return [503, uncertain];
    });
    await button('Cancel previous checkout').click();
    await page.getByText(/Cancellation could not be confirmed/).waitFor();
    await reload();
    await button('Recover and cancel').click();
    await page.getByText(/Previous checkout cancelled/).waitFor();
    assert.deepEqual(calls(), [
      ['create-payment-link', { planCode: 'exam-90' }], ['create-payment-link', original],
      ['create-payment-link', recover], ['create-payment-link', original],
    ]);
  });

  await t.test('mismatched recovery cannot trigger cancellation and a lost retry keeps its intent', async context => {
    const { page, button, calls, reload } = await setup(context, [
      [409, conflict], [503, uncertain], [200, { ...link, orderId: otherId }], [200, link], [0], [200, { orderId, status: 'expired' }],
    ]);
    await button('Cancel previous checkout').click();
    await button('Recover and cancel').click();
    await page.getByText(/Cancellation could not be confirmed/).waitFor();
    assert.equal(calls().length, 3);
    await button('Recover and cancel').click();
    await page.getByText(/Cancellation could not be confirmed/).waitFor();
    await reload();
    await button('Retry cancellation').click();
    await page.getByText(/Previous checkout expired/).waitFor();
    const recover = { planCode: original.planCode, recoverOrderId: orderId };
    assert.deepEqual(calls().slice(1), [original, recover, recover, original, original].map(body => ['create-payment-link', body]));
  });

  await t.test('received on reopen exposes verification and only an applied benefit confirms activation', async context => {
    const { page, button, calls } = await setup(context, [
      [409, received], [200, { status: 'paid', benefitStatus: 'review_required' }],
      [200, { status: 'paid', benefitStatus: 'applied', entitlementExpiresAt: null }],
      [200, { status: 'paid', benefitStatus: 'applied', entitlementExpiresAt: '2030-01-01T00:00:00Z' }],
    ]);
    for (const message of [/under review/, /not yet confirmed/, /has been activated/]) {
      await button('Verify payment').click();
      await page.getByText(message).waitFor();
    }
    assert.deepEqual(await calls(), [
      ['create-payment-link', { planCode: 'exam-90' }],
      ...Array(3).fill(['payment-status', { orderId }]),
    ]);
    assert.equal(await button('Verify payment').count(), 0);
  });

  for (const [failure, label] of [[503, 'ambiguous'], [0, 'lost'], [-1, 'interrupted']]) {
    await t.test(label + ' cancellation survives reload and retries only the original cancellation', async context => {
      const { page, button, calls, reload } = await setup(context, [
        [409, conflict], [failure, uncertain], [200, { orderId, status: 'cancelled' }],
      ]);
      await button('Cancel previous checkout').click();
      if (failure !== -1) await page.getByText(/Cancellation could not be confirmed/).waitFor();
      else await page.getByRole('button', { name: 'Retry cancellation', disabled: true }).waitFor();
      await reload();
      await button('Retry cancellation').waitFor();
      assert.equal(await button('Recover checkout').count(), 0);
      assert.equal(await button('Open secure checkout').count(), 0);
      await button('Retry cancellation').click();
      await page.getByText(/Previous checkout cancelled/).waitFor();
      await reload();
      await button('Open secure checkout').waitFor();
      assert.deepEqual(calls(), [
        ['create-payment-link', { planCode: 'exam-90' }], ['create-payment-link', original], ['create-payment-link', original],
      ]);
    });
  }

  await t.test('pending order settles during reload and verification remains bound to that order', async context => {
    const { page, button, calls, reload } = await setup(context, [
      [200, link], [409, received],
      [200, { status: 'paid', benefitStatus: 'applied', entitlementExpiresAt: '2030-01-01T00:00:00Z' }],
    ]);
    await button('Verify payment').waitFor();
    await reload();
    await button('Recover checkout').click();
    await page.getByText(/Payment received/).waitFor();
    await reload();
    await button('Verify payment').waitFor();
    assert.equal(await button('Recover checkout').count(), 0);
    assert.equal(await button('Open secure checkout').count(), 0);
    await button('Verify payment').click();
    await page.getByText(/has been activated/).waitFor();
    assert.deepEqual(calls(), [
      ['create-payment-link', { planCode: 'exam-90' }], ['open', link.checkoutUrl],
      ['create-payment-link', { planCode: 'exam-90', recoverOrderId: orderId }], ['payment-status', { orderId }],
    ]);
  });

  for (const status of ['expired', 'cancelled']) {
    await t.test('unconfirmed checkout closed as ' + status + ' does not open another link', async context => {
      const { page, button, calls } = await setup(context, [[503, uncertain], [200, { orderId, status }]]);
      await button('Recover checkout').click();
      await page.getByRole('status').filter({ hasText: status }).waitFor();
      assert.deepEqual(calls(), [
        ['create-payment-link', { planCode: 'exam-90' }], ['create-payment-link', { planCode: 'exam-90', recoverOrderId: orderId }],
      ]);
    });
  }

  await t.test('payment racing cancellation switches to verification without a replacement link', async context => {
    const { page, button, calls } = await setup(context, [[409, conflict], [409, received], [200, { status: 'link_created' }]]);
    await button('Cancel previous checkout').click();
    await button('Verify payment').click();
    await page.getByText(/Waiting for payment/).waitFor();
    assert.equal(await button('Open secure checkout').count(), 0);
    assert.deepEqual((await calls()).slice(1), [['create-payment-link', original], ['payment-status', { orderId }]]);
  });

  await t.test('a cancellation error cannot substitute a different order', async context => {
    const { page, button, calls } = await setup(context, [
      [409, conflict], [503, { ...uncertain, orderId: '33333333-3333-4333-8333-333333333333' }],
    ]);
    await button('Cancel previous checkout').click();
    await page.getByText(/Cancellation could not be confirmed/).waitFor();
    assert.equal(await button('Recover checkout').count(), 0);
    assert.deepEqual((await calls()).at(-1), ['create-payment-link', original]);
  });

  for (const status of ['cancelled', 'expired', 'credited', 'refunded']) {
    await t.test(status + ' ends verification without claiming activation', async context => {
      const result = ['cancelled', 'expired'].includes(status) ? { status } : { status: 'paid', benefitStatus: status };
      const { page, button } = await setup(context, [[503, uncertain], [200, result]]);
      await button('Verify payment').click();
      await page.getByRole('status').filter({ hasText: status }).waitFor();
      assert.equal(await button('Verify payment').count(), 0);
      assert.equal(await page.getByText(/has been activated/).count(), 0);
    });
  }

  for (const [status, data] of [[409, { ...received, orderId: 'invalid' }], [503, received], [409, uncertain], [503, { ...uncertain, orderId: null }]]) {
    await t.test('reject invalid ' + status + ' ' + data.code + ' recovery data', async context => {
      const { page, button, calls } = await setup(context, [[status, data]]);
      await page.getByRole('status').waitFor();
      assert.equal(await button('Verify payment').count(), 0);
      assert.equal(await button('Recover checkout').count(), 0);
      assert.equal((await calls()).length, 1);
    });
  }
});
