// Run on the private V1 staging directory only, after the route CSP generator.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [server, snapshot] = process.argv.slice(2);
assert(server && snapshot, 'Expected server directory and canonical 404 HTML from this build');
const path = join(server, 'production-entry.mjs');
const template = await readFile(path, 'utf8');
const document = await readFile(snapshot, 'utf8');
const fallback = JSON.parse(template.match(/^const fallback = (".*");$/m)?.[1] ?? 'null');
assert(fallback && document.includes('404'), 'Missing fallback or error document');
const inline = /<(script|style)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
for (const [, tag, attrs, body] of document.matchAll(inline)) {
  if (!body.trim() || /\bsrc\s*=/i.test(attrs)) continue;
  const directive = tag === 'script' ? 'script-src' : 'style-src-elem';
  const policy = fallback.split(';').map(s => s.trim()).find(d => d.startsWith(directive + ' '));
  const hash = createHash('sha256').update(body.replace(/\r\n?/g, '\n')).digest('base64');
  assert(policy?.split(/\s+/).includes("'sha256-" + hash + "'"), 'Untrusted fallback bytes');
}

const call = 'const response = await originalWorker.fetch(request, env, context);';
assert.equal(template.split(call).length, 2, 'Unexpected Worker wrapper or already staged');
const source = [
  "import { canonicalNotFound } from './v1-not-found.mjs';",
  'const missingPage = ' + JSON.stringify(document) + ';',
  template.replace(call, 'const response = canonicalNotFound(request, await originalWorker.fetch(request, env, context), missingPage);'),
].join('\n');
await copyFile(new URL('./v1-not-found.mjs', import.meta.url), join(server, 'v1-not-found.mjs'));
await writeFile(path, source);
