import { describe, expect, it } from "vitest";

import { evaluateDdaDirectSpeed } from "./dda-direct-format";
import { classifySscAuthorityErrors } from "./exam-authority-errors";
import { EXAM_PROFILES } from "./exam-profiles";
import { createExamResultSnapshot } from "./exam-result";
import { scoreCpctTyping, scoreRssb2024Speed } from "./state-exam-format";
import { analyzePracticeResult } from "./titan-practice";
import { analyzeTypingWords } from "./titan-word-analysis";

describe("retained-word diagnostics", () => {
  it("assesses a later exact anchor across two omissions and excludes the unreached suffix", () => {
    const result = analyzeTypingWords("quiet river crosses the village today", "quiet the village");
    expect(result.rows.map(row => [row.kind, row.reference, row.typed])).toEqual([
      ["correct", "quiet", "quiet"], ["missing", "river", ""], ["missing", "crosses", ""],
      ["correct", "the", "the"], ["correct", "village", "village"], ["unreached", "today", ""],
    ]);
    expect(result.mistakeWords).toEqual(["river", "crosses"]);
  });

  it("does not shift following words after an addition or a repeated-word ambiguity", () => {
    const extra = analyzeTypingWords("red reed blue", "red extra reed blue");
    expect(extra.rows.map(row => row.kind)).toEqual(["correct", "extra", "correct", "correct"]);
    expect(extra.mistakeWords).toEqual([]);
    const repeated = analyzeTypingWords("red reed reed blue", "red reed blue");
    expect(repeated.rows.map(row => [row.kind, row.referenceIndex, row.typedIndex])).toEqual([
      ["correct", 0, 0], ["missing", 1, null], ["correct", 2, 1], ["correct", 3, 2],
    ]);
    expect(repeated.mistakeWords).toEqual(["reed"]);
  });

  it("reports a separated final typo and an unfinished prefix differently", () => {
    const incomplete = analyzeTypingWords("read the notes today", "read the not");
    expect(incomplete.rows.map(row => row.kind)).toEqual(["correct", "correct", "incomplete", "unreached"]);
    expect(incomplete.mistakeWords).toEqual([]);
    const committed = analyzeTypingWords("read the notes today", "read the not ");
    expect(committed.rows.map(row => row.kind)).toEqual(["correct", "correct", "substitution", "unreached"]);
    expect(committed.mistakeWords).toEqual(["notes"]);
  });

  it("shows grapheme-level spelling, case and punctuation changes", () => {
    const result = analyzeTypingWords("Notes, spell singer word", "notes spelll singe wrod");
    expect(result.rows.map(row => row.differences.map(difference => difference.kind))).toEqual([
      ["case", "punctuation"], ["extra"], ["missing"], ["transposition"],
    ]);
    expect(result.rows[3].differences).toEqual([{ kind: "transposition", reference: "or", typed: "ro" }]);
    expect(result.mistakeWords).toEqual(["Notes,", "spell", "singer", "word"]);
  });

  it("shows an adjacent word swap and keeps the next word correct", () => {
    const result = analyzeTypingWords("light falls today", "falls light today");
    expect(result.rows.map(row => [row.kind, row.differences[0]?.kind])).toEqual([
      ["substitution", "transposition"], ["substitution", "transposition"], ["correct", undefined],
    ]);
  });

  it("compares raw spacing at anchored boundaries without inflating word mistakes", () => {
    const result = analyzeTypingWords("first second\r\nthird fourth", "first  second\nthird \t");
    expect(result.summary).toEqual({ correct: 3, substitution: 0, missing: 0, extra: 0, incomplete: 0, unreached: 1 });
    expect(result.spacing).toEqual([
      { referenceIndex: 1, typedIndex: 1, reference: " ", typed: "  " },
      { referenceIndex: 3, typedIndex: null, reference: " ", typed: " \t" },
    ]);
    expect(result.mistakeWords).toEqual([]);
  });

  it("compares Hindi canonical nukta, matra, halant, conjuncts and reph without breaking a grapheme", () => {
    const result = analyzeTypingWords("क़लम क्षमा कि कर्ता धर्म", "क़लम क्षमा की कर्ता धर्");
    expect(result.rows.map(row => row.kind)).toEqual(["correct", "correct", "substitution", "correct", "incomplete"]);
    expect(result.rows[2].differences).toEqual([{ kind: "substitution", reference: "कि", typed: "की" }]);
    expect(result.mistakeWords).toEqual(["कि"]);
  });

  it("keeps a numeric and punctuation token separate from an omitted Hindi word", () => {
    const result = analyzeTypingWords("आज सभा १२ बजे। धन्यवाद", "आज १२ बजे।");
    expect(result.rows.map(row => row.kind)).toEqual(["correct", "missing", "correct", "correct", "unreached"]);
    expect(result.mistakeWords).toEqual(["सभा"]);
  });

  it("retains the long-paper omission and certifies the exact alignment", () => {
    const words = Array.from({ length: 1_025 }, (_, index) => `w${index}`);
    const result = analyzeTypingWords(words.join(" "), words.filter((_, index) => index !== 500).join(" "));
    expect(result.strategy).toBe("exact-prefix");
    expect(result.summary).toMatchObject({ missing: 1, correct: 1_024 });
    expect(result.mistakeWords).toEqual(["w500"]);
  });

  it("marks a highly divergent long answer as a bounded estimate", () => {
    const reference = "one ".repeat(1100).trimEnd();
    const typed = "two ".repeat(1100).trimEnd();
    expect(analyzeTypingWords(reference, typed).strategy).toBe("bounded-lookahead");
  });

  it("keeps an over-budget single token review with a coarse difference", () => {
    const reference = "क".repeat(140);
    const result = analyzeTypingWords(reference, "त".repeat(140));
    expect(result.characterDetailLimited).toBe(true);
    expect(result.rows[0].differences).toHaveLength(1);
    expect(result.mistakeWords).toEqual([reference]);
  });
});

