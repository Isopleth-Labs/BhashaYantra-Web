import { alignAttempt } from "@/domain/training/text-alignment";

export type MockExamStatus = "ready" | "running" | "paused" | "submitted" | "expired";
export type PassageHighlightMode = "word" | "error-word" | "letter" | "none";
export type HighlightSegmentState = "correct" | "current" | "error" | "pending";

export interface HighlightSegment {
  readonly text: string;
  readonly state: HighlightSegmentState;
  readonly current: boolean;
}

export interface ExamTextOptions {
  readonly allowParagraphs: boolean;
  readonly allowTabs: boolean;
}

export interface RrbTypingScore {
  readonly typedWords: number;
  readonly fullMistakes: number;
  readonly halfMistakes: number;
  readonly ignoredMistakes: number;
  readonly finalMistakes: number;
  readonly wpm: number;
}

export function countWords(text: string) {
  return text.trim().length === 0 ? 0 : text.trim().split(/\s+/u).length;
}

export function formatExamText(text: string, options: ExamTextOptions) {
  let output = text.replace(/\r\n?/gu, "\n");
  if (!options.allowTabs) output = output.replace(/\t/gu, " ");
  if (!options.allowParagraphs) output = output.replace(/\s*\n+\s*/gu, " ");
  return output.replace(/[ ]{2,}/gu, " ").trim();
}

export function applyWordLimit(text: string, enabled: boolean, requestedLimit: number) {
  if (!enabled) return text;
  const limit = Math.max(1, Math.floor(requestedLimit));
  const tokens = text.match(/\S+|\s+/gu) ?? [];
  let wordCount = 0;
  let output = "";

  for (const token of tokens) {
    if (/^\s+$/u.test(token)) {
      if (wordCount < limit) output += token;
      continue;
    }
    if (wordCount >= limit) break;
    output += token;
    wordCount += 1;
  }

  return output.trimEnd();
}

export function applyKeystrokeLimit(text: string, enabled: boolean, requestedLimit: number) {
  if (!enabled) return text;
  const limit = Math.max(1, Math.floor(requestedLimit));
  return Array.from(text).slice(0, limit).join("").trimEnd();
}

function withinOneCharacterEdit(left: string, right: string) {
  const a = Array.from(left.toLocaleLowerCase());
  const b = Array.from(right.toLocaleLowerCase());
  if (Math.abs(a.length - b.length) > 1) return false;
  let leftIndex = 0;
  let rightIndex = 0;
  let edits = 0;
  while (leftIndex < a.length && rightIndex < b.length) {
    if (a[leftIndex] === b[rightIndex]) { leftIndex += 1; rightIndex += 1; continue; }
    if (++edits > 1) return false;
    if (a.length >= b.length) leftIndex += 1;
    if (b.length >= a.length) rightIndex += 1;
  }
  return edits + a.length - leftIndex + b.length - rightIndex <= 1;
}

/** Legacy helper; active exam snapshots use the versioned exam-result engine. */
export const LEGACY_RRB_SCORING_LIMITS = Object.freeze({ codePoints: 60_000, alignmentCells: 1_000_000 });

export function calculateRrbTypingScore(expectedText: string, actualText: string, elapsedSeconds: number): RrbTypingScore {
  for (const text of [expectedText, actualText]) {
    if (typeof text !== "string" || text.length > LEGACY_RRB_SCORING_LIMITS.codePoints * 2
      || Array.from(text).length > LEGACY_RRB_SCORING_LIMITS.codePoints) throw new RangeError("RRB comparison exceeds the supported text limit.");
  }
  const expected = expectedText.trim().split(/\s+/u).filter(Boolean);
  const actual = actualText.trim().split(/\s+/u).filter(Boolean);
  const rows = expected.length + 1;
  const columns = actual.length + 1;
  if (rows * columns > LEGACY_RRB_SCORING_LIMITS.alignmentCells) throw new RangeError("RRB comparison exceeds the safe exact-alignment budget.");
  const matrix = Array.from({ length: rows }, () => Array<number>(columns).fill(0));
  for (let row = 0; row < rows; row += 1) matrix[row][0] = row;
  for (let column = 0; column < columns; column += 1) matrix[0][column] = column;
  for (let row = 1; row < rows; row += 1) {
    for (let column = 1; column < columns; column += 1) {
      matrix[row][column] = Math.min(
        matrix[row - 1][column] + 1,
        matrix[row][column - 1] + 1,
        matrix[row - 1][column - 1] + (expected[row - 1] === actual[column - 1] ? 0 : 1),
      );
    }
  }

  let row = expected.length;
  let column = actual.length;
  let fullMistakes = 0;
  let halfMistakes = 0;
  while (row > 0 || column > 0) {
    if (row > 0 && column > 0 && expected[row - 1] === actual[column - 1]) {
      row -= 1;
      column -= 1;
      continue;
    }
    if (row > 0 && column > 0 && matrix[row][column] === matrix[row - 1][column - 1] + 1) {
      if (withinOneCharacterEdit(expected[row - 1], actual[column - 1])) halfMistakes += 1;
      else fullMistakes += 1;
      row -= 1;
      column -= 1;
      continue;
    }
    fullMistakes += 1;
    if (column > 0 && matrix[row][column] === matrix[row][column - 1] + 1) column -= 1;
    else row -= 1;
  }

  const typedWords = actual.length;
  const ignoredMistakes = typedWords * 0.05;
  const finalMistakes = Math.max(0, fullMistakes + halfMistakes / 2 - ignoredMistakes);
  const minutes = Math.max(1 / 60, elapsedSeconds / 60);
  const wpm = Math.max(0, Math.round((typedWords - finalMistakes * 10) / minutes));
  return { typedWords, fullMistakes, halfMistakes, ignoredMistakes, finalMistakes, wpm };
}

