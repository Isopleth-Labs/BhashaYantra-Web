import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
import * as wordEditing from '../app/play/word-editing.ts';

const source = await readFile(new URL('../app/play/typing-engine.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
function loadEngine(internationalization = Intl) {
  const exports = {};
  vm.runInNewContext(compiled, { exports, Intl: internationalization, require(name) {
    assert.equal(name, './word-editing.ts');
    return wordEditing;
  } }, { timeout: 1000 });
  return exports;
}
const engine = loadEngine();
const {
  typingModes, typingLanguages, timePresets, wordPresets, typingLimits, normalizeConfig,
  createSession, createTypingPrompt, segmentText, getSessionMetrics, getLiveSessionMetrics, sessionBuffer, commitInput,
  tickSession, finishSession, abortSession, restartSession, invalidateSession,
  createInputAdapterState, reduceInputEvent, getQuoteOptions, practiceQuotes,
  validateCustomText,
} = engine;
const plain = value => JSON.parse(JSON.stringify(value));
const custom = (text = 'abcdefghij', extra = {}) => createSession({ mode: 'custom', customText: text, ...extra });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.00001, `${actual} != ${expected}`);

const scoreModule = {};
const scoreSource = await readFile(new URL('../app/play/practice-score.ts', import.meta.url), 'utf8');
vm.runInNewContext(ts.transpileModule(scoreSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, {
  exports: scoreModule,
  require: name => {
    assert.equal(name, './typing-engine');
    return engine;
  },
}, { timeout: 1000 });
const fixtures = JSON.parse(await readFile(
  new URL('../docs/engineering-audit/rea-typingwale-english/scoring-test-vectors.json', import.meta.url), 'utf8',
));
const { scorePracticeTranscript } = scoreModule;

for (const { id, reference, input, expected } of fixtures.vectors) {
  test(`Focus alignment golden: ${id}`, () => {
    const result = scorePracticeTranscript(reference, input, fixtures.elapsedMs);
    assert.equal(result.policy, fixtures.policy);
    assert.deepEqual(fixtures.columns.map(column => result[column]), expected);
    assert.equal(result.grossWpm, expected[0]);
    assert.equal(result.correctWpm, expected[2]);
    const denominator = expected.slice(2, 6).reduce((sum, count) => sum + count, 0);
    if (denominator) close(result.accuracy, expected[2] * 100 / denominator);
    else assert.equal(result.accuracy, null);
  });
}

test('Focus score range and prefix identities hold for all binary strings through length five', () => {
  const candidates = [''];
  for (let length = 1; length <= 5; length++) {
    for (let value = 0; value < 2 ** length; value++) candidates.push(value.toString(2).padStart(length, '0'));
  }
  for (const reference of candidates) {
    for (const input of candidates) {
      const score = scorePracticeTranscript(reference, input, 12000);
      const { correct, substitutions, extras, omissions, attempted, unreached, accuracy } = score;
      assert.equal(correct + substitutions + extras, input.length);
      assert.equal(correct + substitutions + omissions, attempted);
      assert.equal(attempted + unreached, reference.length);
      assert.ok(substitutions + extras + omissions <= input.length);
      if (accuracy !== null) assert.ok(accuracy >= 0 && accuracy <= 100);
      if (reference.startsWith(input)) {
        assert.equal(correct, input.length);
        assert.equal(substitutions + extras + omissions, 0);
      }
    }
  }
});

test('Focus scores use one elapsed denominator and bound nontrivial alignment work', () => {
  const zero = scorePracticeTranscript('salt', 'sa', 0);
  assert.equal(zero.grossWpm, null);
  assert.equal(zero.correctWpm, null);
  assert.equal(zero.accuracy, 100);
  const slow = scorePracticeTranscript('salt', 'sa', 24000);
  assert.equal(slow.grossWpm, 1);
  assert.equal(slow.correctWpm, 1);
  assert.equal(scorePracticeTranscript('a'.repeat(2000), 'b'.repeat(2000), 12000), null);
  assert.equal(scorePracticeTranscript('a'.repeat(2000), 'a'.repeat(2000), 12000).accuracy, 100);
});

test('Focus passage registry independently verifies unique identities, lengths and content digests', async () => {
  const source = await readFile(new URL('../app/play/practice-passages.ts', import.meta.url), 'utf8');
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, require: () => engine }, { timeout: 1000 });
  const catalog = exports.focusPassages;
  assert.equal(catalog.length, 5);
  assert.equal(new Set(catalog.map(passage => passage.id)).size, catalog.length);
  assert.equal(new Set(catalog.map(passage => passage.sha256)).size, catalog.length);
  for (const record of catalog) {
    assert.equal(record.version, 1);
    assert.equal(record.language, 'en');
    assert.equal(record.words, record.text.split(/\s+/u).length);
    assert.equal(record.graphemes, [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(record.text)].length);
    assert.equal(record.sha256, createHash('sha256').update(record.text).digest('hex'));
    assert.equal(record.rights, 'BhashaYantra original');
  }
});

