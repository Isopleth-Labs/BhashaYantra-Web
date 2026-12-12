import type { ExamResultSnapshot } from "./exam-result";
import type { ExamAttemptSummary, TrainingAttempt } from "./training-attempt";
import type { KeyMistake } from "./training-engine";

export const EXAM_SPEED_UNITS = Object.freeze({
  "correct-wpm": "unicode-equivalent-wpm",
  "net-wpm": "actual-word-wpm",
  "rrb-wpm": "rrb-weighted-word-wpm",
  "dda-direct-wpm": "dda-penalised-proxy-wpm",
  "rssb-speed-marks": "rssb-speed-marks",
  kdph: "unicode-codepoints-per-hour",
} as const);

export const EXAM_SPEED_LABELS: Readonly<Record<ExamAttemptSummary["speedUnit"], string>> = Object.freeze({
  "unicode-equivalent-wpm": "Unicode /5 WPM",
  "actual-word-wpm": "Aligned word WPM",
  "rrb-weighted-word-wpm": "RRB practice WPM",
  "dda-penalised-proxy-wpm": "DDA penalised WPM (proxy)",
  "rssb-speed-marks": "RSSB speed marks /25",
  "unicode-codepoints-per-hour": "Unicode units/hour (proxy)",
});

/** Only a numeric/version receipt is persisted; private typed text stays in memory. */
export function createExamAttemptReceipt(result: ExamResultSnapshot, exerciseId: string, weakKeys: readonly KeyMistake[], options: { readonly privateReference?: boolean } = {}): TrainingAttempt {
  const examResult: ExamAttemptSummary = Object.freeze({
    schemaVersion: 1, policyVersion: result.policyVersion, scoringVersion: result.scoringVersion,
    scoringModel: result.profile.scoringModel, speedUnit: EXAM_SPEED_UNITS[result.profile.scoringModel],
    timeBasis: result.timeBasis, configuredDurationSeconds: result.configuredDurationSeconds,
    scoringSeconds: result.scoringSeconds, measuredSpeed: result.measuredSpeed,
    measuredSpeedRaw: result.measuredSpeedRaw, requiredSpeed: result.requiredSpeed,
    passed: result.passed, qualificationEligible: result.qualificationEligible,
    experienceMode: result.experienceMode,
  });
  return Object.freeze({
    id: result.attemptId, kind: "test", layoutId: result.layoutId, exerciseId,
    examProfileId: result.profile.id, examResult, completedAt: result.completedAt,
    elapsedSeconds: result.elapsedSeconds, accuracy: result.accuracy,
    wpm: result.wpm, kdph: result.kdph,
    correctCharacters: result.correctCharacters, expectedCharacters: result.expectedCharacters,
    typedCharacters: result.typedCharacters, missingCharacters: result.missingCharacters,
    extraCharacters: result.extraCharacters, substitutedCharacters: result.substitutedCharacters,
    backspaceCount: result.corrections, weakKeys: Object.freeze((options.privateReference ? [] : weakKeys).map(item => Object.freeze({ ...item }))),
  });
}
