import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { inspectClientModule, auditClientSource, auditServedArtifacts, auditClientBoundary } from './client-boundary.mjs';

const syntheticToken = ['sk', 'proj', 'notARealCredential01234567890123456789'].join('-');
const scriptPath = fileURLToPath(new URL('./client-boundary.mjs', import.meta.url));

async function fixture(t, files = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'bhashayantra-client-boundary-'));
  // Only test-owned, resolved OS temporary directories are removed.
  t.after(async () => {
    assert.equal(path.dirname(root), path.resolve(tmpdir()));
    assert.match(path.basename(root), /^bhashayantra-client-boundary-/);
    await rm(root, { recursive: true, force: true });
  });
  await mkdir(path.join(root, 'app'));
  await mkdir(path.join(root, 'public'));
  const contents = { 'package.json': JSON.stringify({ dependencies: { react: 'test-only' } }), ...files };
  for (const [relative, content] of Object.entries(contents)) {
    const target = path.resolve(root, relative);
    assert.ok(target.startsWith(root + path.sep));
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  return root;
}

function categories(report) {
  return report.findings.map(finding => finding.category);
}

test('safe browser code and explicitly public nonsensitive configuration pass', () => {
  const source = `'use client';
    import { useState } from 'react';
    const endpoint = process.env.NEXT_PUBLIC_SITE_URL;
    const mode = process.env.NODE_ENV;
    const wrapped = (process.env).NEXT_PUBLIC_SITE_URL;
    const vite = import.meta.env.VITE_SITE_URL;
    const flags = [import.meta.env.MODE, import.meta.env.BASE_URL, import.meta.env.DEV,
      import.meta.env.PROD, import.meta.env.SSR];
    export const render = () => [useState, endpoint, mode, wrapped, vite, flags];`;
  const report = inspectClientModule(source, 'app/safe.tsx');
  assert.equal(report.isClient, true);
  assert.deepEqual(report.findings, []);
  assert.deepEqual(report.imports.map(item => item.value), ['react']);
});

test('erased type-only imports and re-exports are not client runtime dependencies', () => {
  const source = `import type { Secret } from './server';
    import { type Stats } from 'node:fs';
    export type { Other } from './private';
    export { type Another } from './database';`;
  const report = inspectClientModule(source, 'app/types.ts');
  assert.deepEqual(report.imports, []);
  assert.deepEqual(report.findings, []);
});

test('mixed type/value imports retain their runtime dependency', () => {
  const report = inspectClientModule(`import { type Stats, readFileSync } from 'node:fs';`, 'app/mixed.ts');
  assert.equal(report.imports.length, 1);
  assert.ok(categories(report).includes('client-server-import'));
});

for (const expression of [
  'process.env.API_KEY', 'process.env.NEXT_PUBLIC_API_KEY', 'process.env.NEXT_PUBLIC_ACCESS_KEY',
  'process.env.NEXT_PUBLIC_DATABASE_URL', "process['env']['NEXT_PUBLIC_TOKEN']",
  'process.env[chosenName]', 'import.meta.env.VITE_SECRET', 'import.meta.env.PUBLIC_API_KEY',
  'window.process.env.API_KEY', "globalThis['process']['env']['PASSWORD']",
]) {
  test(`private or sensitive environment access is rejected: ${expression}`, () => {
    const report = inspectClientModule(`export const value = ${expression};`, 'app/env.ts');
    assert.ok(categories(report).includes('client-private-environment'));
  });
}

for (const expression of ['const env = process.env;', 'const { env } = process;',
  'const alias = process;', 'const { VITE_SITE_URL } = import.meta.env;',
  'const { NEXT_PUBLIC_SITE_URL } = process.env;', 'const alias = globalThis.process;']) {
  test(`environment aliases/destructures fail closed: ${expression}`, () => {
    assert.ok(categories(inspectClientModule(expression, 'app/env.ts')).includes('client-broad-environment'));
  });
}

test('server directive, server packages and filesystem/crypto imports are rejected', () => {
  const report = inspectClientModule(`'use server';
    import 'server-only'; import { cookies } from 'next/headers';
    import fs from 'node:fs/promises'; import crypto from 'node:crypto';
    import Prisma from '@prisma/client'; import admin from 'firebase-admin/app';
    import pg from 'pg'; import Stripe from 'stripe';
    import { headers } from 'next/headers.js'; import NextServer from 'next/server.js';`, 'app/server-import.ts');
  assert.ok(categories(report).includes('client-reaches-server-module'));
  assert.equal(categories(report).filter(category => category === 'client-server-import').length, 10);
});