test('Focus prefix selection agrees with an exhaustive small-string edit-path oracle', () => {
  function editPaths(reference, input, index = 0, position = 0) {
    if (index === reference.length) return [[input.length - position, 0]];
    if (position === input.length) return [[reference.length - index, 0]];
    const equal = reference[index] === input[position];
    return [
      ...editPaths(reference, input, index + 1, position + 1)
        .map(([cost, matches]) => [cost + Number(!equal), matches + Number(equal)]),
      ...editPaths(reference, input, index + 1, position).map(([cost, matches]) => [cost + 1, matches]),
      ...editPaths(reference, input, index, position + 1).map(([cost, matches]) => [cost + 1, matches]),
    ];
  }
  const strings = ['', 'a', 'b', 'ab', 'ba', 'aa', 'bb', 'aaa', 'aab', 'aba', 'abb', 'baa', 'bab', 'bba', 'bbb'];
  for (const reference of strings) {
    for (const input of strings) {
      const choices = Array.from({ length: reference.length + 1 }, (_, prefix) =>
        editPaths(reference.slice(0, prefix), input).map(([cost, matches]) => ({ prefix, cost, matches }))).flat();
      choices.sort((a, b) => a.cost - b.cost || b.matches - a.matches
        || Math.abs(a.prefix - input.length) - Math.abs(b.prefix - input.length) || b.prefix - a.prefix);
      const [best] = choices;
      const score = scorePracticeTranscript(reference, input, 12000);
      assert.equal(score.attempted, best.prefix);
      assert.equal(score.correct, best.matches);
      assert.equal(score.substitutions + score.extras + score.omissions, best.cost);
    }
  }
});

test('a finite timed passage completes on an exact match and preserves normal timed pools', () => {
  const { createTimedPassageSession } = engine;
  const ready = createTimedPassageSession('salt', 30);
  assert.equal(ready.prompt, 'salt');
  assert.equal(commitInput(ready, '', 90), ready);
  const running = commitInput(ready, 's', 100);
  assert.equal(running.startedAtMs, 100);
  const wrongLengthMatch = commitInput(running, 'salX', 200);
  assert.equal(wrongLengthMatch.status, 'running');
  const finished = commitInput(wrongLengthMatch, 'salt', 2600);
  assert.equal(finished.result.reason, 'completed');
  assert.equal(finished.result.elapsedMs, 2500);
  assert.equal(finishSession(finished, 9900), finished);
  assert.equal(restartSession(finished).prompt, 'salt');
  assert.ok(createSession({ mode: 'time', durationSeconds: 30 }).prompt.length > 1000);
});

test('at the deadline a delayed callback or input event freezes the same accepted snapshot', () => {
  const ready = engine.createTimedPassageSession('rain', 30);
  const first = commitInput(ready, 'r', 100);
  const beforeBoundary = commitInput(first, 'ra', 30099);
  const fromTick = tickSession(beforeBoundary, 90000);
  const fromLateInput = commitInput(beforeBoundary, 'rain', 30100);
  assert.equal(fromTick.text, 'ra');
  assert.deepEqual(plain(fromLateInput), plain(fromTick));
  assert.equal(fromTick.result.elapsedMs, 30000);
  assert.equal(fromTick.result.reason, 'deadline');
  assert.equal(commitInput(fromTick, 'rain', 91000), fromTick);
  assert.equal(finishSession(fromTick, 92000), fromTick);
});
function assertFiniteNumbers(value) {
  if (typeof value === 'number') assert.ok(Number.isFinite(value), `${value} is finite`);
  else if (value && typeof value === 'object') for (const nested of Object.values(value)) assertFiniteNumbers(nested);
}

test('public presets and default configuration are bounded, explicit and frozen', () => {
  assert.deepEqual(Array.from(typingModes), ['time', 'words', 'quote', 'zen', 'custom']);
  assert.deepEqual(Array.from(typingLanguages), ['english', 'hindi']);
  assert.deepEqual(Array.from(timePresets), [15, 30, 60, 120]);
  assert.deepEqual(Array.from(wordPresets), [10, 25, 50, 100]);
  assert.deepEqual(plain(normalizeConfig()), {
    mode: 'time', language: 'english', durationSeconds: 30, wordCount: 25,
    punctuation: false, numbers: false, customText: '', quoteIndex: 0,
    difficulty: 'normal', stopOnError: 'off', quickEnd: true,
  });
  for (const value of [typingModes, typingLanguages, timePresets, wordPresets, typingLimits, normalizeConfig()]) assert.ok(Object.isFrozen(value));
});

test('malformed settings do not introduce nonfinite values or unsupported modes', () => {
  for (const input of [null, undefined, 'words', [], 5, {}, { mode: 'cloud', language: 'legacy', durationSeconds: Infinity, wordCount: NaN, numbers: 'true' }]) {
    const config = normalizeConfig(input);
    assert.equal(config.mode, 'time');
    assert.equal(config.language, 'english');
    assert.equal(config.durationSeconds, 30);
    assert.equal(config.wordCount, 25);
    assert.equal(config.numbers, false);
    assertFiniteNumbers(config);
  }
  assert.equal(normalizeConfig({ durationSeconds: -1, wordCount: -2, quoteIndex: -1 }).durationSeconds, 1);
  assert.equal(normalizeConfig({ durationSeconds: 9000, wordCount: 10001, quoteIndex: 9000 }).durationSeconds, 600);
  assert.equal(normalizeConfig({ durationSeconds: 9000, wordCount: 10001, quoteIndex: 9000 }).wordCount, 1000);
  assert.equal(normalizeConfig({ quoteIndex: 9000 }).quoteIndex, 4);
  assert.equal(normalizeConfig({ durationSeconds: 42.8, wordCount: 18.9 }).durationSeconds, 42);
  assert.equal(normalizeConfig({ durationSeconds: '60', wordCount: 1n }).wordCount, 25);
  assert.equal(normalizeConfig({ difficulty: 'MASTER', stopOnError: 'key', quickEnd: 0 }).quickEnd, true);
});

test('custom passage validation trims and normalizes text without silently accepting oversized input', () => {
  assert.deepEqual(plain(validateCustomText('  e\u0301 पुस्तक\n ')), { valid: true, text: 'é पुस्तक', error: null });
  for (const value of ['', ' \n\t ', null, 1, {}]) assert.equal(validateCustomText(value).valid, false);
  assert.equal(validateCustomText('a'.repeat(5000)).valid, true);
  assert.equal(validateCustomText('a'.repeat(5001)).valid, false);
  assert.equal(normalizeConfig({ customText: 'a'.repeat(5001) }).customText, '');
  assert.equal(createSession({ mode: 'custom', customText: '' }).prompt, '');
  assert.equal(commitInput(createSession({ mode: 'custom' }), 'a', 1000).status, 'ready');
});

