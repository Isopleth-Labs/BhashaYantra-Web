import type { BackspacePolicy } from "@/domain/training/exam-profiles";
import type { MockExamStatus } from "@/domain/training/mock-exam-engine";

/** Late IME/input events must not recreate a draft after pause, finish or reset. */
export function isCurrentExamInput(status: MockExamStatus, eventRevision: number, currentRevision: number, isCurrentTarget: boolean) {
  return status === "running" && eventRevision === currentRevision && isCurrentTarget;
}

/** Validates all change paths (Delete, replacement, cut and composition too). */
export function isExamEditAllowed(previous: string, next: string, policy: BackspacePolicy, allowCorrection: boolean) {
  if (previous === next) return true;
  if (!allowCorrection || policy === "disabled") return next.startsWith(previous);
  if (policy === "full") return true;
  // The completed prefix includes any whitespace, not just literal spaces.
  // Only the current word can be replaced/removed; earlier words stay locked.
  const lastWhitespace = previous.search(/\s\S*$/u);
  const currentWordStart = lastWhitespace < 0 ? 0 : lastWhitespace + 1;
  return next.startsWith(previous.slice(0, currentWordStart));
}
