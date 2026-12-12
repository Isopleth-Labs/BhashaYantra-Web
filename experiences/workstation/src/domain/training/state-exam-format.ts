/**
 * Narrow, source-backed state-exam contracts. These functions apply a published
 * formula to caller-supplied local counts; they do not certify the word matcher,
 * a Hindi key map, recruitment eligibility, or a native Office environment.
 */
export type StateExamLanguage = "en" | "hi";

export const STATE_EXAM_SOURCES = Object.freeze({
  checkedOn: "2026-10-11",
  rssb2024: Object.freeze({
    url: "https://rssb.rajasthan.gov.in/storage/guideline_item/1734006440.pdf",
    documentDate: "2024-12-12",
    cycle: "RSSB Clerk Grade-II / Junior Assistant combined recruitment 2024, Phase-II",
    locator: "Page 1: four-paper table, matter lengths and marks; pages 2-4: efficiency, fonts and editing",
  }),
  cpctAssessment: Object.freeze({
    url: "https://www.cpct.mp.gov.in/per/g01/pub/1172/ASM/WebPortal/1/Hindi/PDF/CPCT_Assessment_Formula.PDF",
    locator: "Pages 1-2: final retained words, unrestricted typing and time-taken formula",
  }),
  cpctInstructions: Object.freeze({
    url: "https://www.cpct.mp.gov.in/per/g01/pub/1172/ASM/WebPortal/1/Hindi/PDF/English_inst.pdf",
    locator: "Page 2, instructions 12-15: editing, completed-content submission and 15-minute expiry",
  }),
  cpctRuleBook: Object.freeze({
    url: "https://www.cpct.mp.gov.in/per/g01/pub/1172/ASM/WebPortal/1/PDF/CPCT_Rule_book_new.pdf",
    locator: "Sections 1.4, 3.6 and 3.9: layouts, evaluated durations and typing thresholds",
  }),
  cpctSchedule: Object.freeze({
    url: "https://www.cpct.mp.gov.in/per/g01/pub/1172/ASM/WebPortal/1/Hindi/PDF/CPCT_Exam_Duration.pdf",
    locator: "One-page schedule, rows 1-9; source issue date is not printed",
  }),
});

export interface Rssb2024Module {
  readonly order: number;
  readonly id: string;
  readonly label: string;
  readonly language: StateExamLanguage;
  readonly kind: "speed" | "native-efficiency";
  readonly durationSeconds: 600;
  readonly maximumMarks: 25;
  readonly standardMinimumMarks: 9;
  readonly support: "browser-practice" | "native-not-implemented";
}

/** The official table orders both speed papers before both efficiency papers. */
export const RSSB_2024_PHASE_TWO_MODULES: readonly Rssb2024Module[] = Object.freeze([
  Object.freeze({ order: 1, id: "rssb-2024-hindi-speed", label: "Hindi speed", language: "hi", kind: "speed", durationSeconds: 600, maximumMarks: 25, standardMinimumMarks: 9, support: "browser-practice" }),
  Object.freeze({ order: 2, id: "rssb-2024-english-speed", label: "English speed", language: "en", kind: "speed", durationSeconds: 600, maximumMarks: 25, standardMinimumMarks: 9, support: "browser-practice" }),
  Object.freeze({ order: 3, id: "rssb-2024-hindi-efficiency", label: "Hindi efficiency", language: "hi", kind: "native-efficiency", durationSeconds: 600, maximumMarks: 25, standardMinimumMarks: 9, support: "native-not-implemented" }),
  Object.freeze({ order: 4, id: "rssb-2024-english-efficiency", label: "English efficiency", language: "en", kind: "native-efficiency", durationSeconds: 600, maximumMarks: 25, standardMinimumMarks: 9, support: "native-not-implemented" }),
]);

export const RSSB_2024_SPEED_CONTRACT = Object.freeze({
  durationSeconds: 600,
  referenceWords: Object.freeze({ en: 500, hi: 400 }),
  marksPerCorrectWord: Object.freeze({ en: 0.05, hi: 0.0625 }),
  editingPolicy: "current-word" as const,
  completedWordLock: "Space or Enter commits the word; older completed words cannot be corrected.",
  hindiFont: "DevLys 010",
  browserHindiLimit: "A Unicode/Classic practice rendering is not the official DevLys 010 encoded font, keyboard or native-software parity.",
  qualificationLimit: "This is one speed-paper threshold, not qualification in all four papers or recruitment selection.",
  relaxationLimit: "The source allows up to 5% minimum-mark relaxation for SC/ST; a current-cycle authorised threshold is not inferred automatically.",
  efficiencyLimit: "The source requires MS Word 2013 and MS Excel 2013 tasks. Native Office task grading is not implemented by the speed scorer.",
});

