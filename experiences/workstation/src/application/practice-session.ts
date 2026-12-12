import { readSessionClock, startSessionClock, type SessionClock } from "./session-clock";

type EndReason = "deadline" | "complete" | "finished";

export interface PracticeSession {
  readonly generation: number;
  readonly source: string;
  readonly clock: SessionClock | null;
  readonly result: { readonly reason: EndReason; readonly elapsedMs: number; readonly source: string } | null;
  readonly canceled: boolean;
}

export function createPracticeSession(generation: number): PracticeSession {
  return { generation, source: "", clock: null, result: null, canceled: false };
}

export function cancelPracticeSession(session: PracticeSession): PracticeSession {
  return session.result ? session : { ...session, canceled: true };
}

/** Deadline is inclusive. A delayed event freezes the previously accepted source. */
export function samplePracticeSession(session: PracticeSession, generation: number, now: number): PracticeSession {
  if (session.generation !== generation || session.canceled || session.result || !session.clock) return session;
  const sample = readSessionClock(session.clock, now);
  const result = sample.expired ? Object.freeze({ reason: "deadline" as const, elapsedMs: sample.elapsedMs, source: session.source }) : null;
  return sample.clock.observedAtMs === session.clock.observedAtMs && !result ? session : { ...session, clock: sample.clock, result };
}

export function commitPracticeInput(session: PracticeSession, generation: number, now: number, source: string, duration: number | null): PracticeSession {
  const sampled = samplePracticeSession(session, generation, now);
  if (sampled.generation !== generation || sampled.canceled || sampled.result || sampled.source === source) return sampled;
  return { ...sampled, source, clock: sampled.clock ?? startSessionClock(duration, now) };
}

export function finishPracticeSession(session: PracticeSession, generation: number, now: number, reason: Exclude<EndReason, "deadline">): PracticeSession {
  const sampled = samplePracticeSession(session, generation, now);
  if (sampled.generation !== generation || sampled.canceled || sampled.result || !sampled.clock) return sampled;
  const { elapsedMs } = readSessionClock(sampled.clock, now);
  return { ...sampled, result: Object.freeze({ reason, elapsedMs, source: sampled.source }) };
}