test('generated prompts cover both language corpora with exact preset and custom word counts', () => {
  for (const language of typingLanguages) {
    for (const count of [...wordPresets, 1, 73, 1000]) {
      const prompt = createTypingPrompt({ mode: 'words', language, wordCount: count }, 7);
      assert.equal(prompt.split(' ').length, count);
      assert.match(prompt, language === 'english' ? /^[a-z]+(?: [a-z]+)*$/ : /^[\p{Script=Devanagari}\p{Mark}\u200d]+(?: [\p{Script=Devanagari}\p{Mark}\u200d]+)*$/u);
      assert.equal(createTypingPrompt({ mode: 'words', language, wordCount: count }, 7), prompt);
    }
  }
});

test('restart variants change deterministic prompts and malformed variants use the first prompt', () => {
  const config = { mode: 'words', wordCount: 25 };
  const first = createTypingPrompt(config, 0);
  assert.notEqual(createTypingPrompt(config, 1), first);
  assert.equal(createTypingPrompt({ ...config, wordCount: 100 }, 1).split(' ').slice(0, 25).join(' '), createTypingPrompt(config, 1));
  for (const variant of [-1, 0.1, NaN, Infinity, '5', null, 1n]) assert.equal(createTypingPrompt(config, variant), first);
  assert.equal(createTypingPrompt(config, Number.MAX_SAFE_INTEGER), createTypingPrompt(config, Number.MAX_SAFE_INTEGER));
});

test('punctuation and numbers each change the actual generated target while preserving word count', () => {
  for (const language of typingLanguages) {
    for (const count of [1, 10, 25]) {
      const config = { mode: 'words', language, wordCount: count };
      const plainText = createTypingPrompt(config, 2);
      const punctuated = createTypingPrompt({ ...config, punctuation: true }, 2);
      const numeric = createTypingPrompt({ ...config, numbers: true }, 2);
      const both = createTypingPrompt({ ...config, numbers: true, punctuation: true }, 2);
      assert.notEqual(punctuated, plainText);
      assert.notEqual(numeric, plainText);
      assert.match(punctuated, /[.,।]/u);
      assert.match(numeric, /\d/u);
      assert.match(both, /[.,।]/u);
      assert.match(both, /\d/u);
      assert.equal(both.split(' ').length, count);
    }
  }
  const exact = 'Hello, नमस्ते! 23';
  assert.equal(createTypingPrompt({ mode: 'custom', customText: exact, numbers: true, punctuation: true }), exact);
});

test('quotes are original metadata-bearing passages with selectable lengths in both languages', () => {
  assert.equal(practiceQuotes.length, 10);
  assert.equal(new Set(practiceQuotes.map(quote => quote.id)).size, 10);
  for (const language of typingLanguages) {
    const quotes = getQuoteOptions(language);
    assert.ok(Object.isFrozen(quotes));
    assert.equal(quotes.length, 5);
    assert.deepEqual([...new Set(quotes.map(quote => quote.length))].sort(), ['long', 'medium', 'short']);
    for (const quote of quotes) {
      assert.ok(Object.isFrozen(quote));
      assert.ok(quote.source.length > 0);
      assert.equal(createTypingPrompt({ mode: 'quote', language, quoteIndex: quote.index }), quote.text);
    }
    assert.equal(createTypingPrompt({ mode: 'quote', language }, 1), quotes[1].text);
    assert.equal(createTypingPrompt({ mode: 'quote', language }, 5), quotes[0].text);
  }
});

test('timed pools are bounded and long enough for configured durations', () => {
  for (const durationSeconds of [1, 15, 30, 60, 120, 600]) {
    for (const language of typingLanguages) {
      const session = createSession({ mode: 'time', language, durationSeconds });
      assert.equal(session.prompt.split(' ').length, Math.max(1000, durationSeconds * 15));
      assert.ok(session.prompt.length < engine.MAX_INPUT_LENGTH);
      assert.ok(Object.isFrozen(session.promptGraphemes));
    }
  }
});

test('ready clocks wait for the first nonempty committed text, then run through deletion', () => {
  let session = custom();
  assert.equal(tickSession(session, 100000), session);
  assert.equal(commitInput(session, '', 100000), session);
  session = commitInput(session, 'a', 1234);
  assert.equal(session.status, 'running');
  assert.equal(session.startedAtMs, 1234);
  assert.equal(session.elapsedMs, 0);
  session = commitInput(session, '', 2234);
  assert.equal(session.status, 'running');
  assert.equal(session.startedAtMs, 1234);
  assert.equal(session.elapsedMs, 1000);
  assert.equal(session.insertionAttempts, 1);
});

test('time deadlines finish at the precise deadline even with late polling', () => {
  let session = createSession({ mode: 'time', durationSeconds: 15 });
  session = commitInput(session, session.prompt[0], 1000);
  session = tickSession(session, 15999);
  assert.equal(session.status, 'running');
  assert.equal(getSessionMetrics(session).remainingSeconds, 1);
  session = tickSession(session, 99999);
  assert.equal(session.status, 'finished');
  assert.equal(session.result.reason, 'deadline');
  assert.equal(session.result.elapsedMs, 15000);
  assert.equal(session.result.finishedAtMs, 16000);
  assert.equal(session.result.remainingSeconds, 0);
  assert.equal(tickSession(session, 100000), session);
  assert.equal(finishSession(session, 100000), session);
});

