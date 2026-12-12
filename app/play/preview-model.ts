export type WordCount = 25 | 50 | 100;

export const wordCounts: readonly WordCount[] = Object.freeze([25, 50, 100]);

// Locally selected common English words; no reference-site corpus is imported.
const practiceWords = [
  'the', 'way', 'make', 'time', 'work', 'good', 'day', 'look',
  'home', 'take', 'come', 'give', 'find', 'think', 'know', 'new',
  'small', 'long', 'right', 'place', 'world', 'hand', 'read', 'write',
  'learn', 'help', 'move', 'keep', 'start', 'open', 'close', 'turn',
  'light', 'water', 'paper', 'word', 'line', 'book', 'page', 'story',
  'friend', 'family', 'people', 'city', 'road', 'house', 'room', 'door',
  'window', 'table', 'chair', 'school', 'garden', 'tree', 'green', 'blue',
  'warm', 'cold', 'clear', 'quiet', 'bright', 'early', 'late', 'today',
  'night', 'morning', 'sun', 'moon', 'rain', 'wind', 'sky', 'cloud',
  'walk', 'run', 'sit', 'stand', 'talk', 'listen', 'watch', 'feel',
  'bring', 'leave', 'build', 'change', 'share', 'grow', 'care', 'hope',
  'kind', 'happy', 'easy', 'simple', 'little', 'great', 'first', 'next',
  'last', 'again', 'still', 'always', 'often', 'never', 'every', 'other',
  'more', 'less', 'many', 'some', 'all', 'each', 'only', 'both',
  'with', 'from', 'into', 'over', 'under', 'after', 'before', 'around',
  'near', 'far', 'here', 'there', 'where', 'when', 'why', 'how',
] as const;

/** A bounded, repeatable prompt. Unsupported counts/variants use the first preset. */
export function createPracticePrompt(wordCount: WordCount, variant: number): string {
  const count = wordCounts.includes(wordCount) ? wordCount : wordCounts[0];
  const order = Number.isSafeInteger(variant) && variant >= 0 ? variant : 0;
  // Each successive restart has a different first word. Shuffle the remaining
  // words deterministically, keeping generation independent of a clock/randomness.
  const firstIndex = order % practiceWords.length;
  const words: string[] = practiceWords.filter((_, index) => index !== firstIndex);
  let seed = (order % 0x100000000) >>> 0;
  for (let index = words.length - 1; index > 0; index -= 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const swapIndex = seed % (index + 1);
    [words[index], words[swapIndex]] = [words[swapIndex], words[index]];
  }
  return [practiceWords[firstIndex], ...words.slice(0, count - 1)].join(' ');
}

export type PreviewCharacter = Readonly<{
  value: string;
  state: 'pending' | 'correct' | 'incorrect';
  isCurrent: boolean;
}>;

export type PreviewProgress = Readonly<{
  characters: readonly PreviewCharacter[];
  currentIndex: number;
  completed: boolean;
  overflow: number;
}>;

const graphemeSegmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter('en', { granularity: 'grapheme' })
  : null;

export type PreviewText = Readonly<{ symbols: readonly string[]; ends: readonly number[] }>;

export function preparePreviewText(text: string): PreviewText {
  if (/^[\x20-\x7E]*$/u.test(text)) {
    const symbols = text.split('');
    return { symbols, ends: symbols.map((_, index) => index + 1) };
  }
  // Older browsers keep surrogate pairs intact, but may split combining marks,
  // emoji sequences and Indic conjuncts. This fallback is visual preview only.
  const symbols = graphemeSegmenter
    ? Array.from(graphemeSegmenter.segment(text), ({ segment }) => segment)
    : Array.from(text);
  let offset = 0;
  const ends = symbols.map(symbol => {
    offset += symbol.length;
    return offset;
  });
  return { symbols, ends };
}

const promptSectionSize = 32;

export function splitPreviewPrompt(symbols: readonly string[]) {
  return Array.from({ length: Math.ceil(symbols.length / promptSectionSize) }, (_, index) => {
    const start = index * promptSectionSize;
    return { start, symbols: symbols.slice(start, start + promptSectionSize) };
  });
}

/** A stable primitive lets React skip sections with identical visible feedback. */
export function previewSectionFeedback(
  section: ReturnType<typeof splitPreviewPrompt>[number], typed: readonly string[], canonical = false,
) {
  let feedback = '';
  const limit = Math.min(section.symbols.length, typed.length - section.start);
  for (let index = 0; index < limit; index++) {
    const expected = section.symbols[index];
    const actual = typed[section.start + index];
    const matches = expected === actual || (canonical && expected.normalize('NFC') === actual.normalize('NFC'));
    feedback += matches ? '+' : '-';
  }
  return feedback;
}

export function previewCaretIndex(text: PreviewText, offset: number, limit: number): number {
  let start = 0;
  let end = Math.min(text.ends.length, limit);
  while (start < end) {
    const middle = Math.floor((start + end) / 2);
    if (text.ends[middle] <= offset) start = middle + 1;
    else end = middle;
  }
  return start;
}

/** Positional visual feedback for a fully committed input buffer, never scoring. */
export function getPreviewProgress(prompt: string, committedText: string): PreviewProgress {
  return projectPreview(
    preparePreviewText(prompt).symbols, preparePreviewText(committedText).symbols, committedText === prompt,
  );
}

export function projectPreview(expected: readonly string[], typed: readonly string[], exact: boolean): PreviewProgress {
  const currentIndex = Math.min(expected.length, typed.length);
  const characters = expected.map((value, index): PreviewCharacter => Object.freeze({
    value,
    state: index >= typed.length ? 'pending' : typed[index] === value ? 'correct' : 'incorrect',
    isCurrent: index === currentIndex,
  }));

  return Object.freeze({
    characters: Object.freeze(characters),
    currentIndex,
    completed: expected.length > 0 && exact,
    overflow: Math.max(0, typed.length - expected.length),
  });
}
