import type { ExamProfile } from "@/domain/training/exam-profiles";
import { alignText } from "@/domain/training/text-alignment";
import type { ReadyTypingLayoutId } from "@/domain/typing/typing-profiles";
import { AHC_AUTHORITY_QUALIFICATION_GATE, isAhcClerical2024Profile } from "./ahc-clerical-policy";
import { evaluateDdaDirectSpeed } from "./dda-direct-format";
import { scoreRssb2024Speed } from "./state-exam-format";
import { classifySscAuthorityErrors, type SscAuthorityErrorReport } from "./exam-authority-errors";
import { getDdaWordFeedback } from "./dda-word-feedback";

export const EXAM_SCORING_VERSION = "bhashayantra-exam-result-v4";
export const EXAM_RESULT_LIMITS = Object.freeze({ expectedCodePoints: 60_000, actualCodePoints: 60_000, sourceCodePoints: 12_000, alignmentCells: 1_000_000 });

export type ExamWordReviewKind = "correct" | "wrong" | "omitted" | "extra" | "pending";
export interface ExamWordReview {
  readonly kind: ExamWordReviewKind;
  readonly expected?: string;
  readonly actual?: string;
  readonly expectedIndex?: number;
  readonly actualIndex?: number;
}
export interface ExamResultInput {
  readonly profile: ExamProfile;
  readonly layoutId: ReadyTypingLayoutId;
  readonly expectedText: string;
  readonly actualText: string;
  /** Retained layout-source text, NOT a count of physical key-down events. */
  readonly sourceText: string;
  readonly elapsedSeconds: number;
  readonly configuredDurationSeconds: number;
  readonly corrections: number;
  readonly endReason: "submitted" | "expired";
  readonly attemptId: string;
  readonly completedAt: Date | string;
  readonly paperNumber: number;
  readonly policyVersion?: string;
  readonly configurationModified?: boolean;
  readonly experienceMode?: "practice" | "exam";
  /** Local completion adapter, used only for early CPCT-style submissions. */
  readonly passageCompleted?: boolean;
  /** Required whole-paper count for repeated-reference rehearsals. */
  readonly minimumReferenceWords?: number;
}
export interface ExamRawMetrics {
  readonly grossWpm: number;
  readonly wpm: number;
  readonly netWpm: number;
  readonly actualGrossWpm: number;
  readonly kdph: number;
  readonly rrbWpm: number;
  readonly accuracy: number;
}
export interface ExamWordScore {
  readonly expectedWords: number;
  readonly typedWords: number;
  readonly correctWords: number;
  readonly incorrectWords: number;
  readonly omittedWords: number;
  readonly extraWords: number;
  readonly pendingWords: number;
  readonly accuracy: number;
  readonly fullMistakes: number;
  readonly halfMistakes: number;
  readonly allowance: number;
  readonly finalMistakes: number;
}
export interface ExamResultSnapshot {
  readonly schemaVersion: 1;
  readonly scoringVersion: typeof EXAM_SCORING_VERSION;
  readonly policyVersion: string;
  readonly attemptId: string;
  readonly completedAt: string;
  readonly paperNumber: number;
  readonly profile: ExamProfile;
  readonly layoutId: ReadyTypingLayoutId;
  readonly endReason: "submitted" | "expired";
  readonly expectedText: string;
  readonly actualText: string;
  readonly sourceText: string;
  readonly elapsedSeconds: number;
  readonly configuredDurationSeconds: number;
  readonly scoringSeconds: number;
  readonly timeBasis: "configured-duration" | "elapsed-time";
  readonly configurationModified: boolean;
  readonly experienceMode?: "practice" | "exam";
  readonly ddaEvaluation?: ReturnType<typeof evaluateDdaDirectSpeed>;
  readonly rssbEvaluation?: ReturnType<typeof scoreRssb2024Speed>;
  readonly sscErrors?: SscAuthorityErrorReport;
  readonly corrections: number;
  readonly sourceCodePoints: number;
  readonly expectedCharacters: number;
  readonly typedCharacters: number;
  readonly correctCharacters: number;
  readonly missingCharacters: number;
  readonly attemptedMissingCharacters: number;
  readonly pendingCharacters: number;
  readonly extraCharacters: number;
  readonly substitutedCharacters: number;
  readonly expectedGraphemes: number;
  readonly typedGraphemes: number;
  readonly graphemeCountMethod: "intl-segmenter" | "code-point-fallback";
  readonly wordAlignmentStrategy: "exact-prefix-edit-distance" | "bounded-lookahead" | "position-locked-word-comparison";
  readonly wordReview: readonly ExamWordReview[];
  readonly wordScore: ExamWordScore;
  readonly rawMetrics: ExamRawMetrics;
  readonly grossWpm: number;
  readonly wpm: number;
  readonly netWpm: number;
  readonly kdph: number;
  readonly rrbWpm?: number;
  readonly accuracy: number;
  readonly measuredSpeed: number;
  readonly measuredSpeedRaw: number;
  readonly requiredSpeed: number;
  readonly inputPresent: boolean;
  readonly minimumWordsMet: boolean;
  readonly qualificationEligible: boolean;
  readonly qualificationReasons: readonly string[];
  readonly passed: boolean;
  readonly measurementNote: string;
}

