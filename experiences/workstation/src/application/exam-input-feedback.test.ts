import { describe, expect, it } from "vitest";
import { dispatchExamFeedbackEvents, evaluateExamInputFeedback, getExamLifecycleFeedback } from "./exam-input-feedback";

const request = { previous: "", next: "a", reference: "abc", behavior: { soundMode: "optional" as const }, soundEnabled: true, acceptedPhysicalKeyEvents: 1 };

describe("accepted exam input feedback", () => {
  it("reports correct/error input and user-opted-in audio events", () => {
    expect(evaluateExamInputFeedback(request)).toMatchObject({ changed: true, addedUnits: 1, deletedUnits: 0, mismatchUnits: 0, acceptedPhysicalKeyEvents: 1, correctness: "correct", events: [{ kind: "key" }, { kind: "correct" }] });
    expect(evaluateExamInputFeedback({ ...request, next: "z" })).toMatchObject({ mismatchUnits: 1, correctness: "error", events: [{ kind: "key" }, { kind: "error" }] });
  });
  it("does not derive physical key counts from multi-codepoint mapped/composed input", () => {
    expect(evaluateExamInputFeedback({ ...request, next: "क्ष", reference: "क्ष" })).toMatchObject({ addedUnits: 3, acceptedPhysicalKeyEvents: 1, correctness: "correct" });
    expect(evaluateExamInputFeedback({ ...request, next: "😀", reference: "😀", acceptedPhysicalKeyEvents: 0 })).toMatchObject({ addedUnits: 1, acceptedPhysicalKeyEvents: 0, events: [{ kind: "correct" }] });
    expect(evaluateExamInputFeedback({ ...request, acceptedPhysicalKeyEvents: undefined }).acceptedPhysicalKeyEvents).toBe(0);
  });
  it("classifies replacement and deletion independently from retained text length", () => {
    expect(evaluateExamInputFeedback({ ...request, previous: "axc", next: "abc" })).toMatchObject({ addedUnits: 1, deletedUnits: 1, mismatchUnits: 0, correctness: "correct" });
    expect(evaluateExamInputFeedback({ ...request, previous: "ab", next: "a" })).toMatchObject({ addedUnits: 0, deletedUnits: 1, correctness: "none", events: [{ kind: "key" }] });
    expect(evaluateExamInputFeedback({ ...request, previous: "a", next: "a" })).toMatchObject({ changed: false, acceptedPhysicalKeyEvents: 0, events: [] });
  });
  it("keeps strict exam sound muted even if user preference is enabled", () => {
    expect(evaluateExamInputFeedback({ ...request, behavior: { soundMode: "muted" } }).events).toEqual([]);
    expect(evaluateExamInputFeedback({ ...request, soundEnabled: false }).events).toEqual([]);
    expect(getExamLifecycleFeedback({ soundMode: "muted" }, true, "finish")).toEqual([]);
    expect(getExamLifecycleFeedback(request.behavior, false, "tick")).toEqual([]);
    expect(getExamLifecycleFeedback(request.behavior, true, "finish")).toEqual([{ kind: "finish" }]);
  });
  it("sanitizes impossible supplied physical key event counts", () => {
    for (const count of [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) expect(evaluateExamInputFeedback({ ...request, acceptedPhysicalKeyEvents: count }).acceptedPhysicalKeyEvents).toBe(0);
  });
  it("contains a feedback callback failure without swallowing accepted input", () => {
    const observed: string[] = [];
    dispatchExamFeedbackEvents([{ kind: "key" }, { kind: "error" }], (item) => {
      observed.push(item.kind);
      if (item.kind === "key") throw new Error("Audio unavailable");
    });
    expect(observed).toEqual(["key", "error"]);
  });
});
