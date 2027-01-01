import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forbiddenPath, secretFindings, assertNewExternalDestination, assertSafeFile, exportFiles, auditFiles, projectRoot } from './repository-safety.mjs';
import { backendSourcePaths, backendPublishPaths } from './backend-source-policy.mjs';
import path from 'node:path';
import os from 'node:os';
import { mkdtemp, writeFile, readFile, rm, symlink, mkdir } from 'node:fs/promises';
import { execFileSync, spawnSync } from 'node:child_process';

async function ignoreFixture(t) {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'bhashayantra-ignore-test-'));
  t.after(async () => {
    assert.equal(path.dirname(temp), path.resolve(os.tmpdir()));
    assert.match(path.basename(temp), /^bhashayantra-ignore-test-/);
    await rm(temp, { recursive: true, force: true });
  });
  await writeFile(path.join(temp, '.gitignore'), await readFile(new URL('../.gitignore', import.meta.url)));
  await writeFile(path.join(temp, 'empty-global-excludes'), '');
  execFileSync('git', ['init', '--quiet'], { cwd: temp });
  // Test Linux-style case-sensitive matching even on a Windows workstation.
  execFileSync('git', ['config', 'core.ignorecase', 'false'], { cwd: temp });
  return temp;
}

function ignoredPaths(temp, paths) {
  // Override global excludes with a test-owned empty file for deterministic
  // matching; test fixture content contains no owner credentials/configuration.
  const result = spawnSync('git', ['-c', `core.excludesFile=${path.join(temp, 'empty-global-excludes')}`,
    'check-ignore', '--no-index', '--stdin', '-z'], {
    cwd: temp, input: paths.join('\0') + '\0', encoding: 'utf8',
  });
  assert.ok([0, 1].includes(result.status), result.stderr);
  assert.equal(result.stderr, '');
  return result.stdout.split('\0').filter(Boolean).sort();
}

test('Git ignores nested local/tool/environment/auth paths using the same privacy intent', async t => {
  const temp = await ignoreFixture(t);
  const paths = [
    '.env', '.env.local', 'app/.env.local', 'docs/.env.example', 'docs/.ENV.EXAMPLE',
    'app/.openai/hosting.json', 'docs/.openai/hosting.example.json', 'app/.OPENAI/hosting.json',
    'docs/.private/config.json', 'docs/.PRIVATE/config.json', 'app/backups/source.md',
    'docs/conversations/history.md', 'docs/local-only/config.json', 'docs/encrypted/data.bin',
    'app/.ssh/config', 'docs/.aws/config', 'docs/.gcloud/state.json', 'app/.codex/state.json',
    'docs/.gemini/state.json', 'docs/.antigravity/state.json', 'docs/.claude/state.json',
    'app/.wrangler/state.json', 'app/.dev.vars', 'docs/.dev.vars.production',
    'docs/.DEV.VARS.production', 'docs/.envrc', 'app/.npmrc', 'docs/.netrc', 'docs/.htpasswd',
    'docs/auth.json', 'app/AUTH.JSON', 'app/credentials', 'docs/credentials.json',
    'docs/secret', 'docs/secrets', 'app/secret.json', 'app/secrets.json',
    'app/token', 'docs/tokens', 'app/token.json', 'app/tokens.json',
    'docs/service_account_private.json', 'app/service-account.json', 'app/SERVICE_ACCOUNT_PRIVATE.JSON',
  ];
  for (const relative of paths) assert.equal(forbiddenPath(relative), true, relative);
  assert.deepEqual(ignoredPaths(temp, paths), [...paths].sort());
});