test('import calls, re-exports and require calls participate in the graph', () => {
  const report = inspectClientModule(`export { value } from './shared';
    const loaded = import('./lazy'); const legacy = require('./legacy');`, 'app/imports.ts');
  assert.deepEqual(report.imports.map(item => item.value), ['./shared', './lazy', './legacy']);
});

test('computed import/require paths require explicit review', () => {
  const report = inspectClientModule('const a = import(variable); const b = require(variable);', 'app/computed.ts');
  assert.equal(categories(report).filter(category => category === 'client-dynamic-import-unreviewed').length, 2);
});

test('parser diagnostics fail rather than silently skipping malformed source', () => {
  assert.ok(categories(inspectClientModule('export const invalid = ;', 'app/broken.ts')).includes('client-source-parse-error'));
});

test('direct and transitive client imports resolve aliases, re-exports and cycles', async t => {
  const root = await fixture(t, {
    'app/client.ts': `'use client'; import { value } from '@/shared'; export { value };`,
    'shared/index.ts': `export { value } from './value.js';`,
    'shared/value.ts': `import '../app/client'; export const value = process.env.API_KEY;`,
  });
  const report = await auditClientSource(root);
  assert.equal(report.clientEntryCount, 1);
  assert.equal(report.reachableFileCount, 3);
  assert.ok(report.findings.some(finding => finding.category === 'client-private-environment' && finding.path === 'shared/value.ts'));
});

test('server roots discover client entries imported from outside app', async t => {
  const root = await fixture(t, {
    'app/page.tsx': `import { Client } from '../components/client'; export default Client;`,
    'components/client.tsx': `'use client'; export const Client = () => process.env.API_KEY;`,
    'app/only-server.ts': `export const serverValue = process.env.API_KEY;`,
  });
  const report = await auditClientSource(root);
  assert.equal(report.clientEntryCount, 1);
  assert.equal(report.reachableFileCount, 1);
  assert.equal(report.findings.length, 1);
  assert.equal(report.findings[0].path, 'components/client.tsx');
});

test('server-source names cannot hide use-client entries; server-only code is not a client graph', async t => {
  const root = await fixture(t, {
    'app/page.tsx': `import { Client } from '../components/ui.server'; import '../server/data'; export default Client;`,
    'components/ui.server.tsx': `'use client'; export const Client = () => process.env.API_KEY;`,
    'server/data.ts': `import 'server-only'; import 'node:fs'; export const data = process.env.API_KEY;`,
  });
  const report = await auditClientSource(root);
  assert.equal(report.clientEntryCount, 1);
  assert.equal(report.reachableFileCount, 1);
  assert.deepEqual(categories(report), ['client-private-source-entry', 'client-private-environment']);
  assert.ok(report.findings.every(finding => finding.path === 'components/ui.server.tsx'));
});

for (const specifier of ['../.env.local?raw', '../.openai/hosting.json', '../private/payment',
  '../lib/payment.server', '../database/index', '../vite.config.ts', '../conversations/history.jsonl',
  '../%2eenv.local?raw', '../../outside-project', '../backend/supabase/functions/_shared/payment.ts',
  '../backend/supabase/templates/confirmation.html?raw', '../backend/supabase/tests/rls.test.sql?raw',
  '../BACKEND/README.md', '../%62ackend/source-files.json', '@/backend/runtime.d.ts']) {
  test(`private or escaping local imports are rejected before content access: ${specifier}`, async t => {
    const root = await fixture(t, { 'app/client.ts': `'use client'; import data from ${JSON.stringify(specifier)};` });
    const report = await auditClientSource(root);
    assert.equal(report.findings.length, 1);
    assert.ok(['client-private-config-import', 'client-import-outside-project'].includes(report.findings[0].category));
  });
}

test('query-suffixed safe source and declared packages pass, unknown aliases fail', async t => {
  const root = await fixture(t, {
    'app/client.ts': `'use client'; import React from 'react'; import './helper?raw'; import 'unconfigured/helper';`,
    'app/helper.ts': 'export const value = 1;',
  });
  const report = await auditClientSource(root);
  assert.equal(report.reachableFileCount, 2);
  assert.deepEqual(categories(report), ['client-import-alias-unreviewed']);
});

