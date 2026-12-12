import type { TrainingAttemptsRepository } from "@/application/ports/training-attempts-repository";
import { isStorageWritePending } from "@/data/browser-storage";
import type { ExamAttemptSummary, TrainingAttempt, TrainingAttemptKind } from "@/domain/training/training-attempt";
import type { ReadyTypingLayoutId } from "@/domain/typing/typing-profiles";

export const TRAINING_ATTEMPTS_STORAGE_KEY = "bhashayantra:training-attempts:v1";
export const TRAINING_ATTEMPTS_UPDATED_EVENT = "bhashayantra-training-attempts-updated";
const MAX_LOCAL_ATTEMPTS = 500;

const LAYOUT_IDS: readonly ReadyTypingLayoutId[] = [
  "bhashayantra-smart",
  "classic-hindi",
  "inscript",
  "remington-gail",
  "remington-cbi",
  "english-qwerty",
];

function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

const EXAM_SUMMARY_KEYS = ["schemaVersion", "policyVersion", "scoringVersion", "scoringModel", "speedUnit", "timeBasis", "configuredDurationSeconds", "scoringSeconds", "measuredSpeed", "measuredSpeedRaw", "requiredSpeed", "passed", "qualificationEligible", "experienceMode"] as const;

function isExamAttemptSummary(value: unknown): value is ExamAttemptSummary {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Partial<ExamAttemptSummary>;
  const speedUnits = { "correct-wpm": "unicode-equivalent-wpm", "net-wpm": "actual-word-wpm", "rrb-wpm": "rrb-weighted-word-wpm", kdph: "unicode-codepoints-per-hour", "dda-direct-wpm": "dda-penalised-proxy-wpm", "rssb-speed-marks": "rssb-speed-marks" } as const;
  return Object.keys(item).every(key => EXAM_SUMMARY_KEYS.includes(key as typeof EXAM_SUMMARY_KEYS[number]))
    && item.schemaVersion === 1
    && typeof item.policyVersion === "string" && item.policyVersion.length > 0 && item.policyVersion.length <= 256
    && typeof item.scoringVersion === "string" && item.scoringVersion.length > 0 && item.scoringVersion.length <= 160
    && (item.scoringModel === "correct-wpm" || item.scoringModel === "net-wpm" || item.scoringModel === "rrb-wpm" || item.scoringModel === "kdph" || item.scoringModel === "dda-direct-wpm" || item.scoringModel === "rssb-speed-marks")
    && item.speedUnit === speedUnits[item.scoringModel]
    && (item.timeBasis === "configured-duration" || item.timeBasis === "elapsed-time")
    && isFiniteNonNegative(item.configuredDurationSeconds) && item.configuredDurationSeconds >= 1 && item.configuredDurationSeconds <= 86_400
    && isFiniteNonNegative(item.scoringSeconds) && item.scoringSeconds >= 1 && item.scoringSeconds <= item.configuredDurationSeconds
    && (item.timeBasis !== "configured-duration" || item.scoringSeconds === item.configuredDurationSeconds)
    && isFiniteNonNegative(item.measuredSpeed) && item.measuredSpeed <= 216_000_000
    && isFiniteNonNegative(item.measuredSpeedRaw) && item.measuredSpeedRaw <= 216_000_000
    && item.measuredSpeed === Math.round(item.measuredSpeedRaw)
    && isFiniteNonNegative(item.requiredSpeed) && item.requiredSpeed <= 1_000_000
    && typeof item.passed === "boolean" && typeof item.qualificationEligible === "boolean"
    && (item.experienceMode === undefined || item.experienceMode === "practice" || item.experienceMode === "exam")
    && (!item.passed || (item.qualificationEligible && item.measuredSpeedRaw >= item.requiredSpeed));
}

