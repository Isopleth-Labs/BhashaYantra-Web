import type { ExamProfile } from "./exam-profiles";
import { getExamPolicyProvenance } from "./exam-policy-provenance";
import type { PassageHighlightMode } from "./mock-exam-engine";

export type ExamExperienceMode = "practice" | "exam";
export type ExamEditingPolicy = "full" | "current-word" | "current-and-previous-word" | "disabled";
export type ExamStageId = "warmup" | "break" | "evaluation";

export interface ExamBehaviorStage {
  readonly id: ExamStageId;
  readonly label: string;
  readonly durationSeconds: number;
  readonly inputEnabled: boolean;
  readonly scored: boolean;
}

export interface ExamPracticeOverrides {
  readonly editingPolicy?: ExamEditingPolicy;
  readonly highlightMode?: PassageHighlightMode;
  readonly showLiveStats?: boolean;
}

export interface ExamBehavior {
  readonly mode: ExamExperienceMode;
  readonly editingPolicy: ExamEditingPolicy;
  readonly highlightMode: PassageHighlightMode;
  readonly showLiveStats: boolean;
  readonly allowPause: boolean;
  readonly soundMode: "optional" | "muted";
  readonly presentation: "screen" | "printed" | "word-buffer";
  readonly autoScroll: boolean;
  readonly passageCompletion: "stop" | "repeat-until-deadline";
  readonly stages: readonly ExamBehaviorStage[];
  /** Only the cited behavior facts have primary-source support, not the whole UI. */
  readonly verifiedBehaviorFacts: readonly string[];
  readonly notes: readonly string[];
}

function stage(id: ExamStageId, label: string, durationSeconds: number): ExamBehaviorStage {
  return Object.freeze({ id, label, durationSeconds, inputEnabled: id !== "break", scored: id === "evaluation" });
}

/** One behavior contract feeds the controls, input guard and timed rehearsal. */
export function getExamBehavior(profile: ExamProfile, mode: ExamExperienceMode, overrides: ExamPracticeOverrides = {}): ExamBehavior {
  const evidence = getExamPolicyProvenance(profile);
  const reviewedFields = new Set(evidence.verifiedFacts.map((fact) => fact.field));
  const isRrb = profile.category === "rrb";
  const isRrbUg = profile.id.startsWith("rrb-ntpc-ug-");
  const isDdaDirect = profile.id.startsWith("dda-direct-");
  const isRhc2022 = profile.id.startsWith("rhc-2022-");
  const isPaperPattern = profile.id.startsWith("bsf-hcm-") || profile.id.startsWith("cbse-jsa-");
  const isStrict = mode === "exam";
  const editingPolicy = isStrict ? profile.backspacePolicy : overrides.editingPolicy ?? profile.backspacePolicy;
  const duration = Number.isFinite(profile.durationSeconds) && profile.durationSeconds > 0 ? profile.durationSeconds : 300;
  const stages = isStrict && isRrb
    ? [stage("warmup", "Warm-up · not scored", 60), stage("break", "Keyboard break · input locked", isRrbUg ? 300 : 60), stage("evaluation", "Evaluated typing", duration)]
    : isStrict && isDdaDirect
      ? [stage("warmup", "Trial typing · not scored", 120), stage("break", "Equipment-check break · input locked", 600), stage("evaluation", "Evaluated typing", duration)]
      : [stage("evaluation", isStrict ? "Evaluated rehearsal" : "Typing practice", duration)];
  const verifiedBehaviorFacts: string[] = [];
  if (reviewedFields.has("backspacePolicy")) verifiedBehaviorFacts.push("Editing restriction is supported by the dated source linked to this profile.");
  if (isStrict && isRrb && reviewedFields.has("examStages")) verifiedBehaviorFacts.push(`RRB cycle-specific source: 60-second warm-up, ${isRrbUg ? 300 : 60}-second break and evaluated test; reference may repeat.`);
  const notes = isStrict
    ? [isDdaDirect ? "DDA Direct 2025 describes current-word red/green feedback with unrestricted correction. This source-specific feedback remains on; performance counters, pauses and sound assistance are off."
      : "Strict rehearsal: live hints, live performance statistics, pauses and feedback sounds are disabled as local simulation choices, not certified official interface behavior.",
      ...(reviewedFields.has("backspacePolicy") ? [] : ["The retained editing policy is a local practice choice; the reviewed source does not establish its official behavior."]),
      ...(isPaperPattern ? ["Printed-reference presentation is an independently designed pattern rehearsal, not an authenticated past paper or official exam screen."] : []),
      "Font and keyboard layout remain separate selections; this behavior policy does not silently change either."]
    : ["Practice hints, corrections and sound are optional learning aids, not an official exam configuration.", "Practice begins on accepted typing; strict rehearsal begins when Start is confirmed."];
  return Object.freeze({
    mode,
    editingPolicy,
    highlightMode: isStrict ? isDdaDirect ? "error-word" : "none" : overrides.highlightMode ?? "letter",
    showLiveStats: isStrict ? false : overrides.showLiveStats ?? true,
    allowPause: !isStrict,
    soundMode: isStrict ? "muted" : "optional",
    presentation: isStrict && isPaperPattern ? "printed" : editingPolicy === "current-word" || editingPolicy === "current-and-previous-word" ? "word-buffer" : "screen",
    autoScroll: !isStrict || isDdaDirect,
    passageCompletion: isStrict && (isRrb || isRhc2022) ? "repeat-until-deadline" : "stop",
    stages: Object.freeze(stages),
    verifiedBehaviorFacts: Object.freeze(verifiedBehaviorFacts),
    notes: Object.freeze(notes),
  });
}