export const CPCT_TYPING_CONTRACT = Object.freeze({
  durationSeconds: 900,
  targetNwpm: Object.freeze({ en: 30, hi: 20 }),
  editingPolicy: "full" as const,
  timeBasis: "elapsed-time" as const,
  wordUnit: "SPACE-delimited retained words compared against the reference",
  manualSubmit: "Only after complete reference content is typed; use time taken until final submission.",
  passageCompletion: "submit-completed-reference" as const,
  repeatReference: false,
  hindiLayouts: Object.freeze(["InScript", "Remington GAIL"]),
  mockTimingLimit: "The linked rule book lists English mock 5 minutes / Hindi mock 10 minutes; the Hindi instruction sheet lists 5 minutes. No universal mock phase is inferred.",
  qualificationLimit: "These are typing-section thresholds, not a complete CPCT score card, MCQ assessment or recruitment eligibility.",
  countingLimit: "The official formula is reviewed; caller-supplied local correct-word alignment and exact whitespace/Unicode normalization remain implementation estimates.",
});

/**
 * This is a manifest of the linked schedule, not a claim that the MCQ or full
 * bilingual sitting is implemented. The undated schedule totals 130 / 165
 * minutes; a linked rule book says 150 and the instruction sheet differs on the
 * Hindi mock. A chosen source reference must remain visible to the learner.
 */
export const CPCT_REFERENCE_SCHEDULE = Object.freeze([
  Object.freeze({ id: "mcq", kind: "mcq", language: null, standardSeconds: 4500, differentlyAbledSeconds: 6000, scored: true, support: "not-implemented" }),
  Object.freeze({ id: "before-english-mock", kind: "break", language: null, standardSeconds: 60, differentlyAbledSeconds: 60, scored: false, support: "timing-reference" }),
  Object.freeze({ id: "english-mock", kind: "mock", language: "en", standardSeconds: 300, differentlyAbledSeconds: 300, scored: false, support: "timing-reference" }),
  Object.freeze({ id: "before-english-evaluation", kind: "break", language: null, standardSeconds: 60, differentlyAbledSeconds: 60, scored: false, support: "timing-reference" }),
  Object.freeze({ id: "english-evaluation", kind: "typing", language: "en", standardSeconds: 900, differentlyAbledSeconds: 1200, scored: true, support: "typing-practice" }),
  Object.freeze({ id: "before-hindi-mock", kind: "break", language: null, standardSeconds: 180, differentlyAbledSeconds: 180, scored: false, support: "timing-reference" }),
  Object.freeze({ id: "hindi-mock", kind: "mock", language: "hi", standardSeconds: 600, differentlyAbledSeconds: 600, scored: false, support: "timing-reference" }),
  Object.freeze({ id: "before-hindi-evaluation", kind: "break", language: null, standardSeconds: 300, differentlyAbledSeconds: 300, scored: false, support: "timing-reference" }),
  Object.freeze({ id: "hindi-evaluation", kind: "typing", language: "hi", standardSeconds: 900, differentlyAbledSeconds: 1200, scored: true, support: "typing-practice" }),
]);

function requireLanguage(language: StateExamLanguage): void {
  if (language !== "en" && language !== "hi") throw new RangeError("Unsupported typing language.");
}

function requireWordCount(count: number): void {
  if (!Number.isSafeInteger(count) || count < 0) throw new RangeError("Word counts must be non-negative safe integers.");
}

export interface RssbSpeedScoreInput {
  readonly language: StateExamLanguage;
  readonly correctWords: number;
  /** Explicit local override; never an automatically inferred category allowance. */
  readonly minimumMarks?: number;
}

export interface RssbSpeedScore {
  readonly policyVersion: "rssb-2024-speed@2026-10-11.v1";
  readonly language: StateExamLanguage;
  readonly correctWords: number;
  readonly referenceWords: number;
  readonly marksPerCorrectWord: number;
  readonly marks: number;
  readonly maximumMarks: 25;
  readonly minimumMarks: number;
  readonly thresholdBasis: "source-standard" | "explicit-practice-override";
  readonly minimumCorrectWords: number;
  readonly speedThresholdMet: boolean;
  readonly qualificationScope: "speed-paper-only";
}

