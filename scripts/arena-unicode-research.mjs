import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { segmentText, supportsGraphemeSegmentation } from '../app/play/typing-engine.ts';

// Each fixture declares the intended boundaries independently of the runtime.
const fixtures = [
  ['Latin canonical equivalence', 'cafe\u0301', ['c', 'a', 'f', 'é']],
  ['Devanagari conjunct', 'क्षि', ['क्षि']],
  ['Bangla conjunct', 'ক্ষি', ['ক্ষি']],
  ['Gujarati vowel mark', 'કી', ['કી']],
  ['Gurmukhi vowel mark', 'ਕੀ', ['ਕੀ']],
  ['Odia vowel mark', 'କି', ['କି']],
  ['Tamil vowel mark', 'தா', ['தா']],
  ['Telugu vowel mark', 'కి', ['కి']],
  ['Kannada vowel mark', 'ಗೆ', ['ಗೆ']],
  ['Malayalam vowel mark', 'കി', ['കി']],
  ['Arabic combining mark', 'نَ', ['نَ']],
  ['Kana canonical equivalence', 'か\u3099', ['が']],
  ['Thai combining mark', 'ก้', ['ก้']],
  ['Emoji ZWJ', '👩‍💻', ['👩‍💻']],
  ['Mixed script and space', 'A कि نَ', ['A', ' ', 'कि', ' ', 'نَ']],
];

assert(supportsGraphemeSegmentation, 'Arena requires Intl.Segmenter for these fixtures.');
for (const [label, text, expected] of fixtures) {
  assert.deepEqual(segmentText(text), expected, label);
}

const passage = Array.from({ length: 200 }, (_, index) => fixtures[index % fixtures.length][1]).join(' ');
const candidate = passage.slice(0, 140) + ' ';
for (let index = 0; index < 150; index++) segmentText(candidate);
const samples = Array.from({ length: 1_000 }, (_, index) => {
  const text = candidate + fixtures[index % fixtures.length][1];
  const started = performance.now();
  segmentText(text);
  return performance.now() - started;
}).sort((a, b) => a - b);
const p95 = samples[Math.ceil(samples.length * 0.95) - 1];
console.log(JSON.stringify({
  fixturesPassed: fixtures.length,
  unicode: process.versions.unicode,
  icu: process.versions.icu,
  samples: samples.length,
  utf16UnitsMin: candidate.length + Math.min(...fixtures.map(([,text]) => text.length)),
  utf16UnitsMax: candidate.length + Math.max(...fixtures.map(([,text]) => text.length)),
  componentP95Ms: Number(p95.toFixed(4)),
}, null, 2));
