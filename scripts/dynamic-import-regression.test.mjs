import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as patchedEsm from '../vendor/vite-plugin-dynamic-import/lib/index.mjs';

const require = createRequire(import.meta.url);
const patchedCjs = require('../vendor/vite-plugin-dynamic-import/lib/index.js');
const vendorRoot = fileURLToPath(new URL('../vendor/vite-plugin-dynamic-import/', import.meta.url));
const slash = (value) => value.replaceAll('\\', '/');

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'bhashayantra-dynamic-import-'));
  t.after(async () => {
    // Only remove this test's unique, validated temporary directory.
    assert.equal(path.dirname(root), os.tmpdir());
    assert.ok(path.basename(root).startsWith('bhashayantra-dynamic-import-'));
    await rm(root, { recursive: true, force: true });
  });
  const files = {
    'package.json': JSON.stringify({ type: 'module' }),
    'entry.js': '',
    'views/alpha.js': 'export default "alpha";',
    'views/beta.js': 'export default "beta";',
    'views/gamma.ts': 'export default "gamma";',
    'views/folder/index.js': 'export default "folder";',
    'views/deep/inner.js': 'export default "inner";',
    'views/.hidden.js': 'export default "hidden";',
    'views/readme.txt': 'not an importable module',
    'node_modules/fixture-pkg/entry.js': '',
    'node_modules/fixture-pkg/views/alpha.js': 'export default "dependency-alpha";',
  };
  for (const [relative, contents] of Object.entries(files)) {
    const filename = path.join(root, relative);
    await mkdir(path.dirname(filename), { recursive: true });
    await writeFile(filename, contents);
  }
  // A directory whose name has a script suffix must not be expanded as a file.
  await mkdir(path.join(root, 'views', 'misleading.js'));
  await writeFile(path.join(root, 'views', 'misleading.js', 'inside.js'), 'export default "inside";');
  return { root, importer: slash(path.join(root, 'entry.js')) };
}

function configuredPlugin(api, root, options = {}) {
  const plugin = api.default(options);
  const config = {
    root,
    resolve: { alias: [], extensions: ['.js', '.ts'] },
    optimizeDeps: {},
    createResolver: () => async () => undefined,
  };
  plugin.configResolved(config);
  return { plugin, config };
}