/** Wrong words earn no marks; there is no added mistake multiplier here. */
export function scoreRssb2024Speed(input: RssbSpeedScoreInput): RssbSpeedScore {
  requireLanguage(input.language);
  requireWordCount(input.correctWords);
  const minimumMarks = input.minimumMarks ?? 9;
  if (!Number.isFinite(minimumMarks) || minimumMarks < 0 || minimumMarks > 25) {
    throw new RangeError("The explicit minimum must be between zero and 25 marks.");
  }
  const referenceWords = RSSB_2024_SPEED_CONTRACT.referenceWords[input.language];
  const marksPerCorrectWord = RSSB_2024_SPEED_CONTRACT.marksPerCorrectWord[input.language];
  const marks = Math.min(25, input.correctWords * marksPerCorrectWord);
  return Object.freeze({
    policyVersion: "rssb-2024-speed@2026-10-11.v1",
    language: input.language,
    correctWords: input.correctWords,
    referenceWords,
    marksPerCorrectWord,
    marks,
    maximumMarks: 25,
    minimumMarks,
    thresholdBasis: input.minimumMarks === undefined ? "source-standard" : "explicit-practice-override",
    minimumCorrectWords: Math.ceil(minimumMarks / marksPerCorrectWord),
    speedThresholdMet: marks >= minimumMarks,
    qualificationScope: "speed-paper-only",
  });
}

export interface CpctTypingScoreInput {
  readonly language: StateExamLanguage;
  readonly correctWords: number;
  readonly incorrectWords: number;
  readonly elapsedSeconds: number;
}

export interface CpctTypingScore {
  readonly policyVersion: "cpct-typing@2026-10-11.v1";
  readonly language: StateExamLanguage;
  readonly grossWords: number;
  readonly correctWords: number;
  readonly incorrectWords: number;
  readonly grossWpm: number;
  readonly netWpm: number;
  readonly accuracyPercent: number;
  readonly scoringSeconds: number;
  readonly timeBasis: "elapsed-time";
  readonly targetNwpm: number;
  readonly typingThresholdMet: boolean;
  readonly qualificationScope: "typing-section-only";
}

/** Uses retained actual words / actual time, not Unicode / 5 or fixed 15 minutes. */
export function scoreCpctTyping(input: CpctTypingScoreInput): CpctTypingScore {
  requireLanguage(input.language);
  requireWordCount(input.correctWords);
  requireWordCount(input.incorrectWords);
  const grossWords = input.correctWords + input.incorrectWords;
  if (!Number.isSafeInteger(grossWords)) throw new RangeError("The total word count exceeds the supported range.");
  if (!Number.isFinite(input.elapsedSeconds) || input.elapsedSeconds <= 0) {
    throw new RangeError("Final typing time must be positive and finite.");
  }
  const minutes = input.elapsedSeconds / 60;
  const grossWpm = grossWords / minutes;
  const netWpm = input.correctWords / minutes;
  if (!Number.isFinite(grossWpm) || !Number.isFinite(netWpm)) throw new RangeError("Typing rates exceed the supported range.");
  const targetNwpm = CPCT_TYPING_CONTRACT.targetNwpm[input.language];
  return Object.freeze({
    policyVersion: "cpct-typing@2026-10-11.v1",
    language: input.language,
    grossWords,
    correctWords: input.correctWords,
    incorrectWords: input.incorrectWords,
    grossWpm,
    netWpm,
    accuracyPercent: grossWords === 0 ? 0 : input.correctWords / grossWords * 100,
    scoringSeconds: input.elapsedSeconds,
    timeBasis: "elapsed-time",
    targetNwpm,
    typingThresholdMet: netWpm >= targetNwpm,
    qualificationScope: "typing-section-only",
  });
}

export interface CpctCompletionInput {
  /** The session must determine content completion; word-count equality alone is insufficient. */
  readonly referenceComplete: boolean;
  readonly elapsedSeconds: number;
  readonly allottedSeconds?: number;
}

export function getCpctCompletionState(input: CpctCompletionInput): Readonly<{ manualSubmitAllowed: boolean; autoSubmitDue: boolean }> {
  const allottedSeconds = input.allottedSeconds ?? CPCT_TYPING_CONTRACT.durationSeconds;
  if (!Number.isFinite(allottedSeconds) || allottedSeconds <= 0 || !Number.isFinite(input.elapsedSeconds) || input.elapsedSeconds < 0) {
    throw new RangeError("Completion timing must be finite and within its valid range.");
  }
  const autoSubmitDue = input.elapsedSeconds >= allottedSeconds;
  return Object.freeze({ manualSubmitAllowed: input.referenceComplete && input.elapsedSeconds > 0 && !autoSubmitDue, autoSubmitDue });
}