test('Git permits only exact root placeholders and harmless public/source names', async t => {
  const temp = await ignoreFixture(t);
  const allowed = ['.env.example', '.openai/hosting.example.json', 'AGENTS.md',
    'docs/PROJECT_HANDBOOK.md', 'docs/ANTIGRAVITY_HANDOFF.md', 'docs/backups-guide.md',
    'app/contact-draft.ts', 'app/environment.ts', 'public/environment.json',
    'public/.environment-reference.txt', 'public/author.json', 'public/secretary.svg',
    'public/tokenizer.js', 'public/tokens-guide.json', 'public/logo.svg',
    'public/footer.webp', 'public/app.bundle.js', 'vendor/package/lib/index.js'];
  for (const relative of allowed) assert.equal(forbiddenPath(relative), false, relative);
  assert.deepEqual(ignoredPaths(temp, allowed), []);
  const nested = ['app/.env.example', 'docs/.openai/hosting.example.json', '.ENV.EXAMPLE',
    '.OPENAI/hosting.example.json'];
  for (const relative of nested) assert.equal(forbiddenPath(relative), true, relative);
  assert.deepEqual(ignoredPaths(temp, nested), [...nested].sort());
});

test('Git ignores raw logs, archives, diagnostic exports and key formats at every depth/case', async t => {
  const temp = await ignoreFixture(t);
  const extensions = ['pem', 'key', 'p12', 'pfx', 'jks', 'keystore', 'sqlite', 'sqlite3',
    'db', 'log', 'zip', 'gz', '7z', 'rar', 'tar', 'bundle', 'jsonl', 'tsbuildinfo',
    'sql', 'dump', 'har', 'heapsnapshot'];
  const paths = extensions.flatMap(extension => [`fixture.${extension}`, `app/private-fixture.${extension.toUpperCase()}`]);
  for (const relative of paths) assert.equal(forbiddenPath(relative), true, relative);
  assert.deepEqual(ignoredPaths(temp, paths), [...paths].sort());
});

test('Supabase CLI state stays local even outside the reviewed backend tree', async t => {
  const temp = await ignoreFixture(t);
  const paths = [
    'supabase/.temp/linked-project.json',
    'supabase/.branches/current',
    'supabase/snippets/local-diagnostic.json',
    'sandbox/SUPABASE/.TEMP/project-ref',
    'sandbox/Supabase/SNIPPETS/local-diagnostic.json',
  ];
  assert.deepEqual(ignoredPaths(temp, paths), [...paths].sort());
  const audit = await auditFiles(temp, paths);
  assert.deepEqual(audit.findings, paths.map(path => ({ path, category: 'local-only-file' })));
  assert.equal(forbiddenPath('backend/supabase/config.toml'), false);
});

test('deny local state, credentials, archives and raw conversations', () => {
  for (const p of ['.env.local', '.openai/hosting.json', '.wrangler/state/a.sqlite',
    'conversations/chat.md', 'auth.json', '.npmrc', 'backup.zip', 'server.log',
    'key.pem', 'old.bundle', 'raw.jsonl', 'scrollcraft/builds/qa/QA.md']) {
    assert.equal(forbiddenPath(p), true, p);
  }
});
test('nested hosting, agent authentication and provider state stay local', () => {
  for (const p of ['app/.openai/hosting.json', 'docs/.openai/hosting.example.json',
    'app/.dev.vars', 'app/.dev.vars.production', 'app/.gemini/auth.json',
    'docs/.antigravity/sessions/history.json', 'docs/.claude/credentials.json',
    'app/service_account_private.json', 'app/secrets.json', 'docs/tokens.json',
    'docs/export.sql', 'app/database.dump', 'docs/request.har', '.envrc']) {
    assert.equal(forbiddenPath(p), true, p);
  }
  for (const p of ['AGENTS.md', 'docs/AGENT_HANDBOOK.md', 'docs/ANTIGRAVITY_HANDOFF.md',
    '.env.example', '.openai/hosting.example.json']) assert.equal(forbiddenPath(p), false, p);
});
test('allow placeholder config and normal portable source', () => {
  for (const p of ['.env.example', '.openai/hosting.example.json', 'app/page.tsx',
    'docs/CURRENT_STATE.md', 'public/footer.webp']) assert.equal(forbiddenPath(p), false, p);
});