test('a committed edit at or after deadline is rejected before attempt counting', () => {
  let session = createSession({ mode: 'time', durationSeconds: 1 });
  session = commitInput(session, 't', 100);
  session = commitInput(session, 'the', 1100, 'paste');
  assert.equal(session.status, 'finished');
  assert.equal(session.text, 't');
  assert.equal(session.insertionAttempts, 1);
  assert.equal(session.result.measuredValid, true);
});

test('reaching or exceeding a timed pool never ends a timed test early', () => {
  let session = createSession({ mode: 'time', durationSeconds: 2 });
  session = commitInput(session, `${session.prompt} extra`, 0);
  assert.equal(session.status, 'running');
  assert.equal(getSessionMetrics(session).characters.extra, 6);
  assert.equal(tickSession(session, 1999).status, 'running');
  assert.equal(tickSession(session, 2000).result.reason, 'deadline');
});

test('normal finite tests finish at target grapheme length even when the text is wrong', () => {
  for (const mode of ['words', 'quote', 'custom']) {
    let session = createSession({ mode, wordCount: 10, customText: 'अक्षर abc' });
    session = commitInput(session, 'x', 1000);
    session = commitInput(session, 'x'.repeat(session.promptGraphemes.length), 6000);
    assert.equal(session.status, 'finished', mode);
    assert.equal(session.result.reason, 'completed');
    assert.ok(session.result.characters.incorrect > 0);
    assert.equal(session.result.characters.missed, 0);
  }
});

test('quick end off requires a correct final separator and supports manual finish', () => {
  for (const mode of ['words', 'quote', 'custom']) {
    let session = createSession({ mode, wordCount: 1, customText: 'cat', quickEnd: false, difficulty: 'master' });
    assert.ok(session.prompt.endsWith(' '));
    session = commitInput(session, session.prompt.slice(0, -1), 0);
    assert.equal(session.status, 'running');
    const manual = finishSession(session, 1000);
    assert.equal(manual.result.reason, 'manual');
    assert.equal(manual.result.characters.missed, 1);
    session = commitInput(session, session.prompt, 1000);
    assert.equal(session.result.reason, 'completed');
    assert.equal(session.result.accuracy, 100);
    assert.equal(session.result.characters.extra, 0);
  }
  assert.ok(!createTypingPrompt({ mode: 'time', quickEnd: false }).endsWith(' '));
});

test('speed and accuracy separate corrected buffer, raw attempts and deletion', () => {
  let session = custom();
  session = commitInput(session, 'a', 0);
  session = commitInput(session, 'ax', 1000);
  session = commitInput(session, 'a', 2000);
  session = commitInput(session, 'ab', 3000);
  session = finishSession(session, 6000);
  const result = session.result;
  assert.equal(result.wpm, 4);
  assert.equal(result.rawWpm, 6);
  assert.equal(result.insertionAttempts, 3);
  assert.equal(result.correctInsertionAttempts, 2);
  close(result.accuracy, 200 / 3);
  assert.deepEqual(plain(result.characters), { correct: 2, incorrect: 0, extra: 0, missed: 8 });
});

test('common-prefix/common-suffix diff handles selection replacement and middle deletion', () => {
  let session = custom('abcdefg');
  session = commitInput(session, 'abcdef', 0);
  session = commitInput(session, 'abXYef', 1000);
  assert.equal(session.insertionAttempts, 8);
  assert.equal(session.correctInsertionAttempts, 6);
  assert.deepEqual(plain(getSessionMetrics(session).characters), { correct: 4, incorrect: 2, extra: 0, missed: 1 });
  session = commitInput(session, 'abcdef', 2000);
  assert.equal(session.insertionAttempts, 10);
  assert.equal(session.correctInsertionAttempts, 8);
  session = commitInput(session, 'adef', 3000);
  assert.equal(session.insertionAttempts, 10);
  assert.equal(session.correctInsertionAttempts, 8);
  session = commitInput(session, 'abcdef', 4000);
  assert.equal(session.insertionAttempts, 12);
  assert.equal(session.correctInsertionAttempts, 10);
  assert.equal(getSessionMetrics(session).characters.correct, 6);
});

test('full-buffer no-op input does not add attempts but advances a running clock', () => {
  let session = commitInput(custom(), 'abc', 500);
  session = commitInput(session, 'abc', 1500);
  assert.equal(session.elapsedMs, 1000);
  assert.equal(session.insertionAttempts, 3);
  assert.equal(session.correctInsertionAttempts, 3);
});

test('canonical equivalent Unicode compares equally without changing native text or double-counting', () => {
  let session = custom('éx');
  session = commitInput(session, 'e\u0301', 0);
  assert.equal(session.text, 'e\u0301');
  assert.equal(session.insertionAttempts, 1);
  assert.equal(session.correctInsertionAttempts, 1);
  session = commitInput(session, 'é', 1000);
  assert.equal(session.text, 'é');
  assert.equal(session.insertionAttempts, 1);
  assert.equal(getSessionMetrics(session).characters.correct, 1);
});

test('Hindi matras, conjuncts, accents and emoji are graphemes, not UTF-16 units', () => {
  assert.deepEqual(Array.from(segmentText('कि क्ष e\u0301 👩🏽‍💻 🇮🇳')), ['कि', ' ', 'क्ष', ' ', 'é', ' ', '👩🏽‍💻', ' ', '🇮🇳']);
  let session = custom('कि क्ष', { language: 'hindi' });
  session = commitInput(session, 'कि', 0, 'composition');
  assert.equal(session.insertionAttempts, 1);
  session = commitInput(session, 'कि क्ष', 3000, 'composition');
  assert.equal(session.result.typedGraphemes, 3);
  assert.equal(session.result.insertionAttempts, 3);
  assert.equal(session.result.wpm, 12);
  assert.equal(session.result.policy, 'local-grapheme-v1');
  assert.equal(session.result.language, 'hindi');
});

