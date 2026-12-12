import { describe, expect, it } from "vitest";
import { CPCT_REFERENCE_SCHEDULE, CPCT_TYPING_CONTRACT, RSSB_2024_PHASE_TWO_MODULES, RSSB_2024_SPEED_CONTRACT, STATE_EXAM_SOURCES,
  getCpctCompletionState, scoreCpctTyping, scoreRssb2024Speed } from "./state-exam-format";

describe("RSSB 2024 source-backed speed paper", () => {
  it("orders both speed papers before both unsupported native efficiency papers", () => {
    expect(RSSB_2024_PHASE_TWO_MODULES.map(item => [item.order, item.language, item.kind])).toEqual([
      [1, "hi", "speed"], [2, "en", "speed"], [3, "hi", "native-efficiency"], [4, "en", "native-efficiency"],
    ]);
    expect(RSSB_2024_PHASE_TWO_MODULES.slice(2).every(item => item.support === "native-not-implemented")).toBe(true);
    expect(RSSB_2024_PHASE_TWO_MODULES.every(item => item.durationSeconds === 600 && item.maximumMarks === 25 && item.standardMinimumMarks === 9)).toBe(true);
  });
  it("calculates the published language-specific marks without another penalty", () => {
    expect(scoreRssb2024Speed({ language: "en", correctWords: 200 })).toMatchObject({ marks: 10, marksPerCorrectWord: 0.05, minimumCorrectWords: 180, speedThresholdMet: true });
    expect(scoreRssb2024Speed({ language: "hi", correctWords: 200 })).toMatchObject({ marks: 12.5, marksPerCorrectWord: 0.0625, minimumCorrectWords: 144, speedThresholdMet: true });
  });
  it("uses raw threshold boundaries and caps the maximum score", () => {
    for (const [language, boundary] of [["en", 180], ["hi", 144]] as const) {
      expect(scoreRssb2024Speed({ language, correctWords: boundary - 1 }).speedThresholdMet).toBe(false);
      expect(scoreRssb2024Speed({ language, correctWords: boundary })).toMatchObject({ marks: 9, speedThresholdMet: true, qualificationScope: "speed-paper-only" });
      expect(scoreRssb2024Speed({ language, correctWords: 1000 }).marks).toBe(25);
      expect(scoreRssb2024Speed({ language, correctWords: 0 }).marks).toBe(0);
    }
  });
  it("never infers a relaxed category threshold silently", () => {
    expect(scoreRssb2024Speed({ language: "en", correctWords: 160 })).toMatchObject({ minimumMarks: 9, thresholdBasis: "source-standard", speedThresholdMet: false });
    expect(scoreRssb2024Speed({ language: "en", correctWords: 160, minimumMarks: 8 })).toMatchObject({ minimumMarks: 8, thresholdBasis: "explicit-practice-override", speedThresholdMet: true });
  });
  it("rejects malformed counters, languages and overrides", () => {
    for (const correctWords of [-1, 0.5, Number.NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => scoreRssb2024Speed({ language: "en", correctWords })).toThrow(RangeError);
    }
    for (const minimumMarks of [-1, 26, Number.NaN, Infinity]) {
      expect(() => scoreRssb2024Speed({ language: "hi", correctWords: 10, minimumMarks })).toThrow(RangeError);
    }
    expect(() => scoreRssb2024Speed({ language: "other" as "en", correctWords: 10 })).toThrow(RangeError);
  });
});

