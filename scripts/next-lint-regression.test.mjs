import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

const require = createRequire(import.meta.url);
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vendorRoot = path.join(projectRoot, 'vendor', 'next-eslint-plugin');
const nextPlugin = require(path.join(vendorRoot, 'lib', 'index.js')).default;
const { getRootDirs } = require(path.join(vendorRoot, 'lib', 'utils', 'get-root-dirs.js'));
const upstreamManifest = JSON.parse(await readFile(path.join(vendorRoot, 'upstream-sha256.json'), 'utf8'));
const lint = new ESLint({ cwd: projectRoot });

const expectedRules = [
  'google-font-display', 'google-font-preconnect', 'inline-script-id', 'next-script-for-ga',
  'no-assign-module-variable', 'no-async-client-component',
  'no-before-interactive-script-outside-document', 'no-css-tags', 'no-document-import-in-page',
  'no-duplicate-head', 'no-head-element', 'no-head-import-in-document', 'no-html-link-for-pages',
  'no-img-element', 'no-location-assign-relative-destination', 'no-page-custom-font',
  'no-script-component-in-head', 'no-styled-jsx-in-document', 'no-sync-scripts',
  'no-title-in-document-head', 'no-typos', 'no-unwanted-polyfillio',
];
const originalErrors = new Set([
  'inline-script-id', 'no-assign-module-variable', 'no-document-import-in-page',
  'no-duplicate-head', 'no-head-import-in-document', 'no-script-component-in-head',
]);
const expectedRecommended = Object.fromEntries(expectedRules.map(rule => [
  `@next/next/${rule}`, originalErrors.has(rule) ? 'error' : 'warn',
]));
const expectedVitals = {
  ...expectedRecommended,
  '@next/next/no-html-link-for-pages': 'error',
  '@next/next/no-sync-scripts': 'error',
};

let upstreamGetRootDirs;
try {
  ({ getRootDirs: upstreamGetRootDirs } = require('@next/eslint-plugin-next/dist/utils/get-root-dirs.js'));
} catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND') throw error;
  // A successful local-fork installation intentionally has lib/, not upstream dist/.
}

const temporaryParent = await realpath(tmpdir());
const fixtureRoot = await mkdtemp(path.join(temporaryParent, 'bhashayantra-next-lint-'));
for (const name of ['alpha', 'beta']) {
  await mkdir(path.join(fixtureRoot, 'packages', name, 'app', 'about'), { recursive: true });
  await mkdir(path.join(fixtureRoot, 'packages', name, 'pages'), { recursive: true });
  await writeFile(path.join(fixtureRoot, 'packages', name, 'app', 'about', 'page.tsx'),
    'export default function Page() { return null; }\n');
  await writeFile(path.join(fixtureRoot, 'packages', name, 'pages', 'about.tsx'),
    'export default function Page() { return null; }\n');
}
await writeFile(path.join(fixtureRoot, 'packages', 'not-a-directory.txt'), 'fixture\n');

after(async () => {
  const exactFixture = await realpath(fixtureRoot);
  assert.equal(path.dirname(exactFixture), temporaryParent);
  assert.match(path.basename(exactFixture), /^bhashayantra-next-lint-/);
  assert.notEqual(exactFixture, temporaryParent);
  await rm(exactFixture, { recursive: true, force: true });
});

function forwardSlash(value) {
  return value.replaceAll('\\', '/');
}

function canonicalDirectories(values) {
  return values.map(value => forwardSlash(value).replace(/\/$/, '')).sort();
}

function contextFor(rootDir) {
  return { cwd: fixtureRoot, settings: { next: { rootDir } } };
}

function assertDirectories(context, expected) {
  const actual = getRootDirs(context);
  assert.deepEqual(canonicalDirectories(actual), canonicalDirectories(expected));
  if (upstreamGetRootDirs) {
    assert.deepEqual(canonicalDirectories(actual), canonicalDirectories(upstreamGetRootDirs(context)));
  }
}

