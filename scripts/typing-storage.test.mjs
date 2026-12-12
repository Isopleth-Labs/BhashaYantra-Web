import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
import * as wordEditing from '../app/play/word-editing.ts';

const engineSource = await readFile(new URL('../app/play/typing-engine.ts', import.meta.url), 'utf8');
const storageSource = await readFile(new URL('../app/play/typing-storage.ts', import.meta.url), 'utf8');

// Execute in this realm so these tests exercise the actual engine and ordinary
// JavaScript object identity rather than cross-context prototype workarounds.
function loadModule(source, filename, dependencies = {}) {
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  const execute = vm.runInThisContext(`(function(exports, require) {\n${compiled}\n})`, { filename });
  execute(exports, specifier => {
    assert.ok(Object.hasOwn(dependencies, specifier), `Unexpected module dependency: ${specifier}`);
    return dependencies[specifier];
  });
  return exports;
}

const engine = loadModule(engineSource, 'typing-engine.ts', { './word-editing.ts': wordEditing });
const storage = loadModule(storageSource, 'typing-storage.ts', { './typing-engine': engine, './word-editing.ts': wordEditing });
const {
  DEFAULT_PREFERENCES, DEFAULT_UI_CONFIG, PREFERENCES_STORAGE_KEY, HISTORY_STORAGE_KEY,
  MAX_HISTORY_ENTRIES, STORAGE_SCHEMA_VERSION, storageLimits,
  loadPreferences, savePreferences, loadHistory, appendHistory, clearHistory, exportHistory, parseHistoryImport,
} = storage;
const wallNowMs = Date.UTC(2026, 9, 9, 10, 20, 30, 456);

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  const calls = [];
  return {
    values, calls,
    getItem(key) { calls.push(['get', key]); return values.get(key) ?? null; },
    setItem(key, value) { calls.push(['set', key]); values.set(key, value); },
    removeItem(key) { calls.push(['remove', key]); values.delete(key); },
  };
}

function result(overrides = {}) {
  return {
    policy: engine.metricsPolicy, mode: 'words', language: 'english', reason: 'completed',
    measuredValid: true, invalidReasons: [], elapsedMs: 60_000,
    wpm: 42, rawWpm: 44, accuracy: 95, consistency: 82,
    insertionAttempts: 220, correctInsertionAttempts: 209,
    characters: { correct: 210, incorrect: 1, extra: 2, missed: 3 },
    typedGraphemes: 213, remainingSeconds: null,
    timeline: [{ second: 1, wpm: 42, rawWpm: 44, errors: 1 }], finishedAtMs: 61_500,
    ...overrides,
  };
}

function savedRecord(overrides = {}) {
  return { ...appendHistory(memoryStorage(), result(), wallNowMs).value[0], ...overrides };
}

function historyJSON(records, version = STORAGE_SCHEMA_VERSION) {
  return JSON.stringify({ version, records });
}

function preferenceJSON(config = DEFAULT_PREFERENCES.config, ui = DEFAULT_UI_CONFIG, version = STORAGE_SCHEMA_VERSION) {
  return JSON.stringify({ version, config, ui });
}

test('module import uses only the pure engine and injected storage access', () => {
  assert.doesNotThrow(() => loadModule(storageSource, 'typing-storage.ts', { './typing-engine': engine, './word-editing.ts': wordEditing }));
  assert.doesNotMatch(storageSource, /\b(?:window|document|localStorage|sessionStorage|fetch)\b/);
});

test('empty storage returns immutable warm-dark defaults and performs no writes', () => {
  const port = memoryStorage();
  assert.deepEqual(loadPreferences(port), { value: DEFAULT_PREFERENCES, warning: null });
  assert.deepEqual(loadHistory(port), { value: [], warning: null });
  assert.deepEqual(DEFAULT_UI_CONFIG, {
    theme: 'dark', fontSize: 28, caretStyle: 'line', smoothCaret: true,
    liveStats: true, sound: false, soundVolume: 0.25, blind: false, showInput: false,
  });
  assert.ok(Object.isFrozen(DEFAULT_PREFERENCES));
  assert.ok(Object.isFrozen(DEFAULT_PREFERENCES.config));
  assert.ok(Object.isFrozen(DEFAULT_UI_CONFIG));
  assert.ok(!Object.hasOwn(DEFAULT_PREFERENCES.config, 'customText'));
  assert.ok(port.calls.every(([action]) => action === 'get'));
});

