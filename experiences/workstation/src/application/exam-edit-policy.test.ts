import { describe, expect, it } from "vitest";
import { isCurrentExamInput, isExamEditAllowed } from "./exam-edit-policy";

describe("exam edits across all input paths", () => {
  it("rejects late composing/input events after finish, pause or reset", () => {
    expect(isCurrentExamInput("running", 3, 3, true)).toBe(true);
    for (const status of ["ready", "paused", "submitted", "expired"] as const) {
      expect(isCurrentExamInput(status, 3, 3, true)).toBe(false);
    }
    expect(isCurrentExamInput("running", 2, 3, true)).toBe(false);
    expect(isCurrentExamInput("running", 3, 3, false)).toBe(false);
  });
  it("requires a new editor epoch after pause even when the session resumes", () => {
    const beforePause = 3;
    const afterPause = beforePause + 1;
    expect(isCurrentExamInput("paused", beforePause, afterPause, false)).toBe(false);
    expect(isCurrentExamInput("running", beforePause, afterPause, false)).toBe(false);
    expect(isCurrentExamInput("running", afterPause, afterPause, true)).toBe(true);
  });
  it("allows only appending when correction is disabled", () => {
    expect(isExamEditAllowed("one", "one two", "disabled", false)).toBe(true);
    for (const replacement of ["on", "two", "oXne", ""]) {
      expect(isExamEditAllowed("one", replacement, "disabled", true)).toBe(false);
    }
  });
  it("locks every completed word across spaces, tabs and paragraphs", () => {
    for (const separator of [" ", "\t", "\n", "\r\n"]) {
      expect(isExamEditAllowed(`one${separator}two`, `one${separator}tw`, "current-word", true)).toBe(true);
      expect(isExamEditAllowed(`one${separator}two`, `ONE${separator}two`, "current-word", true)).toBe(false);
      expect(isExamEditAllowed(`one${separator}two`, "one", "current-word", true)).toBe(false);
      expect(isExamEditAllowed(`one${separator}`, "one", "current-word", true)).toBe(false);
    }
  });
  it("allows flexible practice changes without erasing a locked prefix", () => {
    expect(isExamEditAllowed("one two", "", "full", true)).toBe(true);
    expect(isExamEditAllowed("क ख", "क घ", "current-word", true)).toBe(true);
    expect(isExamEditAllowed("क ख", "ग ख", "current-word", true)).toBe(false);
  });
});
