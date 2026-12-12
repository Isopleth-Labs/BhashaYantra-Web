import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarizeTimeline, compareFinalWords, summarizeFinalPatterns } from '../app/play/arena-result-data.ts';

test('a grouped timeline weights rates by duration and retains errors', () => {
  const buckets = summarizeTimeline([
    { second: 118, wpm: 36, rawWpm: 48, errors: 1 },
    { second: 118.5, wpm: 12, rawWpm: 36, errors: 1 },
  ], 1);
  assert.deepEqual(buckets, [{ start: 117, end: 118.5, wpm: 28, rawWpm: 44, errors: 2 }]);
});

test('free typing has raw pace only', () => {
  assert.deepEqual(summarizeTimeline([{ second: 0.5, wpm: null, rawWpm: 24, errors: 0 }]),
    [{ start: 0, end: 0.5, wpm: null, rawWpm: 24, errors: 0 }]);
});

test('word review normalizes each script and keeps timed suffix words outside the result', () => {
  const partial = compareFinalWords('é शब्द لفظ', 'e\u0301 गलती', true);
  assert.deepEqual(partial, { matching: 1, mismatching: 1, extra: 0, unentered: null, practice: ['शब्द'] });
  assert.equal(compareFinalWords('é शब्द لفظ', 'e\u0301 शब्द', false).unentered, 1);
  assert.equal(compareFinalWords('لفظ', 'لفظ مزید', false).extra, 1);
});

test('untimed review includes omitted words and caps the practice set', () => {
  assert.deepEqual(compareFinalWords('one two तीन لفظ', 'one too', false).practice, ['two', 'तीन', 'لفظ']);
  const words = Array.from({ length: 20 }, (_, index) => 'word' + index).join(' ');
  assert.equal(compareFinalWords(words, '', false).practice.length, 12);
  assert.equal(compareFinalWords(words, '', true).practice.length, 0);
});

test('grapheme patterns count repeated positional errors without crossing whitespace', () => {
  assert.deepEqual(summarizeFinalPatterns(['क्‍ष', 'ि', ' ', 'क्‍ष', 'ि', 'क'], ['त', 'ि', ' ', 'त', 'ि']), {
    singles: [['क्‍ष', 2]],
    pairs: [['क्‍षि', 2]],
  });
  assert.deepEqual(summarizeFinalPatterns(['ش', 'ب'], ['ش', 'پ']), { singles: [['ب', 1]], pairs: [] });
});