test('caret movement choices persist and older or invalid settings use the instant default', () => {
  for (const caretMotion of ['instant', 'short-8', 'short-16', 'adaptive', 'invalid', undefined]) {
    const port = memoryStorage();
    savePreferences(port, DEFAULT_PREFERENCES.config, { ...DEFAULT_UI_CONFIG, caretMotion });
    assert.equal(loadPreferences(port).value.ui.caretMotion, caretMotion === 'invalid' ? undefined : caretMotion);
  }
});

test('Latin web font and existing typography choices round-trip independently', () => {
  const port = memoryStorage();
  for (const fontFamily of ['interface', 'mono', 'roboto-mono', 'serif']) {
    const saved = savePreferences(port, DEFAULT_PREFERENCES.config, { ...DEFAULT_UI_CONFIG, fontFamily });
    assert.equal(saved.warning, null);
    assert.equal(loadPreferences(port).value.ui.fontFamily, fontFamily);
  }
});

test('all supported modes/languages and working UI preferences round-trip with strict public settings', () => {
  for (const mode of engine.typingModes) {
    for (const language of engine.typingLanguages) {
      const port = memoryStorage();
      const config = engine.normalizeConfig({
        mode, language, durationSeconds: 120, wordCount: 100, quoteIndex: 2,
        punctuation: true, numbers: true, difficulty: 'expert', stopOnError: 'word', quickEnd: false,
      });
      const ui = {
        theme: 'system', fontSize: 34, caretStyle: 'underline', smoothCaret: false,
        liveStats: false, sound: true, soundVolume: 0, blind: true, showInput: true,
      };
      const saved = savePreferences(port, config, ui);
      assert.equal(saved.warning, null);
      assert.deepEqual(loadPreferences(port), saved);
      assert.deepEqual(saved.value.ui, ui);
      assert.equal(saved.value.config.quickEnd, false);
      assert.equal(JSON.parse(port.values.get(PREFERENCES_STORAGE_KEY)).version, STORAGE_SCHEMA_VERSION);
    }
  }
});

test('every font/caret/theme/volume option preserves its exact value', () => {
  const port = memoryStorage();
  for (const theme of ['dark', 'light', 'system']) {
    for (const fontSize of [22, 28, 34]) {
      for (const caretStyle of ['line', 'block', 'underline']) {
        for (const soundVolume of [0, 0.25, 0.5, 1]) {
          const ui = { ...DEFAULT_UI_CONFIG, theme, fontSize, caretStyle, soundVolume };
          savePreferences(port, DEFAULT_PREFERENCES.config, ui);
          assert.deepEqual(loadPreferences(port).value.ui, ui);
        }
      }
    }
  }
});

test('preferences never persist custom text, input, prompts, URLs or extra fields', () => {
  const port = memoryStorage();
  const sentinel = 'synthetic private passage for privacy testing';
  const saved = savePreferences(port, {
    ...DEFAULT_PREFERENCES.config, mode: 'custom', customText: sentinel,
    rawInput: sentinel, prompt: sentinel, endpoint: 'https://example.test/private-passage',
  }, { ...DEFAULT_UI_CONFIG, customText: sentinel, text: sentinel });
  const encoded = port.values.get(PREFERENCES_STORAGE_KEY);
  assert.doesNotMatch(encoded, /synthetic private|customText|rawInput|prompt|endpoint|example\.test/);
  assert.equal(saved.value.config.mode, 'custom');
  assert.ok(!Object.hasOwn(saved.value.config, 'customText'));
  assert.equal(engine.normalizeConfig(loadPreferences(port).value.config).customText, '');
});

test('save sanitizes malformed public settings using engine normalization and UI defaults', () => {
  const port = memoryStorage();
  const saved = savePreferences(port, {
    mode: 'unsupported', language: 'unsupported', durationSeconds: -100, wordCount: Infinity,
    quoteIndex: 999, punctuation: 'true', numbers: 1, difficulty: 'impossible', stopOnError: {}, quickEnd: 'false',
  }, { theme: 'neon', fontSize: '28', caretStyle: 'beam', smoothCaret: 0, liveStats: null,
    sound: 'true', soundVolume: 2, blind: 1, showInput: 'false' });
  assert.equal(saved.warning, null);
  assert.equal(saved.value.config.durationSeconds, engine.typingLimits.minDurationSeconds);
  assert.equal(saved.value.config.wordCount, DEFAULT_PREFERENCES.config.wordCount);
  assert.equal(saved.value.config.quoteIndex, engine.getQuoteOptions('english').length - 1);
  assert.deepEqual(saved.value.ui, DEFAULT_UI_CONFIG);
  assert.deepEqual(loadPreferences(port), saved);
});