test('an extending grapheme and an interior replacement keep independent edit counts', () => {
  let session = createSession({ mode: 'zen' });
  for (const [index, text] of ['A क', 'A क्', 'A क्ष', 'A क्षि', 'B क्षि'].entries()) {
    session = commitInput(session, text, 100 + index * 40);
  }
  assert.equal(session.insertionAttempts, 7);
  assert.deepEqual(Array.from(engine.sessionBuffer(session).symbols), ['B', ' ', 'क्षि']);
  const early = session;
  session = commitInput(session, 'B क्षि!', 3_600_100);
  assert.deepEqual(plain(session.samples), [{ second: 3600, attempts: 1, correctAttempts: 0 }]);
  assert.deepEqual(plain(early.samples), [{ second: 0, attempts: 7, correctAttempts: 0 }]);
});

test('live score reuses the current indexed matches across composition, edits and old snapshots', () => {
  let state = engine.createTimedPassageSession('कि école اردو 🇮🇳 क्ष अंत', 30);
  const edits = ['क', 'कि', 'कि e', 'कि é', 'कि école اردو 🇮', 'कि école اردو 🇮🇳', 'कु école اردو 🇮🇳', 'कि école اردو 🇮🇳 क्ष'];
  const snapshots = [];
  for (const [index, text] of edits.entries()) {
    state = commitInput(state, text, index * 300);
    const { timeline, consistency, ...summary } = getSessionMetrics(state);
    assert.ok(timeline.length > 0 || index === 0);
    assert.equal(consistency, null);
    assert.deepEqual(plain(getLiveSessionMetrics(state)), plain(summary));
    const expected = segmentText(text).filter((symbol, position) => symbol === state.promptGraphemes[position]).length;
    assert.equal(sessionBuffer(state).correct, expected);
    assert.equal(getLiveSessionMetrics(state).characters.correct, expected);
    snapshots.push([state, expected]);
  }
  for (const [oldState, expected] of snapshots.reverse()) assert.equal(getLiveSessionMetrics(oldState).characters.correct, expected);
  const completed = commitInput(state, 'कि école اردو 🇮🇳 क्ष अंत', 2_500);
  assert.equal(completed.result?.reason, 'completed');
  assert.equal(getLiveSessionMetrics(completed).characters.correct, completed.promptGraphemes.length);
});

test('IME adapter ignores preview input and commits composition exactly once', () => {
  let state = { session: custom('कि क्ष', { language: 'hindi' }), adapter: createInputAdapterState() };
  state = reduceInputEvent(state.session, state.adapter, { type: 'composition-start' });
  state = reduceInputEvent(state.session, state.adapter, { type: 'input', text: 'क', nowMs: 500, isComposing: true });
  assert.equal(state.session.status, 'ready');
  assert.equal(state.session.text, '');
  state = reduceInputEvent(state.session, state.adapter, { type: 'composition-end', text: 'कि', nowMs: 1000 });
  assert.equal(state.session.status, 'running');
  assert.equal(state.session.startedAtMs, 1000);
  assert.equal(state.session.insertionAttempts, 1);
  state = reduceInputEvent(state.session, state.adapter, { type: 'input', text: 'कि', nowMs: 1001 });
  assert.equal(state.session.insertionAttempts, 1);
  assert.equal(state.adapter.compositionEndText, null);
  state = reduceInputEvent(state.session, state.adapter, { type: 'input', text: 'कि ', nowMs: 2000 });
  assert.equal(state.session.insertionAttempts, 2);
});

test('resetting the input adapter invalidates a stale composition-end event', () => {
  let state = { session: custom(), adapter: createInputAdapterState() };
  state = reduceInputEvent(state.session, state.adapter, { type: 'composition-start' });
  const oldSession = state.session;
  state = reduceInputEvent(restartSession(oldSession), state.adapter, { type: 'reset' });
  const fresh = state.session;
  state = reduceInputEvent(state.session, state.adapter, { type: 'composition-end', text: 'wrong', nowMs: 1000 });
  assert.equal(state.session, fresh);
  assert.equal(state.session.status, 'ready');
  assert.equal(state.session.insertionAttempts, 0);
});

test('an IME preview or duplicate commit still expires an active session at deadline equality', () => {
  const session = engine.createTimedPassageSession('A short original passage.', 30);
  const started = reduceInputEvent(session, createInputAdapterState(), { type: 'composition-start' });
  const running = reduceInputEvent(started.session, started.adapter, { type: 'composition-end', text: 'A', nowMs: 1000 });
  const secondComposition = reduceInputEvent(running.session, running.adapter, { type: 'composition-start' });
  const atDeadline = [
    reduceInputEvent(running.session, running.adapter, { type: 'input', text: 'A', nowMs: 31000 }),
    reduceInputEvent(secondComposition.session, secondComposition.adapter, { type: 'input', text: 'Aन', nowMs: 31000, isComposing: true }),
  ];
  for (const { session: result } of atDeadline) {
    assert.equal(result.result?.reason, 'deadline');
    assert.equal(result.result.elapsedMs, 30000);
    assert.equal(result.text, 'A');
    assert.equal(result.insertionAttempts, 1);
  }
});

test('paste, assisted input and background interruption invalidate measured results once', () => {
  let session = custom();
  session = commitInput(session, 'a', 0, 'paste');
  session = commitInput(session, 'ab', 1000, 'replacement');
  session = invalidateSession(session, 'interrupted');
  assert.equal(invalidateSession(session, 'interrupted'), session);
  session = finishSession(session, 2000);
  assert.equal(session.result.measuredValid, false);
  assert.deepEqual(Array.from(session.result.invalidReasons), ['paste', 'assisted-input', 'interrupted']);
  assert.equal(session.result.insertionAttempts, 2);
  assert.equal(session.result.accuracy, 100);
});