test('only the reviewed backend selection can bypass local source exclusions', async t => {
  const temp = await ignoreFixture(t);
  assert.equal(backendSourcePaths.length, 49);
  assert.equal(new Set(backendPublishPaths).size, backendPublishPaths.length);
  for (const relative of backendPublishPaths) assert.equal(forbiddenPath(relative), false, relative);
  const sql = backendPublishPaths.filter(relative => relative.endsWith('.sql'));
  assert.equal(sql.length, 26);
  assert.deepEqual(ignoredPaths(temp, sql), []);
  const rejected = [
    'backend/.env', 'backend/.env.example', 'backend/supabase/.temp/project-ref',
    'backend/supabase/.TEMP/project-ref', 'backend/supabase/.branches/main/config.json',
    'backend/supabase/seed.sql', 'backend/supabase/seeds/accounts.sql',
    'backend/supabase/migrations/20261107000000_unreviewed.sql',
    'backend/supabase/migrations/export.sql', 'backend/supabase/config.production.toml',
    'backend/supabase/functions/unreviewed/index.ts', 'backend/private.json',
    'backend/supabase/migrations/../tests/rls.test.sql',
    'backend//supabase/tests/rls.test.sql', 'backend/./supabase/tests/rls.test.sql',
    'BACKEND/supabase/tests/rls.test.sql', 'backend/supabase/tests/RLS.test.sql',
    'docs/backend/supabase/tests/rls.test.sql', 'backend/database.dump',
    'backend\\supabase\\config.toml', 'backend\\supabase\\functions\\account-me\\index.ts',
  ];
  for (const relative of rejected) assert.equal(forbiddenPath(relative), true, relative);
  assert.deepEqual(ignoredPaths(temp, rejected.filter(relative => /\.(?:sql|dump)$/.test(relative)
    && !relative.includes('/../') && !relative.includes('//') && !relative.includes('/./'))),
  rejected.filter(relative => /\.(?:sql|dump)$/.test(relative)
    && !relative.includes('/../') && !relative.includes('//') && !relative.includes('/./')).sort());
});

test('backend export ignores manifest attempts to expand the fixed publication selection', async t => {
  const temp = await ignoreFixture(t);
  for (const folder of ['app', 'docs', 'vendor', 'experiences/workstation', 'backend']) {
    await mkdir(path.join(temp, folder), { recursive: true });
  }
  await writeFile(path.join(temp, 'backend/source-files.json'), JSON.stringify({ version: 1,
    files: ['supabase/seed.sql', '../.env.local', 'supabase/migrations/export.sql'] }));
  const files = await exportFiles(temp);
  for (const relative of backendPublishPaths) assert.ok(files.includes(relative), relative);
  for (const relative of ['backend/supabase/seed.sql', 'backend/../.env.local',
    'backend/supabase/migrations/export.sql']) assert.ok(!files.includes(relative), relative);
  for (const name of ['workstation-preflight.mjs', 'backend-source-policy.mjs',
    'backend-boundary.mjs', 'backend-contract.test.mjs', 'backend-boundary.test.mjs']) {
    assert.ok(files.includes(`scripts/${name}`), name);
  }
});

test('reviewed SQL and TOML remain text-scanned while unreviewed backend files fail closed', async t => {
  const temp = await ignoreFixture(t);
  const sql = 'backend/supabase/tests/rls.test.sql';
  const config = 'backend/supabase/config.toml';
  await mkdir(path.dirname(path.join(temp, sql)), { recursive: true });
  await writeFile(path.join(temp, sql), 'select 1;');
  const fake = ['sb', 'secret', 'synthetic'.padEnd(32, 'x')].join('_');
  await writeFile(path.join(temp, config), `# synthetic regression fixture\nvalue = ${JSON.stringify(fake)}`);
  const report = await auditFiles(temp, [sql, config, 'backend/supabase/migrations/export.sql', 'backend/unreviewed.ts']);
  assert.deepEqual(report.findings.map(item => item.category),
    ['supabase-secret-key', 'local-only-file', 'local-only-file']);
  assert.ok(!JSON.stringify(report).includes(fake));
});
test('Docker definitions and ignore files remain subject to source safety checks', async t => {
  const temp = await ignoreFixture(t);
  const paths = ['Dockerfile', 'Dockerfile.ci', 'service.Dockerfile', '.dockerignore', 'Dockerfile.ci.dockerignore'];
  for (const name of paths) await writeFile(path.join(temp, name), '# Synthetic container fixture');
  const fake = ['sb', 'secret', 'synthetic'.padEnd(32, 'x')].join('_');
  await writeFile(path.join(temp, 'Dockerfile.ci'), `# ${fake}`);
  const report = await auditFiles(temp, [...paths, 'backend/Dockerfile']);
  assert.deepEqual(report.findings.map(item => [item.path, item.category]), [
    ['Dockerfile.ci', 'supabase-secret-key'],
    ['backend/Dockerfile', 'local-only-file'],
  ]);
  assert.ok(!JSON.stringify(report).includes(fake));
});