test('save ignores inherited settings and accessors without invoking untrusted getters', () => {
  let reads = 0;
  const config = Object.create({ mode: 'zen', punctuation: true });
  Object.defineProperty(config, 'language', { get() { reads += 1; throw new Error('must not be read'); } });
  config.wordCount = 50;
  const ui = Object.create({ theme: 'light', sound: true });
  Object.defineProperty(ui, 'showInput', { get() { reads += 1; return true; } });
  const saved = savePreferences(memoryStorage(), config, ui);
  assert.equal(reads, 0);
  assert.equal(saved.value.config.mode, DEFAULT_PREFERENCES.config.mode);
  assert.equal(saved.value.config.wordCount, 50);
  assert.deepEqual(saved.value.ui, DEFAULT_UI_CONFIG);
});

test('unknown preference fields and prototype-like JSON keys are dropped on load', () => {
  const parsed = JSON.parse(preferenceJSON());
  parsed.config.customText = 'discard this synthetic passage';
  parsed.config.__proto__ = { mode: 'zen' };
  parsed.ui.prompt = 'discard this synthetic passage';
  const port = memoryStorage({ [PREFERENCES_STORAGE_KEY]: JSON.stringify(parsed) });
  const loaded = loadPreferences(port);
  assert.equal(loaded.warning, null);
  assert.deepEqual(loaded.value, DEFAULT_PREFERENCES);
  assert.equal({}.mode, undefined);
});

test('malformed/outdated/oversized preferences recover without changing stored bytes', () => {
  for (const text of [
    '{', 'null', '[]', '{}', preferenceJSON(undefined, undefined, 2),
    JSON.stringify({ version: '1', config: DEFAULT_PREFERENCES.config, ui: DEFAULT_UI_CONFIG }),
    ' '.repeat(storageLimits.preferencesCharacters + 1),
  ]) {
    const port = memoryStorage({ [PREFERENCES_STORAGE_KEY]: text });
    const loaded = loadPreferences(port);
    assert.deepEqual(loaded.value, DEFAULT_PREFERENCES);
    assert.equal(typeof loaded.warning, 'string');
    assert.equal(port.values.get(PREFERENCES_STORAGE_KEY), text);
    assert.equal(port.calls.filter(([action]) => action !== 'get').length, 0);
  }
});

test('saved public config is strict about required fields, types and finite integer bounds', () => {
  const invalid = {
    mode: ['other', null, 1], language: ['other', null], durationSeconds: [0, 601, 1.5, '30', null],
    wordCount: [0, 1001, 3.5, '25', null], quoteIndex: [-1, 999, 0.5, '0', null],
    punctuation: [0, 'false', null], numbers: [1, 'true', null], difficulty: ['other', null],
    stopOnError: ['other', null], quickEnd: [1, 'false', null],
  };
  for (const [key, values] of Object.entries(invalid)) {
    for (const value of [...values, undefined]) {
      const config = { ...DEFAULT_PREFERENCES.config, [key]: value };
      const loaded = loadPreferences(memoryStorage({ [PREFERENCES_STORAGE_KEY]: preferenceJSON(config) }));
      assert.ok(loaded.warning, `${key}: ${String(value)}`);
      assert.deepEqual(loaded.value, DEFAULT_PREFERENCES);
    }
  }
});

test('saved UI fields reject wrong types and values rather than truthy coercion', () => {
  for (const [key, value] of [
    ['theme', 'sepia'], ['fontSize', 27], ['caretStyle', 'beam'], ['soundVolume', -0.1],
    ['soundVolume', 1.1], ['soundVolume', '0.25'],
    ...['smoothCaret', 'liveStats', 'sound', 'blind', 'showInput'].map(key => [key, 'false']),
  ]) {
    const loaded = loadPreferences(memoryStorage({
      [PREFERENCES_STORAGE_KEY]: preferenceJSON(DEFAULT_PREFERENCES.config, { ...DEFAULT_UI_CONFIG, [key]: value }),
    }));
    assert.ok(loaded.warning, key);
    assert.deepEqual(loaded.value, DEFAULT_PREFERENCES);
  }
  const ui = { ...DEFAULT_UI_CONFIG };
  delete ui.sound;
  assert.ok(loadPreferences(memoryStorage({ [PREFERENCES_STORAGE_KEY]: preferenceJSON(DEFAULT_PREFERENCES.config, ui) })).warning);
});

