export type WordReviewKind = "correct" | "substitution" | "missing" | "extra" | "incomplete" | "unreached";

export interface WordDifference {
  readonly kind: "missing" | "extra" | "substitution" | "transposition" | "case" | "punctuation";
  readonly reference: string;
  readonly typed: string;
}

interface ComparedText {
  readonly reference: string;
  readonly typed: string;
  readonly referenceIndex: number | null;
  readonly typedIndex: number | null;
}

export interface WordReviewRow extends ComparedText {
  readonly kind: WordReviewKind;
  readonly differences: readonly WordDifference[];
}

export interface WordAnalysis {
  readonly rows: readonly WordReviewRow[];
  readonly mistakeWords: readonly string[];
  readonly summary: Readonly<Record<WordReviewKind, number>>;
  readonly spacing: readonly ComparedText[];
  readonly strategy: "exact-prefix" | "bounded-lookahead";
  readonly characterDetailLimited: boolean;
}

const WORD_CELLS = 1_000_000;
const BAND_CELLS = 2_000_000;
const CHARACTER_CELLS = 120_000;
const MAX_DETAILED_TOKEN_LENGTH = 128;
const LOOKAHEAD = 8;
const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;

const PAIR = 1;
const MISSING = 2;
const EXTRA = 3;
const SWAP = 4;
type Step = typeof PAIR | typeof MISSING | typeof EXTRA | typeof SWAP;

interface AlignmentStep {
  readonly step: Step;
  readonly reference: number;
  readonly typed: number;
}

function canSwap(reference: readonly string[], typed: readonly string[], left: number, right: number) {
  return left + 1 < reference.length && right + 1 < typed.length
    && reference[left] !== reference[left + 1]
    && reference[left] === typed[right + 1] && reference[left + 1] === typed[right];
}

/** Minimum edit cost, then maximum anchored identities. An optional band
 * certifies paths through the requested cost, with room for the final anchor. */
function alignExact(reference: readonly string[], typed: readonly string[], prefix: boolean, maximumCost = Infinity) {
  const width = typed.length + 1;
  const band = Number.isFinite(maximumCost) ? maximumCost + LOOKAHEAD : Math.max(reference.length, typed.length);
  const rowCount = Math.min(reference.length, typed.length + band) + 1;
  const stride = Math.min(width, 2 * band + 1);
  if (Number.isFinite(maximumCost) && rowCount * stride > BAND_CELLS) return { steps: [], end: 0, certified: false };
  const stepScale = Math.min(reference.length, typed.length) + 1;
  const directions = new Uint8Array(rowCount * stride);
  const unreachable = 0x3fffffff;
  let twoRowsBack = new Int32Array(width);
  let prior = new Int32Array(width);
  let next = new Int32Array(width);
  const firstLastColumn = Math.min(band, typed.length);
  for (let column = 1; column <= firstLastColumn; column += 1) {
    prior[column] = column * stepScale;
    directions[column] = EXTRA;
  }
  if (firstLastColumn < typed.length) prior[firstLastColumn + 1] = unreachable;
  let end = 0;
  let endScore = firstLastColumn === typed.length ? prior[typed.length] : unreachable;
  const rowOffset = (row: number) => row * stride - Math.max(0, row - band);
  for (let row = 1; row < rowCount; row += 1) {
    const first = Math.max(0, row - band);
    const last = Math.min(typed.length, row + band);
    const start = rowOffset(row);
    if (first === 0) {
      next[0] = row * stepScale;
      directions[start] = MISSING;
    } else next[first - 1] = unreachable;
    if (last < typed.length) next[last + 1] = unreachable;
    for (let column = Math.max(1, first); column <= last; column += 1) {
      let score = prior[column - 1] + (reference[row - 1] === typed[column - 1] ? -1 : stepScale);
      let step: Step = PAIR;
      if (row > 1 && column > 1 && canSwap(reference, typed, row - 2, column - 2)) {
        const swap = twoRowsBack[column - 2] + stepScale - 2;
        if (swap < score) { score = swap; step = SWAP; }
      }
      const omission = prior[column] + stepScale;
      if (omission < score) { score = omission; step = MISSING; }
      const addition = next[column - 1] + stepScale;
      if (addition < score) { score = addition; step = EXTRA; }
      directions[start + column] = step;
      next[column] = score;
    }
    if (last === typed.length) {
      const score = next[typed.length];
      if (score < endScore || (score === endScore && Math.abs(row - typed.length) <= Math.abs(end - typed.length))) {
        end = row;
        endScore = score;
      }
    }
    const spare = twoRowsBack;
    twoRowsBack = prior;
    prior = next;
    next = spare;
  }
  if (!prefix) { end = reference.length; endScore = prior[typed.length]; }
  // Insertions and omissions change the diagonal by one at unit cost.
  // An optimum within maximumCost and all equally cheap paths fit the band.
  if (Math.ceil(endScore / stepScale) > maximumCost) return { steps: [], end, certified: false };
  const lastTyped = typed.at(-1);
  // A nearby final exact word can establish progress across several omissions.
  // Keep a completed swap terminal and bound how far a repeated word can anchor.
  if (prefix && lastTyped !== undefined && reference[end - 1] !== lastTyped && directions[rowOffset(end) + typed.length] !== SWAP) {
    const bound = Math.min(reference.length, end + LOOKAHEAD);
    for (let candidate = end + 1; candidate <= bound; candidate += 1) {
      if (reference[candidate - 1] !== lastTyped) continue;
      end = candidate;
      directions[rowOffset(end) + typed.length] = PAIR;
      break;
    }
  }
  const steps: AlignmentStep[] = [];
  let row = end;
  let column = typed.length;
  while (row || column) {
    const step = directions[rowOffset(row) + column] as Step;
    row -= step === SWAP ? 2 : step === EXTRA ? 0 : 1;
    column -= step === SWAP ? 2 : step === MISSING ? 0 : 1;
    steps.push({ step, reference: row, typed: column });
  }
  return { steps: steps.reverse(), end, certified: true };
}