export interface ExamStagePosition {
  readonly stage: ExamBehaviorStage;
  readonly index: number;
  readonly startedAtSeconds: number;
  readonly elapsedSeconds: number;
  readonly remainingSeconds: number;
  readonly totalDurationSeconds: number;
  readonly ended: boolean;
}

/** Absolute elapsed time catches up through multiple delayed stage boundaries. */
export function getExamStageAtElapsed(behavior: Pick<ExamBehavior, "stages">, totalElapsedSeconds: number): ExamStagePosition {
  if (behavior.stages.length === 0) throw new Error("An exam behavior requires at least one timed stage.");
  if (behavior.stages.some((item) => !Number.isFinite(item.durationSeconds) || item.durationSeconds <= 0)) throw new Error("Exam stage durations must be positive and finite.");
  const totalDurationSeconds = behavior.stages.reduce((total, item) => total + item.durationSeconds, 0);
  if (!Number.isFinite(totalDurationSeconds)) throw new Error("Exam duration exceeds the supported range.");
  const elapsed = Number.isNaN(totalElapsedSeconds) ? 0 : Math.max(0, Math.min(totalDurationSeconds, totalElapsedSeconds));
  const ended = elapsed >= totalDurationSeconds;
  let startedAtSeconds = 0;
  for (let index = 0; index < behavior.stages.length; index += 1) {
    const selected = behavior.stages[index];
    if (elapsed < startedAtSeconds + selected.durationSeconds || index === behavior.stages.length - 1) {
      const elapsedSeconds = Math.max(0, Math.min(selected.durationSeconds, elapsed - startedAtSeconds));
      return Object.freeze({ stage: selected, index, startedAtSeconds, elapsedSeconds,
        remainingSeconds: Math.max(0, selected.durationSeconds - elapsedSeconds), totalDurationSeconds, ended });
    }
    startedAtSeconds += selected.durationSeconds;
  }
  throw new Error("No exam stage is available.");
}

/** Native selection offsets are UTF-16 offsets, never scoring/key-depression units. */
export function getMinimumExamEditOffset(text: string, policy: ExamEditingPolicy): number {
  if (policy === "full") return 0;
  if (policy === "disabled") return text.length;
  const words = [...text.matchAll(/\S+/gu)];
  const isAfterSeparator = /\s$/u.test(text);
  const editableWords = policy === "current-and-previous-word" ? 2 : 1;
  const firstEditable = words.length - editableWords + (isAfterSeparator ? 1 : 0);
  if (firstEditable < 0) return 0;
  return words[firstEditable]?.index ?? text.length;
}

/** Content validation remains necessary even if keyboard/caret movement is guarded. */
export function isExamBehaviorEditAllowed(previous: string, next: string, policy: ExamEditingPolicy, allowCorrection = true): boolean {
  if (previous === next) return true;
  if (!allowCorrection || policy === "disabled") return next.startsWith(previous);
  return next.startsWith(previous.slice(0, getMinimumExamEditOffset(previous, policy)));
}

function isCodePointBoundary(text: string, offset: number) {
  if (offset === 0 || offset === text.length) return true;
  const before = text.charCodeAt(offset - 1);
  const after = text.charCodeAt(offset);
  return !(before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff);
}

/** Check replacement/navigation ranges; Delete/IME still need content validation. */
export function isExamInputRangeAllowed(text: string, start: number, end: number, policy: ExamEditingPolicy): boolean {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > text.length) return false;
  if (!isCodePointBoundary(text, start) || !isCodePointBoundary(text, end)) return false;
  return start >= getMinimumExamEditOffset(text, policy);
}
