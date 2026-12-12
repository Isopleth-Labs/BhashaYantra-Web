import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';

const source = await readFile(new URL('../app/play/preview-model.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function loadModel(internationalization = Intl) {
  const exports = {};
  vm.runInNewContext(compiled, { exports, Intl: internationalization }, { timeout: 1000 });
  return exports;
}

const { wordCounts, createPracticePrompt, getPreviewProgress } = loadModel();
const states = progress => Array.from(progress.characters, character => character.state);

test('every count produces exactly that many original ASCII common words', () => {
  assert.deepEqual(Array.from(wordCounts), [25, 50, 100]);
  assert.ok(Object.isFrozen(wordCounts));
  for (const count of wordCounts) {
    for (const variant of [0, 1, 2, 128, Number.MAX_SAFE_INTEGER]) {
      const prompt = createPracticePrompt(count, variant);
      assert.match(prompt, /^[a-z]+(?: [a-z]+)*$/);
      const words = prompt.split(' ');
      assert.equal(words.length, count);
      assert.equal(new Set(words).size, count);
    }
  }
});

test('restart order is deterministic and count changes retain its prefix', () => {
  const first = createPracticePrompt(25, 0);
  const next = createPracticePrompt(25, 1);
  assert.notEqual(first, next);
  assert.notEqual(first.split(' ')[0], next.split(' ')[0]);
  assert.equal(createPracticePrompt(25, 0), first);
  assert.equal(createPracticePrompt(25, 1), next);
  assert.equal(createPracticePrompt(100, 1).split(' ').slice(0, 25).join(' '), next);
});

test('malformed count and variant values stay bounded and use safe defaults', () => {
  const defaultPrompt = createPracticePrompt(25, 0);
  for (const count of [0, -1, 26, 1000, Infinity, NaN, undefined, null, '50', {}]) {
    assert.equal(createPracticePrompt(count, 0), defaultPrompt);
  }
  for (const variant of [-1, 0.5, Infinity, -Infinity, NaN, undefined, null, '1', {}, 1n]) {
    assert.equal(createPracticePrompt(25, variant), defaultPrompt);
  }
});

test('empty committed text presents pending symbols and one current position', () => {
  const progress = getPreviewProgress('a b', '');
  assert.deepEqual(states(progress), ['pending', 'pending', 'pending']);
  assert.equal(progress.currentIndex, 0);
  assert.equal(progress.characters[0].isCurrent, true);
  assert.equal(progress.characters.filter(character => character.isCurrent).length, 1);
  assert.equal(progress.completed, false);
  assert.equal(progress.overflow, 0);
});

test('committed mistakes remain visible and backspace recomputes without history', () => {
  const mistaken = getPreviewProgress('a b', 'ax');
  assert.deepEqual(states(mistaken), ['correct', 'incorrect', 'pending']);
  assert.equal(mistaken.currentIndex, 2);
  assert.equal(mistaken.characters[2].isCurrent, true);
  const corrected = getPreviewProgress('a b', 'a ');
  assert.deepEqual(states(corrected), ['correct', 'correct', 'pending']);
  assert.equal(corrected.completed, false);
  assert.deepEqual(states(getPreviewProgress('a b', 'a')), ['correct', 'pending', 'pending']);
});

test('only exact text completes, including spaces and case', () => {
  const prompt = createPracticePrompt(25, 3);
  const exact = getPreviewProgress(prompt, prompt);
  assert.equal(exact.completed, true);
  assert.equal(exact.currentIndex, prompt.length);
  assert.equal(exact.overflow, 0);
  assert.ok(exact.characters.every(character => character.state === 'correct' && !character.isCurrent));
  for (const text of [prompt.slice(0, -1), prompt.toUpperCase(), prompt.replace(' ', '\n'), `${prompt} `]) {
    assert.equal(getPreviewProgress(prompt, text).completed, false);
  }
  assert.equal(getPreviewProgress('', '').completed, false);
});

test('overflow is separate from the prompt and counts committed graphemes', () => {
  const progress = getPreviewProgress('a', 'a👨‍👩‍👧‍👦क्ष');
  assert.equal(progress.currentIndex, 1);
  assert.equal(progress.characters.length, 1);
  assert.deepEqual(states(progress), ['correct']);
  assert.equal(progress.overflow, 2);
  assert.equal(progress.completed, false);
});

test('combining text, emoji and Hindi conjuncts each occupy one visual position', () => {
  for (const committed of ['e\u0301', 'कि', 'क्ष', '👩🏽‍💻', '🇮🇳']) {
    const progress = getPreviewProgress('ab', committed);
    assert.equal(progress.currentIndex, 1, committed);
    assert.deepEqual(states(progress), ['incorrect', 'pending']);
    assert.equal(progress.characters[1].isCurrent, true);
    assert.equal(progress.overflow, 0);
    assert.equal(progress.completed, false);
  }
});

test('lone surrogates are safe mismatches and cannot complete an English prompt', () => {
  const progress = getPreviewProgress('a', '\ud800');
  assert.equal(progress.currentIndex, 1);
  assert.deepEqual(states(progress), ['incorrect']);
  assert.equal(progress.completed, false);
  assert.equal(progress.overflow, 0);
});

test('returned progress is read-only and exposes visual fields only', () => {
  const progress = getPreviewProgress('a', '');
  assert.deepEqual(Object.keys(progress).sort(), ['characters', 'completed', 'currentIndex', 'overflow']);
  assert.deepEqual(Object.keys(progress.characters[0]).sort(), ['isCurrent', 'state', 'value']);
  assert.ok(Object.isFrozen(progress));
  assert.ok(Object.isFrozen(progress.characters));
  assert.ok(Object.isFrozen(progress.characters[0]));
});

test('documented fallback preserves surrogate pairs without claiming conjunct segmentation', () => {
  const fallback = loadModel({ Segmenter: undefined });
  assert.equal(fallback.getPreviewProgress('a', 'a😀').overflow, 1);
  const combining = fallback.getPreviewProgress('abc', 'e\u0301');
  assert.equal(combining.currentIndex, 2);
  assert.equal(combining.completed, false);
  assert.deepEqual(states(combining), ['incorrect', 'incorrect', 'pending']);
});
