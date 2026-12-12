import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { backendSourcePaths, backendMetadataPaths, webSourcePaths } from './backend-source-policy.mjs';
import { auditBackendBoundary } from './backend-boundary.mjs';

const functionPath = 'supabase/functions/account-me/index.ts';
const cliPath = fileURLToPath(new URL('./backend-boundary.mjs', import.meta.url));
const hash = value => createHash('sha256').update(value.replaceAll('\r\n', '\n')).digest('hex');
const categories = report => report.findings.map(finding => finding.category);

test('the Data API exposes only reviewed application schemas, keeping queues and Vault private', async () => {
  const config = await readFile(new URL('../backend/supabase/config.toml', import.meta.url), 'utf8');
  const sections = config.split(/^\[api\][ \t]*\r?$/m);
  assert.equal(sections.length, 2, 'one explicit API configuration is required');
  const api = sections[1].split(/^\[/m)[0];
  const assignments = [...api.matchAll(/^schemas[ \t]*=[ \t]*(\[[^\r\n]*\])[ \t]*(?:#.*)?\r?$/gm)];
  assert.equal(assignments.length, 1, 'exposed schemas must be configured explicitly');
  // Keep the reviewed single-line JSON-compatible TOML array fail-closed.
  assert.deepEqual(JSON.parse(assignments[0][1]), ['public', 'graphql_public'],
    'extension schemas such as net, vault and cron must never enter the Data API');
});

async function fixture(t, overrides = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'bhashayantra-backend-boundary-'));
  t.after(async () => {
    assert.equal(path.dirname(root), path.resolve(tmpdir()));
    assert.match(path.basename(root), /^bhashayantra-backend-boundary-/);
    await rm(root, { recursive: true, force: true });
  });
  const files = {};
  for (const relative of backendSourcePaths) {
    files[relative] = relative.endsWith('.ts') ? 'export const value = 1;\n'
      : relative.endsWith('.json') ? '{}\n' : '# Synthetic source fixture\n';
  }
  for (const relative of backendMetadataPaths) files[relative] = 'Synthetic metadata fixture\n';
  files[functionPath] = `import '../_shared/security.ts';\nimport { createClient } from 'https://esm.sh/@supabase/supabase-js@2.112.0';\n`;
  Object.assign(files, overrides);
  files['source-files.json'] = JSON.stringify({ version: 1, files: [...backendSourcePaths] });
  files['provenance.json'] = JSON.stringify({ version: 1, sourceRef: 'a'.repeat(40),
    sourceState: 'reviewed local working tree', hashEncoding: 'utf8-lf', notes: ['Synthetic test fixture'],
    files: [...backendSourcePaths, 'LICENSE.md', 'THIRD_PARTY_NOTICES.md'].map(relative => ({
      path: relative, sourceSha256: webSourcePaths.includes(relative) ? null : hash(files[relative]), importedSha256: hash(files[relative]),
    })),
  });
  for (const [relative, content] of Object.entries(files)) {
    const target = path.resolve(root, 'backend', relative);
    assert.ok(target.startsWith(path.join(root, 'backend') + path.sep));
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  return root;
}

test('the exact reviewed inventory and pinned server import pass without executing handlers', async t => {
  const root = await fixture(t, { [functionPath]: `import '../_shared/security.ts';\nimport { createClient } from 'https://esm.sh/@supabase/supabase-js@2.112.0';\nthrow new Error('never execute handlers');\n` });
  const report = await auditBackendBoundary({ root });
  assert.equal(report.sourceFileCount, 43);
  assert.equal(report.metadataFileCount, 8);
  assert.equal(report.remoteImportCount, 1);
  assert.deepEqual(report.findings, []);
  assert.match(report.limitation, /No code execution, network/);
});

test('CRLF checkouts preserve the normalized import provenance without trimming content', async t => {
  const root = await fixture(t);
  const target = path.join(root, 'backend', functionPath);
  await writeFile(target, (await readFile(target, 'utf8')).replaceAll('\n', '\r\n'));
  assert.deepEqual((await auditBackendBoundary({ root })).findings, []);
  await writeFile(target, (await readFile(target, 'utf8')) + '\r\n');
  assert.ok(categories(await auditBackendBoundary({ root })).includes('backend-provenance-hash-mismatch'));
});

for (const statement of [
  `import '../_shared/security';`,
  `import '../_shared/./security.ts';`,
  `import '../_shared/security.ts?raw';`,
  `import '../_shared/%73ecurity.ts';`,
  `import '../_shared/unreviewed.ts';`,
  `import '../../../../../.env.local';`,
  `import '@/app/page';`,
  `import 'node:fs';`,
  `import 'npm:@supabase/supabase-js@2.112.0';`,
  `import 'https://esm.sh/@supabase/supabase-js@2.112.1';`,
  `import 'https://esm.sh/@supabase/supabase-js@2.112.0?target=deno';`,
  `export * from '../_shared/unreviewed.ts';`,
  `type Secret = import('../../../../../.env.local');`,
  `const handler = import(chosenModule);`,
  `const handler = require('../_shared/security.ts');`,
  `/// <reference path="../../../../../.env.local" />\nexport const x = 1;`,
]) {
  test(`unreviewed imports and alternate loaders fail closed: ${statement}`, async t => {
    const root = await fixture(t, { [functionPath]: statement });
    const report = await auditBackendBoundary({ root });
    assert.ok(report.findings.length);
    assert.ok(report.findings.every(finding => finding.path === `backend/${functionPath}`));
  });
}

test('malformed TypeScript is reported instead of skipped', async t => {
  const root = await fixture(t, { [functionPath]: 'export const broken = ;' });
  assert.ok(categories(await auditBackendBoundary({ root })).includes('backend-source-parse-error'));
});

test('a forged source inventory cannot add private files or duplicate reviewed entries', async t => {
  const root = await fixture(t);
  const target = path.join(root, 'backend/source-files.json');
  for (const files of [[...backendSourcePaths, '../.env.local'],
    [...backendSourcePaths.slice(1), backendSourcePaths[1]],
    [...backendSourcePaths.slice(1), 'supabase\\config.toml']]) {
    await writeFile(target, JSON.stringify({ version: 1, files }));
    assert.ok(categories(await auditBackendBoundary({ root })).includes('backend-source-manifest-invalid'));
  }
});

test('unknown files and private directories are reported without reading their contents', async t => {
  const root = await fixture(t);
  const privateFixture = ['sb', 'secret', 'private'.padEnd(32, 'x')].join('_');
  await mkdir(path.join(root, 'backend/supabase/.private-new-state'));
  await writeFile(path.join(root, 'backend/supabase/.private-new-state/project-ref'), privateFixture);
  await writeFile(path.join(root, 'backend/.env.local'), privateFixture);
  await writeFile(path.join(root, 'backend/supabase/migrations/export.sql'), privateFixture);
  const report = await auditBackendBoundary({ root });
  assert.deepEqual(categories(report).sort(), ['backend-unreviewed-directory', 'backend-unreviewed-file', 'backend-unreviewed-file']);
  assert.ok(!JSON.stringify(report).includes(privateFixture));
});

test('only the three exact regular CLI state directories are excluded without reading their contents', async t => {
  const root = await fixture(t);
  const privateFixture = ['sb', 'secret', 'private-state01234567890123456789'].join('_');
  for (const name of ['.temp', '.branches', 'snippets']) {
    await mkdir(path.join(root, 'backend/supabase', name));
    await writeFile(path.join(root, 'backend/supabase', name, 'private-state'), privateFixture);
  }
  const report = await auditBackendBoundary({ root });
  assert.equal(report.excludedLocalDirectoryCount, 3);
  assert.deepEqual(report.findings, []);
  assert.ok(!JSON.stringify(report).includes(privateFixture));
});

test('CLI state exclusions never permit junctions or symlinks', async t => {
  const root = await fixture(t);
  const target = path.join(root, 'local-state');
  await mkdir(target);
  await writeFile(path.join(target, 'private-state'), 'must remain unread');
  try {
    for (const name of ['.temp', '.branches', 'snippets']) {
      await symlink(target, path.join(root, 'backend/supabase', name), process.platform === 'win32' ? 'junction' : 'dir');
    }
  } catch (error) {
    if (['EPERM', 'EACCES', 'ENOSYS'].includes(error.code)) { t.skip('OS denies test-owned directory links'); return; }
    throw error;
  }
  const report = await auditBackendBoundary({ root });
  assert.equal(report.excludedLocalDirectoryCount, 0);
  assert.deepEqual(categories(report), ['backend-symlink', 'backend-symlink', 'backend-symlink']);
  assert.ok(!JSON.stringify(report).includes('must remain unread'));
});

test('an unsafe dependency in a shared helper is checked even when no handler imports it', async t => {
  const relative = 'supabase/functions/_shared/payment.ts';
  const root = await fixture(t, { [relative]: `export * from './unreviewed.ts';` });
  const report = await auditBackendBoundary({ root });
  assert.deepEqual(report.findings.map(finding => [finding.category, finding.path]),
    [['backend-unsafe-local-import', `backend/${relative}`]]);
});

test('invalid UTF-8 cannot be treated as reviewed source text', async t => {
  const root = await fixture(t);
  await writeFile(path.join(root, 'backend/supabase/tests/rls.test.sql'), Buffer.from([0xff, 0xfe, 0xfd]));
  const report = await auditBackendBoundary({ root });
  assert.ok(categories(report).includes('backend-unsafe-source-file'));
});

test('reviewed files remain secret-scanned and findings never expose detected values', async t => {
  const fake = ['sb', 'secret', 'synthetic'.padEnd(32, 'x')].join('_');
  const root = await fixture(t, { 'supabase/tests/rls.test.sql': `-- ${fake}\n` });
  const report = await auditBackendBoundary({ root });
  assert.deepEqual(categories(report), ['supabase-secret-key']);
  assert.ok(!JSON.stringify(report).includes(fake));
  const result = spawnSync(process.execPath, [cliPath, '--root', root], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.equal(result.stderr, '');
  assert.ok(!result.stdout.includes(fake));
});

test('provenance must cover the exact source and licence files with valid hashes', async t => {
  const root = await fixture(t);
  const target = path.join(root, 'backend/provenance.json');
  const provenance = JSON.parse(await readFile(target, 'utf8'));
  provenance.files[0] = { ...provenance.files[0], path: '../.env.local' };
  await writeFile(target, JSON.stringify(provenance));
  assert.ok(categories(await auditBackendBoundary({ root })).includes('backend-provenance-invalid'));
});

test('only the three fixed web-authored paths may omit an original source hash', async t => {
  const root = await fixture(t);
  const target = path.join(root, 'backend/provenance.json');
  const provenance = JSON.parse(await readFile(target, 'utf8'));
  const original = provenance.files.find(file => file.path === 'supabase/config.toml');
  original.sourceSha256 = null;
  await writeFile(target, JSON.stringify(provenance));
  assert.ok(categories(await auditBackendBoundary({ root })).includes('backend-provenance-invalid'));
});

test('missing reviewed files fail even when a caller supplies a narrower manifest', async t => {
  const root = await fixture(t);
  await rm(path.join(root, 'backend', functionPath));
  await writeFile(path.join(root, 'backend/source-files.json'), JSON.stringify({ version: 1,
    files: backendSourcePaths.filter(relative => relative !== functionPath) }));
  const report = await auditBackendBoundary({ root });
  assert.ok(categories(report).includes('backend-reviewed-file-missing'));
  assert.ok(categories(report).includes('backend-source-manifest-invalid'));
});

test('reviewed file symlinks cannot introduce outside content', async t => {
  const root = await fixture(t);
  const target = path.join(root, 'backend', functionPath);
  const outside = path.join(root, 'local-only.ts');
  await writeFile(outside, 'throw new Error("must remain unread");');
  await rm(target);
  try { await symlink(outside, target, 'file'); }
  catch (error) {
    if (['EPERM', 'EACCES', 'ENOSYS'].includes(error.code)) { t.skip('OS denies test-owned file links'); return; }
    throw error;
  }
  const report = await auditBackendBoundary({ root });
  assert.ok(categories(report).includes('backend-symlink'));
  assert.ok(categories(report).includes('backend-reviewed-file-missing'));
  assert.ok(!JSON.stringify(report).includes('must remain unread'));
});

test('a backend directory junction is rejected without traversing it', async t => {
  const root = await fixture(t);
  const target = path.join(root, 'original-backend');
  // Move only the exact test-owned directory within its verified temporary root.
  const { rename } = await import('node:fs/promises');
  await rename(path.join(root, 'backend'), target);
  try { await symlink(target, path.join(root, 'backend'), process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) {
    if (['EPERM', 'EACCES', 'ENOSYS'].includes(error.code)) { t.skip('OS denies test-owned directory links'); return; }
    throw error;
  }
  const report = await auditBackendBoundary({ root });
  assert.ok(categories(report).includes('backend-symlink'));
  assert.equal(report.sourceFileCount, 0);
});

test('CLI handles missing roots and malformed flags without raw errors or absolute paths', async t => {
  const root = await fixture(t);
  for (const args of [['--root', path.join(root, 'absent')], ['--root']]) {
    const result = spawnSync(process.execPath, [cliPath, ...args], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.equal(result.stderr, '');
    assert.ok(JSON.parse(result.stdout).findings.length);
    assert.ok(!result.stdout.includes(root));
  }
});