test('backend source stays private through transitive imports and server-root discovery', async t => {
  const root = await fixture(t, {
    'app/page.ts': `import '../backend/supabase/functions/_shared/payment';`,
    'app/client.ts': `'use client'; import '../shared/wrapper';`,
    'shared/wrapper.ts': `export * from '../backend/supabase/functions/_shared/payment';`,
    'backend/supabase/functions/_shared/payment.ts': `'use client'; throw new Error('must not be read as browser source');`,
  });
  const report = await auditClientSource(root);
  assert.equal(report.clientEntryCount, 1);
  assert.equal(report.reachableFileCount, 2);
  assert.deepEqual(categories(report), ['client-private-config-import']);
});

test('a backend directory nested under app fails before its source is traversed', async t => {
  const root = await fixture(t, {
    'app/BACKEND/page.tsx': `'use client'; export default () => null;`,
  });
  const report = await auditClientSource(root);
  assert.equal(report.clientEntryCount, 0);
  assert.deepEqual(report.findings, [{ category: 'client-private-source-entry', path: 'app/BACKEND' }]);
});

test('missing local client import fails closed', async t => {
  const root = await fixture(t, { 'app/client.ts': `'use client'; import './missing';` });
  assert.deepEqual(categories(await auditClientSource(root)), ['client-local-import-unresolved']);
});

test('private client entry locations and unknown asset imports fail closed', async t => {
  const root = await fixture(t, {
    'app/api/client.ts': `'use client'; export const value = 1;`,
    'app/client.ts': `'use client'; import './unknown.dat';`,
    'app/unknown.dat': 'fixture only',
  });
  assert.deepEqual(categories(await auditClientSource(root)), ['client-private-source-entry', 'client-unreviewed-import-type']);
});

test('approved imported binary assets are not interpreted as executable source', async t => {
  const root = await fixture(t, {
    'app/client.ts': `'use client'; import './artwork.png';`,
    'app/artwork.png': Buffer.from('test fixture; not a real image'),
  });
  const report = await auditClientSource(root);
  assert.equal(report.reachableFileCount, 2);
  assert.deepEqual(report.findings, []);
});

test('text/JSON assets imported by clients are scanned for literal credentials', async t => {
  const root = await fixture(t, {
    'app/client.ts': `'use client'; import './settings.json';`,
    'app/settings.json': JSON.stringify({ key: syntheticToken }),
  });
  const report = await auditClientSource(root);
  assert.ok(report.findings.some(finding => finding.category === 'openai-key' && finding.path === 'app/settings.json'));
  assert.ok(!JSON.stringify(report).includes(syntheticToken));
});

test('public text is scanned but binary pixel contents are explicitly not certified', async t => {
  const root = await fixture(t, { 'public/site.js': `const value = ${JSON.stringify(syntheticToken)};`,
    'public/illustration.png': Buffer.from('test-fixture-not-a-real-image') });
  const report = await auditServedArtifacts(root);
  assert.equal(report.fileCount, 2);
  assert.equal(report.binaryCount, 1);
  assert.deepEqual(categories(report), ['openai-key']);
  assert.ok(!JSON.stringify(report).includes(syntheticToken));
});

test('public sensitive config filenames and source maps are rejected', async t => {
  const root = await fixture(t, {
    'public/.env.local': 'fixture only', 'public/hosting.json': '{}', 'public/package.json': '{}',
    'public/.openai/hosting.example.json': '{}', 'public/app.js.map': '{}',
    'public/app.js': '//# sourceMappingURL=data:application/json;base64,e30=',
  });
  const report = await auditServedArtifacts(root);
  assert.equal(categories(report).filter(category => category === 'served-private-file').length, 4);
  assert.ok(categories(report).includes('served-source-map'));
  assert.ok(categories(report).includes('served-source-map-reference'));
});

test('reviewed backend source and metadata cannot be served from public or built output', async t => {
  const root = await fixture(t, {
    'public/backend/supabase/config.toml': '# source only',
    'public/backend/supabase/tests/rls.test.sql': 'select 1;',
    'public/backend/README.md': 'source only',
    'public/assets/BACKEND/provenance.json': '{}',
    'dist/client/backend/supabase/templates/confirmation.html': '<p>source only</p>',
    'dist/client/backend/source-files.json': '{}',
    'dist/client/vinext-client-entry-manifest.json': JSON.stringify({ appBrowserEntry: 'entry.js' }),
    'dist/client/entry.js': 'export const value = 1;',
  });
  const report = await auditServedArtifacts(root, true);
  assert.equal(report.findings.length, 6);
  assert.ok(report.findings.every(item => item.category === 'served-private-file'));
});

test('sensitive public environment names fail even with no assigned credential', async t => {
  const root = await fixture(t, { 'public/config.js': "const fieldNames = ['NEXT_PUBLIC_API_KEY', 'VITE_DATABASE_URL', 'PUBLIC_SECRET', 'NEXT_PUBLIC_apiKey'];" });
  assert.equal(categories(await auditServedArtifacts(root)).filter(category => category === 'served-sensitive-public-environment').length, 4);
});

