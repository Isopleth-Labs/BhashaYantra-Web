import { describe, expect, it } from "vitest";
import { DDA_WORD_FEEDBACK_LIMITS, getDdaWordFeedback } from "./dda-word-feedback";

const lexicalSegments = (expected: string, actual: string, final = false) =>
  getDdaWordFeedback(expected, actual, { final }).segments.filter((segment) => /\S/u.test(segment.text));

describe("DDA positional word feedback", () => {
  it("starts on the first reference word without inventing an attempt", () => {
    const result = getDdaWordFeedback("alpha beta", "");
    expect(result).toMatchObject({ typedWords: 0, committedWords: 0, correctWords: 0, incorrectWords: 0, currentWordIndex: 0, pendingWords: 2, certification: false });
    expect(lexicalSegments("alpha beta", "")).toEqual([
      { text: "alpha", state: "current", current: true },
      { text: "beta", state: "pending", current: false },
    ]);
  });

  it("keeps a valid prefix and an exact active word current, not prematurely green", () => {
    for (const text of ["a", "alph", "alpha"]) {
      expect(lexicalSegments("alpha beta", text)[0]).toEqual({ text: "alpha", state: "current", current: true });
      expect(getDdaWordFeedback("alpha beta", text)).toMatchObject({ typedWords: 1, committedWords: 0, correctWords: 0, incorrectWords: 0, pendingWords: 2 });
    }
  });

  it("shows a wrong active prefix red while retaining the current-word flag", () => {
    for (const text of ["A", "alpX", "alphaa", "beta"]) {
      expect(lexicalSegments("alpha beta", text)[0]).toEqual({ text: "alpha", state: "error", current: true });
      expect(getDdaWordFeedback("alpha beta", text).incorrectWords).toBe(0);
    }
  });

  it("commits on whitespace and advances past correct or incorrect words", () => {
    expect(lexicalSegments("alpha beta gamma", "alpha bet ")).toEqual([
      { text: "alpha", state: "correct", current: false },
      { text: "beta", state: "error", current: false },
      { text: "gamma", state: "current", current: true },
    ]);
    expect(getDdaWordFeedback("alpha beta gamma", "alpha bet ")).toMatchObject({ typedWords: 2, committedWords: 2, correctWords: 1, incorrectWords: 1, currentWordIndex: 2, pendingWords: 1 });
  });

  it("marks out-of-order spelling wrong instead of realigning it", () => {
    expect(getDdaWordFeedback("alpha beta gamma", "beta alpha gamma ")).toMatchObject({ correctWords: 1, incorrectWords: 2, pendingWords: 0 });
    expect(lexicalSegments("alpha beta gamma", "beta alpha gamma ").map((segment) => segment.state)).toEqual(["error", "error", "correct"]);
  });

  it("does not recover a missing word and shift later words into green", () => {
    const result = getDdaWordFeedback("alpha beta gamma delta", "alpha gamma delta ");
    expect(result).toMatchObject({ correctWords: 1, incorrectWords: 2, typedWords: 3, committedWords: 3, pendingWords: 1, currentWordIndex: 3 });
    expect(lexicalSegments("alpha beta gamma delta", "alpha gamma delta ").map((segment) => segment.state)).toEqual(["correct", "error", "error", "current"]);
  });

  it("counts extra words wrong, including an extra trailing final token", () => {
    const result = getDdaWordFeedback("alpha beta", "alpha beta gamma", { final: true });
    expect(result).toMatchObject({ correctWords: 2, incorrectWords: 1, typedWords: 3, committedWords: 3, pendingWords: 0, currentWordIndex: null });
    expect(result.segments.map((segment) => segment.text).join("")).toBe("alpha beta");
    expect(getDdaWordFeedback("alpha beta", "alpha gamma beta ").incorrectWords).toBe(2);
  });

  it("recomputes corrected retained text and reopened words without keeping old errors", () => {
    expect(getDdaWordFeedback("alpha beta", "alXha beta ").incorrectWords).toBe(1);
    expect(getDdaWordFeedback("alpha beta", "alpha beta ")).toMatchObject({ correctWords: 2, incorrectWords: 0 });
    expect(getDdaWordFeedback("alpha beta", "alpha bet")).toMatchObject({ correctWords: 1, committedWords: 1, currentWordIndex: 1, pendingWords: 1 });
    expect(lexicalSegments("alpha beta", "alpha bet")[1]).toEqual({ text: "beta", state: "current", current: true });
    expect(getDdaWordFeedback("alpha beta", "")).toMatchObject({ correctWords: 0, incorrectWords: 0, pendingWords: 2 });
  });

  it("counts a submitted partial final word wrong but does not penalize untyped tail", () => {
    expect(getDdaWordFeedback("alpha beta gamma", "alpha bet", { final: true })).toMatchObject({ correctWords: 1, incorrectWords: 1, typedWords: 2, committedWords: 2, pendingWords: 1, currentWordIndex: null });
    expect(lexicalSegments("alpha beta gamma", "alpha bet", true).map((segment) => segment.state)).toEqual(["correct", "error", "pending"]);
    expect(getDdaWordFeedback("alpha beta gamma", "alpha beta", { final: true })).toMatchObject({ correctWords: 2, incorrectWords: 0, pendingWords: 1 });
    expect(getDdaWordFeedback("alpha beta", "", { final: true })).toMatchObject({ committedWords: 0, incorrectWords: 0, pendingWords: 2, currentWordIndex: null });
  });

  it("preserves every reference separator while answer whitespace only delimits words", () => {
    const expected = " \talpha  beta\r\ngamma\u00a0";
    const result = getDdaWordFeedback(expected, "\nalpha\t\t beta\r\ngamma ");
    expect(result.segments.map((segment) => segment.text).join("")).toBe(expected);
    expect(result).toMatchObject({ correctWords: 3, incorrectWords: 0, committedWords: 3 });
    expect(getDdaWordFeedback("alpha beta", " \t\n")).toMatchObject({ typedWords: 0, committedWords: 0, currentWordIndex: 0 });
  });

  it("declares exact case, punctuation and Unicode representation rather than normalizing them", () => {
    expect(getDdaWordFeedback("Word, café क़ 😀", "word café क़ 😀 ")).toMatchObject({ correctWords: 3, incorrectWords: 1 });
    expect(getDdaWordFeedback("café", "cafe\u0301 ").incorrectWords).toBe(1);
    expect(getDdaWordFeedback("क़", "क़ ").incorrectWords).toBe(1);
    expect(lexicalSegments("😀word", "😀")[0].state).toBe("current");
    expect(getDdaWordFeedback("😀word", "😀word ").correctWords).toBe(1);
    expect(getDdaWordFeedback("one", "one. ").incorrectWords).toBe(1);
  });

  it("handles reference exhaustion and empty-reference extra input explicitly", () => {
    expect(getDdaWordFeedback("alpha", "alpha ")).toMatchObject({ correctWords: 1, currentWordIndex: 1, pendingWords: 0 });
    expect(getDdaWordFeedback("alpha", "alpha extra").segments.every((segment) => !segment.current)).toBe(true);
    expect(getDdaWordFeedback("", "extra ")).toMatchObject({ correctWords: 0, incorrectWords: 1, pendingWords: 0, currentWordIndex: 1 });
    expect(getDdaWordFeedback("", "").segments).toEqual([]);
  });

  it("deeply freezes the snapshot, individual segments and caveats", () => {
    const result = getDdaWordFeedback("alpha beta", "alpha ");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.segments)).toBe(true);
    expect(result.segments.every(Object.isFrozen)).toBe(true);
    expect(Object.isFrozen(result.notes)).toBe(true);
    expect(result.notes.join(" ")).toContain("not certified");
    expect(() => (result.segments as unknown[]).push({})).toThrow();
  });

  it("rejects invalid values, malformed Unicode and malformed options without truncating", () => {
    for (const text of [null, undefined, 123, [], {}, "\uD800", "\uDC00", "a\uD800b", "\uD800\uD800\uDC00"]) {
      expect(() => getDdaWordFeedback(text as string, "")).toThrow(RangeError);
      expect(() => getDdaWordFeedback("", text as string)).toThrow(RangeError);
    }
    for (const options of [null, [], true, { final: 1 }, { final: "true" }]) {
      expect(() => getDdaWordFeedback("", "", options as never)).toThrow(RangeError);
    }
  });

  it("accepts exact character/word boundaries and rejects one beyond each budget", () => {
    const boundary = "a".repeat(DDA_WORD_FEEDBACK_LIMITS.utf16Units);
    expect(getDdaWordFeedback(boundary, boundary, { final: true }).correctWords).toBe(1);
    expect(() => getDdaWordFeedback(`${boundary}a`, "")).toThrow(RangeError);
    expect(() => getDdaWordFeedback("", `${boundary}a`)).toThrow(RangeError);
    const wordBoundary = `${"a ".repeat(DDA_WORD_FEEDBACK_LIMITS.words)}`;
    expect(getDdaWordFeedback(wordBoundary, wordBoundary).correctWords).toBe(DDA_WORD_FEEDBACK_LIMITS.words);
    expect(() => getDdaWordFeedback(`${wordBoundary}a`, "")).toThrow(RangeError);
    expect(() => getDdaWordFeedback("", `${wordBoundary}a`)).toThrow(RangeError);
  });
});