test('paste into an unchanged buffer is still marked as assisted practice', () => {
  let session = commitInput(custom(), 'abc', 0);
  session = commitInput(session, 'abc', 1000, 'paste');
  assert.equal(session.insertionAttempts, 3);
  assert.equal(finishSession(session, 2000).result.measuredValid, false);
});

test('zen has no target accuracy/net speed, allows free deletion, and finishes explicitly', () => {
  let session = createSession({ mode: 'zen', language: 'hindi', difficulty: 'master', stopOnError: 'letter' });
  assert.equal(session.prompt, '');
  session = commitInput(session, 'नमस्ते दुनिया', 1000);
  assert.equal(session.status, 'running');
  const attempts = session.insertionAttempts;
  session = commitInput(session, 'नमस्ते', 2000);
  assert.equal(session.insertionAttempts, attempts);
  session = finishSession(session, 7000);
  assert.equal(session.result.reason, 'manual');
  assert.equal(session.result.wpm, null);
  assert.equal(session.result.accuracy, null);
  assert.ok(session.result.rawWpm > 0);
  assert.deepEqual(plain(session.result.characters), { correct: 0, incorrect: 0, extra: 0, missed: 0 });
  assert.ok(session.result.timeline.every(point => point.errors === 0));
});

test('native input caps protect oversized zen/custom buffers and preserve surrogate boundaries', () => {
  let session = createSession({ mode: 'zen' });
  session = commitInput(session, 'a'.repeat(9999) + '😀extra', 0);
  assert.equal(session.text.length, 9999);
  assert.ok(!/[\uD800-\uDBFF]$/.test(session.text));
  assert.deepEqual(Array.from(session.invalidReasons), ['input-truncated']);
  session = finishSession(session, 1000);
  assert.equal(session.result.measuredValid, false);
  let finite = custom('a'.repeat(5000), { quickEnd: false });
  finite = commitInput(finite, 'a'.repeat(5000), 0);
  assert.equal(finite.status, 'running');
  finite = commitInput(finite, 'a'.repeat(5000) + ' ', 1000);
  assert.equal(finite.result.reason, 'completed');
  assert.equal(finite.result.measuredValid, true);
});

test('backward and invalid clocks never rewind elapsed time or produce NaN/Infinity', () => {
  let session = commitInput(custom(), 'a', 1000);
  session = tickSession(session, 4000);
  session = commitInput(session, 'ab', 2000);
  assert.equal(session.lastNowMs, 4000);
  assert.equal(session.elapsedMs, 3000);
  for (const now of [NaN, Infinity, -Infinity, -100, undefined, '99']) {
    session = tickSession(session, now);
    assert.equal(session.elapsedMs, 3000);
    assertFiniteNumbers(getSessionMetrics(session, now));
  }
  const result = finishSession(session, 0).result;
  assert.equal(result.elapsedMs, 3000);
  assertFiniteNumbers(result);
});

test('zero-time completion is safe and never manufactures an infinite speed', () => {
  const session = commitInput(custom('a'), 'a', 1234);
  assert.equal(session.status, 'finished');
  assert.equal(session.result.elapsedMs, 0);
  assert.equal(session.result.wpm, 0);
  assert.equal(session.result.rawWpm, 0);
  assert.equal(session.result.accuracy, 100);
  assert.equal(session.result.consistency, null);
  assertFiniteNumbers(session.result);
});

test('consistency requires five complete one-second samples and includes idle seconds', () => {
  let steady = custom();
  for (let index = 0; index < 5; index += 1) steady = commitInput(steady, 'abcde'.slice(0, index + 1), index * 1000);
  assert.equal(getSessionMetrics(steady, 4999).consistency, null);
  steady = finishSession(steady, 5000);
  assert.equal(steady.result.consistency, 100);
  assert.equal(steady.result.timeline.length, 5);
  assert.ok(steady.result.timeline.every(point => point.rawWpm === 12 && point.wpm === 12 && point.errors === 0));
  const uneven = finishSession(commitInput(custom(), 'abcde', 0), 5000);
  assert.equal(uneven.result.consistency, 0);
  assert.deepEqual(Array.from(uneven.result.timeline, point => point.rawWpm), [60, 0, 0, 0, 0]);
});

test('timeline and consistency memory stay bounded even after a long inactive session', () => {
  let session = commitInput(custom(), 'a', 0);
  session = tickSession(session, 100000000);
  const metrics = getSessionMetrics(session);
  assert.equal(metrics.timeline.length, typingLimits.timelineSeconds);
  assert.equal(metrics.consistency, 0);
  assert.equal(metrics.timeline.at(-1).second, 100000);
  assertFiniteNumbers(metrics);
});

test('canonical final results are deeply frozen and immune to all later events', () => {
  let session = commitInput(custom('abc'), 'a', 0);
  session = commitInput(session, 'abc', 1000);
  const result = session.result;
  assert.ok(Object.isFrozen(session));
  assert.ok(Object.isFrozen(result));
  assert.ok(Object.isFrozen(result.characters));
  assert.ok(Object.isFrozen(result.timeline));
  assert.ok(Object.isFrozen(result.timeline[0]));
  assert.ok(Object.isFrozen(result.invalidReasons));
  assert.equal(getSessionMetrics(session, 99999), result);
  assert.equal(commitInput(session, '', 99999, 'paste'), session);
  assert.equal(tickSession(session, 99999), session);
  assert.equal(finishSession(session, 99999), session);
  assert.equal(abortSession(session, 99999), session);
  assert.equal(invalidateSession(session, 'interrupted'), session);
  assert.equal(session.result, result);
});