function finiteRange(value: number, minimum: number, maximum: number, field: string, integer = false) {
  if (!Number.isFinite(value) || value < minimum || value > maximum || (integer && !Number.isInteger(value))) throw new RangeError(`Invalid exam result ${field}.`);
}

function boundedString(value: string, limit: number, field: string, allowEmpty = true) {
  if (typeof value !== "string" || value.length > limit * 2 || Array.from(value).length > limit || (!allowEmpty && !value.trim())) throw new RangeError(`Invalid exam result ${field}.`);
  // Reject unpaired UTF-16 surrogate halves rather than counting invalid Unicode.
  if (/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(value)) throw new RangeError(`Invalid exam result ${field}.`);
}

function words(text: string) { return text.trim().split(/\s+/u).filter(Boolean); }

function positionalWords(expected: readonly string[], actual: readonly string[]): ExamWordReview[] {
  return Array.from({ length: Math.max(expected.length, actual.length) }, (_, index) => {
    if (actual[index] === undefined) return { kind: "pending", expected: expected[index], expectedIndex: index };
    if (expected[index] === undefined) return { kind: "extra", actual: actual[index], actualIndex: index };
    return { kind: expected[index] === actual[index] ? "correct" : "wrong", expected: expected[index], actual: actual[index], expectedIndex: index, actualIndex: index };
  });
}

function boundedWordAlignment(expected: readonly string[], actual: readonly string[]): ExamWordReview[] {
  const result: ExamWordReview[] = [];
  let reference = 0;
  let typed = 0;
  while (reference < expected.length && typed < actual.length) {
    if (expected[reference] === actual[typed]) {
      result.push({ kind: "correct", expected: expected[reference], actual: actual[typed], expectedIndex: reference++, actualIndex: typed++ });
      continue;
    }
    let omitted = 0;
    let added = 0;
    for (let offset = 1; offset <= 16; offset += 1) {
      if (!omitted && expected[reference + offset] === actual[typed]) omitted = offset;
      if (!added && actual[typed + offset] === expected[reference]) added = offset;
    }
    if (omitted && (!added || omitted <= added)) {
      for (let offset = 0; offset < omitted; offset += 1) result.push({ kind: "omitted", expected: expected[reference], expectedIndex: reference++ });
    } else if (added) {
      for (let offset = 0; offset < added; offset += 1) result.push({ kind: "extra", actual: actual[typed], actualIndex: typed++ });
    } else result.push({ kind: "wrong", expected: expected[reference], actual: actual[typed], expectedIndex: reference++, actualIndex: typed++ });
  }
  while (typed < actual.length) result.push({ kind: "extra", actual: actual[typed], actualIndex: typed++ });
  while (reference < expected.length) result.push({ kind: "pending", expected: expected[reference], expectedIndex: reference++ });
  return result;
}

/** Independent semi-global alignment: a nonattempted reference tail is pending,
 * not hundreds of artificial mistakes. Cost ties retain the most exact matches. */
