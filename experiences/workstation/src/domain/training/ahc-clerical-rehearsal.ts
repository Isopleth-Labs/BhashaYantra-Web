import { typingSourceToUnicode } from "@/domain/typing/typing-engine";
import { AHC_CLERICAL_2024, type AhcComponentLanguage } from "./ahc-clerical-policy";
import { getExamPaperSource, listExamPapers, type ExamPaper } from "./exam-paper-catalog";
import { getRehearsalMatterReadiness, prepareExamReferenceMatter } from "./exam-paper-format";
import { getExamProfilesForLanguage, type ExamProfile } from "./exam-profiles";
import type { ExamResultSnapshot } from "./exam-result";

export interface AhcRehearsalPassage {
  readonly profile: ExamProfile;
  readonly paper: ExamPaper;
  readonly reference: string;
  readonly sourceKeys: string;
  readonly version: string;
}

export interface AhcRehearsalPart {
  readonly language: AhcComponentLanguage;
  readonly attemptId: string;
  readonly passageId: string;
  readonly passageVersion: string;
  readonly layoutId: string;
  readonly fontId: string;
  readonly transcript: string;
  readonly reference: string;
  readonly netCorrectWords: number;
  readonly elapsedSeconds: number;
  readonly alignedNetWpm: number | null;
  readonly endReason: ExamResultSnapshot["endReason"];
  readonly alignmentStrategy: ExamResultSnapshot["wordAlignmentStrategy"];
  readonly errors: Readonly<{
    punctuationOnlyWordMismatch: number;
    otherWordMismatch: number;
    omissionWithinAttempt: number;
    unattemptedSuffix: number;
    inlineUnalignedWords: number;
    trailingUnalignedWords: number;
  }>;
  readonly markDeduction: Readonly<{
    publishedPerMistake: string;
    officialTotal: null;
    status: "authority-classifier-unverified";
  }>;
  readonly evaluationStatus: "diagnostic-only";
}

export interface AhcRehearsal {
  readonly id: string;
  readonly policyVersion: typeof AHC_CLERICAL_2024.version;
  readonly order: readonly [AhcComponentLanguage, AhcComponentLanguage];
  readonly passages: Readonly<Record<AhcComponentLanguage, AhcRehearsalPassage>>;
  readonly results: Readonly<Partial<Record<AhcComponentLanguage, AhcRehearsalPart>>>;
}

function preparePart(language: AhcComponentLanguage): AhcRehearsalPassage {
  const { profileId, layoutId } = AHC_CLERICAL_2024.modules[language];
  const profile = getExamProfilesForLanguage(language).find(item => item.id === profileId);
  if (!profile) throw new Error("The selected Group C language pattern is unavailable.");
  const papers = listExamPapers(profileId, { length: "full", topic: "courts", layoutId });
  for (const paper of papers) {
    const source = getExamPaperSource(paper, layoutId);
    if (!source.roundTripExact) continue;
    const sourceKeys = prepareExamReferenceMatter(profile, source.keys);
    const reference = typingSourceToUnicode(sourceKeys, layoutId).output;
    if (getRehearsalMatterReadiness(profile, sourceKeys, reference).ready) {
      return Object.freeze({ profile, paper, sourceKeys, reference, version: paper.contentRevision + ":group-c-cycle-extract-v1" });
    }
  }
  throw new Error("The selected Group C pattern has no matching original passage.");
}

export function createAhcRehearsal(id: string, first: AhcComponentLanguage): AhcRehearsal {
  return Object.freeze({
    id,
    policyVersion: AHC_CLERICAL_2024.version,
    order: Object.freeze([first, first === "hi" ? "en" : "hi"] as const),
    passages: Object.freeze({ en: preparePart("en"), hi: preparePart("hi") }),
    results: Object.freeze({}),
  });
}

export function getAhcNextPart(rehearsal: AhcRehearsal): AhcComponentLanguage | undefined {
  return rehearsal.order.find(language => !rehearsal.results[language]);
}