test('disabled, inaccessible and non-string storage return defaults with non-sensitive warnings', () => {
  const blocked = { getItem() { throw new Error('synthetic private failure details'); } };
  const wrongType = { getItem() { return { data: 'synthetic private failure details' }; } };
  for (const port of [null, undefined, blocked, wrongType]) {
    const preferences = loadPreferences(port);
    const history = loadHistory(port);
    assert.deepEqual(preferences.value, DEFAULT_PREFERENCES);
    assert.deepEqual(history.value, []);
    assert.ok(preferences.warning);
    assert.ok(history.warning);
    assert.doesNotMatch(preferences.warning + history.warning, /synthetic private/);
  }
});

test('quota and blocked preference writes preserve usable tab state and existing saved bytes', () => {
  const port = memoryStorage({ [PREFERENCES_STORAGE_KEY]: preferenceJSON() });
  port.setItem = () => { throw new Error('synthetic private quota details'); };
  const saved = savePreferences(port, { ...DEFAULT_PREFERENCES.config, mode: 'zen' }, { ...DEFAULT_UI_CONFIG, theme: 'light' });
  assert.equal(saved.value.config.mode, 'zen');
  assert.equal(saved.value.ui.theme, 'light');
  assert.ok(saved.warning);
  assert.doesNotMatch(saved.warning, /synthetic private/);
  assert.deepEqual(loadPreferences(port).value, DEFAULT_PREFERENCES);
  assert.ok(savePreferences(null, {}, {}).warning);
});

test('history uses wall-clock dates and compact immutable public summaries', () => {
  const port = memoryStorage();
  const appended = appendHistory(port, result(), wallNowMs, engine.normalizeConfig({ mode: 'words', wordCount: 50 }));
  assert.equal(appended.warning, null);
  assert.equal(appended.value[0].dateISO, new Date(wallNowMs).toISOString());
  assert.equal(appended.value[0].id, `typing-${wallNowMs}-0`);
  assert.equal(appended.value[0].config.wordCount, 50);
  assert.deepEqual(loadHistory(port), appended);
  assert.ok(Object.isFrozen(appended.value));
  assert.ok(Object.isFrozen(appended.value[0]));
  assert.ok(Object.isFrozen(appended.value[0].characters));
  assert.ok(Object.isFrozen(appended.value[0].invalidReasons));
  assert.ok(Object.isFrozen(appended.value[0].config));
  for (const key of ['finishedAtMs', 'timeline', 'remainingSeconds', 'typedGraphemes', 'text', 'prompt', 'customText']) {
    assert.ok(!Object.hasOwn(appended.value[0], key));
  }
});

test('history and exports never contain supplied input/prompt/custom text or replay content', () => {
  const port = memoryStorage();
  const sentinel = 'synthetic raw typing passage';
  const appended = appendHistory(port, result({
    mode: 'custom', text: sentinel, prompt: sentinel, customText: sentinel, rawInput: sentinel,
    timeline: [{ second: 1, wpm: 3, rawWpm: 4, errors: 1, text: sentinel }],
    characters: { correct: 210, incorrect: 1, extra: 2, missed: 3, text: sentinel },
  }), wallNowMs, { ...DEFAULT_PREFERENCES.config, mode: 'custom', customText: sentinel, prompt: sentinel });
  assert.equal(appended.warning, null);
  for (const encoded of [port.values.get(HISTORY_STORAGE_KEY), exportHistory(appended.value)]) {
    assert.doesNotMatch(encoded, /synthetic raw|customText|rawInput|prompt|timeline|finishedAtMs/);
    assert.equal(JSON.parse(encoded).records[0].mode, 'custom');
  }
});

