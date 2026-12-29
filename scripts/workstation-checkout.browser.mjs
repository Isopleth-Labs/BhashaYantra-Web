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
    await page.route('**/*', route => { requests++; return route.abort(); });
    await page.setContent('<div id="root"></div>');
    await page.evaluate(queue => {
      window.calls = [];
      window.open = url => window.calls.push(['open', url]);
      window.fixture = async (method, body) => {
        window.calls.push([method, body]);
        const [status, data] = queue.shift();
        if (status !== 200) throw Object.assign(new Error('HTTP error'), { context: Response.json(data, { status }) });
        return data;
      };
    }, responses);
    await page.addScriptTag({ content: script });
    const button = name => page.getByRole('button', { name, exact: true });
    await button('Open secure checkout').click();
    return { page, button, calls: () => page.evaluate(() => window.calls) };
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

  await t.test('an uncertain cancellation retries only the original plan before switching', async context => {
    const checkoutUrl = 'https://rzp.io/i/fixture';
    const { page, button, calls } = await setup(context, [
      [409, conflict], [503, uncertain], [503, uncertain], [200, { orderId, checkoutUrl }], [200, { orderId, status: 'cancelled' }],
    ]);
    await button('Cancel previous checkout').click();
    await button('Recover checkout').waitFor();
    assert.equal(await page.getByRole('radio', { name: /^30-day Exam Pass/ }).getAttribute('aria-checked'), 'true');
    assert.equal((await calls()).length, 2);
    await button('Recover checkout').click();
    await button('Recover checkout').click();
    await page.getByText('Continue to secure checkout', { exact: true }).waitFor();
    await page.getByRole('radio', { name: /90-day Exam/ }).click();
    await button('Cancel previous checkout').click();
    await button('Open secure checkout').waitFor();
    assert.deepEqual(await calls(), [
      ['create-payment-link', { planCode: 'exam-90' }], ['create-payment-link', original],
      ['create-payment-link', { planCode: 'exam-30' }], ['create-payment-link', { planCode: 'exam-30' }],
      ['open', checkoutUrl], ['create-payment-link', original],
    ]);
  });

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
