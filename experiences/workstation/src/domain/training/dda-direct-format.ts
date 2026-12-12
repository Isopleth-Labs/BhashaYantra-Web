/** Reviewed source: DDA Direct Recruitment 2025, 26 September 2025,
 * printed pages 72-75 (Stenographer Grade D / 22), 79-82 (JSA / 24).
 * This does not apply to the retained departmental Circular 29/2025 profiles.
 */
export const DDA_DIRECT_SOURCE_URL = "https://dda.gov.in/sites/default/files/latest_jobs/dda_final_notification_dr_2025_dated_26_sep_2025.pdf";
export const DDA_DIRECT_POLICY_VERSION = "dda-direct-2025@2026-10-11.v1";

export type DdaDirectPost = "jsa-24" | "stenographer-d-22";
export type DdaDirectLanguage = "en" | "hi";
export type DdaGrossCountUnit = "authority-key-strokes" | "source-key-proxy" | "unicode-codepoint-proxy";

const ORDINARY_STAGES = Object.freeze([
  Object.freeze({ id: "warmup" as const, durationSeconds: 120, inputEnabled: true, scored: false }),
  Object.freeze({ id: "break" as const, durationSeconds: 600, inputEnabled: false, scored: false }),
  Object.freeze({ id: "evaluation" as const, durationSeconds: 600, inputEnabled: true, scored: true }),
]);

export function getDdaDirectFormat(post: DdaDirectPost, language: DdaDirectLanguage) {
  if (!["jsa-24", "stenographer-d-22"].includes(post) || !["en", "hi"].includes(language)) {
    throw new RangeError("Unknown DDA direct recruitment post or language.");
  }
  return Object.freeze({
    post,
    language,
    recruitmentCycle: "DDA Direct Recruitment 2025",
    policyVersion: DDA_DIRECT_POLICY_VERSION,
    sourceUrl: DDA_DIRECT_SOURCE_URL,
    sourceLocator: post === "jsa-24" ? "Printed pages 79-82, typing instructions 1-22" : "Printed pages 72-75, typing instructions",
    targetWpm: post === "jsa-24" ? (language === "en" ? 35 : 30) : (language === "en" ? 40 : 35),
    durationSeconds: 600,
    stages: ORDINARY_STAGES,
    totalDurationSeconds: 1320,
    eligibleCompensatoryEvaluationSeconds: 900,
    eligibleCompensatoryTotalSeconds: 1620,
    keyboardLayout: language === "en" ? "English (US) QWERTY" : "Remington GAIL",
    font: language === "en" ? "Times New Roman" : "Mangal",
    editingPolicy: "full" as const,
    presentation: "screen" as const,
    highlightMode: "word" as const,
    incorrectColour: "red" as const,
    correctColour: "green" as const,
    stopOnIncorrectInput: false,
    errorAllowancePercent: 0,
    penaltyEquivalentWordsPerIncorrectWord: 10,
    // The source sets a speed threshold, not a fixed passage word count.
    publishedPassageWords: null,
    authenticPaperLocated: false,
    classificationLimit: "Gross-key counting and word segmentation require independent parity validation. This contract is not certified exam software.",
  });
}

/** Formula-only calculation. Caller supplies counts and declares their unit;
 * no text classifier, official qualification, rounding or elapsed-time shortcut
 * is hidden here. A negative arithmetic outcome is retained rather than silently
 * clamping the published expression. UI may present a separate bounded metric.
 */
export function evaluateDdaDirectSpeed(input: {
  readonly post: DdaDirectPost;
  readonly language: DdaDirectLanguage;
  readonly grossKeyStrokes: number;
  readonly incorrectWords: number;
  readonly countUnit: DdaGrossCountUnit;
}) {
  const format = getDdaDirectFormat(input.post, input.language);
  if (!Number.isSafeInteger(input.grossKeyStrokes) || input.grossKeyStrokes < 0
    || !Number.isSafeInteger(input.incorrectWords) || input.incorrectWords < 0
    || input.incorrectWords > Math.floor(Number.MAX_SAFE_INTEGER / 50)) {
    throw new RangeError("DDA count inputs must be non-negative safe integers.");
  }
  if (!["authority-key-strokes", "source-key-proxy", "unicode-codepoint-proxy"].includes(input.countUnit)) {
    throw new RangeError("An explicit supported gross-key count unit is required.");
  }
  const equivalentWords = input.grossKeyStrokes / 5;
  const penaltyEquivalentWords = input.incorrectWords * 10;
  // Algebraically identical to the source formula; use integer numerator first
  // so intermediate decimal subtraction cannot drift across a raw threshold.
  const rawNetWpm = (input.grossKeyStrokes - input.incorrectWords * 50) / 50;
  return Object.freeze({
    policyVersion: format.policyVersion,
    post: input.post,
    language: input.language,
    countUnit: input.countUnit,
    grossKeyStrokes: input.grossKeyStrokes,
    incorrectWords: input.incorrectWords,
    evaluatedSeconds: 600,
    equivalentWords,
    ignoredMistakes: 0,
    penaltyEquivalentWords,
    rawGrossWpm: input.grossKeyStrokes / 50,
    rawNetWpm,
    targetWpm: format.targetWpm,
    meetsSpeedThreshold: rawNetWpm >= format.targetWpm,
    officialQualification: false as const,
    classifierVerified: false as const,
  });
}
