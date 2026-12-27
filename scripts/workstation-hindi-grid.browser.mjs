// node scripts/workstation-hindi-grid.browser.mjs <local Workstation Vite port>
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';

const port = Number(process.argv[2]);
assert(Number.isInteger(port) && port > 0 && port <= 65535, 'Supply a local Workstation port');
const origin = 'http://127.0.0.1:' + port;

test('Hindi character browser fits its panel and preserves keyboard input', async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ hasTouch: true, isMobile: true, reducedMotion: 'reduce', serviceWorkers: 'block' });
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort());
  await page.goto(origin + '/workstation/?preview=1', { waitUntil: 'networkidle' });
  const panel = page.locator('.character-browser');
  const keys = panel.locator('.character-grid button');
  await panel.waitFor();
  await page.evaluate(() => document.fonts.ready);

  // Use the full library as the source of truth for each group's shortcut order.
  await panel.getByRole('button', { name: 'View All Characters' }).tap();
  const library = await page.locator('.full-character-grid button').evaluateAll(buttons =>
    buttons.map(button => [button.querySelector('span').textContent, button.querySelector('strong').textContent]));
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).tap();
  const tabs = panel.getByRole('tab');
  assert.equal(await tabs.count(), 5);
  for (const tab of await tabs.all()) {
    await tab.tap();
    const group = await tab.textContent();
    const expected = library.filter(([name]) => name === group).slice(0, 13).map(([, char]) => char);
    assert.equal(expected.length, 13);
    assert.deepEqual(await keys.locator('strong').allTextContents(), expected);

    for (const [width, height] of [
      [320, 568], [360, 800], [390, 844], [412, 915], [768, 1024], [1440, 900], [1920, 1080],
      [568, 320], [800, 360], [844, 390], [915, 412], [1024, 768], [820, 600], [821, 600], [1181, 760],
    ]) {
      await page.setViewportSize({ width, height });
      const result = await page.evaluate(() => {
        const grid = document.querySelector('.character-grid');
        const parent = grid.getBoundingClientRect();
        const cells = Array.from(grid.children, button => button.getBoundingClientRect());
        const overflow = ['html', '.workspace', '.character-browser', '.character-tabs', '.character-grid', '.typing-suggestions']
          .filter(selector => {
            const el = document.querySelector(selector);
            return el.scrollWidth > el.clientWidth;
          });
        return {
          overflow,
          fits: cells.every(cell => cell.width >= 42 && cell.height >= 58 &&
            cell.left >= parent.left && cell.right <= parent.right + 0.1 && cell.right <= innerWidth),
          columns: cells.filter(cell => cell.top === cells[0].top).length,
        };
      });
      const label = group + ' ' + width + 'x' + height;
      assert.deepEqual(result.overflow, [], label);
      assert.ok(result.fits, label);
      if (width >= 1440) assert.equal(result.columns, 13, label);
      if (width === 412 || width === 768) assert.equal(result.columns, 7, label);
    }
  }

  await page.setViewportSize({ width: 320, height: 568 });
  await tabs.first().tap();
  await keys.last().tap();
  const source = page.locator('#typing-source');
  assert.equal(await source.inputValue(), 'अः');
  await source.tap();
  await page.setViewportSize({ width: 320, height: 300 });
  await page.getByRole('button', { name: 'Show Keyboard' }).tap();
  await page.locator('.keyboard-key[title="Type 1"]').tap();
  assert.ok((await source.inputValue()).includes('1'));
  assert.ok(await page.locator('.workspace').evaluate(el => el.scrollWidth === el.clientWidth));
});

test('short touch screens keep the first typing line clear of the sticky toolbar', async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({
    hasTouch: true, isMobile: true, viewport: { width: 568, height: 320 }, reducedMotion: 'reduce',
  });
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort());
  await page.goto(origin + '/workstation/?preview=1', { waitUntil: 'networkidle' });
  const source = page.locator('#typing-source');
  const toolbar = page.locator('.workspace-topbar');
  await source.waitFor();
  await page.evaluate(() => document.fonts.ready);
  await source.evaluate(el => {
    el.blur();
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
  });
  const sticky = () => toolbar.evaluate(el => getComputedStyle(el).position);
  assert.equal(await sticky(), 'sticky');
  await source.tap();
  // Simulate reduced space only. A physical software keyboard is a separate check.
  await page.setViewportSize({ width: 568, height: 170 });
  await page.keyboard.insertText('नमस्ते');
  assert.equal(await source.inputValue(), 'नमस्ते');
  assert.ok(await source.evaluate(el => {
    const box = el.getBoundingClientRect();
    const css = getComputedStyle(el);
    const y = box.top + parseFloat(css.paddingTop) + parseFloat(css.fontSize) / 2;
    return document.activeElement === el && document.elementFromPoint(box.left + 30, y) === el;
  }), 'the toolbar covers the first line');
  await page.setViewportSize({ width: 390, height: 844 });
  // Rotation alone must not put the toolbar back over a focused editor.
  assert.equal(await sticky(), 'relative');
  await source.blur();
  assert.equal(await sticky(), 'sticky');
  await page.setViewportSize({ width: 568, height: 320 });
  await source.focus();
  assert.equal(await sticky(), 'relative');
  await source.blur();
  assert.equal(await sticky(), 'sticky');
});
