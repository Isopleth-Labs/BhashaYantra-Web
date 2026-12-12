export interface TranscriptScore {
  readonly expectedWords: number;
  readonly typedWords: number;
  readonly correct: number;
  readonly substitutions: number;
  readonly missing: number;
  readonly extra: number;
  readonly accuracy: number;
}

export const TRANSCRIPT_SCORING_LIMITS = Object.freeze({
  expectedCodePoints: 60_000,
  actualCodePoints: 12_000,
  alignmentCells: 8_000_000,
});

function validateScoredText(value: string, limit: number) {
  if (typeof value !== "string" || value.length > limit * 2 || Array.from(value).length > limit
    || /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(value)) {
    throw new RangeError("Transcript text exceeds the supported scoring limit or contains invalid Unicode.");
  }
}

export function tokenizeStenographyText(value: string): readonly string[] {
  return value
    .normalize("NFC")
    .toLocaleLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, " ")
    .trim()
    .split(/\s+/u)
    .filter(Boolean);
}

export function scoreTranscript(expected: string, actual: string): TranscriptScore {
  validateScoredText(expected, TRANSCRIPT_SCORING_LIMITS.expectedCodePoints);
  validateScoredText(actual, TRANSCRIPT_SCORING_LIMITS.actualCodePoints);
  const expectedWords = tokenizeStenographyText(expected);
  const actualWords = tokenizeStenographyText(actual);
  const rows = expectedWords.length + 1;
  const columns = actualWords.length + 1;
  if (rows * columns > TRANSCRIPT_SCORING_LIMITS.alignmentCells) {
    throw new RangeError("Transcript comparison exceeds the safe scoring budget. Use a shorter transcript or session; no score was saved.");
  }
  // Retain the original minimum-edit/maximum-match policy using two rolling
  // rows. Edit cost, matches and sequence lengths uniquely determine all three
  // error counts; full path matrices and per-cell candidate objects are needless.
  const cost = Uint32Array.from({ length: columns }, (_, index) => index);
  const matches = new Uint32Array(columns);
  for (let row = 1; row < rows; row += 1) {
    let diagonalCost = cost[0];
    let diagonalMatches = matches[0];
    cost[0] = row;
    matches[0] = 0;
    for (let column = 1; column < columns; column += 1) {
      const isMatch = expectedWords[row - 1] === actualWords[column - 1];
      const previousCost = cost[column];
      const previousMatches = matches[column];
      let bestCost = diagonalCost + (isMatch ? 0 : 1);
      let bestMatches = diagonalMatches + (isMatch ? 1 : 0);
      if (previousCost + 1 < bestCost || (previousCost + 1 === bestCost && previousMatches > bestMatches)) {
        bestCost = previousCost + 1;
        bestMatches = previousMatches;
      }
      if (cost[column - 1] + 1 < bestCost || (cost[column - 1] + 1 === bestCost && matches[column - 1] > bestMatches)) {
        bestCost = cost[column - 1] + 1;
        bestMatches = matches[column - 1];
      }
      cost[column] = bestCost;
      matches[column] = bestMatches;
      diagonalCost = previousCost;
      diagonalMatches = previousMatches;
    }
  }
  const correct = matches[columns - 1];
  const substitutions = expectedWords.length + actualWords.length - 2 * correct - cost[columns - 1];
  const missing = expectedWords.length - correct - substitutions;
  const extra = actualWords.length - correct - substitutions;
  const denominator = Math.max(expectedWords.length, actualWords.length, 1);
  return {
    expectedWords: expectedWords.length,
    typedWords: actualWords.length,
    correct,
    substitutions,
    missing,
    extra,
    accuracy: Math.round((correct / denominator) * 1000) / 10,
  };
}

export function dictationIntervalMs(wordsPerMinute: number) {
  const safeWpm = Math.min(240, Math.max(20, wordsPerMinute));
  return Math.round(60_000 / safeWpm);
}

export function calculateTranscriptWpm(typedWords: number, elapsedSeconds: number) {
  if (typedWords <= 0 || elapsedSeconds <= 0) return 0;
  return Math.round((typedWords / elapsedSeconds) * 60);
}
