import { describe, expect, it } from "vitest";
import { EXAM_PROFILES } from "./exam-profiles";
import { getExamBehavior, getExamStageAtElapsed, getMinimumExamEditOffset, isExamBehaviorEditAllowed, isExamInputRangeAllowed } from "./exam-behavior";

const rrb = EXAM_PROFILES.find((profile) => profile.id === "rrb-ntpc-english")!;
const baseline = EXAM_PROFILES.find((profile) => profile.id === "general-english")!;

describe("exam behavior contract", () => {
  it("covers every profile without changing fonts or layout requirements", () => {
    for (const profile of EXAM_PROFILES) {
      for (const mode of ["practice", "exam"] as const) {
        const behavior = getExamBehavior(profile, mode);
        expect(behavior.stages.at(-1)?.durationSeconds).toBe(profile.durationSeconds);
        expect(Object.isFrozen(behavior)).toBe(true);
        expect(Object.isFrozen(behavior.stages)).toBe(true);
      }
    }
  });
  it("separates optional learning aids from strict rehearsal choices", () => {
    const practice = getExamBehavior(rrb, "practice", { editingPolicy: "current-and-previous-word", highlightMode: "error-word", showLiveStats: false });
    expect(practice.editingPolicy).toBe("current-and-previous-word");
    expect(practice.highlightMode).toBe("error-word");
    expect(practice.showLiveStats).toBe(false);
    expect(practice.soundMode).toBe("optional");
    expect(practice.allowPause).toBe(true);
    expect(practice.stages).toHaveLength(1);
    const strict = getExamBehavior(rrb, "exam", { editingPolicy: "full", highlightMode: "letter", showLiveStats: true });
    expect(strict.editingPolicy).toBe("disabled");
    expect(strict.highlightMode).toBe("none");
    expect(strict.showLiveStats).toBe(false);
    expect(strict.soundMode).toBe("muted");
    expect(strict.allowPause).toBe(false);
    expect(strict.passageCompletion).toBe("repeat-until-deadline");
    expect(strict.verifiedBehaviorFacts).toHaveLength(2);
  });
  it("does not promote an unreviewed editing choice to official behavior", () => {
    const strict = getExamBehavior(baseline, "exam");
    expect(strict.verifiedBehaviorFacts).toEqual([]);
    expect(strict.notes.some((note) => note.includes("local practice choice"))).toBe(true);
    expect(strict.passageCompletion).toBe("stop");
  });
  it("uses finite fallback durations for malformed imported profiles", () => {
    expect(getExamBehavior({ ...baseline, durationSeconds: Number.NaN }, "exam").stages[0].durationSeconds).toBe(300);
  });
  it("keeps printed BSF/CBSE patterns distinct from guided on-screen practice", () => {
    for (const id of ["bsf-hcm-english", "bsf-hcm-hindi", "cbse-jsa-english", "cbse-jsa-hindi"]) {
      const strict = getExamBehavior({ ...baseline, id }, "exam");
      expect(strict.presentation).toBe("printed");
      expect(strict.autoScroll).toBe(false);
      expect(strict.highlightMode).toBe("none");
      expect(strict.verifiedBehaviorFacts).toEqual([]);
      expect(strict.notes.some((note) => note.includes("not an authenticated past paper"))).toBe(true);
      expect(getExamBehavior({ ...baseline, id }, "practice").presentation).toBe("screen");
    }
    expect(getExamBehavior(baseline, "practice", { editingPolicy: "current-and-previous-word" }).presentation).toBe("word-buffer");
  });
});

