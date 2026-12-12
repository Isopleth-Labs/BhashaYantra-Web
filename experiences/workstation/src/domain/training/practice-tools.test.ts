import { describe, expect, it } from "vitest";
import { listExamPapers } from "./exam-paper-catalog";
import { createMistakePractice, createPracticeExcerpt, getDailyPracticePaper } from "./practice-tools";

describe("practice excerpts", () => {
  it("normalizes whitespace and keeps a fixed whole-word prefix", () => {
    expect(createPracticeExcerpt("  one\ntwo   three ", "words", 2)).toEqual({ text: "one two", wordCount: 2, unicodeCodePoints: 7, shortened: true });
    expect(createPracticeExcerpt("one two", "words", 0).shortened).toBe(false);
    expect(createPracticeExcerpt("", "words", 100).wordCount).toBe(0);
  });
  it("never splits a Hindi cluster or an astral code point", () => {
    expect(createPracticeExcerpt("कि घर", "unicode-codepoints", 1).text).toBe("");
    expect(createPracticeExcerpt("कि घर", "unicode-codepoints", 2).text).toBe("कि");
    expect(createPracticeExcerpt("😀 x", "unicode-codepoints", 1).text).toBe("😀");
  });
  it("rejects invalid lengths and oversized references instead of allocating unbounded text", () => {
    for (const limit of [-1, NaN, Infinity, 1.5, 12_001]) expect(() => createPracticeExcerpt("x", "words", limit)).toThrow();
    expect(() => createPracticeExcerpt("x".repeat(12_001), "words", 100)).toThrow();
    for (const text of ["\uD800", "\uDC00", "one\u0000two", "one\u0085two"]) expect(() => createPracticeExcerpt(text, "words", 100)).toThrow();
  });
});

describe("mistake-to-practice loop", () => {
  it("uses unique expected mistakes in order, excluding correct, extra and pending words", () => {
    const review = Object.freeze([
      { kind: "correct" as const, expected: "correct", actual: "correct" },
      { kind: "wrong" as const, expected: "Capital,", actual: "capital" },
      { kind: "pending" as const, expected: "unreached" },
      { kind: "extra" as const, actual: "bad" },
      { kind: "omitted" as const, expected: "छात्र" },
      { kind: "wrong" as const, expected: "Capital,", actual: "other" },
    ]);
    expect(createMistakePractice(review)).toEqual({ text: "Capital, छात्र Capital, छात्र", wordCount: 4, uniqueWords: 2 });
    expect(review[1].actual).toBe("capital");
  });
  it("has no drill for a fully corrected answer and stays inside custom-input limits", () => {
    expect(createMistakePractice([{ kind: "correct", expected: "fine", actual: "fine" }]).text).toBe("");
    const review = Array.from({ length: 80 }, (_, n) => ({ kind: "wrong" as const, expected: String(n) + "x".repeat(95), actual: "x" }));
    const drill = createMistakePractice(review);
    expect(drill.uniqueWords).toBe(40);
    expect(Array.from(drill.text).length).toBeLessThanOrEqual(5_000);
    expect(drill.text.endsWith("x")).toBe(true);
  });
  it("fits the native textarea UTF-16 limit without cutting an astral word", () => {
    const words = Array.from({ length: 40 }, (_, n) => `${n}${"😀".repeat(48)}`);
    const drill = createMistakePractice(words.map(expected => ({ kind: "wrong", expected, actual: "x" })));
    expect(drill.text.length).toBeLessThanOrEqual(5_000);
    expect(drill.text.split(" ").every(word => words.includes(word))).toBe(true);
    expect(drill.uniqueWords).toBe(new Set(drill.text.split(" ")).size);
  });
});

describe("daily original practice rotation", () => {
  it("is deterministic, moves on consecutive days and returns real short sets", () => {
    const papers = listExamPapers("general-english");
    const today = getDailyPracticePaper(papers, "2026-11-05");
    expect(today?.length).toBe("short");
    expect(getDailyPracticePaper([...papers].reverse(), "2026-11-05")?.id).toBe(today?.id);
    expect(getDailyPracticePaper(papers, "2026-11-06")?.id).not.toBe(today?.id);
    expect(getDailyPracticePaper([], "2026-11-05")).toBeUndefined();
    expect(() => getDailyPracticePaper(papers, "2026-02-30")).toThrow();
    expect(() => getDailyPracticePaper([], "2026-02-30")).toThrow();
    expect(getDailyPracticePaper(papers, "1960-01-01")).toBeDefined();
  });
});