describe("CPCT final retained-word contract", () => {
  it("records the selected official schedule without claiming a complete sitting", () => {
    expect(CPCT_REFERENCE_SCHEDULE.reduce((total, stage) => total + stage.standardSeconds, 0)).toBe(130 * 60);
    expect(CPCT_REFERENCE_SCHEDULE.reduce((total, stage) => total + stage.differentlyAbledSeconds, 0)).toBe(165 * 60);
    expect(CPCT_REFERENCE_SCHEDULE.filter(stage => stage.kind === "typing").map(stage => [stage.language, stage.standardSeconds])).toEqual([["en", 900], ["hi", 900]]);
    expect(CPCT_REFERENCE_SCHEDULE[0].support).toBe("not-implemented");
    expect(CPCT_REFERENCE_SCHEDULE.filter(stage => stage.kind === "mock").every(stage => !stage.scored)).toBe(true);
    expect(Object.isFrozen(CPCT_REFERENCE_SCHEDULE[0])).toBe(true);
  });
  it("uses time taken and excludes wrong words without another deduction", () => {
    expect(scoreCpctTyping({ language: "en", correctWords: 300, incorrectWords: 100, elapsedSeconds: 600 })).toMatchObject({
      grossWords: 400, grossWpm: 40, netWpm: 30, accuracyPercent: 75, scoringSeconds: 600, timeBasis: "elapsed-time", typingThresholdMet: true,
    });
    expect(scoreCpctTyping({ language: "en", correctWords: 300, incorrectWords: 100, elapsedSeconds: 900 }).netWpm).toBe(20);
  });
  it("compares raw English/Hindi targets rather than rounded display rates", () => {
    expect(scoreCpctTyping({ language: "en", correctWords: 299, incorrectWords: 0, elapsedSeconds: 600 }).typingThresholdMet).toBe(false);
    expect(scoreCpctTyping({ language: "hi", correctWords: 200, incorrectWords: 0, elapsedSeconds: 600 })).toMatchObject({ netWpm: 20, typingThresholdMet: true, qualificationScope: "typing-section-only" });
    expect(scoreCpctTyping({ language: "hi", correctWords: 199, incorrectWords: 0, elapsedSeconds: 600 }).typingThresholdMet).toBe(false);
  });
  it("reports an empty run consistently and rejects invalid final timing", () => {
    expect(scoreCpctTyping({ language: "en", correctWords: 0, incorrectWords: 0, elapsedSeconds: 900 })).toMatchObject({ grossWpm: 0, netWpm: 0, accuracyPercent: 0, typingThresholdMet: false });
    for (const elapsedSeconds of [0, -1, Number.NaN, Infinity, Number.MIN_VALUE]) {
      expect(() => scoreCpctTyping({ language: "en", correctWords: 1, incorrectWords: 0, elapsedSeconds })).toThrow(RangeError);
    }
    expect(() => scoreCpctTyping({ language: "en", correctWords: Number.MAX_SAFE_INTEGER, incorrectWords: 1, elapsedSeconds: 10 })).toThrow(RangeError);
  });
  it("does not allow early incomplete submission or repeat reference", () => {
    expect(getCpctCompletionState({ referenceComplete: false, elapsedSeconds: 300 })).toEqual({ manualSubmitAllowed: false, autoSubmitDue: false });
    expect(getCpctCompletionState({ referenceComplete: true, elapsedSeconds: 300 })).toEqual({ manualSubmitAllowed: true, autoSubmitDue: false });
    expect(getCpctCompletionState({ referenceComplete: true, elapsedSeconds: 0 }).manualSubmitAllowed).toBe(false);
    expect(getCpctCompletionState({ referenceComplete: false, elapsedSeconds: 900 })).toEqual({ manualSubmitAllowed: false, autoSubmitDue: true });
    expect(getCpctCompletionState({ referenceComplete: true, elapsedSeconds: 1000 })).toEqual({ manualSubmitAllowed: false, autoSubmitDue: true });
    expect(CPCT_TYPING_CONTRACT.repeatReference).toBe(false);
  });
  it("supports an explicit allotment but rejects invalid completion timing", () => {
    expect(getCpctCompletionState({ referenceComplete: false, elapsedSeconds: 900, allottedSeconds: 1200 }).autoSubmitDue).toBe(false);
    for (const input of [{ referenceComplete: false, elapsedSeconds: -1 }, { referenceComplete: false, elapsedSeconds: Number.NaN },
      { referenceComplete: false, elapsedSeconds: 1, allottedSeconds: 0 }]) {
      expect(() => getCpctCompletionState(input)).toThrow(RangeError);
    }
  });
});

describe("state-exam evidence boundaries", () => {
  it("keeps immutable sources and native/font/normalization limits explicit", () => {
    expect(STATE_EXAM_SOURCES.rssb2024.documentDate).toBe("2024-12-12");
    expect(STATE_EXAM_SOURCES.rssb2024.url).toContain("/storage/guideline_item/1734006440.pdf");
    expect(Object.isFrozen(STATE_EXAM_SOURCES.cpctAssessment)).toBe(true);
    expect(Object.isFrozen(RSSB_2024_PHASE_TWO_MODULES[0])).toBe(true);
    expect(Object.isFrozen(scoreRssb2024Speed({ language: "en", correctWords: 200 }))).toBe(true);
    expect(Object.isFrozen(scoreCpctTyping({ language: "en", correctWords: 10, incorrectWords: 2, elapsedSeconds: 60 }))).toBe(true);
    expect(RSSB_2024_SPEED_CONTRACT.browserHindiLimit).toContain("not the official DevLys");
    expect(RSSB_2024_SPEED_CONTRACT.efficiencyLimit).toContain("not implemented");
    expect(CPCT_TYPING_CONTRACT.countingLimit).toContain("estimates");
    expect(CPCT_TYPING_CONTRACT.mockTimingLimit).toContain("No universal mock phase");
  });
});