function nearbyMatch(keys: readonly string[], from: number, value: string) {
  const end = Math.min(keys.length, from + LOOKAHEAD + 1);
  for (let index = from + 1; index < end; index += 1) {
    if (keys[index] === value) return index - from;
  }
  return 0;
}

function alignBounded(reference: readonly string[], typed: readonly string[]) {
  const steps: AlignmentStep[] = [];
  let left = 0;
  let right = 0;
  while (left < reference.length && right < typed.length) {
    if (reference[left] === typed[right]) {
      steps.push({ step: PAIR, reference: left++, typed: right++ });
    } else if (canSwap(reference, typed, left, right)) {
      steps.push({ step: SWAP, reference: left, typed: right });
      left += 2;
      right += 2;
    } else {
      const omission = nearbyMatch(reference, left, typed[right]);
      const addition = nearbyMatch(typed, right, reference[left]);
      if (omission && (!addition || omission <= addition)) {
        for (let count = 0; count < omission; count += 1) steps.push({ step: MISSING, reference: left++, typed: right });
      } else if (addition) {
        for (let count = 0; count < addition; count += 1) steps.push({ step: EXTRA, reference: left, typed: right++ });
      } else {
        steps.push({ step: PAIR, reference: left++, typed: right++ });
      }
    }
  }
  while (right < typed.length) steps.push({ step: EXTRA, reference: left, typed: right++ });
  return { steps, end: left };
}

function tokenize(text: string) {
  const tokens: { text: string; key: string; separator: string }[] = [];
  let end = 0;
  for (const match of text.matchAll(/\S+/gu)) {
    tokens.push({ text: match[0], key: match[0].normalize("NFC"), separator: text.slice(end, match.index) });
    end = match.index + match[0].length;
  }
  return { tokens, trailing: text.slice(end), keys: tokens.map(token => token.key) };
}

function differencesKind(reference: string, typed: string): WordDifference["kind"] {
  const punctuation = /^\p{P}+$/u;
  if ((!reference || punctuation.test(reference)) && (!typed || punctuation.test(typed))) return "punctuation";
  if (!reference) return "extra";
  if (!typed) return "missing";
  if (reference.toLowerCase() === typed.toLowerCase()) return "case";
  return "substitution";
}

function graphemes(text: string) {
  return segmenter ? Array.from(segmenter.segment(text), value => value.segment) : Array.from(text);
}