describe("absolute phase timing", () => {
  const behavior = getExamBehavior(rrb, "exam");
  it("uses exact warm-up/break/evaluation boundaries", () => {
    expect(getExamStageAtElapsed(behavior, 0)).toMatchObject({ index: 0, elapsedSeconds: 0, remainingSeconds: 60, ended: false });
    expect(getExamStageAtElapsed(behavior, 59.999).stage.id).toBe("warmup");
    expect(getExamStageAtElapsed(behavior, 60)).toMatchObject({ index: 1, startedAtSeconds: 60, elapsedSeconds: 0, remainingSeconds: 60 });
    expect(getExamStageAtElapsed(behavior, 120)).toMatchObject({ index: 2, startedAtSeconds: 120, elapsedSeconds: 0, remainingSeconds: 600 });
    expect(getExamStageAtElapsed(behavior, 720)).toMatchObject({ index: 2, elapsedSeconds: 600, remainingSeconds: 0, ended: true });
    expect(behavior.stages[0].scored).toBe(false);
    expect(behavior.stages[1].inputEnabled).toBe(false);
    expect(behavior.stages[2].scored).toBe(true);
  });
  it("catches up a delayed tick and clamps invalid/negative/infinite elapsed", () => {
    expect(getExamStageAtElapsed(behavior, 144)).toMatchObject({ index: 2, elapsedSeconds: 24, totalDurationSeconds: 720 });
    expect(getExamStageAtElapsed(behavior, -4).elapsedSeconds).toBe(0);
    expect(getExamStageAtElapsed(behavior, Number.NaN).elapsedSeconds).toBe(0);
    expect(getExamStageAtElapsed(behavior, -Infinity).elapsedSeconds).toBe(0);
    expect(getExamStageAtElapsed(behavior, Infinity).ended).toBe(true);
  });
  it("keeps UG and DDA trial/break durations distinct from amended graduate RRB", () => {
    const ug = getExamBehavior(EXAM_PROFILES.find(p => p.id === "rrb-ntpc-ug-english")!, "exam");
    expect(ug.stages.map(stage => stage.durationSeconds)).toEqual([60, 300, 600]);
    const dda = getExamBehavior(EXAM_PROFILES.find(p => p.id === "dda-direct-jsa-english")!, "exam");
    expect(dda.stages.map(stage => stage.durationSeconds)).toEqual([120, 600, 600]);
    expect(dda.highlightMode).toBe("error-word");
    expect(dda.editingPolicy).toBe("full");
    expect(dda.soundMode).toBe("muted");
    expect(dda.autoScroll).toBe(true);
    expect(getExamStageAtElapsed(dda, 720).stage.scored).toBe(true);
  });
  it("rejects an invalid phase plan instead of running a never-ending timer", () => {
    expect(() => getExamStageAtElapsed({ stages: [] }, 0)).toThrow();
    expect(() => getExamStageAtElapsed({ stages: [{ ...behavior.stages[0], durationSeconds: 0 }] }, 0)).toThrow();
    expect(() => getExamStageAtElapsed({ stages: [{ ...behavior.stages[0], durationSeconds: Infinity }] }, 0)).toThrow();
  });
});

describe("content and selection editing policy", () => {
  it("locks current-word completed prefixes including multi-character separators", () => {
    for (const separator of [" ", "\t", "\n", "\r\n", "  "]) {
      const previous = `one${separator}two`;
      expect(getMinimumExamEditOffset(previous, "current-word")).toBe(3 + separator.length);
      expect(isExamBehaviorEditAllowed(previous, `one${separator}tw`, "current-word")).toBe(true);
      expect(isExamBehaviorEditAllowed(previous, `ONE${separator}two`, "current-word")).toBe(false);
      expect(isExamBehaviorEditAllowed(`one${separator}`, "one", "current-word")).toBe(false);
    }
  });
  it("allows reopening only the immediately previous word", () => {
    expect(getMinimumExamEditOffset("one two three", "current-and-previous-word")).toBe(4);
    expect(getMinimumExamEditOffset("one two ", "current-and-previous-word")).toBe(4);
    expect(getMinimumExamEditOffset("one ", "current-and-previous-word")).toBe(0);
    expect(isExamBehaviorEditAllowed("one two three", "one t", "current-and-previous-word")).toBe(true);
    expect(isExamBehaviorEditAllowed("one two three", "ONE two three", "current-and-previous-word")).toBe(false);
    expect(isExamBehaviorEditAllowed("one two ", "one t", "current-and-previous-word")).toBe(true);
  });
  it("keeps append-only controls effective across replacement/cut/composition paths", () => {
    expect(isExamBehaviorEditAllowed("क ख", "क ख ग", "disabled")).toBe(true);
    expect(isExamBehaviorEditAllowed("क ख", "क घ", "disabled")).toBe(false);
    expect(isExamBehaviorEditAllowed("one", "on", "full", false)).toBe(false);
    expect(isExamBehaviorEditAllowed("one", "", "full")).toBe(true);
    expect(isExamInputRangeAllowed("one", 2, 3, "disabled")).toBe(false);
    expect(isExamInputRangeAllowed("one", 3, 3, "disabled")).toBe(true);
  });
  it("rejects malformed selection ranges and split surrogate pairs", () => {
    expect(isExamInputRangeAllowed("a😀b", 2, 2, "full")).toBe(false);
    expect(isExamInputRangeAllowed("a😀b", 1, 3, "full")).toBe(true);
    for (const [start, end] of [[-1, 0], [3, 1], [0, 5], [NaN, 1], [0.5, 1]]) expect(isExamInputRangeAllowed("one", start, end, "full")).toBe(false);
  });
});
