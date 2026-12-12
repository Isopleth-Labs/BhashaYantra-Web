
/** Local Solo word alignment. All positions are NFC grapheme offsets. */
export const spacePolicies = ['standard', 'strict', 'exact'] as const;
export const correctionPolicies = ['free', 'previous-errors', 'current-word', 'none'] as const;
export const typoDisplays = ['expected', 'typed', 'below', 'both'] as const;
export type SpacePolicy = typeof spacePolicies[number];
export type CorrectionPolicy = typeof correctionPolicies[number];
export type TypoDisplay = typeof typoDisplays[number];
export type SoloInputRules = Readonly<{ space: SpacePolicy; correction: CorrectionPolicy }>;

type Word = Readonly<{ start: number; end: number; through: number }>;
type WordIndex = Readonly<{ leading: number; words: readonly Word[] }>;

const isSpace = (symbol: string | undefined) => symbol === ' ';
const indexes = new WeakMap<readonly string[], WordIndex>();

function wordIndex(symbols: readonly string[]) {
  const cached = indexes.get(symbols);
  if (cached) return cached;
  let cursor = 0;
  while (isSpace(symbols[cursor])) cursor++;
  const leading = cursor;
  const words: Word[] = [];
  while (cursor < symbols.length) {
    const start = cursor;
    while (cursor < symbols.length && !isSpace(symbols[cursor])) cursor++;
    const end = cursor;
    while (isSpace(symbols[cursor])) cursor++;
    words.push({ start, end, through: cursor });
  }
  const result = { leading, words };
  indexes.set(symbols, result);
  return result;
}

export function isStandardSpace(text: string, start: number, end: number) {
  return start > 0 && text[start - 1] !== ' ' && text[end] !== ' ';
}

export function alignWords(reference: readonly string[], typed: readonly string[]) {
  const target = wordIndex(reference).words;
  const response = wordIndex(typed);
  const hits: boolean[] = [];
  let correct = 0;
  let incorrect = 0;
  let extra = response.leading;
  let missed = 0;
  let firstRejectedSpace: number | null = null;
  let protectedThrough = 0;
  let currentStart = response.leading;
  const sameWord = (index: number) => {
    const from = response.words[index];
    const to = target[index];
    return !!from && !!to && from.end - from.start === to.end - to.start &&
      hits.slice(from.start, from.end).every(Boolean);
  };

  for (const [i, word] of response.words.entries()) {
    const match = target[i];
    const targetLength = match ? match.end - match.start : 0;
    const typedLength = word.end - word.start;
    for (let offset = 0; offset < typedLength; offset++) {
      const matches = offset < targetLength && typed[word.start + offset] === reference[match.start + offset];
      hits[word.start + offset] = matches;
      if (matches) correct++;
      else if (offset < targetLength) incorrect++;
      else extra++;
    }
    if (word.end === word.through) {
      currentStart = word.start;
      continue;
    }
    const goodWord = sameWord(i);
    if (goodWord) protectedThrough = word.end + 1;
    else firstRejectedSpace ??= word.end;
    const separatorMatch = !!match && match.through > match.end && typedLength > 0;
    hits[word.end] = separatorMatch;
    if (separatorMatch) correct++;
    else incorrect++;
    if (match) missed += Math.max(0, targetLength - typedLength);
    extra += word.through - word.end - 1;
    currentStart = word.through;
  }

  function wordAt(offset: number) {
    let low = 0;
    let high = response.words.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (response.words[middle].start <= offset) low = middle + 1;
      else high = middle;
    }
    if (low === 0) return 0;
    const word = response.words[low - 1];
    return word.through === offset && word.end < word.through ? low : low - 1;
  }

  function caretAt(offset: number) {
    const index = wordAt(offset);
    const actual = response.words[index];
    const expected = target[index];
    if (offset < response.leading) return { anchor: 0, extraAt: offset, lane: 'leading' as const };
    if (!expected) return { anchor: reference.length, extraAt: offset, lane: 'overflow' as const };
    if (!actual) return { anchor: expected.start };
    if (offset > actual.end) return { anchor: expected.end, extraAt: offset, lane: 'space' as const };
    const length = expected.end - expected.start;
    const local = offset - actual.start;
    if (local >= length && offset < actual.end)
      return { anchor: expected.end, extraAt: offset, lane: 'word' as const };
    return { anchor: expected.start + Math.min(local, length) };
  }

  function targetFeedback() {
    const aligned: (string | undefined)[] = [];
    response.words.forEach((word, index) => {
      const ref = target[index];
      if (!ref) return;
      for (let j = ref.start; j < ref.end; j++) {
        const offset = word.start + j - ref.start;
        if (offset < word.end) aligned[j] = typed[offset];
        else if (word.through > word.end) aligned[j] = '';
      }
      if (word.through > word.end && ref.through > ref.end) aligned[ref.end] = ' ';
    });
    return aligned;
  }

  function missedAtFinish() {
    const last = response.words.at(-1);
    const lastRef = target[response.words.length - 1];
    const tail = !last ? 0 : !lastRef ? reference.length
      : last.end < last.through ? lastRef.through : Math.min(lastRef.end, lastRef.start + last.end - last.start);
    return missed + reference.length - tail;
  }

  const last = response.words.at(-1);
  const finalTarget = target.at(-1);
  const reachedLastWord = !!finalTarget && !!last && response.words.length >= target.length;
  const lastWordCorrect = reachedLastWord && sameWord(target.length - 1);
  const committedLast = reachedLastWord && (response.words.length > target.length || last.end < last.through);

  return { target, response, hits, correct, incorrect, extra, missed, firstRejectedSpace, protectedThrough,
    currentStart, wordAt, caretAt, targetFeedback, missedAtFinish, reachedLastWord, lastWordCorrect, committedLast };
}
