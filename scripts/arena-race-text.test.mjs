import assert from 'node:assert/strict';
import test from 'node:test';
import { compileRaceText, correctRacePrefix, raceGraphemesAt } from '../app/play/race-text.ts';

const reference = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const units = text => Array.from(reference.segment(text), value => value.segment);

test('compiled race progress matches the common grapheme prefix in original passage scalar units', () => {
  const samples = ['A ready runner.', 'कृपया दृष्टि बढ़ाएँ।', 'त्वरित क्ष ज्ञ', 'e\u0301clair',
    'a\u0308b', 'نَص فارسی', '👨‍👩‍👧‍👦🇮🇳😀', 'காலை வணக்கம்', 'অ আ ক্‌ষ'];
  for (const prompt of samples) {
    const compiled = compileRaceText(prompt);
    const expected = units(prompt);
    const prefixes = Array.from({ length: prompt.length + 1 }, (_, length) => prompt.slice(0, length));
    for (const value of prefixes.flatMap(prefix => [prefix, prefix.normalize('NFD'), prefix + 'X', prefix + '\u0301'])) {
      const typed = units(value.normalize('NFC'));
      let index = 0;
      while (index < expected.length && expected[index].normalize('NFC') === typed[index]) index++;
      const scalars = Array.from(expected.slice(0, index).join('')).length;
      assert.equal(correctRacePrefix(compiled, value), scalars);
      assert.equal(raceGraphemesAt(compiled, scalars), index);
    }
  }
});

test('incomplete remote graphemes and invalid offsets cannot inflate displayed pace', () => {
  const spec = compileRaceText('a👩‍👧क्ष');
  assert.equal(raceGraphemesAt(spec, -1), 0);
  assert.equal(raceGraphemesAt(spec, 2), 1);
  assert.equal(raceGraphemesAt(spec, 999), 3);
});
