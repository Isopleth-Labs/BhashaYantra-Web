import { describe, expect, it, vi } from "vitest";

import { EXAM_PROFILES, type ExamProfile } from "@/domain/training/exam-profiles";
import { createExamResultSnapshot, EXAM_RESULT_LIMITS, type ExamResultInput } from "@/domain/training/exam-result";

const baseline = EXAM_PROFILES.find((profile) => profile.id === "general-english")!;
const rrb = EXAM_PROFILES.find((profile) => profile.id === "rrb-ntpc-english")!;
const cpct = EXAM_PROFILES.find((profile) => profile.id === "cpct-english")!;

function result(overrides: Partial<ExamResultInput> = {}) {
  return createExamResultSnapshot({
    profile: baseline, layoutId: "english-qwerty", expectedText: "one two three", actualText: "one two three", sourceText: "one two three",
    elapsedSeconds: 60, configuredDurationSeconds: 300, corrections: 0, endReason: "submitted", attemptId: "attempt-1",
    completedAt: "2026-10-10T05:00:00.000Z", paperNumber: 1, policyVersion: "test-policy-v1", ...overrides,
  });
}

describe("versioned immutable exam results", () => {
  it("evaluates every registered scoring model, including the newly wired direct/state formats", () => {
    for (const profile of EXAM_PROFILES) {
      const text = "word ".repeat(profile.expectedWords || 300).trim();
      const score = result({ profile, layoutId: profile.language === "en" ? "english-qwerty" : "inscript", expectedText: text, actualText: text, sourceText: text,
        elapsedSeconds: profile.durationSeconds, configuredDurationSeconds: profile.durationSeconds, endReason: "expired", experienceMode: "exam" });
      expect(Number.isFinite(score.measuredSpeedRaw), profile.id).toBe(true);
      expect(Object.isFrozen(score)).toBe(true);
    }
  });
  it("uses DDA positional mistakes and a matching practice/rehearsal denominator", () => {
    const dda = EXAM_PROFILES.find(p => p.id === "dda-direct-jsa-english")!;
    const score = result({ profile: dda, expectedText: "one two three", actualText: "one three", sourceText: "one three",
      configuredDurationSeconds: 600, elapsedSeconds: 600, endReason: "expired", experienceMode: "exam" });
    expect(score.wordScore).toMatchObject({ correctWords: 1, incorrectWords: 1, omittedWords: 0, pendingWords: 1 });
    expect(score.ddaEvaluation).toMatchObject({ incorrectWords: 1, ignoredMistakes: 0, officialQualification: false });
    expect(score.wordAlignmentStrategy).toBe("position-locked-word-comparison");
    expect(score.measuredSpeedRaw).toBe(0);
    const text = "word ".repeat(350).trim();
    const assisted = result({ profile: dda, expectedText: text, actualText: text, sourceText: text, elapsedSeconds: 300, configuredDurationSeconds: 600, experienceMode: "practice" });
    expect(assisted.measuredSpeedRaw).toBe((text.length / 5) / 5);
    expect(assisted.timeBasis).toBe("elapsed-time");
  });
  it("reports RSSB marks without turning an individual language into complete exam qualification", () => {
    const rssb = EXAM_PROFILES.find(p => p.id === "rssb-2024-english-speed")!;
    const text = "word ".repeat(180).trim();
    const score = result({ profile: rssb, expectedText: text, actualText: text, sourceText: text, elapsedSeconds: 600, configuredDurationSeconds: 600, endReason: "expired", experienceMode: "exam" });
    expect(score).toMatchObject({ measuredSpeedRaw: 9, requiredSpeed: 9, passed: true });
    expect(score.rssbEvaluation).toMatchObject({ qualificationScope: "speed-paper-only", marks: 9 });
  });
  it("does not qualify source-unverified or unavailable rehearsal environments", () => {
    for (const id of ["bsf-hcm-english", "cbse-jsa-english", "rssb-2024-hindi-speed"]) {
      const profile = EXAM_PROFILES.find(item => item.id === id)!;
      const text = "word ".repeat(500).trim();
      const score = result({ profile, experienceMode: "exam", expectedText: text, actualText: text, sourceText: text,
        elapsedSeconds: profile.durationSeconds, configuredDurationSeconds: profile.durationSeconds, endReason: "expired" });
      expect(score.qualificationEligible).toBe(false); expect(score.passed).toBe(false);
      expect(score.qualificationReasons).toContain(profile.rehearsalUnavailableReason);
    }
  });
  it("uses the same retained Unicode unit for gross and correct equivalent WPM", () => {
    const score = result({ expectedText: "भारत", actualText: "भारत", sourceText: "Hkkjr", layoutId: "classic-hindi" });
    expect(score).toMatchObject({ sourceCodePoints: 5, typedCharacters: 4, correctCharacters: 4, grossWpm: 1, wpm: 1 });
    expect(score.rawMetrics.grossWpm).toBe(0.8);
    expect(score.rawMetrics.wpm).toBe(0.8);
    expect(score.typedGraphemes).toBeLessThan(score.typedCharacters);
    expect(score.measurementNote).toContain("not physical key presses");
  });

  it("records one repeated-letter substitution in the frozen practice result", () => {
    const score = result({ expectedText: "bake cakes", actualText: "bike cakes", sourceText: "bike cakes" });
    expect(score).toMatchObject({
      scoringVersion: "bhashayantra-exam-result-v4",
      correctCharacters: 9,
      substitutedCharacters: 1,
      extraCharacters: 0,
      missingCharacters: 0,
      rawMetrics: { accuracy: 90, wpm: 1.8, grossWpm: 2, kdph: 540 },
    });
  });

  it("distinguishes actual words, Unicode code points and graphemes", () => {
    const score = result({ expectedText: "कि 🙂", actualText: "कि 🙂", sourceText: "mapped-source" });
    expect(score).toMatchObject({ expectedCharacters: 4, typedCharacters: 4, expectedGraphemes: 3, typedGraphemes: 3 });
    expect(score.rawMetrics.actualGrossWpm).toBe(2);
    expect(score.netWpm).toBe(2);
    expect(score.rawMetrics.grossWpm).toBe(0.8);
  });

  it("freezes result, nested review, rates and a copy of profile arrays", () => {
    const rules = ["First rule"];
    const layouts: ("english-qwerty")[] = ["english-qwerty"];
    const profile: ExamProfile = { ...baseline, rules, allowedLayoutIds: layouts };
    const score = result({ profile });
    rules.push("Later change");
    layouts.pop();
    expect(score.profile.rules).toEqual(["First rule"]);
    expect(score.profile.allowedLayoutIds).toEqual(["english-qwerty"]);
    for (const value of [score, score.profile, score.profile.rules, score.profile.allowedLayoutIds, score.rawMetrics, score.wordScore, score.wordReview, score.wordReview[0], score.qualificationReasons]) expect(Object.isFrozen(value)).toBe(true);
    expect(() => { (score as { wpm: number }).wpm = 999; }).toThrow();
    expect(score.completedAt).toBe("2026-10-10T05:00:00.000Z");
    expect(JSON.parse(JSON.stringify(score)).measuredSpeed).toBe(score.measuredSpeed);
  });

  it("does not read a ticking clock or recalculate from later caller mutations", () => {
    const profile = { ...baseline, targetWpm: 1 };
    const score = result({ profile });
    const previous = JSON.stringify(score);
    profile.targetWpm = 999;
    vi.useFakeTimers();
    vi.advanceTimersByTime(60_000);
    expect(JSON.stringify(score)).toBe(previous);
    vi.useRealTimers();
  });

  it("uses scheduled duration for every reference-profile rate", () => {
    const text = "word ".repeat(300).trimEnd();
    const score = result({ profile: rrb, expectedText: text, actualText: text, sourceText: text, configuredDurationSeconds: 600, elapsedSeconds: 60 });
    expect(score).toMatchObject({ timeBasis: "configured-duration", scoringSeconds: 600, netWpm: 30, rrbWpm: 30, measuredSpeed: 30, qualificationEligible: false, passed: false });
    expect(score.qualificationReasons).toContain("The configured reference-profile duration was not completed.");
    expect(score.rawMetrics.kdph).toBe(score.correctCharacters * 6);
  });

  it("lets a baseline practice use actual elapsed time", () => {
    const score = result({ profile: { ...baseline, targetWpm: 2 }, elapsedSeconds: 30 });
    expect(score).toMatchObject({ timeBasis: "elapsed-time", scoringSeconds: 30, measuredSpeedRaw: 5.2, qualificationEligible: true, passed: true });
  });

  it("meets exact five-unit and actual-word WPM thresholds without forgiving a slower response", () => {
    const text = "word ".repeat(22) + "alpha";
    const answer = { expectedText: text, actualText: text, sourceText: text, elapsedSeconds: 46 };

    // 115 code points × 12 / 46 seconds and 23 words × 60 / 46 seconds are both 30 WPM.
    expect(result(answer)).toMatchObject({ measuredSpeedRaw: 30, passed: true });
    const cpctAnswer = { ...answer, profile: cpct, configuredDurationSeconds: 900, experienceMode: "exam" as const, passageCompleted: true };
    expect(result(cpctAnswer)).toMatchObject({ measuredSpeedRaw: 30, passed: true });

    const slower = result({ ...cpctAnswer, elapsedSeconds: 46.001 });
    expect(slower.measuredSpeed).toBe(30);
    expect(slower.measuredSpeedRaw).toBeLessThan(30);
    expect(slower.passed).toBe(false);
  });

  it("never passes a speed or accuracy threshold through display rounding", () => {
    const speed = result({ profile: { ...baseline, targetWpm: 3 }, expectedText: "abcd efgh ijkl mn", actualText: "abcd efgh ijkl mn", sourceText: "abcd efgh ijkl mn", elapsedSeconds: 70 });
    expect(speed.measuredSpeed).toBe(3);
    expect(speed.measuredSpeedRaw).toBeLessThan(3);
    expect(speed.passed).toBe(false);
    const accuracy = result({ profile: { ...baseline, targetWpm: 0, minimumAccuracy: 90 }, expectedText: "a".repeat(100), actualText: "a".repeat(89) + "x".repeat(10), sourceText: "a".repeat(89) + "x".repeat(10) });
    expect(accuracy.accuracy).toBe(90);
    expect(accuracy.rawMetrics.accuracy).toBeLessThan(90);
    expect(accuracy.passed).toBe(false);
  });

  it("never passes an empty or whitespace-only answer even with zero thresholds", () => {
    for (const actualText of ["", "   \n\t"]) {
      const score = result({ profile: { ...baseline, targetWpm: 0, minimumAccuracy: 0 }, actualText, sourceText: actualText });
      expect(score).toMatchObject({ accuracy: 0, passed: false, qualificationEligible: false, inputPresent: false, wpm: 0, netWpm: 0, kdph: 0 });
    }
  });

  it("does not let zero elapsed time or a fabricated expiry skip the duration gate", () => {
    expect(result({ profile: { ...baseline, targetWpm: 0, minimumAccuracy: 0 }, elapsedSeconds: 0 }).passed).toBe(false);
    const score = result({ profile: cpct, elapsedSeconds: 1, configuredDurationSeconds: 900, endReason: "expired" });
    expect(score.qualificationEligible).toBe(false);
  });

  it("marks modified reference configuration as practice-only", () => {
    const score = result({ profile: { ...cpct, targetWpm: 0 }, elapsedSeconds: 900, configuredDurationSeconds: 900, configurationModified: true });
    expect(score).toMatchObject({ configurationModified: true, qualificationEligible: false, passed: false });
    expect(score.qualificationReasons).toContain("Modified settings make this a practice-only configuration.");
    const shorter = result({ profile: cpct, elapsedSeconds: 300, configuredDurationSeconds: 300 });
    expect(shorter.qualificationReasons).toContain("The configured duration differs from the reference profile.");
  });

  it("correctly aligns an omitted word without shifting all following words", () => {
    const score = result({ expectedText: "one two three four", actualText: "one three four", sourceText: "one three four" });
    expect(score.wordReview.map((row) => row.kind)).toEqual(["correct", "omitted", "correct", "correct"]);
    expect(score.wordScore).toMatchObject({ typedWords: 3, correctWords: 3, omittedWords: 1, incorrectWords: 0 });
  });

  it("correctly aligns an extra word and a substitution independently", () => {
    const extra = result({ expectedText: "one two three", actualText: "one extra two three", sourceText: "one extra two three" });
    expect(extra.wordReview.map((row) => row.kind)).toEqual(["correct", "extra", "correct", "correct"]);
    expect(extra.wordScore).toMatchObject({ correctWords: 3, extraWords: 1 });
    const wrong = result({ actualText: "one wrong", sourceText: "one wrong" });
    expect(wrong.wordReview.map((row) => row.kind)).toEqual(["correct", "wrong", "pending"]);
  });

  it("keeps an unfinished reference tail separate from attempted mistakes", () => {
    const score = result({ actualText: "one", sourceText: "one" });
    expect(score).toMatchObject({ accuracy: 100, attemptedMissingCharacters: 0, pendingCharacters: 10 });
    expect(score.wordScore).toMatchObject({ correctWords: 1, fullMistakes: 0, halfMistakes: 0, pendingWords: 2, omittedWords: 0 });
    const repeated = result({ expectedText: "same same", actualText: "same", sourceText: "same" });
    expect(repeated.wordReview.map((row) => row.kind)).toEqual(["correct", "pending"]);
  });

  it("scores CPCT actual-word practice rather than five-character equivalents", () => {
    const text = "encyclopaedia encyclopedia";
    const score = result({ profile: { ...cpct, targetWpm: 2, durationSeconds: 60 }, expectedText: text, actualText: text, sourceText: text, configuredDurationSeconds: 60, elapsedSeconds: 60 });
    expect(score).toMatchObject({ netWpm: 2, measuredSpeedRaw: 2, passed: true });
    expect(score.rawMetrics.wpm).toBeGreaterThan(score.netWpm);
  });
  it("uses elapsed time for a completed CPCT rehearsal but rejects a fabricated early expiry", () => {
    const text = "word ".repeat(30).trim();
    const complete = result({ profile: cpct, experienceMode: "exam", passageCompleted: true, expectedText: text, actualText: text, sourceText: text,
      configuredDurationSeconds: 900, elapsedSeconds: 60 });
    expect(complete).toMatchObject({ timeBasis: "elapsed-time", scoringSeconds: 60, measuredSpeedRaw: 30, qualificationEligible: true, passed: true });
    expect(result({ profile: cpct, experienceMode: "exam", passageCompleted: false, configuredDurationSeconds: 900, elapsedSeconds: 60 }).qualificationEligible).toBe(false);
    const fabricated = result({ profile: cpct, experienceMode: "exam", passageCompleted: true, configuredDurationSeconds: 900, elapsedSeconds: 60, endReason: "expired" });
    expect(fabricated.qualificationReasons).toContain("The expiry reason does not match the allotted CPCT duration.");
  });
  it("scores an amended graduate RRB transcript without requiring the entire reference", () => {
    const expectedText = "word ".repeat(400).trim(); const actualText = "word ".repeat(300).trim();
    const score = result({ profile: rrb, experienceMode: "exam", expectedText, actualText, sourceText: actualText,
      configuredDurationSeconds: 600, elapsedSeconds: 600, endReason: "expired" });
    expect(score).toMatchObject({ passed: true, minimumWordsMet: true, measuredSpeedRaw: 30 });
    expect(score.wordScore.pendingWords).toBe(100);
  });

  it("requires RRB minimum typed words, even when early practice rate would be high", () => {
    const short = result({ profile: { ...rrb, targetWpm: 0 }, configuredDurationSeconds: 600, elapsedSeconds: 600 });
    expect(short).toMatchObject({ minimumWordsMet: false, qualificationEligible: false, passed: false });
    const text = "word ".repeat(300).trimEnd();
    expect(result({ profile: rrb, expectedText: text, actualText: text, sourceText: text, configuredDurationSeconds: 600, elapsedSeconds: 600 }).passed).toBe(true);
  });

  it("uses the five-percent weighted allowance and ten-word excess penalty", () => {
    const expectedText = "one two three four five six seven eight nine ten";
    const full = result({ profile: { ...rrb, expectedWords: 10, durationSeconds: 60, targetWpm: 5 }, expectedText, actualText: expectedText.replace("three", "wrong"), sourceText: expectedText.replace("three", "wrong"), configuredDurationSeconds: 60, elapsedSeconds: 60 });
    expect(full.wordScore).toMatchObject({ fullMistakes: 1, halfMistakes: 0, allowance: 0.5, finalMistakes: 0.5 });
    expect(full).toMatchObject({ rrbWpm: 5, measuredSpeedRaw: 5, passed: true });
    const half = result({ profile: { ...rrb, expectedWords: 10, durationSeconds: 60 }, expectedText, actualText: expectedText.replace("three", "thre"), sourceText: expectedText.replace("three", "thre"), configuredDurationSeconds: 60, elapsedSeconds: 60 });
    expect(half.wordScore).toMatchObject({ fullMistakes: 0, halfMistakes: 1, finalMistakes: 0 });
    expect(half.rrbWpm).toBe(10);
    expect(half.measurementNote).toContain("classification is provisional");
  });

  it("labels and disqualifies bounded approximate alignment for reference profiles", () => {
    const text = "a ".repeat(1_100).trimEnd();
    const score = result({ profile: { ...rrb, expectedWords: 1_100 }, expectedText: text, actualText: text, sourceText: text, elapsedSeconds: 600, configuredDurationSeconds: 600 });
    expect(score).toMatchObject({ wordAlignmentStrategy: "bounded-lookahead", qualificationEligible: false, passed: false });
    expect(score.wordScore.correctWords).toBe(1_100);
    expect(score.qualificationReasons).toContain("The word review used bounded approximate alignment.");
  });

  it("admits Unicode expansion from a permitted twelve-thousand-point layout source", () => {
    const score = result({ expectedText: "कि ".repeat(5_000), actualText: "कि ".repeat(5_000), sourceText: "x".repeat(12_000), layoutId: "inscript" });
    expect(score).toMatchObject({ sourceCodePoints: 12_000, typedCharacters: 15_000, correctCharacters: 15_000 });
  });

  it("rejects non-finite, negative, malformed or unbounded inputs", () => {
    for (const overrides of [{ elapsedSeconds: Number.NaN }, { elapsedSeconds: Number.POSITIVE_INFINITY }, { elapsedSeconds: -1 }, { configuredDurationSeconds: 0 }, { corrections: -1 }, { corrections: 0.5 }, { paperNumber: 0 }, { completedAt: "not-a-date" }, { attemptId: "" }, { policyVersion: " " }, { actualText: "\uD800" }, { actualText: "x".repeat(EXAM_RESULT_LIMITS.actualCodePoints + 1) }, { sourceText: "x".repeat(EXAM_RESULT_LIMITS.sourceCodePoints + 1) }]) expect(() => result(overrides)).toThrow(RangeError);
    expect(() => result({ profile: { ...baseline, targetWpm: Number.NaN } })).toThrow(RangeError);
    expect(() => result({ profile: { ...baseline, scoringModel: "kdph", targetKdph: undefined } })).toThrow(RangeError);
  });

  it("falls back honestly when grapheme segmentation is unavailable", () => {
    const segmenter = Intl.Segmenter;
    Object.defineProperty(Intl, "Segmenter", { value: undefined, configurable: true });
    try { expect(result({ expectedText: "कि", actualText: "कि", sourceText: "ki" })).toMatchObject({ graphemeCountMethod: "code-point-fallback", typedGraphemes: 2 }); }
    finally { Object.defineProperty(Intl, "Segmenter", { value: segmenter, configurable: true }); }
  });
});