test('history supports all modes, failed/invalid runs and honest nullable zen metrics', () => {
  for (const mode of engine.typingModes) {
    for (const language of engine.typingLanguages) {
      const port = memoryStorage();
      const appended = appendHistory(port, result({
        mode, language, reason: 'failed', measuredValid: false, invalidReasons: ['paste'],
        ...(mode === 'zen' ? { wpm: null, accuracy: null } : {}),
      }), wallNowMs);
      assert.equal(appended.warning, null);
      assert.equal(appended.value[0].mode, mode);
      assert.equal(appended.value[0].language, language);
      assert.equal(appended.value[0].measuredValid, false);
      assert.deepEqual(loadHistory(port), appended);
    }
  }
  assert.equal(appendHistory(memoryStorage(), result({ insertionAttempts: 0, correctInsertionAttempts: 0, accuracy: null }), wallNowMs).warning, null);
});

test('history is newest-first, capped at 100 and collision-free at identical wall timestamps', () => {
  const port = memoryStorage();
  let appended;
  for (let index = 0; index < MAX_HISTORY_ENTRIES + 5; index += 1) {
    appended = appendHistory(port, result({ rawWpm: index }), wallNowMs);
    assert.equal(appended.warning, null);
    assert.equal(new Set(appended.value.map(record => record.id)).size, appended.value.length);
  }
  assert.equal(appended.value.length, MAX_HISTORY_ENTRIES);
  assert.equal(appended.value[0].rawWpm, MAX_HISTORY_ENTRIES + 4);
  assert.equal(appended.value.at(-1).rawWpm, 5);
  assert.deepEqual(loadHistory(port), appended);
});

test('exports/imports round-trip versioned summaries including optional configuration', () => {
  const port = memoryStorage();
  appendHistory(port, result(), wallNowMs, DEFAULT_PREFERENCES.config);
  const second = appendHistory(port, result({ language: 'hindi', reason: 'manual' }), wallNowMs + 1);
  const text = exportHistory(second.value);
  const imported = parseHistoryImport(text);
  assert.equal(imported.warning, null);
  assert.deepEqual(imported.value, second.value);
  assert.deepEqual(parseHistoryImport(exportHistory([])), { value: [], warning: null });
  assert.equal(second.value[1].config.durationSeconds, DEFAULT_PREFERENCES.config.durationSeconds);
  assert.ok(!Object.hasOwn(second.value[0], 'config'));
});

test('import/export whitelist nested and top-level fields instead of retaining unknown data', () => {
  const record = savedRecord({
    config: { ...DEFAULT_PREFERENCES.config, customText: 'synthetic discarded passage' },
    prompt: 'synthetic discarded passage', input: 'synthetic discarded passage', timeline: [1, 2, 3],
    characters: { correct: 210, incorrect: 1, extra: 2, missed: 3, input: 'synthetic discarded passage' },
  });
  const encoded = JSON.stringify({ version: 1, records: [record], customText: 'synthetic discarded passage', __proto__: { polluted: true } });
  const parsed = parseHistoryImport(encoded);
  assert.equal(parsed.warning, null);
  assert.doesNotMatch(exportHistory(parsed.value), /synthetic discarded|customText|prompt|input|timeline|polluted/);
  assert.equal({}.polluted, undefined);
  assert.doesNotMatch(exportHistory([record]), /synthetic discarded|customText|prompt|input|timeline/);
});

test('malformed/unsupported/oversized history is rejected without partial import', () => {
  for (const text of [
    '{', 'null', '[]', '{}', historyJSON([], 2), historyJSON([], '1'),
    JSON.stringify({ version: 1, records: {} }), historyJSON([savedRecord(), {}]),
    ' '.repeat(storageLimits.historyCharacters + 1),
  ]) {
    const parsed = parseHistoryImport(text);
    assert.deepEqual(parsed.value, []);
    assert.ok(parsed.warning);
  }
  for (const text of [null, undefined, {}, 1]) assert.ok(parseHistoryImport(text).warning);
  const records = Array.from({ length: MAX_HISTORY_ENTRIES + 1 }, (_, index) => savedRecord({ id: `typing-${wallNowMs}-${index}` }));
  assert.ok(parseHistoryImport(historyJSON(records)).warning);
  assert.throws(() => exportHistory(records), /invalid typing history/);
});

test('history rejects malformed identifiers, duplicate IDs and invalid/noncanonical dates', () => {
  for (const id of ['', 'elsewhere', 'typing-1-x', 'typing--1-0', 'typing-1234567890123456-0', '<script>']) {
    assert.ok(parseHistoryImport(historyJSON([savedRecord({ id })])).warning, id);
  }
  for (const dateISO of [
    '', 'not a date', '2026-10-09', '2026-10-09T10:20:30Z', '2026-02-30T10:20:30.456Z',
    '2026-10-09T10:20:30.456+00:00', '1969-12-31T23:59:59.999Z', 1, null,
  ]) assert.ok(parseHistoryImport(historyJSON([savedRecord({ dateISO })])).warning, String(dateISO));
  const record = savedRecord();
  assert.ok(parseHistoryImport(historyJSON([record, record])).warning);
});

