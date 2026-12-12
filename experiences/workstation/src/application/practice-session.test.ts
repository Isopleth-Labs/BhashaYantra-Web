import { describe, expect, it } from "vitest";
import { cancelPracticeSession, commitPracticeInput, createPracticeSession, finishPracticeSession, samplePracticeSession } from "./practice-session";

describe("practice session lifecycle", () => {
  it("arms only for the first changed source and freezes exactly at the deadline", () => {
    const ready = createPracticeSession(4);
    expect(commitPracticeInput(ready, 4, 3000, "", 30)).toBe(ready);
    const started = commitPracticeInput(ready, 4, 5000, "कि", 30);
    expect(started.clock?.startedAtMs).toBe(5000);
    const edited = commitPracticeInput(started, 4, 34_999, "किताब", 30);
    const expired = commitPracticeInput(edited, 4, 35_000, "किताबें", 30);
    expect(expired.result).toEqual({ reason: "deadline", elapsedMs: 30_000, source: "किताब" });
    expect(finishPracticeSession(expired, 4, 60_000, "finished")).toBe(expired);
    expect(samplePracticeSession(expired, 4, 1)).toBe(expired);
  });

  it("rejects stale commit, finish and timeout after restart", () => {
    const newer = createPracticeSession(5);
    expect(commitPracticeInput(newer, 4, 1000, "stale", 30)).toBe(newer);
    expect(finishPracticeSession(newer, 4, 1000, "finished")).toBe(newer);
    expect(samplePracticeSession(newer, 4, 900_000)).toBe(newer);
    const canceled = cancelPracticeSession(commitPracticeInput(newer, 5, 1000, "ok", null));
    expect(finishPracticeSession(canceled, 5, 4000, "complete")).toBe(canceled);
  });

  it("keeps the monotonic elapsed time through a backward sample and a delayed poll", () => {
    const ready = createPracticeSession(1);
    const running = commitPracticeInput(ready, 1, 3000, "first", 60);
    const later = samplePracticeSession(running, 1, 7030);
    expect(finishPracticeSession(later, 1, 4000, "finished").result?.elapsedMs).toBe(4030);
    expect(samplePracticeSession(later, 1, 100_000).result?.elapsedMs).toBe(60_000);
  });
});