export function getHighlightSegments(
  expectedText: string,
  actualText: string,
  mode: PassageHighlightMode,
): readonly HighlightSegment[] {
  if (mode === "none") return [{ text: expectedText, state: "pending", current: false }];

  return highlightAttempt(expectedText, mode, alignAttempt(expectedText, actualText), false);
}

function highlightAttempt(
  expectedText: string,
  mode: PassageHighlightMode,
  { expected, operations, progressIndex }: ReturnType<typeof alignAttempt>,
  compact: boolean,
): readonly HighlightSegment[] {
  const states = Array<HighlightSegmentState>(expected.length).fill("pending");
  for (const operation of operations) {
    if (operation.expectedIndex === undefined || operation.expectedIndex >= expected.length) continue;
    states[operation.expectedIndex] = operation.kind === "correct" ? "correct" : "error";
  }

  if (mode === "letter") {
    if (compact) {
      // Keep the current marker isolated and emit the untouched suffix as one span.
      const spans: HighlightSegment[] = [];
      if (progressIndex < expected.length) states[progressIndex] = "current";
      for (let start = 0; start < expected.length;) {
        const state = states[start];
        let end = start + 1;
        while (end < expected.length && states[end] === state) end++;
        spans.push({ text: expected.slice(start, end).join(""), state, current: state === "current" });
        start = end;
      }
      return spans;
    }
    return expected.map((text, index) => {
      const current = index === progressIndex;
      const state: HighlightSegmentState = current ? "current" : states[index];
      return { text, state, current };
    });
  }

  const tokens = expectedText.match(/\S+|\s+/gu) ?? [];
  let offset = 0;
  return tokens.map((text) => {
    const characters = Array.from(text);
    const start = offset;
    const end = start + characters.length;
    offset = end;
    if (/^\s+$/u.test(text)) return { text, state: "pending" as const, current: false };

    const current = progressIndex >= start && progressIndex < end;
    const hasError = mode === "error-word" && states.slice(start, end).includes("error");
    const state: HighlightSegmentState = hasError
      ? "error"
      : current
        ? "current"
        : states.slice(start, end).every((value) => value === "correct")
          ? "correct"
          : "pending";
    return { text, state, current };
  });
}

export function isCompleteCodePointPrefix(expected: string, actual: string) {
  return expected.startsWith(actual) && !/[\uD800-\uDBFF]$/u.test(actual);
}

/** Display-only grouping keeps the current marker and all original text intact. */
export function getCompactHighlightSegments(expected: string, actual: string, mode: PassageHighlightMode): readonly HighlightSegment[] {
  return compactHighlights(expected, actual, mode);
}

/** Project both live counters and spans from the same edit decisions. Final scoring stays separate. */
export function getLivePracticeFeedback(expected: string, actual: string, mode: PassageHighlightMode) {
  if (isCompleteCodePointPrefix(expected, actual)) {
    return {
      stats: { correctCharacters: Array.from(actual).length, substitutedCharacters: 0, extraCharacters: 0 },
      segments: compactHighlights(expected, actual, mode),
    };
  }
  const attempt = alignAttempt(expected, actual);
  const stats = { correctCharacters: 0, substitutedCharacters: 0, extraCharacters: 0 };
  for (const op of attempt.operations) {
    if (op.kind === "correct") stats.correctCharacters++;
    else if (op.kind === "substitution") stats.substitutedCharacters++;
    else if (op.kind === "extra") stats.extraCharacters++;
  }
  return { stats, segments: compactHighlights(expected, actual, mode, attempt) };
}

function compactHighlights(expected: string, actual: string, mode: PassageHighlightMode, attempt?: ReturnType<typeof alignAttempt>): readonly HighlightSegment[] {
  if (mode === "none") return [{ text: expected, state: "pending", current: false }];
  if (mode === "letter" && isCompleteCodePointPrefix(expected, actual)) {
    const current = String.fromCodePoint(expected.codePointAt(actual.length) ?? 0);
    if (actual.length === expected.length) return [{ text: expected, state: "correct", current: false }];
    return [
      ...(actual ? [{ text: actual, state: "correct" as const, current: false }] : []),
      { text: current, state: "current", current: true },
      { text: expected.slice(actual.length + current.length), state: "pending", current: false },
    ];
  }
  const segments = highlightAttempt(expected, mode, attempt ?? alignAttempt(expected, actual), true);
  if (mode === "letter") return segments;
  const compact: HighlightSegment[] = [];
  for (const segment of segments) {
    const prior = compact.at(-1);
    if (prior && prior.state === segment.state && !prior.current && !segment.current) {
      compact[compact.length - 1] = { ...prior, text: prior.text + segment.text };
    } else compact.push(segment);
  }
  return compact;
}