test('history rejects unknown metadata and inconsistent validity labels', () => {
  const invalid = [
    { policy: 'other-policy' }, { mode: 'other' }, { language: 'other' }, { reason: 'other' },
    { measuredValid: 'true' }, { measuredValid: false }, { invalidReasons: ['paste'] },
    { measuredValid: false, invalidReasons: ['unknown'] },
    { measuredValid: false, invalidReasons: ['paste', 'paste'] }, { invalidReasons: {} },
    { invalidReasons: null }, { mode: 'zen' }, { wpm: null }, { accuracy: null },
    { mode: 'zen', wpm: null, accuracy: 100 },
  ];
  for (const overrides of invalid) {
    assert.ok(parseHistoryImport(historyJSON([savedRecord(overrides)])).warning, JSON.stringify(overrides));
  }
});

test('history rejects nonfinite/negative/overlarge numeric values and invalid counts', () => {
  const fields = {
    elapsedMs: storageLimits.elapsedMs, wpm: storageLimits.speed, rawWpm: storageLimits.speed,
    accuracy: 100, consistency: 100, insertionAttempts: storageLimits.count, correctInsertionAttempts: storageLimits.count,
  };
  for (const [field, maximum] of Object.entries(fields)) {
    for (const value of [-1, maximum + 1, '1', undefined, {}, NaN, Infinity, -Infinity]) {
      const bad = result({ [field]: value });
      assert.ok(appendHistory(memoryStorage(), bad, wallNowMs).warning, `${field}: ${String(value)}`);
    }
  }
  for (const field of ['insertionAttempts', 'correctInsertionAttempts']) {
    assert.ok(appendHistory(memoryStorage(), result({ [field]: 0.5 }), wallNowMs).warning);
  }
  assert.ok(appendHistory(memoryStorage(), result({ correctInsertionAttempts: 221 }), wallNowMs).warning);
  for (const field of ['correct', 'incorrect', 'extra', 'missed']) {
    for (const value of [-1, 0.5, storageLimits.count + 1, '0', undefined, NaN, Infinity]) {
      assert.ok(appendHistory(memoryStorage(), result({
        characters: { ...result().characters, [field]: value },
      }), wallNowMs).warning, `${field}: ${String(value)}`);
    }
  }
});

test('history strictly validates optional public config and rejects inherited metrics', () => {
  const record = savedRecord({ config: { ...DEFAULT_PREFERENCES.config, durationSeconds: 0 } });
  assert.ok(parseHistoryImport(historyJSON([record])).warning);
  assert.throws(() => exportHistory([record]), /invalid typing history/);
  const inherited = Object.create(result());
  assert.ok(appendHistory(memoryStorage(), inherited, wallNowMs).warning);
  const sparseReasons = result({ measuredValid: false, invalidReasons: new Array(1) });
  assert.ok(appendHistory(memoryStorage(), sparseReasons, wallNowMs).warning);
});

test('invalid wall timestamps and invalid results do not overwrite existing history', () => {
  const port = memoryStorage();
  const previous = appendHistory(port, result(), wallNowMs).value;
  const previousJSON = port.values.get(HISTORY_STORAGE_KEY);
  for (const date of [-1, NaN, Infinity, 1.5, storageLimits.wallTimestampMs + 1, '1', null]) {
    const rejected = appendHistory(port, result(), date);
    assert.ok(rejected.warning, String(date));
    assert.deepEqual(rejected.value, previous);
    assert.equal(port.values.get(HISTORY_STORAGE_KEY), previousJSON);
  }
  const rejected = appendHistory(port, result({ policy: 'bad' }), wallNowMs);
  assert.ok(rejected.warning);
  assert.deepEqual(rejected.value, previous);
  assert.equal(port.values.get(HISTORY_STORAGE_KEY), previousJSON);
  assert.equal(appendHistory(memoryStorage(), result(), 0).value[0].dateISO, '1970-01-01T00:00:00.000Z');
  assert.equal(appendHistory(memoryStorage(), result(), storageLimits.wallTimestampMs).warning, null);
});

