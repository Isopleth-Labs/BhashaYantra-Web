import { describe, expect, it } from "vitest";

import { pauseSessionClock, readSessionClock, resumeSessionClock, sessionDeadlineMs, startSessionClock } from "./session-clock";

describe("browser session clock", () => {
  it("measures elapsed time and rounds only the visible seconds", () => {
    const clock = startSessionClock(3, 100);
    expect(readSessionClock(clock, 1_351)).toMatchObject({
      elapsedMs: 1_251, elapsedSeconds: 1, remainingSeconds: 2, expired: false,
    });
    expect(sessionDeadlineMs(clock)).toBe(3_100);
  });

  it("expires after a suspended tab without counting missed callbacks", () => {
    const clock = startSessionClock(60, 2_000);
    expect(readSessionClock(clock, 182_000)).toMatchObject({
      elapsedMs: 60_000, elapsedSeconds: 60, remainingSeconds: 0, expired: true,
    });
  });

  it("anchors later stages to their original deadlines after a delayed countdown", () => {
    const countdown = startSessionClock(3, 100);
    const dictation = startSessionClock(60, sessionDeadlineMs(countdown)!);
    const transcription = startSessionClock(120, sessionDeadlineMs(dictation)!);
    expect(readSessionClock(dictation, 75_100).expired).toBe(true);
    expect(readSessionClock(transcription, 75_100)).toMatchObject({
      elapsedMs: 12_000, remainingSeconds: 108, expired: false,
    });
    expect(readSessionClock(transcription, 300_100).expired).toBe(true);
  });

  it("preserves subsecond elapsed time while practice is paused and resumed", () => {
    const paused = pauseSessionClock(startSessionClock(10, 100), 1_350);
    expect(readSessionClock(paused, 100_000).elapsedMs).toBe(1_250);
    expect(sessionDeadlineMs(paused)).toBeNull();
    const resumed = resumeSessionClock(paused, 100_000);
    expect(sessionDeadlineMs(resumed)).toBe(108_750);
    expect(readSessionClock(resumed, 101_125)).toMatchObject({ elapsedMs: 2_375, remainingSeconds: 8 });
  });

  it("does not restart a running or expired clock on repeated resume", () => {
    const running = startSessionClock(2, 500);
    expect(sessionDeadlineMs(resumeSessionClock(running, 1_000))).toBe(2_500);
    const expired = pauseSessionClock(running, 5_000);
    expect(resumeSessionClock(expired, 10_000).startedAtMs).toBeNull();
    expect(readSessionClock(expired, 20_000).expired).toBe(true);
  });

  it("keeps observed time monotonic without mutating an earlier sample", () => {
    const clock = startSessionClock(10, 100);
    const later = readSessionClock(clock, 2_600);
    expect(readSessionClock(later.clock, 200).elapsedMs).toBe(2_500);
    expect(readSessionClock(later.clock, Number.NaN).elapsedMs).toBe(2_500);
    expect(clock.observedAtMs).toBe(100);
    expect(Object.isFrozen(later.clock)).toBe(true);
  });

  it("supports untimed practice and rejects invalid numeric time", () => {
    expect(readSessionClock(startSessionClock(null, 100), 2_600)).toMatchObject({
      elapsedMs: 2_500, remainingSeconds: null, expired: false,
    });
    expect(sessionDeadlineMs(startSessionClock(null, 100))).toBeNull();
    expect(readSessionClock(startSessionClock(Number.NaN, Number.POSITIVE_INFINITY), -1)).toMatchObject({ elapsedMs: 0, expired: true });
  });
});
