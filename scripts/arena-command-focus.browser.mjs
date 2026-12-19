// Run against a local Arena build with node scripts/arena-command-focus.browser.mjs <port>.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';

const port = Number(process.argv[2]);
assert(Number.isInteger(port) && port > 0 && port <= 65535, 'Supply a local Arena port');
const origin = 'http://127.0.0.1:' + port;

for (const reducedMotion of ['no-preference', 'reduce']) {
  test('Commands restores editable keyboard selection with motion ' + reducedMotion, async t => {
    const browser = await chromium.launch({ channel: 'chrome' });
    t.after(() => browser.close());
    const page = await browser.newPage({ reducedMotion, serviceWorkers: 'block' });
    await page.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.continue() : route.abort());
    await page.goto(origin + '/play', { waitUntil: 'networkidle' });
    const field = page.getByRole('textbox', { name: 'Typing input' });
    const search = page.getByRole('combobox', { name: 'Search commands' });
    // A hidden dialog still exists until React processes its native close event.
    const dialog = page.locator('dialog');
    await field.focus();
    for (const [index, steps] of [[], ['Shift+Tab'], ['Shift+Tab', 'Tab']].entries()) {
      await page.keyboard.press('Escape');
      await search.waitFor();
      for (const key of steps) await page.keyboard.press(key);
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      assert(await field.evaluate(el => el === document.activeElement));
      // A locator action here would refocus the field and could mask the failure.
      await page.keyboard.press('the'[index]);
      assert.equal(await field.inputValue(), 'the'.slice(0, index + 1));
    }

    await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('Escape');
    await search.waitFor();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    assert.deepEqual(await field.evaluate(el =>
      [el.selectionStart, el.selectionEnd, el.selectionDirection]), [2, 3, 'backward']);
    await page.keyboard.press('a');
    assert.equal(await field.inputValue(), 'tha');
  });
}
