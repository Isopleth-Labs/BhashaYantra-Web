import { describe, expect, it } from "vitest";
import { EXAM_PROFILES } from "./exam-profiles";
import { getExamBehavior, getExamStageAtElapsed } from "./exam-behavior";
import { createExamResultSnapshot, type ExamResultInput } from "./exam-result";
import { expandExamReferenceSource, getEvaluationSeconds } from "./exam-session-runtime";

const profile = EXAM_PROFILES.find(item => item.id === "rrb-ntpc-english")!;
const behavior = getExamBehavior(profile, "exam");
const input: ExamResultInput = { profile, layoutId: "english-qwerty", expectedText: "word ".repeat(300).trim(), actualText: "word ".repeat(300).trim(),
  sourceText: "word ".repeat(300).trim(), configuredDurationSeconds: 600, elapsedSeconds: 600, corrections: 0,
  endReason: "expired", attemptId: "phase-test", completedAt: "2026-10-11T08:00:00Z", paperNumber: 1 };
describe("connected exam-stage accounting", () => {
  it("never scores warm-up or extends evaluation after delayed callbacks", () => {
    expect(getEvaluationSeconds(behavior, 59)).toBe(0);
    expect(getEvaluationSeconds(behavior, 119)).toBe(0);
    expect(getEvaluationSeconds(behavior, 125)).toBe(5);
    expect(getEvaluationSeconds(behavior, 800)).toBe(600);
    expect(getExamStageAtElapsed(behavior, 125).stage.id).toBe("evaluation");
  });
  it("repeats only reference matter without altering the accepted answer", () => {
    expect(expandExamReferenceSource("one two", "one two ", true)).toBe("one two one two");
    expect(expandExamReferenceSource("one two", "one two ", false)).toBe("one two");
    expect(expandExamReferenceSource("", "text", true)).toBe("");
  });
  it("includes the selected reference word count in the RRB minimum", () => {
    const underMinimum = createExamResultSnapshot({ ...input, experienceMode: "exam", minimumReferenceWords: 400 });
    expect(underMinimum).toMatchObject({ minimumWordsMet: false, passed: false });
    expect(underMinimum.qualificationReasons).toContain("The minimum typed-word count is 400, including the selected reference word count. This count check does not independently certify full-reference coverage.");
    expect(createExamResultSnapshot({ ...input, experienceMode: "exam", minimumReferenceWords: 300 })).toMatchObject({ minimumWordsMet: true, passed: true });
  });
  it("separates assisted practice time from locked rehearsal time", () => {
    expect(createExamResultSnapshot({ ...input, experienceMode: "practice", elapsedSeconds: 60 })).toMatchObject({ timeBasis: "elapsed-time", scoringSeconds: 60 });
    expect(createExamResultSnapshot({ ...input, experienceMode: "exam", elapsedSeconds: 60 })).toMatchObject({ timeBasis: "configured-duration", scoringSeconds: 600, passed: false });
  });
});
