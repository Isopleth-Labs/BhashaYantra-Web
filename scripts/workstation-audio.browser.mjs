// node scripts/workstation-audio.browser.mjs <local Workstation Vite port>
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';

const port = Number(process.argv[2]);
assert(Number.isInteger(port) && port > 0 && port <= 65535);
const origin = 'http://127.0.0.1:' + port;

// 100 ms of silence, 8-bit mono PCM at 8 kHz.
function silence() {
  const bytes = Buffer.alloc(844, 128);
  bytes.write('RIFF');
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(8000, 24);
  bytes.writeUInt32LE(8000, 28);
  bytes.writeUInt16LE(1, 32);
  bytes.writeUInt16LE(8, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(bytes.length - 44, 40);
  return bytes;
}

test('stenography keeps the filename as text and releases replaced local playback URLs', async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ reducedMotion: 'reduce', serviceWorkers: 'block' });
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort());
  await page.goto(origin + '/workstation/?preview=1', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Stenography', exact: true }).click();
  const picker = page.locator('input[accept="audio/*"]');
  const audio = page.locator('audio.steno-audio');
  const name = '<em>lesson.wav';
  await picker.setInputFiles({ name, mimeType: 'audio/wav', buffer: silence() });
  await page.waitForFunction(() => document.querySelector('audio.steno-audio')?.duration === 0.1);
  const original = await audio.evaluate(el => el.src);
  assert.equal(new URL(original).protocol, 'blob:');
  assert.equal(new URL(original).origin, origin);
  assert.ok((await page.locator('.steno-audio-choice').textContent()).includes(name));
  assert.equal(await page.locator('.steno-audio-choice em').count(), 0);

  await picker.setInputFiles({ name: 'document.wav', mimeType: 'text/html', buffer: Buffer.from('document') });
  await page.getByText(/Choose a supported audio recording/).first().waitFor();
  assert.equal(await audio.evaluate(el => el.src), original);

  await page.evaluate(() => {
    const originalCreate = URL.createObjectURL;
    URL.createObjectURL = () => {
      URL.createObjectURL = originalCreate;
      return 'blob:https://example.invalid/untrusted';
    };
  });
  await picker.setInputFiles({ name: 'foreign.wav', mimeType: 'audio/wav', buffer: silence() });
  await page.getByText('Unable to open local audio in this browser.').first().waitFor();
  assert.equal(await audio.evaluate(el => el.src), original);

  await picker.setInputFiles({ name: 'second.wav', mimeType: 'audio/wav', buffer: silence() });
  await page.waitForFunction(first => {
    const el = document.querySelector('audio.steno-audio');
    return el.src !== first && el.duration === 0.1;
  }, original);
  assert.equal(await page.evaluate(url => fetch(url).then(() => true, () => false), original), false);
});