function normalizedHash(content) {
  return createHash('sha256').update(content.replaceAll('\r\n', '\n')).digest('hex');
}

async function listFiles(directory, prefix = '') {
  const names = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) names.push(...await listFiles(path.join(directory, entry.name), relative));
    else {
      assert.ok(entry.isFile(), `Unexpected non-file entry: ${relative}`);
      names.push(relative);
    }
  }
  return names.sort();
}

test('all 22 Next rules and both severity maps remain present', () => {
  assert.equal(expectedRules.length, 22);
  assert.deepEqual(Object.keys(nextPlugin.rules).sort(), [...expectedRules].sort());
  assert.deepEqual(nextPlugin.configs.recommended.rules, expectedRecommended);
  assert.deepEqual(nextPlugin.configs['core-web-vitals'].rules, expectedVitals);
  assert.deepEqual(nextPlugin.configs['recommended-legacy'].rules, expectedRecommended);
  assert.deepEqual(nextPlugin.configs['core-web-vitals-legacy'].rules, {
    '@next/next/no-html-link-for-pages': 'error',
    '@next/next/no-sync-scripts': 'error',
  });
});

test('vendored files match upstream hashes after reversing both documented changes', async () => {
  assert.equal(upstreamManifest.upstreamVersion, '16.3.6');
  assert.deepEqual(upstreamManifest.changedFiles, ['rules/google-font-preconnect.js', 'utils/get-root-dirs.js']);
  assert.deepEqual(await listFiles(path.join(vendorRoot, 'lib')), Object.keys(upstreamManifest.files).sort());
  for (const [name, expectedHash] of Object.entries(upstreamManifest.files)) {
    let source = await readFile(path.join(vendorRoot, 'lib', name), 'utf8');
    source = source.replaceAll('\r\n', '\n');
    if (name === 'rules/google-font-preconnect.js') {
      assert.equal(normalizedHash(source), '0060401fe8151f2e929252f916095a6a4401f72857ef6740074093439a218cc8');
      const start = source.indexOf('                if (!preconnectMissing');
      const end = source.indexOf('                    context.report({', start);
      assert.ok(start >= 0 && end > start);
      source = source.slice(0, start)
        + "                if (typeof hrefValue === 'string' && hrefValue.startsWith('https://fonts.gstatic.com') && preconnectMissing) {\n"
        + source.slice(end);
    }
    if (name === 'utils/get-root-dirs.js') {
      assert.ok(source.includes('require("tinyglobby")'));
      assert.ok(source.includes('expandDirectories: false'));
      assert.ok(!source.includes('fast-glob'));
      source = source
        .replace('var _tinyglobby = require("tinyglobby");', 'var _fastglob = require("fast-glob");')
        .replace('var _path = require("path");\n', '')
        .replace("    var pattern = rootDir.replace(/\\\\/g, '/');\n", '')
        .replace('_tinyglobby.globSync', '_fastglob.globSync')
        .replace("_fastglob.globSync)(pattern,", "_fastglob.globSync)(rootDir.replace(/\\\\/g, '/'),")
        .replace('onlyDirectories: true,\n        expandDirectories: false,\n        absolute: _path.isAbsolute(pattern)', 'onlyDirectories: true');
    }
    assert.equal(normalizedHash(source), expectedHash, `Upstream source drift: ${name}`);
  }
});

test('the package is private and replaces the vulnerable glob dependency rather than hiding it', async () => {
  const metadata = JSON.parse(await readFile(path.join(vendorRoot, 'package.json'), 'utf8'));
  assert.equal(metadata.name, '@next/eslint-plugin-next');
  assert.equal(metadata.version, '16.3.6-bhashayantra.1');
  assert.equal(metadata.private, true);
  assert.equal(metadata.license, 'MIT');
  assert.equal(metadata.dependencies.tinyglobby, '0.2.17');
  assert.equal(metadata.dependencies['@eslint-community/eslint-utils'], '4.9.1');
  assert.ok(!Object.hasOwn(metadata.dependencies, 'fast-glob'));
  assert.match(await readFile(path.join(vendorRoot, 'LICENSE.txt'), 'utf8'), /Copyright \(c\) 2025 Vercel, Inc\./);
});