type OracleMove = "pair" | "swap" | "omit" | "add";
type Candidate = { edits: number; anchors: number; moves: OracleMove[] };
const oraclePriority: Record<OracleMove, number> = { pair: 0, swap: 1, omit: 2, add: 3 };

// Enumerate complete paths over a small alphabet, without a table or dynamic recurrence.
function enumerate(left: string[], right: string[], visit: (candidate: Candidate) => void) {
  function walk(r: number, t: number, edits: number, anchors: number, moves: OracleMove[]) {
    if (r === left.length && t === right.length) {
      visit({ edits, anchors, moves });
      return;
    }
    if (r < left.length && t < right.length) {
      const equal = left[r] === right[t];
      walk(r + 1, t + 1, edits + (equal ? 0 : 1), anchors + (equal ? 1 : 0), [...moves, "pair"]);
    }
    if (r + 1 < left.length && t + 1 < right.length && left[r] !== left[r + 1]
      && left[r] === right[t + 1] && left[r + 1] === right[t]) walk(r + 2, t + 2, edits + 1, anchors + 2, [...moves, "swap"]);
    if (r < left.length) walk(r + 1, t, edits + 1, anchors, [...moves, "omit"]);
    if (t < right.length) walk(r, t + 1, edits + 1, anchors, [...moves, "add"]);
  }
  walk(0, 0, 0, 0, []);
}

function compareTrace(a: Candidate, b: Candidate) {
  for (let offset = 1; offset <= Math.min(a.moves.length, b.moves.length); offset += 1) {
    const difference = oraclePriority[a.moves.at(-offset)!] - oraclePriority[b.moves.at(-offset)!];
    if (difference !== 0) return difference;
  }
  return a.moves.length - b.moves.length;
}

function bestPath(left: string[], right: string[]) {
  const candidates: Candidate[] = [];
  enumerate(left, right, candidate => candidates.push(candidate));
  return candidates.sort((a, b) => a.edits - b.edits || b.anchors - a.anchors || compareTrace(a, b))[0];
}

function exhaustiveRows(reference: string[], typed: string[]) {
  const terminals = Array.from({ length: reference.length + 1 }, (_, end) => ({ end, path: bestPath(reference.slice(0, end), typed) }));
  let { end, path } = terminals.sort((a, b) => a.path.edits - b.path.edits || b.path.anchors - a.path.anchors
    || Math.abs(a.end - typed.length) - Math.abs(b.end - typed.length) || b.end - a.end)[0];
  const last = typed.at(-1);
  if (last !== undefined && reference[end - 1] !== last && path.moves.at(-1) !== "swap") {
    const later = reference.indexOf(last, end);
    // The alphabet cases have a reference of at most three words, below the eight-word anchor window.
    if (later !== -1) {
      end = later + 1;
      const previous = bestPath(reference.slice(0, later), typed.slice(0, -1));
      path = { moves: [...previous.moves, "pair"], edits: previous.edits, anchors: previous.anchors + 1 };
    }
  }
  const rows = [];
  let r = 0;
  let t = 0;
  for (const move of path.moves) {
    if (move === "omit") rows.push(["missing", r++, null]);
    else if (move === "add") rows.push(["extra", null, t++]);
    else if (move === "swap") rows.push(["substitution", r++, t++], ["substitution", r++, t++]);
    else rows.push([reference[r] === typed[t] ? "correct" : "substitution", r++, t++]);
  }
  for (let index = end; index < reference.length; index += 1) rows.push(["unreached", index, null]);
  return rows;
}

