import { describe, expect, it } from "vitest";
import { evaluateDdaDirectSpeed, getDdaDirectFormat, type DdaDirectLanguage, type DdaDirectPost } from "./dda-direct-format";

describe("DDA direct 2025 typed-speed contract", () => {
  it("keeps direct posts separate and reproduces all four source arithmetic examples", () => {
    for (const [post, language, keys, expectedWpm, target] of [
      ["jsa-24", "en", 1950, 34, 35], ["jsa-24", "hi", 1650, 28, 30],
      ["stenographer-d-22", "en", 2200, 39, 40], ["stenographer-d-22", "hi", 1950, 34, 35],
    ] as const) {
      const result = evaluateDdaDirectSpeed({ post, language, grossKeyStrokes: keys, incorrectWords: 5, countUnit: "authority-key-strokes" });
      expect(result.rawNetWpm).toBe(expectedWpm);
      expect(result.targetWpm).toBe(target);
      expect(result.meetsSpeedThreshold).toBe(false);
      expect(result.ignoredMistakes).toBe(0);
      expect(result.officialQualification).toBe(false);
    }
  });
  it("freezes ordinary stages and preserves font, editing and feedback requirements", () => {
    const hindi = getDdaDirectFormat("jsa-24", "hi");
    expect(hindi.stages.map((stage) => stage.durationSeconds)).toEqual([120, 600, 600]);
    expect(hindi.totalDurationSeconds).toBe(1320);
    expect(hindi.eligibleCompensatoryEvaluationSeconds).toBe(900);
    expect(hindi.keyboardLayout).toBe("Remington GAIL");
    expect(hindi.font).toBe("Mangal");
    expect(hindi.editingPolicy).toBe("full");
    expect(hindi.highlightMode).toBe("word");
    expect(hindi.stopOnIncorrectInput).toBe(false);
    expect(hindi.publishedPassageWords).toBeNull();
    expect(getDdaDirectFormat("stenographer-d-22", "en").font).toBe("Times New Roman");
    expect(Object.isFrozen(hindi)).toBe(true);
    expect(Object.isFrozen(hindi.stages)).toBe(true);
    expect(hindi.stages.every(Object.isFrozen)).toBe(true);
  });
  it("does not round a near-threshold score into meeting the target or invent an allowance", () => {
    const result = evaluateDdaDirectSpeed({ post: "jsa-24", language: "en", grossKeyStrokes: 1799, incorrectWords: 1, countUnit: "source-key-proxy" });
    expect(result.rawNetWpm).toBe(34.98);
    expect(result.meetsSpeedThreshold).toBe(false);
    expect(result.penaltyEquivalentWords).toBe(10);
    expect(result.classifierVerified).toBe(false);
    expect(result.countUnit).toBe("source-key-proxy");
    const zero = evaluateDdaDirectSpeed({ post: "jsa-24", language: "en", grossKeyStrokes: 0, incorrectWords: 1, countUnit: "unicode-codepoint-proxy" });
    expect(zero.rawNetWpm).toBe(-1);
  });
  it("rejects ambiguous or malformed imported count inputs", () => {
    const valid = { post: "jsa-24" as const, language: "en" as const, grossKeyStrokes: 1750, incorrectWords: 0, countUnit: "source-key-proxy" as const };
    for (const value of [-1, 0.5, Number.NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => evaluateDdaDirectSpeed({ ...valid, grossKeyStrokes: value })).toThrow();
      expect(() => evaluateDdaDirectSpeed({ ...valid, incorrectWords: value })).toThrow();
    }
    expect(() => getDdaDirectFormat("departmental" as DdaDirectPost, "en")).toThrow();
    expect(() => getDdaDirectFormat("jsa-24", "other" as DdaDirectLanguage)).toThrow();
    expect(() => evaluateDdaDirectSpeed({ ...valid, countUnit: undefined as never })).toThrow();
    expect(() => evaluateDdaDirectSpeed({ ...valid, incorrectWords: Number.MAX_SAFE_INTEGER })).toThrow();
  });
});