test('missing or non-string root settings retain the original context.cwd fallback', () => {
  for (const rootDir of [undefined, null, false, 123, {}]) {
    assertDirectories(contextFor(rootDir), [fixtureRoot]);
  }
  assertDirectories({ cwd: fixtureRoot, settings: {} }, [fixtureRoot]);
});

test('a literal directory is not expanded into its nested app directories', () => {
  const alpha = path.join(fixtureRoot, 'packages', 'alpha');
  assertDirectories(contextFor(alpha), [alpha]);
});

test('a root glob returns directories but excludes a same-level file', () => {
  const packages = path.join(fixtureRoot, 'packages');
  assertDirectories(contextFor(`${forwardSlash(packages)}/*`), [
    path.join(packages, 'alpha'), path.join(packages, 'beta'),
  ]);
});

test('relative root globs retain relative output paths', () => {
  const packages = forwardSlash(path.relative(process.cwd(), path.join(fixtureRoot, 'packages')));
  assertDirectories(contextFor(`${packages}/*`), [`${packages}/alpha`, `${packages}/beta`]);
});

test('an array expands each string root and ignores non-string members', () => {
  const packages = path.join(fixtureRoot, 'packages');
  assertDirectories(contextFor([
    path.join(packages, 'alpha'), null, 42, false, {}, `${forwardSlash(packages)}/beta`,
  ]), [path.join(packages, 'alpha'), path.join(packages, 'beta')]);
  assertDirectories(contextFor([null, false, 42]), []);
});

test('Windows-style separators are normalized before root glob matching', () => {
  const packages = path.join(fixtureRoot, 'packages');
  const windowsPattern = `${forwardSlash(packages)}/*`.replaceAll('/', '\\');
  assertDirectories(contextFor(windowsPattern), [path.join(packages, 'alpha'), path.join(packages, 'beta')]);
});

test('normal brace alternatives and nonexistent roots retain their expected results', () => {
  const packages = path.join(fixtureRoot, 'packages');
  assertDirectories(contextFor(`${forwardSlash(packages)}/{alpha,beta}`), [
    path.join(packages, 'alpha'), path.join(packages, 'beta'),
  ]);
  assertDirectories(contextFor(`${forwardSlash(packages)}/missing-*`), []);
});

test('a deeply nested glob is handled in a timeout-bounded child instead of crashing the runner', () => {
  const helperFile = path.join(vendorRoot, 'lib', 'utils', 'get-root-dirs.js');
  const pattern = `${forwardSlash(fixtureRoot)}/${'{'.repeat(4000)}sentinel${'}'.repeat(4000)}`;
  const source = `
    const { getRootDirs } = require(${JSON.stringify(helperFile)});
    const roots = getRootDirs({ cwd: ${JSON.stringify(fixtureRoot)}, settings: { next: { rootDir: ${JSON.stringify(pattern)} } } });
    if (!Array.isArray(roots) || roots.length !== 0) process.exitCode = 1;
  `;
  const child = spawnSync(process.execPath, ['--input-type=commonjs', '-e', source], {
    encoding: 'utf8', timeout: 5000, maxBuffer: 1024 * 1024,
  });
  assert.ifError(child.error);
  assert.equal(child.signal, null);
  assert.equal(child.status, 0, child.stderr || 'Nested glob did not complete safely');
});

