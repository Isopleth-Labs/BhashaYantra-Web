// node scripts/workstation-mobile-training.browser.mjs <local Workstation Vite port>
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';

const port = Number(process.argv[2]);
assert(Number.isInteger(port) && port > 0 && port <= 65535, 'Supply a local Workstation port');
const origin = 'http://127.0.0.1:' + port;

async function openTraining(t, width, height) {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width, height }, hasTouch: true, isMobile: true,
    reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort());
  await page.goto(origin + '/workstation/?preview=1', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Typing Test', exact: true }).tap();
  await page.locator('.exam-experience.configuration-active').waitFor();
  await page.evaluate(() => document.fonts.ready);
  return page;
}

test('short landscape keeps Typing tests visible and the focused editor reachable', async t => {
  const page = await openTraining(t, 568, 320);
  await page.getByRole('button', { name: 'Typing tests', exact: true }).tap();
  const start = page.getByRole('button', { name: 'Start practice' });
  // Scroll only the document. Locator auto-scrolling could mask a clipped setup.
  const point = await start.evaluate(el => {
    window.scrollTo({ top: document.scrollingElement.scrollHeight, behavior: 'instant' });
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const panel = el.closest('.titan-workspace').getBoundingClientRect();
    return scrollY > 0 && panel.top < 0 && panel.bottom >= r.bottom &&
      r.top >= 0 && r.bottom <= innerHeight && el.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
  });
  assert.ok(point, 'Start practice unreachable after scrolling the setup');
  await page.touchscreen.tap(point.x, point.y);
  const editor = page.locator('.titan-editor');
  await editor.waitFor();
  assert.ok(await page.locator('.titan-reference').evaluate(el => {
    const r = el.getBoundingClientRect();
    return document.activeElement.matches('.titan-editor') && r.top >= 0 &&
      el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + 8));
  }), 'Starting practice left the reference above the viewport or behind a header');
  await editor.tap();
  // Simulate a keyboard shrinking the viewport. This does not exercise a native IME.
  await page.setViewportSize({ width: 568, height: 170 });
  await page.waitForFunction(() => {
    const el = document.querySelector('.titan-editor');
    const r = el.getBoundingClientRect();
    return document.activeElement === el && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight &&
      [r.top + 2, r.bottom - 2].every(y => document.elementFromPoint(r.x + r.width / 2, y) === el);
  }, null, { timeout: 3000 });
});

test('Shift and Virtual keyboard receive taps as focus leaves the practice editor', async t => {
  const page = await openTraining(t, 568, 320);
  await page.getByRole('button', { name: 'Typing tests', exact: true }).tap();
  await page.getByLabel('Hindi input method').selectOption('layout');
  await page.getByRole('button', { name: 'Start practice' }).tap();
  const toggle = page.getByRole('button', { name: 'Virtual keyboard' });
  await toggle.tap();
  const shift = page.locator('.titan-keyboard').getByRole('button', { name: 'Shift' });
  for (const [button, name, pressed] of [[shift, 'Shift', 'true'], [toggle, 'Virtual keyboard', 'false']]) {
    await page.locator('.titan-editor').focus();
    const point = await button.evaluate(el => {
      // A sticky toolbar returning during the tap would cover this point.
      const band = document.querySelector('.workspace-topbar').offsetHeight;
      window.scrollBy({ top: el.getBoundingClientRect().bottom - band, behavior: 'instant' });
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      return document.activeElement.matches('.titan-editor') && y < band &&
        document.elementFromPoint(x, y) === el ? { x, y } : null;
    });
    assert.ok(point, name + ' must be reachable with the editor focused');
    await page.touchscreen.tap(point.x, point.y);
    assert.equal(await button.getAttribute('aria-pressed'), pressed, name + ' missed the tap');
  }
});

test('portrait Exam Practice exposes the last passage without a nested scroll trap', async t => {
  const page = await openTraining(t, 390, 844);
  const passage = page.locator('.exam-selected-preview blockquote');
  await passage.waitFor();
  // Scroll the document itself so an automated click cannot unclip a hidden parent.
  const visible = await passage.evaluate(el => {
    const doc = document.scrollingElement;
    window.scrollTo({ top: doc.scrollHeight, behavior: 'instant' });
    const r = el.getBoundingClientRect();
    return doc.scrollWidth <= innerWidth && el.scrollHeight <= el.clientHeight + 1 &&
      r.bottom <= innerHeight + 1 && el.contains(document.elementFromPoint(r.x + r.width / 2, r.bottom - 3));
  });
  assert.ok(visible, 'Final reference passage clipped');
  await page.getByRole('button', { name: 'Open practice', exact: true }).tap();
  await page.locator('.exam-experience.session-active').waitFor();
  assert.equal(await page.locator('.training-tools-switch').isVisible(), false);
  assert.equal(await page.locator('#root').evaluate(el => getComputedStyle(el).overflowY), 'hidden');
});

test('touch tablets switch Typing tests between document and pane scrolling at the width boundary', async t => {
  const page = await openTraining(t, 1101, 420);
  await page.getByRole('button', { name: 'Typing tests', exact: true }).tap();
  const pane = page.locator('.titan-workspace');
  await pane.waitFor();
  const scrollOwners = () => pane.evaluate(el => ({
    document: document.scrollingElement.scrollHeight > innerHeight,
    pane: getComputedStyle(el).overflowY === 'auto' && el.scrollHeight > el.clientHeight,
  }));

  assert.deepEqual(await scrollOwners(), { document: false, pane: true });
  await page.setViewportSize({ width: 1100, height: 420 });
  assert.deepEqual(await scrollOwners(), { document: true, pane: false });
  await page.setViewportSize({ width: 1101, height: 420 });
  assert.deepEqual(await scrollOwners(), { document: false, pane: true });
});
