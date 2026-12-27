import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspectClientModule } from './client-boundary.mjs';
import { secretFindings } from './repository-safety.mjs';
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { auditWorkstation } from './workstation-boundary.mjs';
import vm from 'node:vm';
import ts from 'typescript';

const adapter = 'experiences/workstation/src/data/supabase/client.ts';

async function workstationFixture(t, files) {
  const root = await mkdtemp(path.join(tmpdir(), 'bhashayantra-workstation-boundary-'));
  t.after(async () => {
    assert.equal(path.dirname(root), path.resolve(tmpdir()));
    assert.match(path.basename(root), /^bhashayantra-workstation-boundary-/);
    await rm(root, { recursive: true, force: true });
  });
  const contents = {
    'experiences/workstation/package.json': JSON.stringify({ dependencies: {} }),
    'experiences/workstation/src/main.tsx': 'export const value = 1;',
    ...files,
  };
  for (const [relative, content] of Object.entries(contents)) {
    const target = path.resolve(root, relative);
    assert.ok(target.startsWith(root + path.sep));
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  return root;
}

test('the workstation rejects nested backend sources, case variants and root backend escapes', async t => {
  for (const specifier of ['./backend/payment', './BACKEND/payment', '@/backend/payment', '../../../../backend/runtime.d.ts']) {
    const root = await workstationFixture(t, {
      'experiences/workstation/src/main.tsx': `import ${JSON.stringify(specifier)};`,
      'experiences/workstation/src/backend/payment.ts': 'export const value = 1;',
      'experiences/workstation/src/BACKEND/payment.ts': 'export const value = 1;',
    });
    const report = await auditWorkstation(root);
    assert.deepEqual(report.findings.map(item => item.category), ['workstation-unsafe-or-unresolved-import']);
    assert.equal(report.reachableFileCount, 1);
  }
});

test('backend metadata and source cannot hide in workstation output, including binary extensions', async t => {
  const root = await workstationFixture(t, {
    'public/workstation/index.html': '<script src="/workstation/assets/main.js"></script>',
    'public/workstation/.vite/manifest.json': JSON.stringify({ 'index.html': { isEntry: true, file: 'assets/main.js' } }),
    'public/workstation/assets/main.js': 'export const value = 1;',
    'public/workstation/backend/source-files.json': '{}',
    'public/workstation/assets/BACKEND/image.png': Buffer.from('test fixture only'),
    'public/workstation/backend/supabase/templates/confirmation.html': '<p>source only</p>',
  });
  const report = await auditWorkstation(root, true);
  assert.equal(report.binaryCount, 0);
  assert.deepEqual(report.findings.map(item => item.category), Array(3).fill('workstation-private-output'));
});
test('Supabase public SDK is permitted only at the dedicated workstation adapter', () => {
  const source = "import { createClient } from '@supabase/supabase-js';";
  assert.equal(inspectClientModule(source, adapter, 'workstation').findings.length, 0);
  assert.ok(inspectClientModule(source, adapter).findings.length);
  assert.ok(inspectClientModule(source, 'app/foo.tsx', 'workstation').findings.length);
  assert.ok(inspectClientModule(source, 'experiences/workstation/src/app/App.tsx', 'workstation').findings.length);
});
test('workstation SDK exception never allows server packages or private credentials', () => {
  for (const source of ["import fs from 'node:fs';", "import Stripe from 'stripe';", "const x = import.meta.env.VITE_SERVICE_ROLE_KEY;", "const x = process.env.DATABASE_URL;"]) {
    assert.ok(inspectClientModule(source, adapter, 'workstation').findings.length);
  }
});
test('private Supabase prefixes are caught even after minification drops variable names', () => {
  const privateValue = ['sb', 'secret', 'evaluation-only-01234567890123456789'].join('_');
  assert.ok(secretFindings(`const a=${JSON.stringify(privateValue)}`).some(item => item.category === 'supabase-secret-key'));
});

test('the normal website launch uses the authenticated workstation in every build mode', async () => {
  const source = await readFile(new URL('../app/workspace/page.tsx', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText;
  const jsx = (type, props) => ({ type, props });
  for (const mode of ['development', 'production']) {
    const exports = {};
    vm.runInNewContext(compiled, { exports, process: { env: { NODE_ENV: mode } }, require(name) {
      if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
      if (name === './workspace.module.css') return { default: {} };
      throw new Error('Unexpected workspace dependency');
    } });
    assert.equal(exports.viewport.interactiveWidget, 'resizes-content',
      'the host document must let the software keyboard resize the iframe');
    const tree = exports.default();
    const frame = tree.props.children;
    assert.equal(frame.type, 'iframe');
    assert.equal(frame.props.src, '/workstation/index.html');
    assert.equal(frame.props.allow, "microphone 'self'");
  }
});

test('the standalone Workstation also opts into keyboard resize and loads the editor handler', async () => {
  const html = await readFile(new URL('../experiences/workstation/index.html', import.meta.url), 'utf8');
  const viewport = html.match(/<meta\b[^>]*\bname="viewport"[^>]*>/i)?.[0];
  assert.match(viewport ?? '', /\binteractive-widget=resizes-content\b/);
  assert.match(html, /<script\b(?=[^>]*\bsrc="\/workstation\/editor-viewport\.js")(?=[^>]*\btype="module")[^>]*>/i);
});

const editorViewportUrl = new URL('../experiences/workstation/public/editor-viewport.js', import.meta.url);

function installEditorViewport(source, {
  coarse = true, width = 1100, inWorkstation = true, textarea = true,
  box = { top: 200, bottom: 450 },
} = {}) {
  const viewport = { width, coarse };
  const scrolls = [];
  const window = { innerHeight: 600, addEventListener: (type, listener) => events.set(type, listener) };
  const events = new Map();
  const frame = {};
  class TextArea {
    value = 'नमस्ते';
    selectionStart = 1;
    selectionEnd = 3;
    closest(selector) { return selector === '.app-frame' && inWorkstation ? frame : null; }
    getBoundingClientRect() { return box; }
    scrollIntoView(options) { scrolls.push({ ...options }); }
  }
  const focused = textarea ? new TextArea() : {};
  const document = { activeElement: focused };
  vm.runInNewContext(source, { window, document, HTMLTextAreaElement: TextArea, matchMedia(query) {
    // Model only the pointer and width predicates used by this script.
    assert.match(query, /\(pointer:\s*coarse\)/);
    const maxWidth = Number(query.match(/\(max-width:\s*(\d+)px\)/)?.[1]);
    assert.ok(Number.isFinite(maxWidth));
    return { get matches() { return viewport.coarse && viewport.width <= maxWidth; } };
  } }, { filename: editorViewportUrl.pathname });
  return {
    viewport, document, focused, scrolls,
    resize(height) {
      window.innerHeight = height;
      events.get('resize')();
    },
  };
}

test('touch viewport shrink recenters a clipped, previously visible editor and preserves its selection', async t => {
  const source = await readFile(editorViewportUrl, 'utf8');
  for (const [edge, box] of [
    ['bottom', { top: 200, bottom: 450 }],
    ['top', { top: -10, bottom: 100 }],
    ['previous bottom by one pixel', { top: 599, bottom: 700 }],
  ]) {
    await t.test(edge, () => {
      const { document, focused, resize, scrolls } = installEditorViewport(source, { box });
      resize(400);
      assert.deepEqual(scrolls, [{ block: 'center', inline: 'nearest', behavior: 'instant' }]);
      assert.equal(document.activeElement, focused);
      assert.deepEqual([focused.value, focused.selectionStart, focused.selectionEnd], ['नमस्ते', 1, 3]);
    });
  }
});

test('viewport changes leave unrelated or still-visible controls alone', async t => {
  const source = await readFile(editorViewportUrl, 'utf8');
  for (const [scenario, options, height] of [
    ['fine pointer', { coarse: false }, 400],
    ['just beyond tablet width', { width: 1101 }, 400],
    ['outside the Workstation', { inWorkstation: false }, 400],
    ['focused control is not a textarea', { textarea: false }, 400],
    ['textarea fits exactly', { box: { top: 0, bottom: 400 } }, 400],
    ['textarea was below the old viewport', { box: { top: 600, bottom: 650 } }, 400],
    ['textarea was above the old viewport', { box: { top: -90, bottom: 0 } }, 400],
    ['height unchanged', { box: { top: 500, bottom: 700 } }, 600],
    ['height increased', { box: { top: 500, bottom: 700 } }, 650],
  ]) {
    await t.test(scenario, () => {
      const { resize, scrolls } = installEditorViewport(source, options);
      resize(height);
      assert.deepEqual(scrolls, []);
    });
  }
});

test('the next resize uses the most recent height even after a resize outside touch layout', async () => {
  const source = await readFile(editorViewportUrl, 'utf8');
  const { viewport, resize, scrolls } = installEditorViewport(source, { width: 1101 });
  resize(350);
  viewport.width = 1100;
  resize(360); // Taller than 350, but shorter than the initial 600.
  assert.deepEqual(scrolls, []);
  resize(300);
  assert.equal(scrolls.length, 1);
});