test('the existing parent ESLint configuration resolves the local fork with unchanged Next severities', async () => {
  const installedMetadata = require('@next/eslint-plugin-next/package.json');
  assert.equal(installedMetadata.version, '16.3.6-bhashayantra.1',
    'Install the reviewed local dependency and override before running this regression suite.');
  assert.ok(!Object.hasOwn(installedMetadata.dependencies, 'fast-glob'));
  const configured = await lint.calculateConfigForFile(path.join(projectRoot, 'app', '__next-lint-regression__.tsx'));
  assert.deepEqual(Object.keys(configured.plugins['@next/next'].rules).sort(), [...expectedRules].sort());
  for (const [rule, severity] of Object.entries(expectedVitals)) {
    assert.equal(configured.rules[rule][0], severity === 'error' ? 2 : 1, `Changed severity: ${rule}`);
  }
});

async function messagesFor(source) {
  const [result] = await lint.lintText(source, {
    filePath: path.join(projectRoot, 'app', '__next-lint-regression__.tsx'),
  });
  assert.ok(result);
  assert.ok(!result.messages.some(message => message.fatal), 'Fixture failed to parse');
  return result.messages;
}

test('Google Fonts preconnect lint checks a parsed HTTPS origin and tolerates malformed hrefs', async () => {
  const rule = '@next/next/google-font-preconnect';
  const count = async (href, rel = '') => {
    const messages = await messagesFor('<link href="' + href + '" ' + rel + ' />');
    return messages.filter(message => message.ruleId === rule).length;
  };
  assert.equal(await count('https://fonts.gstatic.com'), 1);
  assert.equal(await count('https://FONTS.GSTATIC.COM:443/s/font.woff2'), 1);
  assert.equal(await count('https://fonts.gstatic.com', 'rel="preconnect"'), 0);
  for (const href of [
    'https://fonts.gstatic.com.example.invalid/', 'https://fonts.gstatic.com@example.invalid/',
    'https://fonts.gstatic.com:8443', 'http://fonts.gstatic.com', 'blob:https://fonts.gstatic.com/id',
    '/local/font.woff2', 'https://[',
  ]) assert.equal(await count(href), 0, href);
});

for (const [label, source, expectedRule, severity] of [
  ['async client component', '"use client"; export default async function Page() { return null; }',
    '@next/next/no-async-client-component', 1],
  ['synchronous script', 'export default function Page() { return <script src="https://example.com/script.js" />; }',
    '@next/next/no-sync-scripts', 2],
  ['plain anchor to the existing homepage', 'export default function Page() { return <a href="/">Home</a>; }',
    '@next/next/no-html-link-for-pages', 2],
  ['conditional React Hook', 'import { useState } from "react"; export default function Page({ active }: { active: boolean }) { if (active) useState(0); return null; }',
    'react-hooks/rules-of-hooks', 2],
  ['explicit TypeScript any', 'export default function identity(value: any) { return value; }',
    '@typescript-eslint/no-explicit-any', 2],
  ['missing accessible image text', 'export default function Page() { return <img src="/fixture.png" />; }',
    'jsx-a11y/alt-text', 1],
]) {
  test(`parent lint still detects ${label}`, async () => {
    const messages = await messagesFor(source);
    assert.ok(messages.some(message => message.ruleId === expectedRule && message.severity === severity),
      `Expected ${expectedRule}; got ${messages.map(message => message.ruleId).join(', ')}`);
  });
}

test('parent lint still resolves a custom root glob and detects an internal Pages Router link', async () => {
  const lintWithGlobRoot = new ESLint({
    cwd: projectRoot,
    overrideConfig: [{ settings: { next: { rootDir: `${forwardSlash(fixtureRoot)}/packages/*` } } }],
  });
  const [result] = await lintWithGlobRoot.lintText(
    'export default function Page() { return <a href="/about">About</a>; }',
    { filePath: path.join(projectRoot, 'app', '__next-lint-regression__.tsx') },
  );
  assert.ok(result.messages.some(message => message.ruleId === '@next/next/no-html-link-for-pages' && message.severity === 2));
});

test('a normal Next Link is accepted without introducing a Next rule error', async () => {
  const messages = await messagesFor('import Link from "next/link"; export default function Page() { return <Link href="/about">About</Link>; }');
  assert.ok(!messages.some(message => message.ruleId?.startsWith('@next/next/')));
});