export function getAhcPartAttemptId(rehearsal: AhcRehearsal, language: AhcComponentLanguage): string {
  return rehearsal.id + ":" + language;
}

function diagnosticErrors(wordReview: ExamResultSnapshot["wordReview"]): AhcRehearsalPart["errors"] {
  const counts = {
    punctuationOnlyWordMismatch: 0, otherWordMismatch: 0, omissionWithinAttempt: 0,
    unattemptedSuffix: 0, inlineUnalignedWords: 0, trailingUnalignedWords: 0,
  };
  // These are observable alignment categories. In particular, an unaligned
  // insertion does not determine which of the authority's two clauses applies.
  const lastPaired = wordReview.reduce((last, item, index) => item.kind === "correct" || item.kind === "wrong" ? index : last, -1);
  wordReview.forEach((item, index) => {
    if (item.kind === "wrong") {
      const expected = item.expected?.replace(/\p{P}/gu, "");
      const actual = item.actual?.replace(/\p{P}/gu, "");
      if (expected === actual) counts.punctuationOnlyWordMismatch++;
      else counts.otherWordMismatch++;
    } else if (item.kind === "omitted") counts.omissionWithinAttempt++;
    else if (item.kind === "pending") counts.unattemptedSuffix++;
    else if (item.kind === "extra" && index < lastPaired) counts.inlineUnalignedWords++;
    else if (item.kind === "extra") counts.trailingUnalignedWords++;
  });
  return Object.freeze(counts);
}

export function recordAhcPart(rehearsal: AhcRehearsal, language: AhcComponentLanguage, result: ExamResultSnapshot): AhcRehearsal {
  const { profileId, layoutId, fontId, publishedPenalty } = AHC_CLERICAL_2024.modules[language];
  const passage = rehearsal.passages[language];
  if (getAhcNextPart(rehearsal) !== language || result.attemptId !== getAhcPartAttemptId(rehearsal, language)
    || result.profile.id !== profileId || result.layoutId !== layoutId || result.expectedText !== passage.reference
    || result.configuredDurationSeconds !== AHC_CLERICAL_2024.durationSeconds || result.policyVersion !== rehearsal.policyVersion
    || result.experienceMode !== "exam" || result.timeBasis !== "elapsed-time" || result.configurationModified
    || (result.endReason === "expired" && result.elapsedSeconds !== AHC_CLERICAL_2024.durationSeconds)
    || result.qualificationEligible || result.passed) return rehearsal;

  const part: AhcRehearsalPart = Object.freeze({
    language, attemptId: result.attemptId, passageId: passage.paper.id, passageVersion: passage.version, layoutId, fontId,
    transcript: result.actualText, reference: result.expectedText, netCorrectWords: result.wordScore.correctWords,
    elapsedSeconds: result.elapsedSeconds, alignedNetWpm: result.elapsedSeconds >= 1 ? result.rawMetrics.netWpm : null,
    endReason: result.endReason, alignmentStrategy: result.wordAlignmentStrategy,
    errors: diagnosticErrors(result.wordReview),
    markDeduction: Object.freeze({ publishedPerMistake: publishedPenalty, officialTotal: null, status: "authority-classifier-unverified" }),
    evaluationStatus: "diagnostic-only",
  });
  return Object.freeze({ ...rehearsal, results: Object.freeze({ ...rehearsal.results, [language]: part }) });
}

export function createAhcRehearsalReport(rehearsal: AhcRehearsal) {
  return Object.freeze({
    schemaVersion: 1, sessionId: rehearsal.id, policyVersion: rehearsal.policyVersion,
    recruitmentCycle: AHC_CLERICAL_2024.cycle, practiceOrder: rehearsal.order, authorityOrder: AHC_CLERICAL_2024.authorityOrder,
    materialOrigin: "original-practice", evaluationStatus: "diagnostic-only", officialCombinedQualification: null,
    results: Object.freeze(rehearsal.order.flatMap(language => rehearsal.results[language] ?? [])),
  });
}