function importTargets(code) {
  return [...code.matchAll(/return import\('([^']+)'\);/g)]
    .map((match) => match[1]).sort();
}

function caseTargets(code) {
  return [...code.matchAll(/case '([^']+)':/g)].map((match) => match[1]).sort();
}

test('published API shape remains available through ESM and CommonJS', () => {
  for (const api of [patchedEsm, patchedCjs]) {
    for (const name of ['default', 'Resolve', 'dynamicImportToGlob', 'globFiles', 'hasDynamicImport', 'mappingPath', 'toLooseGlob']) {
      assert.equal(typeof api[name], 'function', `${name} export`);
    }
    assert.equal(api.TAG, '[vite-plugin-dynamic-import]');
    assert.ok(api.normallyImporteeRE instanceof RegExp);
    assert.equal(api.default().name, 'vite-plugin-dynamic-import');
  }
});

test('strict file imports produce the same working dispatch in both entry points', { timeout: 5000 }, async (t) => {
  const { root, importer } = await fixture(t);
  const input = "export const load = name => import('./views/' + name + '.js');";
  const results = [];
  for (const [index, api] of [patchedEsm, patchedCjs].entries()) {
    const { plugin } = configuredPlugin(api, root, { loose: false });
    const result = await plugin.transform(input, importer);
    assert.ok(result?.map, 'source map remains present');
    assert.deepEqual(importTargets(result.code), ['./views/alpha.js', './views/beta.js']);
    assert.deepEqual(caseTargets(result.code), ['./views/alpha', './views/alpha.js', './views/beta', './views/beta.js']);
    const output = path.join(root, `transformed-${index}.mjs`);
    await writeFile(output, result.code);
    const transformedModule = await import(pathToFileURL(output).href);
    assert.equal((await transformedModule.load('alpha')).default, 'alpha');
    assert.equal((await transformedModule.load('beta')).default, 'beta');
    await assert.rejects(transformedModule.load('missing'), /Unknown variable dynamic import/);
    results.push(result.code);
  }
  assert.equal(results[0], results[1], 'CJS and ESM transform equivalence');
});

test('loose recursion, strict directories and dotfile exclusion stay compatible', { timeout: 5000 }, async (t) => {
  const { root, importer } = await fixture(t);
  const input = "export const load = name => import('./views/' + name + '.js');";
  const { plugin } = configuredPlugin(patchedEsm, root);
  const result = await plugin.transform(input, importer);
  assert.deepEqual(importTargets(result.code), [
    './views/alpha.js', './views/beta.js', './views/deep/inner.js',
    './views/folder/index.js', './views/misleading.js/inside.js',
  ]);
  assert.ok(!result.code.includes('.hidden'));
  assert.ok(!result.code.includes('readme.txt'));
});

test('extensionless imports expand extension braces and directory index aliases', { timeout: 5000 }, async (t) => {
  const { root, importer } = await fixture(t);
  const { plugin } = configuredPlugin(patchedEsm, root, { loose: false });
  const result = await plugin.transform("export const load = name => import('./views/' + name);", importer);
  assert.deepEqual(importTargets(result.code), [
    './views/alpha.js', './views/beta.js', './views/folder/index.js', './views/gamma.ts',
  ]);
  assert.ok(caseTargets(result.code).includes('./views/folder'));
  assert.ok(caseTargets(result.code).includes('./views/folder/index'));
  assert.ok(caseTargets(result.code).includes('./views/folder/index.js'));
});

test('node_modules importer exclusion and explicit filter opt-in are unchanged', { timeout: 5000 }, async (t) => {
  const { root } = await fixture(t);
  const importer = slash(path.join(root, 'node_modules', 'fixture-pkg', 'entry.js'));
  const input = "export const load = name => import('./views/' + name + '.js');";
  const excluded = configuredPlugin(patchedEsm, root).plugin;
  assert.equal(await excluded.transform(input, importer), undefined);
  const included = configuredPlugin(patchedEsm, root, { filter: () => true }).plugin;
  assert.deepEqual(importTargets((await included.transform(input, importer)).code), ['./views/alpha.js']);
  const rejected = configuredPlugin(patchedEsm, root, { filter: () => false }).plugin;
  assert.equal(await rejected.transform(input, importer), undefined);
});

test('onFiles/onResolve callbacks and Vite-ignore bypass remain effective', { timeout: 5000 }, async (t) => {
  const { root, importer } = await fixture(t);
  const callbacks = [];
  const resolveCallbacks = [];
  const { plugin } = configuredPlugin(patchedEsm, root, {
    loose: false,
    onFiles(files, id) {
      callbacks.push(id);
      return files.filter((filename) => !filename.endsWith('/beta.js'));
    },
    onResolve(importee) {
      resolveCallbacks.push(importee);
      return importee.replace('name', 'name.trim()');
    },
  });
  const result = await plugin.transform("export const load = name => import('./views/' + name + '.js');", importer);
  assert.deepEqual(importTargets(result.code), ['./views/alpha.js']);
  assert.deepEqual(callbacks, [importer]);
  assert.deepEqual(resolveCallbacks, ["'./views/' + name + '.js'"]);
  assert.ok(result.code.includes('name.trim()'));
  assert.equal(await plugin.transform("export const load = name => import(/* @vite-ignore */ './views/' + name + '.js');", importer), undefined);
});

test('prebundle hook uses the same patched transformation', { timeout: 5000 }, async (t) => {
  const { root, importer } = await fixture(t);
  await writeFile(importer, "export const load = name => import('./views/' + name + '.js');");
  const { config } = configuredPlugin(patchedEsm, root, { loose: false });
  let onLoad;
  config.optimizeDeps.esbuildOptions.plugins[0].setup({
    onLoad(_options, callback) { onLoad = callback; },
  });
  const result = await onLoad({ path: importer });
  assert.equal(result.loader, 'js');
  assert.deepEqual(importTargets(result.contents), ['./views/alpha.js', './views/beta.js']);
});

test('absolute dynamic patterns are rejected before scanning, preserving upstream contract', { timeout: 5000 }, async (t) => {
  const { root, importer } = await fixture(t);
  const input = `export const load = name => import(${JSON.stringify(slash(path.join(root, 'views')) + '/')} + name + '.js');`;
  for (const api of [patchedEsm, patchedCjs]) {
    const { plugin } = configuredPlugin(api, root, { loose: false });
    await assert.rejects(plugin.transform(input, importer), /Variable (absolute|bare) imports are not supported/);
  }
});

test('absolute aliases and native Windows importer separators resolve to relative POSIX dispatch', { timeout: 5000 }, async (t) => {
  const { root } = await fixture(t);
  // Vite normally supplies slash-normalized IDs. Native paths additionally
  // cover backslash importer/replacement handling when this runs on Windows.
  const importer = path.join(root, 'entry.js');
  for (const api of [patchedEsm, patchedCjs]) {
    const { plugin } = configuredPlugin(api, root, { loose: false });
    plugin.configResolved({
      root,
      resolve: { alias: [{ find: '@', replacement: root }], extensions: ['.js', '.ts'] },
      optimizeDeps: {},
      createResolver: () => async (id) => id.startsWith('@/') ? path.join(root, id.slice(2)) : undefined,
    });
    const result = await plugin.transform("export const load = name => import('@/views/' + name + '.js');", importer);
    assert.deepEqual(importTargets(result.code), ['./views/alpha.js', './views/beta.js']);
    assert.deepEqual(caseTargets(result.code), ['@/views/alpha', '@/views/alpha.js', '@/views/beta', '@/views/beta.js']);
    assert.ok(!importTargets(result.code).some((target) => target.includes('\\') || path.isAbsolute(target)));
  }
});

test('absolute scanner inputs explicitly preserve absolute path output', { timeout: 5000 }, async (t) => {
  const { root } = await fixture(t);
  const { globSync } = await import('tinyglobby');
  const absolutePattern = slash(path.join(root, 'views', '*.js'));
  assert.deepEqual(
    globSync(absolutePattern, { cwd: root, expandDirectories: false, absolute: true }).sort(),
    ['alpha.js', 'beta.js'].map((filename) => slash(path.join(root, 'views', filename))),
  );
});

test('matcher results agree with old scanner when it is still locally installed', { timeout: 5000 }, async (t) => {
  let oldScanner;
  try {
    const upstreamRequire = createRequire(require.resolve('vite-plugin-dynamic-import/package.json'));
    oldScanner = upstreamRequire('fast-glob');
  } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND' && error.code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') throw error;
    t.skip('Legacy scanner intentionally absent from patched installation; fixed fixtures remain mandatory.');
    return;
  }
  const { root } = await fixture(t);
  const { globSync } = await import('tinyglobby');
  const patterns = [
    ['./views/*.js'], ['./views/**/*.js'], ['./views/*.{js,ts}', './views/*/index.{js,ts}'],
    ['./views/misleading.js'], ['./views/**', '!./views/deep/**'],
  ];
  for (const pattern of patterns) {
    assert.deepEqual(
      globSync(pattern, { cwd: root, expandDirectories: false }).sort(),
      oldScanner.sync(pattern, { cwd: root }).map((value) => value.replace(/^\.\//, '')).sort(),
      JSON.stringify(pattern),
    );
  }
  const absolutePattern = slash(path.join(root, 'views', '*.js'));
  // Unlike this plugin's validated relative-only patterns, other consumers
  // may supply an absolute pattern. Preserve fast-glob's absolute-result mode
  // explicitly for that distinct scanner contract; do not change the plugin.
  assert.deepEqual(
    globSync(absolutePattern, { cwd: root, expandDirectories: false, absolute: true }).sort(),
    oldScanner.sync(absolutePattern, { cwd: root }).sort(),
  );
});

test('fork manifest, licensed provenance and narrowly changed scanner are verifiable', async () => {
  const manifest = JSON.parse(await readFile(path.join(vendorRoot, 'package.json'), 'utf8'));
  const provenance = JSON.parse(await readFile(path.join(vendorRoot, 'PROVENANCE.json'), 'utf8'));
  assert.equal(manifest.private, true);
  assert.equal(manifest.version, '1.6.0-bhashayantra.1');
  assert.equal(manifest.dependencies.tinyglobby, '0.2.17');
  assert.ok(!('fast-glob' in manifest.dependencies));
  assert.equal(provenance.upstream.version, '1.6.0');
  for (const record of provenance.files) {
    assert.ok(!record.forkPath.startsWith('/') && !record.forkPath.includes('..'));
    const bytes = await readFile(path.join(vendorRoot, record.forkPath));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), record.forkSha256, record.forkPath);
    if (record.change === 'unchanged') assert.equal(record.upstreamSha256, record.forkSha256);
  }
  const license = await readFile(path.join(vendorRoot, 'LICENSE.txt'), 'utf8');
  assert.ok(license.includes('Copyright (c) 2022 vite-plugin'));
  for (const entry of ['index.js', 'index.mjs']) {
    const source = await readFile(path.join(vendorRoot, 'lib', entry), 'utf8');
    assert.ok(!source.includes('fast-glob'));
    assert.ok(source.includes('expandDirectories: false'));
  }
});