test('malformed previous history recovers on append and exposes the recovery warning', () => {
  const port = memoryStorage({ [HISTORY_STORAGE_KEY]: '{' });
  const appended = appendHistory(port, result(), wallNowMs);
  assert.equal(appended.value.length, 1);
  assert.ok(appended.warning);
  assert.equal(loadHistory(port).warning, null);
  assert.deepEqual(loadHistory(port).value, appended.value);
});

test('blocked/quota history writes keep a usable summary in tab state without leaking errors', () => {
  const port = memoryStorage();
  const previous = appendHistory(port, result(), wallNowMs).value;
  port.setItem = () => { throw new Error('synthetic private failure details'); };
  const appended = appendHistory(port, result({ rawWpm: 55 }), wallNowMs + 1);
  assert.ok(appended.warning);
  assert.equal(appended.value.length, 2);
  assert.equal(appended.value[0].rawWpm, 55);
  assert.deepEqual(loadHistory(port).value, previous);
  assert.doesNotMatch(appended.warning, /synthetic private/);
  const unavailable = appendHistory(null, result(), wallNowMs);
  assert.ok(unavailable.warning);
  assert.equal(unavailable.value.length, 1);
});

test('clearing history removes only the scoped history key and tolerates blocked removal', () => {
  const port = memoryStorage({ unrelated: 'keep', [PREFERENCES_STORAGE_KEY]: preferenceJSON() });
  appendHistory(port, result(), wallNowMs);
  assert.deepEqual(clearHistory(port), { value: [], warning: null });
  assert.equal(port.values.has(HISTORY_STORAGE_KEY), false);
  assert.equal(port.values.get('unrelated'), 'keep');
  assert.equal(port.values.get(PREFERENCES_STORAGE_KEY), preferenceJSON());
  appendHistory(port, result(), wallNowMs);
  port.removeItem = () => { throw new Error('synthetic private failure details'); };
  const cleared = clearHistory(port);
  assert.ok(cleared.warning);
  assert.doesNotMatch(cleared.warning, /synthetic private/);
  assert.equal(loadHistory(port).value.length, 1);
  assert.ok(clearHistory(null).warning);
});

test('actual finished engine results can be summarized without retaining prompt or committed input', () => {
  const port = memoryStorage();
  let session = engine.createSession({ mode: 'custom', customText: 'careful practice' });
  session = engine.commitInput(session, 'careful practice', 1000, 'keyboard');
  if (!session.result) session = engine.finishSession(session, 61_000);
  assert.ok(session.result);
  const appended = appendHistory(port, session.result, wallNowMs, session.config);
  assert.equal(appended.warning, null);
  assert.equal(appended.value[0].policy, engine.metricsPolicy);
  assert.doesNotMatch(port.values.get(HISTORY_STORAGE_KEY), /careful practice|customText|prompt|timeline/);
});

test('word settings and versioned results preserve historical positional results and ghost rules', () => {
  const port = memoryStorage();
  const ui = { ...DEFAULT_UI_CONFIG, correction: 'previous-errors', spaceHandling: 'strict', typoDisplay: 'both' };
  const config = engine.normalizeConfig({ mode: 'words', wordCount: 10 });
  savePreferences(port, config, ui);
  assert.deepEqual(loadPreferences(port).value.ui, ui);
  const legacy = appendHistory(port, result(), wallNowMs, config);
  assert.equal(legacy.value[0].policy, engine.metricsPolicy);
  const soloRules = { space: 'strict', correction: 'previous-errors' };
  let state = engine.createSession(config, 0, soloRules);
  state = engine.commitInput(state, state.prompt, 100);
  assert.equal(state.result.policy, engine.wordMetricsPolicy);
  const saved = appendHistory(port, state.result, wallNowMs + 1, config);
  assert.equal(saved.warning, null);
  assert.deepEqual(parseHistoryImport(exportHistory(saved.value)).value.map(item => [item.policy, item.soloRules]), [
    [engine.wordMetricsPolicy, soloRules], [engine.metricsPolicy, undefined],
  ]);
  const ghost = { config: saved.value[0].config, variant: 0, soloRules, points: [{ elapsedMs: 0, correct: 1 }, { elapsedMs: 50, correct: 2 }] };
  storage.saveGhost(port, ghost);
  assert.deepEqual(storage.loadGhost(port), ghost);
});
