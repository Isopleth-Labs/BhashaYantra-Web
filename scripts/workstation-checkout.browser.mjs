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

// Bundle only the real pricing component with a synthetic authenticated adapter.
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
          import { PricingWorkspace } from '@/features/billing/PricingWorkspace';
          createRoot(document.getElementById('root')).render(<PricingWorkspace onBack={() => {}} />);
        `;
        if (id.endsWith('/data/supabase/client.ts')) return 'export const isSupabaseConfigured = true, supabase = null;';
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
  async function setup(context, responses) {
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
      if (method !== 'open') return responses.shift();
    });
    await page.addInitScript(() => {
      window.open = url => window.record('open', url);
      window.fixture = async (method, body) => {
        const [status, data] = await window.record(method, body);
        if (status === 0) throw new Error('Response lost');
        if (status === -1) return new Promise(() => {});
        if (status !== 200) throw Object.assign(new Error('HTTP error'), { context: Response.json(data, { status }) });
        return data;
      };
    });
    await page.goto(origin);
    await page.addScriptTag({ content: script });
    const button = name => page.getByRole('button', { name, exact: true });
    await button('Open secure checkout').click();
    const reload = async () => {
      await page.reload();
      await page.addScriptTag({ content: script });
    };
    return { page, button, calls: () => history, reload };
  }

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
    const checkoutUrl = 'https://rzp.io/i/fixture';
    const { page, button, calls, reload } = await setup(context, [
      [200, { orderId, checkoutUrl, status: 'link_created' }], [409, received],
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
      ['create-payment-link', { planCode: 'exam-90' }], ['open', checkoutUrl],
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