function alignWords(expected: readonly string[], actual: readonly string[]) {
  const cells = (expected.length + 1) * (actual.length + 1);
  if (cells > EXAM_RESULT_LIMITS.alignmentCells) return { strategy: "bounded-lookahead" as const, review: boundedWordAlignment(expected, actual) };
  const width = actual.length + 1;
  const editWeight = width;
  const scores = new Int32Array(cells);
  for (let row = 1; row <= expected.length; row += 1) scores[row * width] = row * editWeight;
  for (let column = 1; column <= actual.length; column += 1) scores[column] = column * editWeight;
  for (let row = 1; row <= expected.length; row += 1) {
    for (let column = 1; column <= actual.length; column += 1) {
      const position = row * width + column;
      scores[position] = Math.min(
        scores[position - width - 1] + (expected[row - 1] === actual[column - 1] ? -1 : editWeight),
        scores[position - width] + editWeight,
        scores[position - 1] + editWeight,
      );
    }
  }
  let row = 0;
  let column = actual.length;
  for (let candidate = 1; candidate <= expected.length; candidate += 1) {
    if (scores[candidate * width + column] <= scores[row * width + column]) row = candidate;
  }
  const attemptedEnd = row;
  const review: ExamWordReview[] = [];
  while (row || column) {
    const position = row * width + column;
    const match = row > 0 && column > 0 && expected[row - 1] === actual[column - 1];
    if (row > 0 && column > 0 && scores[position] === scores[position - width - 1] + (match ? -1 : editWeight)) {
      review.push({ kind: match ? "correct" : "wrong", expected: expected[row - 1], actual: actual[column - 1], expectedIndex: --row, actualIndex: --column });
    } else if (row > 0 && scores[position] === scores[position - width] + editWeight) {
      review.push({ kind: "omitted", expected: expected[row - 1], expectedIndex: --row });
    } else review.push({ kind: "extra", actual: actual[column - 1], actualIndex: --column });
  }
  review.reverse();
  for (let index = attemptedEnd; index < expected.length; index += 1) review.push({ kind: "pending", expected: expected[index], expectedIndex: index });
  return { strategy: "exact-prefix-edit-distance" as const, review };
}

/** Provisional Bhasha classifier, NOT the recruiting authority's classifier. */
function oneEditApart(expected: string, actual: string) {
  const left = Array.from(expected.toLowerCase());
  const right = Array.from(actual.toLowerCase());
  if (Math.abs(left.length - right.length) > 1) return false;
  let edits = 0;
  let a = 0;
  let b = 0;
  while (a < left.length && b < right.length) {
    if (left[a] === right[b]) { a += 1; b += 1; continue; }
    if (++edits > 1) return false;
    if (left.length >= right.length) a += 1;
    if (right.length >= left.length) b += 1;
  }
  return edits + (left.length - a) + (right.length - b) <= 1;
}

function countGraphemes(text: string, language: string) {
  if (typeof Intl.Segmenter !== "function") return { count: Array.from(text).length, method: "code-point-fallback" as const };
  return { count: Array.from(new Intl.Segmenter(language, { granularity: "grapheme" }).segment(text)).length, method: "intl-segmenter" as const };
}

/** Pure, serialisable, deeply frozen result. Display rounding never drives pass.
 * All rates share one frozen time basis; historical results are not recalculated. */