test('actual Vinext browser build layout and generated hosting text pass', async t => {
  const root = await fixture(t, {
    'dist/client/vinext-client-entry-manifest.json': JSON.stringify({ appBrowserEntry: '_next/static/chunks/entry.js' }),
    'dist/client/_next/static/chunks/entry.js': 'export const value = 1;',
    'dist/client/_next/static/chunks/style.css': ':root { color: #fff; }',
    'dist/client/_next/static/media/font.woff2': Buffer.from('test fixture'),
    'dist/client/.vite/manifest.json': '{}',
    'dist/client/_headers': '/_next/static/*\n  Cache-Control: public, max-age=31536000, immutable',
    'dist/client/.assetsignore': '_headers\n.assetsignore',
  });
  const report = await auditClientBoundary(root, true);
  assert.equal(report.artifacts.fileCount, 7);
  assert.equal(report.artifacts.binaryCount, 1);
  assert.deepEqual(report.findings, []);
  assert.match(report.limitation, /binary pixels\/metadata/);
});

test('build check scans even unreferenced chunks, CSS, HTML and hosting metadata', async t => {
  const root = await fixture(t, {
    'dist/client/vinext-client-entry-manifest.json': JSON.stringify({ appBrowserEntry: 'entry.js' }),
    'dist/client/entry.js': 'export const value = 1;',
    'dist/client/unreferenced.js': `const value = ${JSON.stringify(syntheticToken)};`,
    'dist/client/stylesheet.css': `/* ${syntheticToken} */`,
    'dist/client/page.html': `<div>${syntheticToken}</div>`,
    'dist/client/_headers': `/* ${syntheticToken} */`,
  });
  assert.equal(categories(await auditServedArtifacts(root, true)).filter(category => category === 'openai-key').length, 4);
});

test('missing build output or incomplete manifest fails closed', async t => {
  const root = await fixture(t);
  const first = await auditServedArtifacts(root, true);
  assert.ok(categories(first).includes('built-output-missing'));
  assert.ok(categories(first).includes('built-client-entry-invalid-or-missing'));
  await mkdir(path.join(root, 'dist/client'), { recursive: true });
  await writeFile(path.join(root, 'dist/client/vinext-client-entry-manifest.json'), '{}');
  assert.ok(categories(await auditServedArtifacts(root, true)).includes('built-client-entry-invalid-or-missing'));
});

test('manifest cannot claim an entry outside browser output', async t => {
  const root = await fixture(t, {
    'dist/client/vinext-client-entry-manifest.json': JSON.stringify({ appBrowserEntry: '../server/entry.js' }),
    'dist/server/entry.js': 'fixture server only',
  });
  assert.ok(categories(await auditServedArtifacts(root, true)).includes('built-client-entry-invalid-or-missing'));
});

test('public directory junction/symlink is not traversed', async t => {
  const root = await fixture(t);
  const target = path.join(root, 'only-local');
  await mkdir(target);
  await writeFile(path.join(target, 'hidden.txt'), syntheticToken);
  await rm(path.join(root, 'public'), { recursive: true });
  try { await symlink(target, path.join(root, 'public'), process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) {
    if (['EPERM', 'EACCES', 'ENOSYS'].includes(error.code)) { t.skip('OS does not permit test-owned links'); return; }
    throw error;
  }
  const report = await auditServedArtifacts(root);
  assert.deepEqual(categories(report), ['served-symlink']);
  assert.equal(report.binaryCount, 0);
});

test('CLI emits only locations/categories, not detected credentials', async t => {
  const root = await fixture(t, { 'public/site.js': `const value = ${JSON.stringify(syntheticToken)};` });
  const result = spawnSync(process.execPath, [scriptPath, '--root', root], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.ok(!result.stdout.includes(syntheticToken));
  assert.equal(result.stderr, '');
  const report = JSON.parse(result.stdout);
  assert.deepEqual(categories(report), ['openai-key']);
  assert.deepEqual(Object.keys(report.findings[0]).sort(), ['category', 'line', 'path']);
});

test('CLI check failure is redacted and exits nonzero', async t => {
  const root = await fixture(t);
  const result = spawnSync(process.execPath, [scriptPath, '--root', path.join(root, 'not-present')], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.equal(result.stderr, '');
  assert.deepEqual(categories(JSON.parse(result.stdout)), ['client-boundary-check-failed']);
});
