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
  const panel = page.locator('.titan-workspace');
  await panel.waitFor({ state: 'attached' });
  assert.ok(await panel.evaluate(el => el.clientHeight > 0), 'Typing tests collapsed');
  await page.getByRole('button', { name: 'Start practice' }).tap();
  const editor = page.locator('.titan-editor');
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