it("matches the independent path enumeration in all 1,600 short-word cases", () => {
  const alphabet = ["oak", "reed", "ink"];
  const sequences: string[][] = [[]];
  let layer: string[][] = [[]];
  for (let depth = 0; depth < 3; depth += 1) {
    layer = layer.flatMap(words => alphabet.map(word => [...words, word]));
    sequences.push(...layer);
  }
  expect(sequences).toHaveLength(40);
  for (const reference of sequences) for (const typed of sequences) {
    const actual = analyzeTypingWords(reference.join(" "), typed.join(" "));
    expect(actual.rows.map(row => [row.kind, row.referenceIndex, row.typedIndex]), `${reference} / ${typed}`).toEqual(exhaustiveRows(reference, typed));
  }
});

describe("independent practice score vectors", () => {
  it("counts assessed omissions and measures speed from the correct retained English text", () => {
    const result = analyzePracticeResult("quiet river crosses the village today", "quiet the village", 60_000);
    // The three retained correct words have 15 non-space graphemes. The two
    // intervening omissions belong to the denominator; the final word is unreached.
    expect(result).toMatchObject({ grossWpm: 3, correctWpm: 3, accuracy: 60, graphemes: 17, codePoints: 17 });
    expect(result.review.summary).toMatchObject({ correct: 3, missing: 2, unreached: 1 });
  });

  it("keeps Hindi graphemes, code points and incomplete words as separate quantities", () => {
    const result = analyzePracticeResult("क़लम कि धर्म", "क़लम की धर्", 12_000);
    // क़लम / की / धर् contain 3 / 1 / 2 graphemes before the two spaces.
    // Only क़लम matches. की is assessed and धर् is an unfinished prefix.
    expect(result).toMatchObject({ grossWpm: 6, correctWpm: 3, accuracy: 50, graphemes: 8, codePoints: 10 });
    expect(result.review.summary).toMatchObject({ correct: 1, substitution: 1, incomplete: 1 });
  });

  it("reports an unmeasured subsecond rate and an empty assessed-word denominator", () => {
    expect(analyzePracticeResult("write here", "write", 999)).toMatchObject({ grossWpm: null, correctWpm: null, accuracy: 100 });
    expect(analyzePracticeResult("write here", "", 10_000)).toMatchObject({ grossWpm: 0, correctWpm: 0, accuracy: null });
  });
});

describe("independent policy boundary vectors", () => {
  it("preserves separate scoped SSC full and half categories", () => {
    const formatting = classifySscAuthorityErrors({ expectedText: "Please report.", actualText: "please report", language: "en" });
    expect(formatting).toMatchObject({ fullMistakes: 0, halfMistakes: 2, weightedMistakes: 1, authorityCertified: false });
    const expired = classifySscAuthorityErrors({ expectedText: "one two three", actualText: "one", language: "en", tailPolicy: "count-as-omission" });
    expect(expired).toMatchObject({ fullMistakes: 2, halfMistakes: 0 });
    expect(analyzeTypingWords("one two three", "one").summary.unreached).toBe(2);
  });

  it("checks retained-word RRB arithmetic while retaining provisional classification", () => {
    const profile = EXAM_PROFILES.find(item => item.id === "rrb-ntpc-english")!;
    const words = Array.from({ length: 100 }, (_, index) => `word${index}`);
    const actualText = words.map((word, index) => index % 13 === 1 && index < 80 ? "wrong" : word).join(" ");
    const result = createExamResultSnapshot({ profile, expectedText: words.join(" "), actualText, sourceText: actualText,
      layoutId: "english-qwerty", elapsedSeconds: 600, configuredDurationSeconds: 600, corrections: 0,
      endReason: "expired", attemptId: "rrb-vector", completedAt: "2026-10-11T00:00:00Z", paperNumber: 1, experienceMode: "exam" });
    // Seven full mistakes, five allowed = two penalized. (100 - 20) / 10 = 8.
    expect(result.wordScore).toMatchObject({ typedWords: 100, fullMistakes: 7, allowance: 5, finalMistakes: 2 });
    expect(result.rawMetrics.rrbWpm).toBe(8);
  });

  it("checks DDA and CPCT formulae with explicit distinct measurement units", () => {
    const dda = evaluateDdaDirectSpeed({ post: "jsa-24", language: "en", grossKeyStrokes: 2_100, incorrectWords: 3, countUnit: "source-key-proxy" });
    expect(dda).toMatchObject({ equivalentWords: 420, penaltyEquivalentWords: 30, rawNetWpm: 39, officialQualification: false });
    const cpct = scoreCpctTyping({ language: "hi", correctWords: 45, incorrectWords: 9, elapsedSeconds: 120 });
    expect(cpct).toMatchObject({ grossWords: 54, grossWpm: 27, netWpm: 22.5, targetNwpm: 20, typingThresholdMet: true });
  });

  it("checks RSSB Hindi marks without claiming a native font or complete qualification", () => {
    expect(scoreRssb2024Speed({ language: "hi", correctWords: 144 })).toMatchObject({ marks: 9, speedThresholdMet: true, qualificationScope: "speed-paper-only" });
    expect(scoreRssb2024Speed({ language: "hi", correctWords: 143 })).toMatchObject({ marks: 8.9375, speedThresholdMet: false });
  });
});