function splitDifferences(reference: string, typed: string, budget: { cells: number; limited: boolean }): WordDifference[] {
  if (reference.length > MAX_DETAILED_TOKEN_LENGTH || typed.length > MAX_DETAILED_TOKEN_LENGTH) {
    budget.limited = true;
    return [{ kind: differencesKind(reference, typed), reference, typed }];
  }
  const left = graphemes(reference);
  const right = graphemes(typed);
  const cells = (left.length + 1) * (right.length + 1);
  if (cells > budget.cells) {
    budget.limited = true;
    return [{ kind: differencesKind(reference, typed), reference, typed }];
  }
  budget.cells -= cells;
  const leftKeys = left.map(value => value.normalize("NFC"));
  const rightKeys = right.map(value => value.normalize("NFC"));
  const { steps } = alignExact(leftKeys, rightKeys, false);
  const differences: WordDifference[] = [];
  for (const item of steps) {
    const { reference: r, typed: t, step } = item;
    if (step === PAIR && leftKeys[r] === rightKeys[t]) continue;
    if (step === SWAP) {
      differences.push({ kind: "transposition", reference: left[r] + left[r + 1], typed: right[t] + right[t + 1] });
    } else {
      const expected = step === EXTRA ? "" : left[r];
      const actual = step === MISSING ? "" : right[t];
      differences.push({ kind: differencesKind(expected, actual), reference: expected, typed: actual });
    }
  }
  return differences;
}

function recordSpacing(spacing: ComparedText[], reference: string, typed: string, referenceIndex: number | null, typedIndex: number | null) {
  if (reference.replace(/\r\n?/gu, "\n") !== typed.replace(/\r\n?/gu, "\n")) {
    spacing.push({ reference, typed, referenceIndex, typedIndex });
  }
}

/** Offline feedback for retained text. Official exam results use their own evaluator. */
export function analyzeTypingWords(reference: string, input: string): WordAnalysis {
  const left = tokenize(reference);
  const right = tokenize(input);
  let exact = (left.keys.length + 1) * (right.keys.length + 1) <= WORD_CELLS ? alignExact(left.keys, right.keys, true) : null;
  if (!exact) {
    for (const limit of [16, 64, 128]) {
      const banded = alignExact(left.keys, right.keys, true, limit);
      if (banded.certified) { exact = banded; break; }
    }
  }
  const { steps, end } = exact ?? alignBounded(left.keys, right.keys);
  const rows: WordReviewRow[] = [];
  const summary: Record<WordReviewKind, number> = { correct: 0, substitution: 0, missing: 0, extra: 0, incomplete: 0, unreached: 0 };
  const spacing: ComparedText[] = [];
  const mistakes = new Map<string, string>();
  const budget = { cells: CHARACTER_CELLS, limited: false };
  let lastReference = -1;
  let lastTyped = -1;

  function append(kind: WordReviewKind, referenceIndex: number | null, typedIndex: number | null, swapped = false) {
    const expected = referenceIndex === null ? undefined : left.tokens[referenceIndex];
    const actual = typedIndex === null ? undefined : right.tokens[typedIndex];
    const reference = expected?.text ?? "";
    const typed = actual?.text ?? "";
    let differences: readonly WordDifference[] = [];
    if (kind === "substitution" || kind === "incomplete") {
      differences = swapped ? [{ kind: "transposition", reference, typed }] : splitDifferences(reference, typed, budget);
    }
    rows.push({ kind, reference, typed, referenceIndex, typedIndex, differences });
    summary[kind] += 1;
    if (expected && (kind === "substitution" || kind === "missing") && !mistakes.has(expected.key)) mistakes.set(expected.key, reference);
    if (expected && actual && referenceIndex !== null && typedIndex !== null) {
      if (referenceIndex === lastReference + 1 && typedIndex === lastTyped + 1) {
        recordSpacing(spacing, expected.separator, actual.separator, referenceIndex, typedIndex);
      }
      lastReference = referenceIndex;
      lastTyped = typedIndex;
    }
  }

  for (const { step, reference: r, typed: t } of steps) {
    if (step === MISSING) append("missing", r, null);
    else if (step === EXTRA) append("extra", null, t);
    else if (step === SWAP) {
      append("substitution", r, t, true);
      append("substitution", r + 1, t + 1, true);
    } else if (left.keys[r] === right.keys[t]) append("correct", r, t);
    else {
      const incomplete = t === right.keys.length - 1 && !right.trailing
        && left.keys[r].normalize("NFD").startsWith(right.keys[t].normalize("NFD"));
      append(incomplete ? "incomplete" : "substitution", r, t);
    }
  }
  for (let index = end; index < left.tokens.length; index += 1) append("unreached", index, null);
  if (right.trailing && lastTyped === right.tokens.length - 1 && lastReference === end - 1) {
    recordSpacing(spacing, left.tokens[end]?.separator ?? left.trailing, right.trailing, left.tokens[end] ? end : null, null);
  }
  return { rows, mistakeWords: [...mistakes.values()], summary, spacing, strategy: exact ? "exact-prefix" : "bounded-lookahead", characterDetailLimited: budget.limited };
}