test('find synthetic secrets without returning their values', () => {
  const fake = ['gh' + 'p_' + 'a'.repeat(36), 'sk-' + 'a'.repeat(32),
    'AK' + 'IA' + 'A'.repeat(16), 'password=' + JSON.stringify('x'.repeat(24))];
  for (const value of fake) {
    const report = secretFindings(`first line\n${value}`);
    assert.ok(report.length);
    assert.ok(report.every(item => item.line === 2 && !JSON.stringify(item).includes(value)));
  }
});
test('public business email and empty example are not credentials', () => {
  assert.deepEqual(secretFindings('Contact support@example.com. project_id: 00000000-0000-4000-8000-000000000000'), []);
});

test('quoted JSON keys, short passwords and additional providers fail closed', () => {
  const examples = [
    JSON.stringify({ api_key: 'x'.repeat(20) }), JSON.stringify({ secret_key: 'x'.repeat(20) }),
    JSON.stringify({ auth_token: 'x'.repeat(20) }), 'password=' + JSON.stringify('x'.repeat(12)),
    'xox' + 'b-' + 'x'.repeat(24), 'sk_' + 'test_' + 'x'.repeat(24),
  ];
  for (const value of examples) assert.ok(secretFindings(value).length > 0);
});

test('provider and camel-case credential fields are detected without values', () => {
  const labels = ['key_secret', 'apiSecret', 'clientSecret', 'refreshToken',
    'service_role_key', 'databasePassword', 'VITE_SECRET', 'NEXT_PUBLIC_API_KEY'];
  for (const label of labels) {
    const value = 'x'.repeat(24);
    const content = JSON.stringify({ [label]: value });
    const report = secretFindings(content);
    assert.ok(report.length > 0, label);
    assert.ok(report.every(item => !JSON.stringify(item).includes(value)));
  }
  assert.deepEqual(secretFindings('const VITE_API_BASE_URL = "https://example.com";'), []);
});

test('an inside-project dot-dot-prefix folder is rejected', async () => {
  await assert.rejects(assertNewExternalDestination(path.join(projectRoot, '..export-regression-test')), /outside/);
});

test('existing destination is never overwritten', async () => {
  await assert.rejects(assertNewExternalDestination(projectRoot), /overwrite/);
});

test('allowlist exports current assets, not old raw screenshots', async () => {
  const files = await exportFiles();
  assert.ok(files.includes('scripts/v2-captcha-frame.js'));
  assert.ok(files.includes('scripts/v2-release.mjs'));
  assert.ok(files.includes('public/captures/bhashayantra-start-typing-live-clean.png'));
  assert.ok(files.includes('public/footer-painted-courtyard-v10.webp'));
  assert.ok(!files.includes('public/captures/current.png'));
  assert.ok(!files.includes('.openai/hosting.json'));
  assert.ok(!files.some(p => p.startsWith('scrollcraft/builds/')));
});

test('symlinked files and destination ancestors are rejected', async t => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'bhashayantra-safety-test-'));
  const target = path.join(temp, 'real');
  await mkdir(target);
  await writeFile(path.join(target, 'example.json'), '{}');
  try { await symlink(target, path.join(temp, 'linked'), process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) {
    if (['EPERM', 'EACCES'].includes(error.code)) { t.skip('OS denies creating a test symlink'); return; }
    throw error;
  }
  await assert.rejects(assertSafeFile(temp, 'linked/example.json'), /Symlink|junction/);
  await assert.rejects(assertNewExternalDestination(path.join(temp, 'linked', 'new-export')), /symlink|junction/);
  // Tiny fixtures are intentionally left in OS temp, never in a project/export.
});
