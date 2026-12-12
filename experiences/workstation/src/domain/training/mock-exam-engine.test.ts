import { describe, expect, it } from "vitest";

import {
  applyKeystrokeLimit,
  applyWordLimit,
  calculateRrbTypingScore,
  countWords,
  formatExamText,
  getHighlightSegments,
} from "@/domain/training/mock-exam-engine";

describe("mock exam engine", () => {
  it("formats paragraphs and applies an exact word limit", () => {
    const formatted = formatExamText("First\tline.\n\nSecond line here.", {
      allowParagraphs: false,
      allowTabs: false,
    });
    expect(formatted).toBe("First line. Second line here.");
    expect(applyWordLimit(formatted, true, 3)).toBe("First line. Second");
    expect(countWords(applyWordLimit(formatted, true, 3))).toBe(3);
  });

  it("applies an exact Unicode-safe keystroke limit", () => {
    expect(applyKeystrokeLimit("abc देवनागरी", true, 7)).toBe("abc देव");
    expect(applyKeystrokeLimit("abc ", true, 4)).toBe("abc");
    expect(applyKeystrokeLimit("unchanged", false, 2)).toBe("unchanged");
  });

  it("marks the current letter and incorrect word", () => {
    expect(getHighlightSegments("abcd", "ab", "letter")).toEqual([
      { text: "a", state: "correct", current: false },
      { text: "b", state: "correct", current: false },
      { text: "c", state: "current", current: true },
      { text: "d", state: "pending", current: false },
    ]);
    expect(getHighlightSegments("one two", "one tx", "error-word").find((segment) => segment.text === "two"))
      .toEqual({ text: "two", state: "error", current: true });
  });

  it("ends passage highlighting when an omission is followed by the last correct letter", () => {
    const segments = getHighlightSegments("abcde", "acde", "letter");
    expect(segments.map(segment => segment.state)).toEqual(["correct", "error", "correct", "correct", "correct"]);
    expect(segments.some(segment => segment.current)).toBe(false);
  });

  it("applies the published RRB mistake allowance and ten-word penalty", () => {
    const exact = calculateRrbTypingScore("one two three four five six seven eight nine ten", "one two three four five six seven eight nine ten", 60);
    expect(exact).toMatchObject({ typedWords: 10, fullMistakes: 0, halfMistakes: 0, finalMistakes: 0, wpm: 10 });

    const oneSmallError = calculateRrbTypingScore("one two three four five six seven eight nine ten", "one two thre four five six seven eight nine ten", 60);
    expect(oneSmallError.halfMistakes).toBe(1);
    expect(oneSmallError.finalMistakes).toBe(0);
    expect(oneSmallError.wpm).toBe(10);

    const fullError = calculateRrbTypingScore("one two three four five six seven eight nine ten", "one two wrong four five six seven eight nine ten", 60);
    expect(fullError.fullMistakes).toBe(1);
    expect(fullError.finalMistakes).toBe(0.5);
    expect(fullError.wpm).toBe(5);
  });

  it("bounds the legacy exact-word alignment helper", () => {
    expect(() => calculateRrbTypingScore("a ".repeat(1000), "a ".repeat(1000), 60)).toThrow(/safe exact-alignment budget/u);
    expect(() => calculateRrbTypingScore("x".repeat(60_001), "x", 60)).toThrow(/supported text limit/u);
  });

  it("classifies long one-edit words without quadratic character-distance work", () => {
    const word = "a".repeat(30_000);
    expect(calculateRrbTypingScore(word, `${word}b`, 60)).toMatchObject({ halfMistakes: 1, fullMistakes: 0 });
    expect(calculateRrbTypingScore(word, "b".repeat(30_000), 60)).toMatchObject({ halfMistakes: 0, fullMistakes: 1 });
    expect(calculateRrbTypingScore("ab", "ba", 60)).toMatchObject({ halfMistakes: 0, fullMistakes: 1 });
  });
});
