/** Browser-session time uses performance.now(), never callback counts or civil time. */
export interface SessionClock {
  readonly durationMs: number | null;
  readonly accumulatedMs: number;
  readonly startedAtMs: number | null;
  readonly observedAtMs: number;
}

/** Sample when an event is processed, including events queued before expiry. */
export function readTypingEventTime() { return performance.now(); }

function validTime(value: number, fallback = 0) {
  return Number.isFinite(value) ? Math.max(0, value) : fallback;
}

export function startSessionClock(durationSeconds: number | null, nowMs: number): SessionClock {
  const now = validTime(nowMs);
  return Object.freeze({
    durationMs: durationSeconds === null ? null : validTime(durationSeconds) * 1000,
    accumulatedMs: 0, startedAtMs: now, observedAtMs: now,
  });
}

export function readSessionClock(clock: SessionClock, nowMs: number) {
  const now = Math.max(clock.observedAtMs, validTime(nowMs, clock.observedAtMs));
  const runningMs = clock.startedAtMs === null ? 0 : Math.max(0, now - clock.startedAtMs);
  const elapsedMs = clock.durationMs === null
    ? clock.accumulatedMs + runningMs
    : Math.min(clock.durationMs, clock.accumulatedMs + runningMs);
  const remainingMs = clock.durationMs === null ? null : Math.max(0, clock.durationMs - elapsedMs);
  return Object.freeze({
    clock: Object.freeze({ ...clock, observedAtMs: now }),
    elapsedMs, elapsedSeconds: Math.floor(elapsedMs / 1000),
    remainingSeconds: remainingMs === null ? null : Math.ceil(remainingMs / 1000),
    expired: remainingMs === 0,
  });
}

export function pauseSessionClock(clock: SessionClock, nowMs: number): SessionClock {
  const sample = readSessionClock(clock, nowMs);
  return Object.freeze({ ...sample.clock, accumulatedMs: sample.elapsedMs, startedAtMs: null });
}

export function resumeSessionClock(clock: SessionClock, nowMs: number): SessionClock {
  const sample = readSessionClock(clock, nowMs);
  if (clock.startedAtMs !== null || sample.expired) return sample.clock;
  return Object.freeze({ ...sample.clock, startedAtMs: sample.clock.observedAtMs });
}

/** An expired stage can anchor the next stage here instead of extending it by callback delay. */
export function sessionDeadlineMs(clock: SessionClock): number | null {
  return clock.durationMs === null || clock.startedAtMs === null
    ? null : clock.startedAtMs + Math.max(0, clock.durationMs - clock.accumulatedMs);
}