export function createExamResultSnapshot(input: ExamResultInput): ExamResultSnapshot {
  boundedString(input.expectedText, EXAM_RESULT_LIMITS.expectedCodePoints, "expected text", false);
  boundedString(input.actualText, EXAM_RESULT_LIMITS.actualCodePoints, "actual text");
  boundedString(input.sourceText, EXAM_RESULT_LIMITS.sourceCodePoints, "source text");
  boundedString(input.attemptId, 128, "attempt ID", false);
  finiteRange(input.elapsedSeconds, 0, 86_400, "elapsed time");
  finiteRange(input.configuredDurationSeconds, 1, 86_400, "duration");
  finiteRange(input.corrections, 0, 1_000_000, "corrections", true);
  finiteRange(input.paperNumber, 1, 10_000, "paper number", true);
  finiteRange(input.profile.durationSeconds, 1, 86_400, "profile duration");
  finiteRange(input.profile.targetWpm, 0, 1_000_000, "target WPM");
  finiteRange(input.profile.targetKdph ?? 0, 0, 1_000_000, "target KDPH");
  finiteRange(input.profile.minimumAccuracy, 0, 100, "minimum accuracy");
  finiteRange(input.profile.expectedWords, 0, 60_000, "expected words", true);
  if (!["bhashayantra-smart", "classic-hindi", "inscript", "remington-gail", "remington-cbi", "english-qwerty"].includes(input.layoutId)) throw new RangeError("Invalid exam result layout.");
  if (!(input.profile.verification === "practice" || input.profile.verification === "official-reference")) throw new RangeError("Invalid exam result verification status.");
  if (!(input.profile.language === "en" || input.profile.language === "hi")) throw new RangeError("Invalid exam result language.");
  if (!(input.endReason === "submitted" || input.endReason === "expired")) throw new RangeError("Invalid exam result end reason.");
  if (!(input.profile.scoringModel === "correct-wpm" || input.profile.scoringModel === "net-wpm" || input.profile.scoringModel === "kdph" || input.profile.scoringModel === "rrb-wpm" || input.profile.scoringModel === "dda-direct-wpm" || input.profile.scoringModel === "rssb-speed-marks")) throw new RangeError("Invalid exam result scoring model.");
  finiteRange(input.profile.targetMarks ?? 0, 0, 25, "target marks");
  if (input.profile.scoringModel === "kdph" && input.profile.targetKdph === undefined) throw new RangeError("Invalid exam result KDPH target.");
  if (input.configurationModified !== undefined && typeof input.configurationModified !== "boolean") throw new RangeError("Invalid exam result configuration.");
  if (input.experienceMode !== undefined && input.experienceMode !== "practice" && input.experienceMode !== "exam") throw new RangeError("Invalid exam experience mode.");
  if (input.minimumReferenceWords !== undefined) finiteRange(input.minimumReferenceWords, 0, 60_000, "minimum reference words", true);
  if (input.passageCompleted !== undefined && typeof input.passageCompleted !== "boolean") throw new RangeError("Invalid passage-completion flag.");
  if (!(typeof input.completedAt === "string" || input.completedAt instanceof Date)) throw new RangeError("Invalid exam result completion time.");
  const completedAt = new Date(input.completedAt);
  if (!Number.isFinite(completedAt.getTime())) throw new RangeError("Invalid exam result completion time.");
  const policyVersion = input.policyVersion ?? `${EXAM_SCORING_VERSION}:${input.profile.id}:${input.profile.verifiedOn}`;
  boundedString(policyVersion, 256, "policy version", false);

  const profile = Object.freeze({ ...input.profile, rules: Object.freeze([...input.profile.rules]), allowedLayoutIds: input.profile.allowedLayoutIds ? Object.freeze([...input.profile.allowedLayoutIds]) : undefined });
  const referenceProfile = input.experienceMode === "exam" || (input.experienceMode !== "practice" && profile.verification === "official-reference");
  const elapsedSeconds = Math.min(input.elapsedSeconds, input.configuredDurationSeconds);
  const usesCpctCompletionTime = profile.category === "cpct" && input.experienceMode === "exam";
  const usesAhcSubmissionTime = isAhcClerical2024Profile(profile.id);
  const timeBasis = referenceProfile && !usesCpctCompletionTime && !usesAhcSubmissionTime ? "configured-duration" : "elapsed-time";
  const scoringSeconds = timeBasis === "configured-duration" ? input.configuredDurationSeconds : Math.max(1, elapsedSeconds);
  const minutes = scoringSeconds / 60;
  const operations = alignText(input.expectedText, input.actualText);
  const correctCharacters = operations.filter((operation) => operation.kind === "correct").length;
  const substitutedCharacters = operations.filter((operation) => operation.kind === "substitution").length;
  const extraCharacters = operations.filter((operation) => operation.kind === "extra").length;
  const missingCharacters = operations.filter((operation) => operation.kind === "missing").length;
  const attemptedMissingCharacters = operations.filter((operation) => operation.kind === "missing" && operation.actualIndex !== undefined).length;
  const comparedCharacters = correctCharacters + substitutedCharacters + extraCharacters + attemptedMissingCharacters;
  const expectedWords = words(input.expectedText);
  const actualWords = words(input.actualText);
  const positional = profile.scoringModel === "dda-direct-wpm" || profile.scoringModel === "rssb-speed-marks";
  const alignment = positional ? { strategy: "position-locked-word-comparison" as const, review: positionalWords(expectedWords, actualWords) } : alignWords(expectedWords, actualWords);
  const wordReview = Object.freeze(alignment.review.map((operation) => Object.freeze(operation)));
  const correctWords = wordReview.filter((operation) => operation.kind === "correct").length;
  const wrong = wordReview.filter((operation) => operation.kind === "wrong");
  const omittedWords = wordReview.filter((operation) => operation.kind === "omitted").length;
  const extraWords = wordReview.filter((operation) => operation.kind === "extra").length;
  const halfMistakes = positional ? 0 : wrong.filter((operation) => oneEditApart(operation.expected!, operation.actual!)).length;
  const fullMistakes = wrong.length - halfMistakes + omittedWords + extraWords;
  const allowance = positional ? 0 : actualWords.length * 0.05;
  const finalMistakes = Math.max(0, fullMistakes + halfMistakes / 2 - allowance);
  const typedCharacters = Array.from(input.actualText).length;
  const inputPresent = /\S/u.test(input.actualText) && elapsedSeconds > 0;
  const ddaWords = profile.scoringModel === "dda-direct-wpm" ? getDdaWordFeedback(input.expectedText, input.actualText, { final: true }) : undefined;
  const ddaEvaluation = ddaWords ? evaluateDdaDirectSpeed({
    post: profile.id.includes("-jsa-") ? "jsa-24" : "stenographer-d-22", language: profile.language,
    grossKeyStrokes: Array.from(input.sourceText).length, incorrectWords: ddaWords.incorrectWords, countUnit: "source-key-proxy",
  }) : undefined;
  const rssbEvaluation = profile.scoringModel === "rssb-speed-marks" ? scoreRssb2024Speed({ language: profile.language, correctWords }) : undefined;
  const sscErrors = profile.category === "ssc" ? classifySscAuthorityErrors({ expectedText: input.expectedText, actualText: input.actualText,
    language: profile.language, tailPolicy: input.endReason === "expired" ? "count-as-omission" : "pending" }) : undefined;
  // Divide once so a mathematically exact threshold survives intermediate rounding.
  const equivalentWpmMultiplier = 60 / 5;
  const rawMetrics = Object.freeze({
    grossWpm: inputPresent ? typedCharacters * equivalentWpmMultiplier / scoringSeconds : 0,
    wpm: inputPresent ? correctCharacters * equivalentWpmMultiplier / scoringSeconds : 0,
    netWpm: inputPresent ? correctWords * 60 / scoringSeconds : 0,
    actualGrossWpm: inputPresent ? actualWords.length * 60 / scoringSeconds : 0,
    kdph: inputPresent ? correctCharacters * 3600 / scoringSeconds : 0,
    rrbWpm: inputPresent ? Math.max(0, (actualWords.length - finalMistakes * 10) / minutes) : 0,
    accuracy: inputPresent && comparedCharacters ? correctCharacters / comparedCharacters * 100 : 0,
  });
  const measuredSpeedRaw = !inputPresent ? 0 : ddaEvaluation ? Math.max(0, (ddaEvaluation.equivalentWords - ddaEvaluation.penaltyEquivalentWords) / minutes) : rssbEvaluation ? rssbEvaluation.marks
    : profile.scoringModel === "kdph" ? rawMetrics.kdph : profile.scoringModel === "net-wpm" ? rawMetrics.netWpm : profile.scoringModel === "rrb-wpm" ? rawMetrics.rrbWpm : rawMetrics.wpm;
  const requiredSpeed = profile.scoringModel === "rssb-speed-marks" ? profile.targetMarks ?? 9 : profile.scoringModel === "kdph" ? profile.targetKdph ?? 0 : profile.targetWpm;
  const minimumWords = Math.max(profile.expectedWords, input.minimumReferenceWords ?? 0);
  const minimumWordsMet = profile.scoringModel !== "rrb-wpm" || actualWords.length >= minimumWords;
  const qualificationReasons: string[] = [];
  if (!inputPresent) qualificationReasons.push("No timed non-whitespace input was recorded.");
  if (referenceProfile && timeBasis === "configured-duration" && elapsedSeconds < input.configuredDurationSeconds) qualificationReasons.push("The configured reference-profile duration was not completed.");
  if (usesCpctCompletionTime && input.endReason === "submitted" && input.passageCompleted !== true) qualificationReasons.push("CPCT-style early submission requires the local reference-completion boundary.");
  if (usesCpctCompletionTime && input.endReason === "expired" && elapsedSeconds < input.configuredDurationSeconds) qualificationReasons.push("The expiry reason does not match the allotted CPCT duration.");
  if (usesAhcSubmissionTime) qualificationReasons.push(AHC_AUTHORITY_QUALIFICATION_GATE);
  if (referenceProfile && input.configuredDurationSeconds !== profile.durationSeconds) qualificationReasons.push("The configured duration differs from the reference profile.");
  if (referenceProfile && input.configurationModified) qualificationReasons.push("Modified settings make this a practice-only configuration.");
  if (referenceProfile && profile.rehearsalUnavailableReason) qualificationReasons.push(profile.rehearsalUnavailableReason);
  if (referenceProfile && alignment.strategy === "bounded-lookahead") qualificationReasons.push("The word review used bounded approximate alignment.");
  if (!minimumWordsMet) qualificationReasons.push(`The minimum typed-word count is ${minimumWords}, including the selected reference word count. This count check does not independently certify full-reference coverage.`);
  const qualificationEligible = qualificationReasons.length === 0;
  const expectedGraphemes = countGraphemes(input.expectedText, profile.language);
  const typedGraphemes = countGraphemes(input.actualText, profile.language);
  return Object.freeze({
    schemaVersion: 1, scoringVersion: EXAM_SCORING_VERSION, policyVersion, attemptId: input.attemptId, completedAt: completedAt.toISOString(), paperNumber: input.paperNumber,
    profile, layoutId: input.layoutId, endReason: input.endReason, expectedText: input.expectedText, actualText: input.actualText, sourceText: input.sourceText,
    elapsedSeconds, configuredDurationSeconds: input.configuredDurationSeconds, scoringSeconds, timeBasis, configurationModified: input.configurationModified ?? false, experienceMode: input.experienceMode, corrections: input.corrections,
    ddaEvaluation, rssbEvaluation, sscErrors,
    sourceCodePoints: Array.from(input.sourceText).length, expectedCharacters: Array.from(input.expectedText).length, typedCharacters, correctCharacters, missingCharacters, attemptedMissingCharacters,
    pendingCharacters: missingCharacters - attemptedMissingCharacters, extraCharacters, substitutedCharacters, expectedGraphemes: expectedGraphemes.count, typedGraphemes: typedGraphemes.count,
    graphemeCountMethod: typedGraphemes.method, wordAlignmentStrategy: alignment.strategy, wordReview,
    wordScore: Object.freeze({ expectedWords: expectedWords.length, typedWords: actualWords.length, correctWords, incorrectWords: wrong.length, omittedWords, extraWords,
      pendingWords: wordReview.filter((operation) => operation.kind === "pending").length, accuracy: actualWords.length + omittedWords ? correctWords / (actualWords.length + omittedWords) * 100 : 0,
      fullMistakes, halfMistakes, allowance, finalMistakes }),
    rawMetrics, grossWpm: Math.round(rawMetrics.grossWpm), wpm: Math.round(rawMetrics.wpm), netWpm: Math.round(rawMetrics.netWpm), kdph: Math.round(rawMetrics.kdph),
    rrbWpm: profile.scoringModel === "rrb-wpm" ? Math.round(rawMetrics.rrbWpm) : undefined, accuracy: Math.round(rawMetrics.accuracy), measuredSpeed: Math.round(measuredSpeedRaw), measuredSpeedRaw,
    requiredSpeed, inputPresent, minimumWordsMet, qualificationEligible, qualificationReasons: Object.freeze(qualificationReasons),
    passed: qualificationEligible && measuredSpeedRaw >= requiredSpeed && rawMetrics.accuracy >= profile.minimumAccuracy,
    measurementNote: "BhashaYantra practice scoring v4. Character rates count retained Unicode code points, not physical key presses. Source and grapheme counts are separate. One code-point replacement is exact. The general character comparison uses bounded lookahead. Word rates use aligned actual words. DDA uses a retained source-key proxy and the reviewed penalty expression. RSSB reports one speed paper's marks, not all four modules. RRB classification is provisional. SSC/RRB local mistake classification is not authority-certified. Completed CPCT-style submissions use elapsed time. Sub-second flexible attempts use a one-second minimum rate denominator.",
  });
}
