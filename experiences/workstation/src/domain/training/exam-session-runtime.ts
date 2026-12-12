import type { ExamBehavior } from "./exam-behavior";

export function getEvaluationSeconds(behavior: Pick<ExamBehavior, "stages">, totalElapsedSeconds: number) {
  let offset = 0;
  for (const stage of behavior.stages) {
    if (stage.scored) return Math.max(0, Math.min(stage.durationSeconds, totalElapsedSeconds - offset));
    offset += stage.durationSeconds;
  }
  return 0;
}

/** Extend the reference, not the timer or accepted answer, on a repeat cycle. */
export function expandExamReferenceSource(base: string, actual: string, repeat: boolean) {
  if (!repeat || !base.trim()) return base;
  const cycle = `${base.trimEnd()} `;
  const copies = Math.max(1, Math.ceil((actual.length + 1) / cycle.length));
  return cycle.repeat(copies).trimEnd();
}