test('abort is distinct from completion and restart owns an entirely fresh state', () => {
  let session = createSession({ mode: 'words', wordCount: 10 }, 4);
  session = commitInput(session, 'wrong', 1000, 'paste');
  session = abortSession(session, 3000);
  assert.equal(session.status, 'aborted');
  assert.equal(session.result, null);
  assert.equal(session.elapsedMs, 2000);
  assert.equal(commitInput(session, 'more', 4000), session);
  const fresh = restartSession(session);
  assert.equal(fresh.status, 'ready');
  assert.equal(fresh.variant, 5);
  assert.notEqual(fresh.prompt, session.prompt);
  assert.equal(fresh.text, '');
  assert.equal(fresh.startedAtMs, null);
  assert.equal(fresh.elapsedMs, 0);
  assert.equal(fresh.insertionAttempts, 0);
  assert.equal(fresh.result, null);
  assert.deepEqual(Array.from(fresh.samples), []);
  assert.deepEqual(Array.from(fresh.invalidReasons), []);
  assert.equal(restartSession(fresh, true).prompt, fresh.prompt);
  assert.equal(restartSession(createSession({}, Number.MAX_SAFE_INTEGER)).variant, 0);
  assert.equal(abortSession(custom(), 1000).status, 'aborted');
});

test('master difficulty fails immediately on a wrong insertion after accounting for its attempts', () => {
  let session = custom('cat dog', { difficulty: 'master', stopOnError: 'letter' });
  session = commitInput(session, 'ca', 0);
  session = commitInput(session, 'cax', 1000);
  assert.equal(session.result.reason, 'failed');
  assert.equal(session.text, 'cax');
  assert.equal(session.result.insertionAttempts, 3);
  assert.equal(session.result.correctInsertionAttempts, 2);
  assert.equal(session.result.characters.incorrect, 1);
});

test('expert difficulty permits an active mistake and fails only when that incorrect word is committed', () => {
  let session = custom('cat dog', { difficulty: 'expert' });
  session = commitInput(session, 'cax', 0);
  assert.equal(session.status, 'running');
  session = commitInput(session, 'cax ', 1000);
  assert.equal(session.result.reason, 'failed');
  let lastWord = commitInput(custom('cat', { difficulty: 'expert' }), 'ca', 0);
  lastWord = commitInput(lastWord, 'cax', 1000);
  assert.equal(lastWord.result.reason, 'failed');
  const punctuation = commitInput(custom('cat. dog', { difficulty: 'expert' }), 'cat ', 0);
  assert.equal(punctuation.result.reason, 'failed');
});

test('letter stop rejects incorrect committed edits but records attempts and permits free backspace', () => {
  let session = custom('cat dog', { stopOnError: 'letter' });
  session = commitInput(session, 'ca', 0);
  session = commitInput(session, 'cax', 1000);
  assert.equal(session.text, 'ca');
  assert.equal(session.insertionAttempts, 3);
  assert.equal(session.correctInsertionAttempts, 2);
  session = commitInput(session, 'c', 2000);
  assert.equal(session.text, 'c');
  assert.equal(session.insertionAttempts, 3);
  session = commitInput(session, 'cat ', 3000);
  assert.equal(session.text, 'cat ');
  assert.equal(session.insertionAttempts, 6);
  assert.equal(session.correctInsertionAttempts, 5);
  const batch = commitInput(custom('cat', { stopOnError: 'letter' }), 'caX', 0);
  assert.equal(batch.status, 'running');
  assert.equal(batch.text, '');
  assert.equal(batch.insertionAttempts, 3);
});

test('word stop keeps an incorrect word editable while rejecting its advancing separator', () => {
  let session = custom('cat dog', { stopOnError: 'word' });
  session = commitInput(session, 'cax', 0);
  session = commitInput(session, 'cax ', 1000);
  assert.equal(session.status, 'running');
  assert.equal(session.text, 'cax');
  assert.equal(session.insertionAttempts, 4);
  session = commitInput(session, 'ca', 2000);
  session = commitInput(session, 'cat ', 3000);
  assert.equal(session.text, 'cat ');
  assert.equal(session.insertionAttempts, 6);
  session = commitInput(session, 'cat dog', 4000);
  assert.equal(session.result.reason, 'completed');
  let finalWord = commitInput(custom('cat', { stopOnError: 'word' }), 'cax', 0);
  assert.equal(finalWord.status, 'running');
  assert.equal(finalWord.text, 'cax');
  finalWord = commitInput(finalWord, 'ca', 1000);
  finalWord = commitInput(finalWord, 'cat', 2000);
  assert.equal(finalWord.result.reason, 'completed');
});

test('deleting prior characters remains allowed with strict difficulty until a new error is committed', () => {
  let session = custom('abcdefg', { difficulty: 'master', stopOnError: 'letter' });
  session = commitInput(session, 'abcdef', 0);
  session = commitInput(session, 'adef', 1000);
  assert.equal(session.status, 'running');
  assert.equal(session.text, 'adef');
  assert.equal(session.insertionAttempts, 6);
  session = commitInput(session, 'abcdef', 2000);
  assert.equal(session.status, 'running');
  assert.equal(session.correctInsertionAttempts, 8);
});

test('grapheme fallback is explicitly invalidated rather than advertised as Hindi-equivalent scoring', () => {
  const fallback = loadEngine({ Segmenter: undefined });
  let session = fallback.createSession({ mode: 'custom', language: 'hindi', customText: 'कि' });
  assert.equal(fallback.supportsGraphemeSegmentation, false);
  session = fallback.commitInput(session, 'कि', 1000, 'composition');
  assert.equal(session.result.measuredValid, false);
  assert.deepEqual(Array.from(session.result.invalidReasons), ['segmentation-fallback']);
  assertFiniteNumbers(session.result);
});

