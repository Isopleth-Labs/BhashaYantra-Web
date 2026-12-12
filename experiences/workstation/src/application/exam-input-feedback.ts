import type { ExamBehavior } from "@/domain/training/exam-behavior";

export type ExamFeedbackEventKind = "key" | "correct" | "error" | "finish" | "tick";
export interface ExamFeedbackEvent { readonly kind: ExamFeedbackEventKind }

export interface ExamInputFeedbackRequest {
  readonly previous: string;
  readonly next: string;
  /** Reference is in the same input/source representation as previous/next. */
  readonly reference: string;
  readonly behavior: Pick<ExamBehavior, "soundMode">;
  readonly soundEnabled: boolean;
  /** Supplied by the accepted physical-event adapter; never inferred from text. */
  readonly acceptedPhysicalKeyEvents?: number;
}

export interface ExamInputFeedback {
  readonly changed: boolean;
  readonly addedUnits: number;
  readonly deletedUnits: number;
  readonly mismatchUnits: number;
  readonly acceptedPhysicalKeyEvents: number;
  readonly correctness: "none" | "correct" | "error";
  readonly events: readonly ExamFeedbackEvent[];
}

function event(kind: ExamFeedbackEventKind): ExamFeedbackEvent { return Object.freeze({ kind }); }

/** Positional learning feedback, not official mistake alignment or score units. */
export function evaluateExamInputFeedback(request: ExamInputFeedbackRequest): ExamInputFeedback {
  const previous = Array.from(request.previous);
  const next = Array.from(request.next);
  const reference = Array.from(request.reference);
  let start = 0;
  while (start < previous.length && start < next.length && previous[start] === next[start]) start += 1;
  let previousEnd = previous.length;
  let nextEnd = next.length;
  while (previousEnd > start && nextEnd > start && previous[previousEnd - 1] === next[nextEnd - 1]) {
    previousEnd -= 1;
    nextEnd -= 1;
  }
  const addedUnits = nextEnd - start;
  const deletedUnits = previousEnd - start;
  const changed = addedUnits > 0 || deletedUnits > 0;
  let mismatchUnits = 0;
  for (let index = start; index < nextEnd; index += 1) if (next[index] !== reference[index]) mismatchUnits += 1;
  const suppliedKeyCount = request.acceptedPhysicalKeyEvents ?? 0;
  const acceptedPhysicalKeyEvents = changed && Number.isSafeInteger(suppliedKeyCount) && suppliedKeyCount >= 0 ? suppliedKeyCount : 0;
  const correctness = addedUnits === 0 ? "none" : mismatchUnits > 0 ? "error" : "correct";
  const events: ExamFeedbackEvent[] = [];
  if (changed && request.soundEnabled && request.behavior.soundMode === "optional") {
    if (acceptedPhysicalKeyEvents > 0) events.push(event("key"));
    if (correctness !== "none") events.push(event(correctness));
  }
  return Object.freeze({ changed, addedUnits, deletedUnits, mismatchUnits, acceptedPhysicalKeyEvents, correctness, events: Object.freeze(events) });
}

/** Caller owns deadline/one-shot guards; this helper never starts audio itself. */
export function getExamLifecycleFeedback(behavior: Pick<ExamBehavior, "soundMode">, soundEnabled: boolean, kind: "finish" | "tick"): readonly ExamFeedbackEvent[] {
  return Object.freeze(soundEnabled && behavior.soundMode === "optional" ? [event(kind)] : []);
}

/** Optional audio/accessibility feedback must never interrupt accepted typing. */
export function dispatchExamFeedbackEvents(events: readonly ExamFeedbackEvent[], notify: (event: ExamFeedbackEvent) => void): void {
  for (const item of events) {
    try { notify(item); } catch { /* A missing/blocked feedback device is not an input failure. */ }
  }
}
