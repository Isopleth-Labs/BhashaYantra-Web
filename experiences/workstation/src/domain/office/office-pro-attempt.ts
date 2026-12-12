import { readSessionClock, startSessionClock } from "@/application/session-clock";

export interface OfficeAttemptIdentity {
  readonly id: string;
  readonly taskId: string;
  readonly policyVersion: string;
  readonly durationSeconds: number | null;
}

export interface OfficeAttemptResult<State, Score> extends OfficeAttemptIdentity {
  readonly finishReason: "submitted" | "time";
  readonly elapsedMs: number;
  readonly state: State;
  readonly score: Score;
}

function freezeSnapshot<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freezeSnapshot(child);
    Object.freeze(value);
  }
  return value;
}

/** One local attempt owns its deadline and the last accepted editor snapshot. */
export function createOfficeAttempt<State, Score>(
  identity: OfficeAttemptIdentity,
  initialState: State,
  nowMs: number,
  assess: (state: State, elapsedMs: number) => Score,
) {
  let clock = startSessionClock(identity.durationSeconds, nowMs);
  let current = initialState;
  let result: OfficeAttemptResult<State, Score> | null = null;

  function read(now: number) {
    const sample = readSessionClock(clock, now);
    clock = sample.clock;
    return sample;
  }

  return {
    read,
    getState: () => current,
    replace(next: State, now: number) {
      if (result || read(now).expired) return false;
      current = next;
      return true;
    },
    finish(now: number): OfficeAttemptResult<State, Score> {
      if (result) return result;
      const time = read(now);
      const state = freezeSnapshot(structuredClone(current));
      result = freezeSnapshot({
        ...identity,
        finishReason: time.expired ? "time" : "submitted",
        elapsedMs: time.elapsedMs,
        state,
        score: assess(state, time.elapsedMs),
      });
      current = state;
      return result;
    },
  };
}