test('Fluid word rules use separators as reversible boundaries and score later words independently', () => {
  const rules = { space: 'standard', correction: 'free' };
  const fixture = (overrides = {}) => engine.createChallengeSession({
    pack: 'en-Latn', kind: 'words', seed: 0, scoring: engine.metricsPolicy, competitive: false,
  }, 'way after keep page', { ...rules, ...overrides });
  const feed = (session, ...texts) => texts.reduce((state, text, i) => engine.commitInput(state, text, 100 + i), session);

  const cases = [
    { edits: ['way', 'way ', 'way', 'wa'], text: 'wa', correct: 2 },
    { edits: ['way aftr ', 'way aftr', 'way aft', 'way after '], text: 'way after ', correct: 10 },
    { edits: ['wayy ', 'wayy', 'way', 'way '], text: 'way ', correct: 4 },
    { edits: ['way aftr keep '], text: 'way aftr keep ', correct: 13, missed: 1 },
    { edits: ['wayafter keep'], text: 'wayafter keep', correct: 4 },
  ];
  for (const sample of cases) {
    const result = feed(fixture(), ...sample.edits);
    assert.equal(result.text, sample.text, sample.edits.join(' | '));
    const words = engine.sessionWords(result);
    assert.equal(words.correct, sample.correct, sample.text);
    if (sample.missed) assert.equal(words.missed, sample.missed);
  }
  const shortWord = engine.sessionWords(feed(fixture(), 'way aftr keep '));
  assert.deepEqual(shortWord.targetFeedback().slice(10, 14), ['k', 'e', 'e', 'p']);
  assert.equal(shortWord.caretAt(14).anchor, 15);
  assert.equal(engine.sessionWords(feed(fixture(), 'wayy')).extra, 1);
  assert.equal(feed(fixture(), ' ').text, '');
  assert.equal(feed(fixture(), 'way ', 'way  ').text, 'way ');
  assert.equal(feed(fixture({ space: 'strict' }), ' ', ' way ', ' way  ').text, ' way  ');
  assert.equal(engine.sessionWords(feed(fixture({ space: 'strict' }), ' way  ')).extra, 2);
  assert.equal(feed(fixture(), 'way after keep pages').status, 'running');
  const done = feed(fixture(), 'way after keep pages ');
  assert.equal(done.status, 'finished');
  assert.equal(done.result.policy, engine.wordMetricsPolicy);
  assert.equal(done.result.characters.extra, 1);

  assert.equal(feed(fixture({ correction: 'current-word' }), 'way aftr ', 'way aftr').text, 'way aftr ');
  assert.equal(feed(fixture({ correction: 'previous-errors' }), 'way aftr ', 'way aftr', 'way aft').text, 'way aft');
  assert.equal(feed(fixture({ correction: 'previous-errors' }), 'way ', 'way').text, 'way ');
  assert.equal(feed(fixture({ correction: 'none' }), 'way', 'wa').text, 'way');

  const stopFixture = policy => engine.createChallengeSession({
    pack: 'en-Latn', kind: 'words', seed: 0, scoring: engine.metricsPolicy, competitive: false, stopOnError: policy,
  }, 'way after keep page', rules);
  assert.equal(feed(stopFixture('word'), 'way aftr', 'way aftr ').text, 'way aftr');
  assert.equal(feed(engine.createSession({ mode: 'words', stopOnError: 'letter' }, 0, rules), 'tx').text, '');
});

test('Fluid keeps Unicode word identity and exact whitespace separate', () => {
  const rules = { space: 'standard', correction: 'free' };
  for (const [pack, first, next] of [
    ['hi-Deva', 'किताब', 'दिन'], ['ml-Mlym', 'മല', 'പുസ്തകം'], ['kn-Knda', 'ಕಲಿಕೆ', 'ಮನೆ'],
    ['bn-Beng', 'বাংলা', 'বই'], ['ur-Arab', 'کتاب', 'روشنی'],
  ]) {
    const before = segmentText(first).slice(0, -1).join('');
    const ref = first + ' ' + next + ' ' + first;
    const start = engine.createChallengeSession({
      pack, kind: 'words', seed: 1, scoring: engine.metricsPolicy, competitive: false,
    }, ref, rules);
    const typed = engine.commitInput(start, before + ' ' + next, 10);
    const alignment = engine.sessionWords(typed);
    assert.deepEqual(alignment.targetFeedback().slice(segmentText(first).length + 1), Array.from(segmentText(next)));
    const nextWordDeleted = engine.commitInput(typed, before + ' ', 11);
    assert.equal(engine.commitInput(nextWordDeleted, before, 12).text, before);
  }
  const passage = '  key\tvalue\nnext\tline  ';
  const exact = engine.createSession({ mode: 'custom', customText: passage }, 0, rules);
  assert.equal(exact.prompt, passage);
  assert.equal(engine.restartSession(exact, true).prompt, passage);
  const spaces = passage.replaceAll('\t', ' ');
  assert.equal(spaces, '  key value\nnext line  ');
  const wrong = engine.commitInput(exact, spaces, 20);
  assert.equal(wrong.result, null);
  assert.equal(engine.commitInput(wrong, passage, 22).result.policy, engine.metricsPolicy);
  const timed = engine.createSession({ mode: 'time', durationSeconds: 1 }, 0, rules);
  const running = engine.commitInput(timed, 'the ', 100);
  const started = engine.reduceInputEvent(running, engine.createInputAdapterState(), { type: 'composition-start' });
  const finished = engine.reduceInputEvent(started.session, started.adapter, { type: 'composition-end', text: 'the w', nowMs: 1101 });
  assert.equal(finished.session.result.reason, 'deadline');
  assert.equal(finished.session.text, 'the ');
  assert.equal(engine.commitInput(finished.session, 'the', 1102).text, 'the ');
});
