import { describe, expect, it } from "vitest";
import { commitPracticeInput, createPracticeSession, finishPracticeSession } from "@/application/practice-session";
import { analyzePracticeResult } from "./titan-practice";

function uniqueWords(count: number) {
  return Array.from({ length: count }, (_, index) => `w${index.toString(36).padStart(2, "0")}`);
}

describe("Quantum retained-word score witnesses", () => {
  it("retains the matching suffix after nine consecutive omissions in a long supported passage", () => {
    const words = uniqueWords(1025);
    const omitted = words.slice(500, 509);
    const reference = words.join(" ");
    const typed = [...words.slice(0, 500), ...words.slice(509)].join(" ");
    expect([reference.length, typed.length]).toEqual([4099, 4063]);

    const result = analyzePracticeResult(reference, typed, 60_000);
    // Each retained word is unique and occurs in order. The nine skipped
    // positions are the only edits needed to retain all 1,016 anchors.
    expect(result.review.summary).toEqual({
      correct: 1016, substitution: 0, missing: 9, extra: 0, incomplete: 0, unreached: 0,
    });
    expect(result.review.mistakeWords).toEqual(omitted);
    expect(result.review.rows.at(-1)).toMatchObject({
      kind: "correct", referenceIndex: 1024, typedIndex: 1015,
    });
    // 3 graphemes per retained word, 5 graphemes per practice speed unit.
    expect(result).toMatchObject({ grossWpm: 610, correctWpm: 610, accuracy: 99.1 });
  });

  it("retains the explicit later exact anchor rule on a long passage", () => {
    const prefix = uniqueWords(1024);
    const omitted = ["b", "c", "d", "e", "f", "g", "h", "i"];
    const result = analyzePracticeResult(
      [...prefix, "alpha", ...omitted, "omega", "untouched"].join(" "),
      [...prefix, "alpha", "omega"].join(" "), 60_000,
    );
    // The short cheapest prefix costs one substitution. The documented
    // exact-anchor rule extends it to omega, leaving only the later tail.
    expect(result.review.summary).toEqual({
      correct: 1026, substitution: 0, missing: 8, extra: 0, incomplete: 0, unreached: 1,
    });
    expect(result.review.mistakeWords).toEqual(omitted);
    expect(result.review.rows.at(-1)).toMatchObject({ kind: "unreached", reference: "untouched" });
  });

  it("preserves repeated-word omission priority and adjacent swaps on a certified long path", () => {
    const prefix = uniqueWords(1024);
    const result = analyzePracticeResult(
      [...prefix, "red", "reed", "reed", "blue", "wind", "falls", "today", "untouched"].join(" "),
      [...prefix, "red", "reed", "blue", "falls", "wind", "today"].join(" "), 60_000,
    );
    // The common prefix has unique symbols disjoint from these final words.
    // Removing it cannot increase a path's edit cost, and keeping all its
    // exact pairs maximizes anchors. The remaining optimum costs two edits.
    expect(result.review.rows.slice(-8).map(row => [row.kind, row.reference, row.typed])).toEqual([
      ["correct", "red", "red"],
      ["missing", "reed", ""],
      ["correct", "reed", "reed"],
      ["correct", "blue", "blue"],
      ["substitution", "wind", "falls"],
      ["substitution", "falls", "wind"],
      ["correct", "today", "today"],
      ["unreached", "untouched", ""],
    ]);
    expect(result.review.rows.slice(-4, -2).map(row => row.differences[0].kind)).toEqual(["transposition", "transposition"]);
  });

  it("counts inserted words in accuracy and excludes the untouched reference tail", () => {
    const result = analyzePracticeResult("river bank quiet notes", "river added bank", 60_000);
    expect(result.review.summary).toEqual({
      correct: 2, substitution: 0, missing: 0, extra: 1, incomplete: 0, unreached: 2,
    });
    expect(result.review.rows.map(row => row.kind)).toEqual(["correct", "extra", "correct", "unreached", "unreached"]);
    // 14 typed clusters and 9 on matching words, excluding space.
    expect(result).toMatchObject({ grossWpm: 3, correctWpm: 2, accuracy: 66.7, graphemes: 16, codePoints: 16 });
  });

  it("scores the final corrected answer without penalizing erased mistakes", () => {
    const opened = createPracticeSession(1);
    const first = commitPracticeInput(opened, 1, 100, "Rivwr", null);
    const edited = commitPracticeInput(first, 1, 1900, "River", null);
    const frozen = finishPracticeSession(edited, 1, 30_100, "finished");
    expect(frozen.result).toEqual({ reason: "finished", elapsedMs: 30_000, source: "River" });
    const final = analyzePracticeResult("River goes south", frozen.result!.source, frozen.result!.elapsedMs);
    expect(final).toMatchObject({ grossWpm: 2, correctWpm: 2, accuracy: 100 });
    expect(final.review.mistakeWords).toEqual([]);
    expect(final.review.summary).toMatchObject({ correct: 1, substitution: 0, unreached: 2 });
    expect(finishPracticeSession(frozen, 1, 30_200, "finished")).toBe(frozen);
  });
});