function isTrainingAttempt(value: unknown): value is TrainingAttempt {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<TrainingAttempt>;
  return (
    typeof item.id === "string" &&
    (item.kind === "practice" || item.kind === "test") &&
    LAYOUT_IDS.includes(item.layoutId as ReadyTypingLayoutId) &&
    typeof item.exerciseId === "string" &&
    (item.examProfileId === undefined || typeof item.examProfileId === "string") &&
    (item.examResult === undefined || (item.kind === "test" && typeof item.examProfileId === "string" && isExamAttemptSummary(item.examResult))) &&
    typeof item.completedAt === "string" && !Number.isNaN(Date.parse(item.completedAt)) &&
    isFiniteNonNegative(item.elapsedSeconds) &&
    isFiniteNonNegative(item.accuracy) && item.accuracy <= 100 &&
    isFiniteNonNegative(item.wpm) &&
    isFiniteNonNegative(item.kdph) &&
    isFiniteNonNegative(item.correctCharacters) &&
    isFiniteNonNegative(item.expectedCharacters) &&
    isFiniteNonNegative(item.typedCharacters) &&
    isFiniteNonNegative(item.missingCharacters) &&
    isFiniteNonNegative(item.extraCharacters) &&
    isFiniteNonNegative(item.substitutedCharacters) &&
    (item.backspaceCount === undefined || isFiniteNonNegative(item.backspaceCount)) &&
    Array.isArray(item.weakKeys) && item.weakKeys.length <= 128 && item.weakKeys.every(key =>
      key && typeof key.key === "string" && key.key.length > 0 && key.key.length <= 32
      && isFiniteNonNegative(key.attempts) && Number.isInteger(key.attempts)
      && isFiniteNonNegative(key.errors) && Number.isInteger(key.errors) && key.errors <= key.attempts
      && isFiniteNonNegative(key.accuracy) && key.accuracy <= 100)
  );
}

export class LocalTrainingAttemptsRepository implements TrainingAttemptsRepository {
  constructor(private readonly storage: Storage = localStorage) {}

  private read(): readonly TrainingAttempt[] {
    try {
      const parsed: unknown = JSON.parse(this.storage.getItem(TRAINING_ATTEMPTS_STORAGE_KEY) ?? "[]");
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter(isTrainingAttempt)
        .sort((left, right) => right.completedAt.localeCompare(left.completedAt));
    } catch {
      return [];
    }
  }

  async list(): Promise<readonly TrainingAttempt[]> { return this.read(); }

  async save(attempt: TrainingAttempt): Promise<{ persisted: boolean }> {
    if (!isTrainingAttempt(attempt)) throw new Error("Invalid local training result.");
    // Keep the scoped read/modify/write in one turn. An await here could move an
    // old account's result into a newly selected account's mutable facade.
    const current = this.read();
    // Whitelist result fields so a future caller cannot accidentally persist an
    // answer, private custom passage or auth state through a wider object.
    const stored: TrainingAttempt = {
      id: attempt.id, kind: attempt.kind, layoutId: attempt.layoutId, exerciseId: attempt.exerciseId,
      examProfileId: attempt.examProfileId,
      examResult: attempt.examResult ? { ...attempt.examResult } : undefined,
      completedAt: attempt.completedAt, elapsedSeconds: attempt.elapsedSeconds, accuracy: attempt.accuracy,
      wpm: attempt.wpm, kdph: attempt.kdph, correctCharacters: attempt.correctCharacters,
      expectedCharacters: attempt.expectedCharacters, typedCharacters: attempt.typedCharacters,
      missingCharacters: attempt.missingCharacters, extraCharacters: attempt.extraCharacters,
      substitutedCharacters: attempt.substitutedCharacters, backspaceCount: attempt.backspaceCount,
      weakKeys: attempt.weakKeys.map(item => ({ key: item.key, attempts: item.attempts, errors: item.errors, accuracy: item.accuracy })),
    };
    const next = [stored, ...current.filter((item) => item.id !== attempt.id)].slice(0, MAX_LOCAL_ATTEMPTS);
    this.storage.setItem(TRAINING_ATTEMPTS_STORAGE_KEY, JSON.stringify(next));
    const persisted = !isStorageWritePending(this.storage, TRAINING_ATTEMPTS_STORAGE_KEY);
    if (typeof window !== "undefined") window.dispatchEvent(new Event(TRAINING_ATTEMPTS_UPDATED_EVENT));
    return { persisted };
  }

  async clear(layoutId?: ReadyTypingLayoutId, kind?: TrainingAttemptKind): Promise<void> {
    if (!layoutId && !kind) {
      this.storage.removeItem(TRAINING_ATTEMPTS_STORAGE_KEY);
    } else {
      const remaining = this.read().filter((attempt) => {
        const matchesLayout = layoutId ? attempt.layoutId === layoutId : true;
        const matchesKind = kind ? attempt.kind === kind : true;
        return !(matchesLayout && matchesKind);
      });
      if (remaining.length > 0) this.storage.setItem(TRAINING_ATTEMPTS_STORAGE_KEY, JSON.stringify(remaining));
      else this.storage.removeItem(TRAINING_ATTEMPTS_STORAGE_KEY);
    }
    if (typeof window !== "undefined") window.dispatchEvent(new Event(TRAINING_ATTEMPTS_UPDATED_EVENT));
  }
}
