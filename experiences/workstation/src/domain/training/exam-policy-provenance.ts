import type { ExamProfile } from "./exam-profiles";
import { AHC_CLERICAL_2024 } from "./ahc-clerical-policy";

/** A reviewed source proves only the named facts, never complete simulator parity. */
export type ExamPolicyEvidenceStatus = "local-practice" | "primary-source-reviewed" | "reference-only";
export type ExamPolicyFactField = "durationSeconds" | "targetWpm" | "targetKdph" | "expectedWords"
  | "backspacePolicy" | "requiredLayoutLabel" | "examStages" | "scoringFormula"
  | "requiredDisplayFont" | "paperFormat" | "submissionPolicy" | "assessmentTimeBasis"
  | "errorCategories" | "errorAllowance" | "moduleSequence" | "requiredModules" | "marksRequirement";

export interface ExamPolicySource {
  readonly id: string;
  readonly label: string;
  readonly url: string;
  readonly locator: string;
  readonly documentDate?: string;
  readonly availability: "reviewed" | "not-retrieved";
}

export interface ExamPolicyVerifiedFact {
  readonly field: ExamPolicyFactField;
  readonly statement: string;
  readonly sourceId: string;
}

export interface ExamPolicyProvenance {
  /** Change this identifier when the rules or their evidence/scope changes. */
  readonly policyVersion: string;
  /** Date of this evidence review, including an unsuccessful retrieval attempt. */
  readonly checkedOn: string;
  readonly recruitmentCycle: string;
  readonly evidenceStatus: ExamPolicyEvidenceStatus;
  readonly sources: readonly ExamPolicySource[];
  readonly verifiedFacts: readonly ExamPolicyVerifiedFact[];
  readonly unverifiedScopes: readonly string[];
  readonly reviewNote: string;
}

const POLICY_REVISION = "2026-10-11.v2";
// Research resumed in the 12 October handoff; the source review itself was on 11 October.
const CHECKED_ON = "2026-10-11";
const COMMON_LIMITS = [
  "The browser score is a BhashaYantra practice estimate, not an official result or certified simulator.",
  "Unicode/source-unit counting and local mistake alignment are not certified official key-depression or full/half-mistake classification.",
  "Current-cycle amendments, category cutoffs, disability accommodations and official software behavior must be checked separately.",
] as const;

const SSC: ExamPolicySource = {
  id: "ssc-chsl-2026", label: "SSC CHSL 2026 notice", documentDate: "2026-09-07",
  url: "https://ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/Notice_of_adv_chsl_2026.pdf",
  locator: "Printed pages 20-21, sections 13.9.13.2-13.9.13.7", availability: "reviewed",
};
const SSC_ERRORS: ExamPolicySource = {
  id: "ssc-tt-dest-errors-2022", label: "SSC Eastern Region revised TT/DEST evaluation and candidate instructions", documentDate: "2022-06-20",
  url: "https://www.sscer.org/matter/TypeDEST_Guidelines_20062022",
  locator: "Two-page official regional copy: Nature of Mistakes, then Annexure-I; not the separate stenography policy", availability: "reviewed",
};
const SSC_CGL: ExamPolicySource = {
  id: "ssc-cgl-2026", label: "SSC CGL 2026 notice", documentDate: "2026-05-21",
  url: "https://ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/Notice_of_adv_cgl_2026.pdf",
  locator: "Printed pages 29-30, section 13.9.10; page 41, section 16.2", availability: "reviewed",
};
const RRB: ExamPolicySource = {
  id: "rrb-cen-05-2024-cbtst", label: "RRB CEN 05/2024 CBTST special instructions", documentDate: "2025-12-22",
  url: "https://rrbsecunderabad.gov.in/wp-content/uploads/2025/12/Notice-CBTST-Eng.pdf",
  locator: "One-page notice, items 1-7", availability: "reviewed",
};
const RRB_AMENDMENT: ExamPolicySource = {
  id: "rrb-cen-05-2024-amendment-5", label: "RRB CEN 05/2024 Corrigendum No.5, official Ajmer copy", documentDate: "2025-12-24",
  url: "https://rrbajmer.gov.in/Upload_PDF/Corrigendum%20No5_CEN_5_2024%20-English-639022081460832174.pdf",
  locator: "Page 1, amended items 2-3: language selection and one-minute break", availability: "reviewed",
};
const RRB_CLARIFICATION: ExamPolicySource = {
  id: "rrb-cen-05-2024-evaluation-clarification", label: "RRB graduate CBTST rescheduling and evaluation clarification", documentDate: "2025-12-30",
  url: "https://rrbsecunderabad.gov.in/wp-content/uploads/2025/12/Re_schedule-CBTST-final.pdf",
  locator: "Page 1, item 1: all candidates evaluated irrespective of whole-paragraph completion", availability: "reviewed",
};
const RRB_UG: ExamPolicySource = {
  id: "rrb-cen-06-2024-ug-cbtst", label: "RRB CEN 06/2024 undergraduate CBTST special instructions", documentDate: "2026-02-06",
  url: "https://www.rrbthiruvananthapuram.gov.in/assets/pdf/Special_Instructions_to_CBTST_CEN_062024_6_2_2026.pdf",
  locator: "Page 1, items 1-6; full indexed primary text reviewed, direct PDF retrieval timed out", availability: "reviewed",
};
const DDA: ExamPolicySource = {
  id: "dda-circular-29-2025", label: "DDA Circular 29/2025", documentDate: "2025-05-29",
  url: "https://dda.gov.in/sites/default/files/Personnel/circular_no_2911062025.pdf",
  locator: "Page 1, Paper-II table and paragraphs 3-4", availability: "reviewed",
};
const DDA_DIRECT: ExamPolicySource = {
  id: "dda-direct-2025-final", label: "DDA Direct Recruitment 2025 final notification", documentDate: "2025-09-26",
  url: "https://dda.gov.in/sites/default/files/latest_jobs/dda_final_notification_dr_2025_dated_26_sep_2025.pdf",
  locator: "Printed pages 72-75, Stenographer D/22; pages 79-82, JSA/24; full relevant pages visually reviewed", availability: "reviewed",
};
const DSSSB: ExamPolicySource = {
  id: "dsssb-802-23-2026", label: "DSSSB Post Code 802/23 general instructions", documentDate: "2026-07-15",
  url: "https://dsssb.delhi.gov.in/sites/default/files/DSSSB/circulars-orders/general_instructions_1978_1.pdf",
  locator: "All six scanned pages reviewed; pages 1-2, Important Note and items 9-13; page 3, item 22", availability: "reviewed",
};
const CPCT: ExamPolicySource = {
  id: "cpct-rule-book-1-4", label: "CPCT Rule Book v1.4 (retained reference)",
  url: "https://www.cpct.mp.gov.in/per/g01/pub/1172/ASM/WebPortal/1/Hindi/PDF/CPCT_Rule_book-V1.4.pdf",
  locator: "Full source was not retrieved in the 10 October review (HTTP 403)", availability: "not-retrieved",
};
const CPCT_ASSESSMENT: ExamPolicySource = {
  id: "cpct-assessment-formula", label: "CPCT official assessment formula",
  url: "https://www.cpct.mp.gov.in/per/g01/pub/1172/ASM/WebPortal/1/Hindi/PDF/CPCT_Assessment_Formula.PDF",
  locator: "Pages 1-2: retained words, unrestricted typing and final time-taken formula; source issue date not established", availability: "reviewed",
};
const CPCT_INSTRUCTIONS: ExamPolicySource = {
  id: "cpct-english-instructions", label: "CPCT official English candidate instructions",
  url: "https://www.cpct.mp.gov.in/per/g01/pub/1172/ASM/WebPortal/1/Hindi/PDF/English_inst.pdf",
  locator: "Page 2, instructions 12-15: editing, completed-content submission and fifteen-minute expiry", availability: "reviewed",
};
const CPCT_RULES: ExamPolicySource = {
  id: "cpct-linked-rule-book-new", label: "CPCT linked official rule book (issue date not established)",
  url: "https://www.cpct.mp.gov.in/per/g01/pub/1172/ASM/WebPortal/1/PDF/CPCT_Rule_book_new.pdf",
  locator: "Sections 1.4, 3.6 and 3.9: layouts, evaluated duration and English/Hindi thresholds", availability: "reviewed",
};
const CPCT_SCHEDULE: ExamPolicySource = {
  id: "cpct-linked-duration-schedule", label: "CPCT linked official examination-duration schedule (undated)",
  url: "https://www.cpct.mp.gov.in/per/g01/pub/1172/ASM/WebPortal/1/Hindi/PDF/CPCT_Exam_Duration.pdf",
  locator: "One-page schedule rows 1-9; conflicts with linked rule-book and Hindi mock instruction durations", availability: "reviewed",
};
const RHC_RULES: ExamPolicySource = {
  id: "rhc-subordinate-rules-2017", label: "Rajasthan subordinate-court rules, historical compilation",
  url: "https://hcraj.nic.in/hcraj/latestupdates/rulessubcourts08022017.pdf",
  locator: "Printed page 13, Schedule-I Part-I, Computer Test", availability: "reviewed",
};
const RHC_INSTRUCTIONS: ExamPolicySource = {
  id: "rhc-ldc-instructions-2017", label: "Rajasthan LDC speed/efficiency instructions, 2017 reference",
  url: "https://hcraj.nic.in/hcraj/recruitment/Instructions-ldc-26102017.pdf",
  locator: "Pages 1-2, items 11-16 and 20; 2017 identified by official file path", availability: "reviewed",
};
const AHC_2024: ExamPolicySource = {
  id: "ahc-group-c-2024-25", label: "Allahabad High Court Group C clerical cadre 2024-25 advertisement",
  url: AHC_CLERICAL_2024.sources.selection,
  locator: "Advertisement 01/Dist.Court/Category C/Clerical Cadre/2024, printed pages 9–11 / PDF pages 11–13, Chapters 5 and 6", availability: "reviewed",
};
const AHC_2024_MARKING: ExamPolicySource = {
  id: "ahc-group-c-2024-25-marking", label: "Allahabad High Court Group C Stage II marking scheme",
  url: AHC_CLERICAL_2024.sources.marking, locator: "Printed page 11 / PDF page 13, Chapter 6, Stage II (i)–(vii)", availability: "reviewed",
};
const AHC_2024_SCHEDULE: ExamPolicySource = {
  id: "ahc-group-c-2024-25-stage-ii-schedule", label: "NTA Stage II admit-card notice", documentDate: "2025-03-01",
  url: AHC_CLERICAL_2024.sources.schedule, locator: "Page 1, Group C clerical cadre row", availability: "reviewed",
};
const AHC_2024_CUTOFFS: ExamPolicySource = {
  id: "ahc-group-c-2024-25-cutoffs", label: "Allahabad High Court cutoff and scorecard notice", documentDate: "2025-10-17",
  url: AHC_CLERICAL_2024.sources.cutoffs, locator: "Stage II cutoff link and scorecard access", availability: "reviewed",
};
const RSSB_2024: ExamPolicySource = {
  id: "rssb-clerk-ja-2024-phase-two", label: "RSSB Clerk Grade-II / Junior Assistant 2024 Phase-II guidelines", documentDate: "2024-12-12",
  url: "https://rssb.rajasthan.gov.in/storage/guideline_item/1734006440.pdf",
  locator: "Page 1: four-paper table, matter lengths and marks; pages 2-4: native efficiency, fonts and editing", availability: "reviewed",
};
const RHC_2022_AD: ExamPolicySource = {
  id: "rhc-jja-ja-clerk-2022-advert", label: "Rajasthan High Court JJA / JA / Clerk 2022 advertisement No.2248", documentDate: "2022-08-05",
  url: "https://hcraj.nic.in/hcraj/hcraj_admin/uploadfile/recruitment/jja37.pdf",
  locator: "Printed/PDF page 8, section B(1) speed table and B(2)(i)-(iii); combined Paper-I minimum cell", availability: "reviewed",
};
const RHC_2022_PROCEDURE: ExamPolicySource = {
  id: "rhc-2022-retake-procedure-published-2026", label: "Rajasthan High Court 2022 recruitment computer-test procedure, published January 2026",
  url: "https://hcraj.nic.in/hcraj/hcraj_admin/uploadfile/recruitment/cns176899653055.pdf",
  locator: "Pages 2-4, procedure items 6-14; authority listing published 21 January 2026, PDF issue header not printed", availability: "reviewed",
};
const CBSE_AD: ExamPolicySource = {
  id: "cbse-junior-assistant-11-24", label: "CBSE Junior Assistant post 11/24 detailed advertisement", documentDate: "2024-12-31",
  url: "https://www.cbse.gov.in/cbsenew/documents/Detailed_Notification_SUPDT_JA_31122024.pdf",
  locator: "Printed page 5, Junior Assistant recruitment rules; page 9, selection stages", availability: "reviewed",
};
const BSF_PATTERN_REFERENCE: ExamPolicySource = {
  id: "typingwale-bsf-pattern-reference", label: "TypingWale BSF HCM guide (third-party reference, not an official source)",
  url: "https://www.typingwale.com/exams/bsf-hcm-typing-test",
  locator: "Public guide's paper-to-screen, timing and editing descriptions, inspected 11 October 2026; vendor claims only", availability: "reviewed",
};
const CBSE_PATTERN_REFERENCE: ExamPolicySource = {
  id: "typingwale-cbse-pattern-reference", label: "TypingWale CBSE typing guide (third-party reference, not an official source)",
  url: "https://www.typingwale.com/exams/cbse-typing-test",
  locator: "Public guide's printed-paper and browser/native-Office descriptions, inspected 11 October 2026; vendor claims only", availability: "reviewed",
};

function fact(field: ExamPolicyFactField, statement: string, source: ExamPolicySource): ExamPolicyVerifiedFact {
  return { field, statement, sourceId: source.id };
}

function freezePolicy(value: ExamPolicyProvenance): ExamPolicyProvenance {
  return Object.freeze({
    ...value,
    sources: Object.freeze(value.sources.map((source) => Object.freeze({ ...source }))),
    verifiedFacts: Object.freeze(value.verifiedFacts.map((item) => Object.freeze({ ...item }))),
    unverifiedScopes: Object.freeze([...value.unverifiedScopes]),
  });
}

function policy(
  id: string, recruitmentCycle: string, sources: readonly ExamPolicySource[],
  verifiedFacts: readonly ExamPolicyVerifiedFact[], reviewNote: string,
  additionalLimits: readonly string[] = [], evidenceStatus: ExamPolicyEvidenceStatus = "primary-source-reviewed",
  checkedOn = CHECKED_ON, revision = POLICY_REVISION,
): ExamPolicyProvenance {
  return freezePolicy({
    policyVersion: `${id}@${revision}`, checkedOn, recruitmentCycle,
    evidenceStatus, sources, verifiedFacts, reviewNote,
    unverifiedScopes: [...COMMON_LIMITS, ...additionalLimits],
  });
}

function baseline(id: string): ExamPolicyProvenance {
  return policy(id, "Local diagnostic; no recruitment cycle", [], [],
    "Locally authored baseline. Its duration, target, accuracy threshold and editing are practice choices, not government requirements.",
    [], "local-practice", "2026-10-10", "2026-10-10.v1");
}

function sscSharedFacts(): ExamPolicyVerifiedFact[] {
  return [
    fact("backspacePolicy", "Candidates may revise and correct typing during the remaining allotted time.", SSC_ERRORS),
    fact("errorCategories", "Full mistakes include omitted, substituted, extra, repeated, misspelt or incomplete words/figures. Half mistakes include spacing, English case, punctuation, transposition and paragraph indentation; English case does not apply to Hindi.", SSC_ERRORS),
    fact("submissionPolicy", "Repeating a completed passage is unnecessary; copy the paper's figures/years, paragraph Tab and punctuation spacing as instructed.", SSC_ERRORS),
  ];
}

function sscTyping(id: string, language: "English" | "Hindi", target: number): ExamPolicyProvenance {
  return policy(id, "SSC CHSL 2026, LDC/JSA", [SSC, SSC_ERRORS], [
    fact("durationSeconds", "The ordinary LDC/JSA typing test lasts 10 minutes; eligible scribe candidates receive 5 extra minutes.", SSC),
    fact("targetWpm", `${language} target is ${target} WPM in the cited 2026 notice.`, SSC),
    fact("targetKdph", `${target} WPM is described as approximately ${target * 300} key depressions per hour.`, SSC),
    ...(language === "Hindi" ? [fact("requiredDisplayFont", "The 2026 LDC/JSA Hindi notice requires Mangal only; a Unicode fallback is not proof of that font environment.", SSC)] : []),
    ...sscSharedFacts(),
  ], "The 2026 notice and separate TT/DEST evaluation instructions establish only these named facts. A locally implemented classifier is not the Commission's published machine alignment algorithm or certified score.",
  ["No universal CHSL 2026 typing-error cutoff, scoring denominator, precise UI geometry, warm-up or master passage size is established here.",
    "The 350/300-word local passage target is not an official minimum-input rule. Offered key maps and Mangal availability are not independently certified."]);
}

function sscDest(id: string, target: 8000 | 15000): ExamPolicyProvenance {
  return policy(id, `SSC CHSL 2026, DEO ${target === 8000 ? "Part B" : "Part A"}`, [SSC, SSC_ERRORS], [
    fact("durationSeconds", "Ordinary DEO skill-test duration is 15 minutes; eligible scribe candidates receive 5 extra minutes.", SSC),
    fact("targetKdph", `${target} KDPH is assessed from correct entry of words/key depressions for the relevant DEO posts.`, SSC),
    fact("paperFormat", `English matter may be printed or displayed onscreen; the ${target === 8000 ? "8K" : "15K"} variant is approximately ${target === 8000 ? "2,000-2,200" : "3,700-4,000"} depressions.`, SSC),
    ...sscSharedFacts(),
  ], "The source establishes the KDPH target, ordinary duration, matter range and shared evaluation categories, not browser code-point equality or an actual-word WPM cutoff.",
  ["Local targetWpm, expectedWords and Unicode counts are practice approximations, not certified depression counting.",
    "No authenticated DEO passage, universal error cutoff or exact machine alignment/denominator is established here."]);
}

function sscCgl(id: string): ExamPolicyProvenance {
  return policy(id, "SSC CGL 2026, Paper-I Section-IV DEST", [SSC_CGL, SSC_ERRORS], [
    fact("durationSeconds", "Ordinary DEST lasts 15 minutes; eligible accommodation adds 5 minutes.", SSC_CGL),
    fact("paperFormat", "The qualifying mandatory DEST uses matter of approximately 2,000 key depressions; it is not CHSL's 15,000-KDPH variant.", SSC_CGL),
    fact("errorAllowance", "Section 16.2 specifies maximum DEST errors of 20% UR, 25% OBC/EWS and 30% other categories; named higher-standard posts remain distinct.", SSC_CGL),
    ...sscSharedFacts(),
  ], "The notice supplies duration, matter and category limits; shared TT/DEST guidance supplies error categories and correction. These are not proof of the browser's exact scoring denominator or certified classification.",
  ["The local 8,000 units/hour is an arithmetic practice equivalent, not an official target KDPH or actual-word WPM threshold.",
    "Precise error-percentage denominator, Hindi medium, physical-key counter and numeric final higher-standard cutoffs are not established by this review."]);
}

function rrb(id: string, language: "English" | "Hindi", target: number, minimumWords: number, undergraduate = false): ExamPolicyProvenance {
  const source = undergraduate ? RRB_UG : RRB;
  return policy(id, undergraduate ? "RRB CEN 06/2024 undergraduate CBTST, February 2026" : "RRB CEN 05/2024 graduate CBTST, amended December 2025",
    undergraduate ? [RRB_UG] : [RRB, RRB_AMENDMENT, RRB_CLARIFICATION], [
      fact("durationSeconds", "The evaluated run lasts 10 minutes.", source),
      fact("targetWpm", `Minimum speed is ${target} WPM in ${language}.`, source),
      fact("expectedWords", undergraduate
        ? `The UG notice retains at least ${minimumWords} ${language} typed words and does not state the old whole-paragraph disqualification sentence.`
        : `The original graduate notice states at least ${minimumWords} ${language} words. The later broad all-candidates clarification does not explicitly restate or resolve that minimum-word sentence.`, source),
      fact("examStages", undergraduate
        ? "One-minute warm-up, FIVE-minute break and ten-minute evaluation (60/300/600 seconds); completed passage may restart."
        : "The 24 December amendment replaces the earlier 30-second break: one-minute warm-up, ONE-minute break and ten-minute evaluation (60/60/600 seconds).", undergraduate ? source : RRB_AMENDMENT),
      ...(undergraduate ? [] : [fact("submissionPolicy", "The 30 December clarification requires evaluation of all candidates irrespective of entire-paragraph completion; it removes the whole-paragraph non-evaluation gate.", RRB_CLARIFICATION),
        fact("paperFormat", "The original instructions permit restarting the reference passage after it is completed, while evaluation time remains.", RRB)]),
      fact("backspacePolicy", "Editing tools for correcting typed mistakes are not permitted.", source),
      fact("scoringFormula", "Weighted mistakes are full + half/2; a 5% typed-word allowance precedes a ten-word deduction per remaining mistake, divided by test time.", source),
    ], "The named cycle's published arithmetic and amendments are reviewed; local word alignment is not official mistake classification. Graduate and undergraduate schedules must not be merged.",
    ["RRB full/half category definitions, allowance rounding, exact counting, authentic master paper and pixel-identical software are not established.",
      undergraduate ? "The indexed UG primary text was reviewed, not a directly retrieved/visually inspected PDF; this does not establish a later UG cycle's schedule."
        : "The original graduate minimum-word sentence and later broad clarification leave an interpretation limit; local feedback is produced without an entire-paragraph gate.",
      "KrutiDev/Mangal font names do not certify a browser keyboard adapter, source count or CBI parity."]);
}

function dda(id: string, language: "English" | "Hindi", target: number): ExamPolicyProvenance {
  return policy(id, "DDA 2025 limited departmental Stenographer Grade-C/PA", [DDA], [
    fact("durationSeconds", "Paper-II is a 10-minute typing speed test.", DDA),
    fact("targetWpm", `Paper-II requires ${target} WPM for ${language}.`, DDA),
    ...(language === "Hindi" ? [fact("requiredLayoutLabel", "The circular lists Remington GAIL, InScript and Remington CBI in the named Soni module.", DDA)] : []),
  ], "Circular 29/2025 is dated 29 May 2025. It refers to a particular Soni SSC module and says evaluation criteria will be issued later; BhashaYantra is not that software.",
  ["The local correct-WPM formula, accuracy cutoff, editing policy, key mappings and displayed KDPH equivalent are not verified by this circular.", "This is a limited departmental examination, not a universal DDA recruitment standard."]);
}

function ddaDirect(id: string, language: "English" | "Hindi", target: number, post: "JSA/24" | "Stenographer D/22"): ExamPolicyProvenance {
  return policy(id, `DDA Direct Recruitment 2025, ${post}`, [DDA_DIRECT], [
    fact("durationSeconds", "Ordinary evaluated typing lasts 600 seconds; eligible compensatory evaluation is 900 seconds.", DDA_DIRECT),
    fact("targetWpm", `${post} requires ${target} WPM for ${language}; the explicitly stated threshold is used, not the contradictory example-result sentence.`, DDA_DIRECT),
    fact("examStages", "120-second trial, 600-second break, then 600-second evaluation: 22 ordinary minutes total; eligible compensatory total is 27 minutes.", DDA_DIRECT),
    fact("backspacePolicy", "Backspace and arrow-key correction are permitted; unrestricted typing continues after errors.", DDA_DIRECT),
    fact("requiredLayoutLabel", language === "English" ? "The direct-cycle instructions specify English (US) QWERTY." : "The direct-cycle instructions specify Remington GAIL for Hindi.", DDA_DIRECT),
    fact("requiredDisplayFont", language === "English" ? "The direct-cycle instructions specify Times New Roman." : "The direct-cycle instructions specify Mangal.", DDA_DIRECT),
    fact("paperFormat", "Screen reference highlights the word to type; correct words show green, incorrect words red, and out-of-order words are incorrect.", DDA_DIRECT),
    fact("submissionPolicy", "A top-right countdown ends the run with automatic submission.", DDA_DIRECT),
    fact("scoringFormula", "Net speed = (gross key strokes / 5 - incorrect words * 10) / 10 for the ordinary ten-minute evaluation.", DDA_DIRECT),
    fact("errorAllowance", "No errors are ignored; each incorrect word carries the ten-equivalent-word deduction.", DDA_DIRECT),
  ], "These direct JSA/Stenographer D instructions are separate from departmental Circular 29/2025. Reviewed formula/control facts are not a certified gross-key counter, native font environment or word classifier.",
  ["No fixed master passage size or authenticated typing paper is published in the reviewed sections.",
    "Gross-key encoding, ordered-word segmentation, rounding and compensatory-time score denominator still require parity validation; no official qualification is granted."]);
}

function dsssb(id: string, language: "English" | "Hindi", target: number): ExamPolicyProvenance {
  return policy(id, "DSSSB Post Code 802/23; July 2026 skill-test instructions", [DSSSB], [
    fact("durationSeconds", "Ordinary duration is 10 minutes; the table lists 15 minutes for eligible PwBD candidates.", DSSSB),
    fact("targetWpm", `The instruction table lists ${target} WPM for ${language}.`, DSSSB),
    fact("examStages", "The passage and typing entry are screen-to-screen; the Board provides the computer and keyboard.", DSSSB),
    ...(language === "Hindi" ? [fact("requiredLayoutLabel", "The instructions name KrutiDev/Mangal with Remington GAIL/InScript.", DSSSB)] : []),
  ], "The scanned instruction is dated 15 July 2026; do not confuse a website publication date with the document's issue date.",
  ["Local full correction, correct-word scoring, error cutoffs, word target and KDPH equivalent are not established by the reviewed table.", "The official July language-selection/deemed-English process and accommodations are not implemented here."]);
}

function cpct(id: string, language: "English" | "Hindi", target: number): ExamPolicyProvenance {
  return policy(id, "CPCT linked official typing references; issue dates and universal sitting schedule unresolved",
    [CPCT_ASSESSMENT, CPCT_INSTRUCTIONS, CPCT_RULES, CPCT_SCHEDULE, CPCT], [
      fact("durationSeconds", "The linked rule book and schedule allot 15 minutes to each evaluated typing module; eligible schedule provisions show 20 minutes.", CPCT_RULES),
      fact("targetWpm", `The linked rule book requires ${target} net WPM in ${language} for the typing section.`, CPCT_RULES),
      fact("backspacePolicy", "Unrestricted typing permits correction and deletion; final retained words are evaluated.", CPCT_ASSESSMENT),
      fact("assessmentTimeBasis", "Use time taken until final submission, not a fixed fifteen-minute denominator for early completed submission.", CPCT_ASSESSMENT),
      fact("scoringFormula", "Gross WPM is retained SPACE-delimited words / time taken in minutes; net WPM is correct retained words / time taken, with no additional wrong-word multiplier.", CPCT_ASSESSMENT),
      fact("submissionPolicy", "English instructions permit early final submission only after the entire reference content is typed; otherwise fifteen-minute expiry submits automatically.", CPCT_INSTRUCTIONS),
      ...(language === "Hindi" ? [fact("requiredLayoutLabel", "The linked rule book names Unicode Hindi InScript and Remington GAIL.", CPCT_RULES)] : []),
    ], "The 11 October review recovered linked assessment, instructions, rule-book and schedule sources; the older v1.4 URL's 10 October HTTP 403 remains a separate historical retrieval limit. Standalone typing facts do not certify a full CPCT sitting.",
    ["The undated schedule totals 130/165 minutes while the linked rule book says 150; Hindi mock durations differ between linked sources. No universal mock/bilingual/MCQ timeline is inferred.",
      "Early-submit wording was reviewed in English instructions; corresponding Hindi UI parity, exact word alignment/normalisation and licensed keyboard implementation require validation.",
      "No authenticated typing master paper, complete CPCT score card or recruitment eligibility is established here."]);
}

function rhc(id: string, language: "English" | "Hindi"): ExamPolicyProvenance {
  return policy(id, "Historical subordinate-court rules/2017 LDC instructions, not a current recruitment cycle", [RHC_RULES, RHC_INSTRUCTIONS], [
    fact("targetKdph", "The historical Schedule-I LDC speed paper sets a minimum of 8000 KDPH.", RHC_RULES),
    language === "English"
      ? fact("durationSeconds", "The historical Schedule-I lists a 10-minute overall speed paper, not a current standalone English procedural mode.", RHC_RULES)
      : fact("durationSeconds", "The 2017 instructions give Hindi-only 10 minutes or dual-language 5 minutes per language.", RHC_INSTRUCTIONS),
    fact("backspacePolicy", "The 2017 instructions disallow backspace, deletion and navigation tools.", RHC_INSTRUCTIONS),
  ], language === "English"
    ? "The retained 10-minute English-only profile is practice: the 2017 procedural notice offers Hindi-only or dual-language, not this standalone English mode."
    : "The retained 10-minute Hindi profile matches the historical Hindi-only duration, not the dual-language five-minute allocation or a newer recruitment notice.",
  ["These 2017 documents do not certify the separate 2022-cycle profiles, exact KDPH counting or marks/pass formula.", "The 27 actual-word WPM value and generated word count are local approximations, not an official equivalent threshold."],
  "primary-source-reviewed", "2026-10-10", "2026-10-10.v1");
}

function ahc(id: string, language: "English" | "Hindi", words: number): ExamPolicyProvenance {
  const component = AHC_CLERICAL_2024.modules[language === "Hindi" ? "hi" : "en"];
  return policy(id, "Allahabad High Court Group C clerical cadre 2024-25, advertisement 01/2024", [AHC_2024, AHC_2024_MARKING, AHC_2024_SCHEDULE, AHC_2024_CUTOFFS], [
    fact("durationSeconds", "Both Hindi and English computer typing modules last ten minutes each.", AHC_2024),
    fact("expectedWords", `The ${language} module uses approximately ${words} words of screen-displayed matter.`, AHC_2024),
    fact("targetWpm", `The ${language} module requires net ${language === "Hindi" ? 25 : 30} WPM.`, AHC_2024),
    fact("paperFormat", "Reference matter is displayed on the computer screen; this is not a printed-to-Word paper claim.", AHC_2024),
    fact("requiredModules", "Both the Hindi and English typing components are required. The cited notices do not specify their order.", AHC_2024),
    fact("marksRequirement", "Each language carries 25 marks and requires a minimum of 10 marks; both modules must qualify.", AHC_2024),
    fact("scoringFormula", `Chapter 6 deducts ${component.publishedPenalty} mark per ${language} mistake.`, AHC_2024_MARKING),
    fact("assessmentTimeBasis", "Published speed uses net correct words and the time taken to submit.", AHC_2024_MARKING),
    fact("errorCategories", "The marking scheme covers omitted words, spelling and punctuation, and non-reference content. It separately directs that extra words be omitted from consideration.", AHC_2024_MARKING),
    fact("examStages", "NTA scheduled the Group C Stage II test for 5 March 2025.", AHC_2024_SCHEDULE),
    ...(language === "Hindi" ? [fact("requiredLayoutLabel", "Hindi uses the InScript keyboard layout.", AHC_2024),
      fact("requiredDisplayFont", "Hindi uses Mangal font.", AHC_2024)] : []),
  ], "Chapter 5 establishes length, time and cutoffs for this recruitment cycle. Chapter 6 supplies the per-mistake deduction and speed time basis. Later schedule and cutoff notices provide context for Stage II.",
  ["When an insertion is a penalized non-reference item or an ignored extra word, mistake precedence, unfinished suffix handling, rounding and the minimum mark floor remain unresolved.",
    "The working correction controls, installed font, component order and official evaluation require separate evidence."],
  "primary-source-reviewed", "2026-12-03", "2026-12-03.v1");
}

function rssb(id: string, language: "English" | "Hindi"): ExamPolicyProvenance {
  return policy(id, "RSSB Clerk Grade-II / Junior Assistant 2024, Phase-II speed module only", [RSSB_2024], [
    fact("durationSeconds", "Each of the four Phase-II papers lasts ten minutes.", RSSB_2024),
    fact("expectedWords", `${language} speed matter contains ${language === "Hindi" ? 400 : 500} words.`, RSSB_2024),
    fact("scoringFormula", `Each correct ${language} word earns ${language === "Hindi" ? "0.0625" : "0.05"} mark; incorrect words earn no marks, with maximum 25 for that speed paper.`, RSSB_2024),
    fact("marksRequirement", "The standard minimum is 9 of 25 in each of the four papers; the source's SC/ST relaxation must not be inferred automatically.", RSSB_2024),
    fact("moduleSequence", "Hindi speed, English speed, Hindi efficiency, English efficiency are four separate required papers, each ten minutes and 25 marks.", RSSB_2024),
    fact("backspacePolicy", "Only the current word can be corrected until Space or Enter commits it; older completed words are locked, with Ctrl/Alt restricted.", RSSB_2024),
    ...(language === "Hindi" ? [fact("requiredDisplayFont", "The Hindi source requires DevLys 010; Unicode/Classic rendering is not this native encoded font.", RSSB_2024)] : []),
  ], "Only a single speed-paper arithmetic contract is implemented; its derived practice WPM equivalent is not a published qualifying-WPM threshold. The four-paper programme remains distinct.",
  ["Native MS Word 2013 / MS Excel 2013 efficiency tasks and complete four-paper qualification are not implemented.",
    "Licensed DevLys 010 font/key-map parity is absent; Hindi rehearsal is blocked rather than presented as the official environment.",
    "No authenticated speed/efficiency past paper or certified local word matcher is supplied by these profiles."]);
}

function rhc2022(id: string, language: "English" | "Hindi"): ExamPolicyProvenance {
  return policy(id, `Rajasthan High Court 2022 recruitment, ${language} speed part; procedure posted January 2026`, [RHC_2022_AD, RHC_2022_PROCEDURE], [
    fact("durationSeconds", "Hindi and English speed parts each last five minutes and each carry 25 marks; the separate efficiency paper lasts ten minutes and carries 50.", RHC_2022_AD),
    fact("targetKdph", "The advertisement sets a minimum speed of 8,000 key depressions per hour.", RHC_2022_AD),
    fact("marksRequirement", "The combined 50-mark speed paper requires 20 marks for SC/ST/PH or 22.5 for others, not that minimum separately out of each 25; efficiency has the same 20/22.5 minima out of 50, plus an overall 50% requirement.", RHC_2022_AD),
    fact("moduleSequence", "Hindi five minutes, confirmation and optional two-minute break, then English five minutes and confirmation; a five-minute distribution gap precedes ten-minute printed-question native Office efficiency.", RHC_2022_PROCEDURE),
    fact("backspacePolicy", "Only the current word can be corrected with Backspace before Space commits it; Delete, navigation and spell-check are restricted.", RHC_2022_PROCEDURE),
    fact("paperFormat", "The procedure displays reference matter above typing input and permits passage repetition if time remains.", RHC_2022_PROCEDURE),
    fact("requiredDisplayFont", `The source font is ${language === "Hindi" ? "KrutiDev 010" : "Calibri"}; a browser fallback is not native-font parity.`, RHC_2022_PROCEDURE),
  ], "The five-minute speed parts are from the 2022 advertisement and its later published procedure, not the historical 2017 ten-minute profile. Partial local KDPH estimates cannot establish combined marks or final qualification.",
  ["The ten-minute native Office efficiency paper, certified key-depression counting and combined speed/efficiency marks assessment are not implemented.",
    "The procedure's authority listing was posted 21 January 2026; the PDF header has no printed issue date. No authentic paper or exact legacy-font adapter is claimed."]);
}

function bsfPattern(id: string): ExamPolicyProvenance {
  return policy(id, "BSF HCM direct-recruitment pattern practice; detailed direct-cycle rules unresolved", [BSF_PATTERN_REFERENCE], [],
    "The public BSF landing page was reviewed, but the detailed direct-cycle typing notice was not retrieved. Third-party descriptions remain pattern inspiration only; the separate ITBP LDCE 2024 rule is not this direct-recruitment policy.",
    ["Ten-minute duration, 35/30 targets, printed-reference medium, full correction and offered layouts remain local assumptions.",
      "Neither vendor 5% nor LDCE 10% tolerance is verified for this direct profile; no official penalty or pass/fail is claimed.",
      "Original local practice papers are not official or previous-year question papers; no competitor passage corpus was copied.",
      "Native Microsoft Word/Excel, exact font/layout, full/half mistakes, category cutoffs and direct-cycle amendments remain unresolved."], "reference-only");
}

function cbsePattern(id: string, language: "English" | "Hindi", target: number): ExamPolicyProvenance {
  return policy(id, "CBSE Junior Assistant post 11/24, December 2024 recruitment; typing stage July 2025", [CBSE_AD, CBSE_PATTERN_REFERENCE], [
    fact("targetWpm", `Junior Assistant computer typing requires ${target} WPM in ${language}; the skill stage is qualifying.`, CBSE_AD),
    fact("targetKdph", `${target} WPM corresponds to ${target * 300} KDPH using five keys per standard word; this does not establish a paper-size/input minimum.`, CBSE_AD),
  ], "Only speed/equivalence and the qualifying skill stage are established by the primary advertisement. This is Junior Assistant, not KVS/NVS Junior Secretariat Assistant. A third-party printed-to-Word description does not establish CBSE's official environment.",
  ["Ten-minute duration, printed medium, correction, font/layout, repetition, master passage size and exact scoring/penalty remain unverified preparation assumptions.",
    "Native Microsoft Word/Excel and authentic typing PYQs are not implemented or certified; original local content remains separately labelled.",
    "The later DRQ2026 schedule is a separate cycle and does not retroactively verify this profile's unspecified controls."]);
}

/** All existing IDs are covered; adding a profile requires an explicit evidence review. */
export const EXAM_POLICY_PROVENANCE: Readonly<Record<string, ExamPolicyProvenance>> = Object.freeze({
  "general-english": baseline("general-english"),
  "general-hindi": baseline("general-hindi"),
  "ssc-chsl-english": sscTyping("ssc-chsl-english", "English", 35),
  "ssc-chsl-hindi": sscTyping("ssc-chsl-hindi", "Hindi", 30),
  "rrb-ntpc-english": rrb("rrb-ntpc-english", "English", 30, 300),
  "rrb-ntpc-hindi": rrb("rrb-ntpc-hindi", "Hindi", 25, 250),
  "dda-stenographer-english": dda("dda-stenographer-english", "English", 40),
  "dda-stenographer-hindi": dda("dda-stenographer-hindi", "Hindi", 35),
  "dsssb-802-23-english": dsssb("dsssb-802-23-english", "English", 35),
  "dsssb-802-23-hindi": dsssb("dsssb-802-23-hindi", "Hindi", 30),
  "ssc-dest-8000": sscDest("ssc-dest-8000", 8000),
  "ssc-dest-15000": sscDest("ssc-dest-15000", 15000),
  "cpct-english": cpct("cpct-english", "English", 30),
  "cpct-hindi": cpct("cpct-hindi", "Hindi", 20),
  "rajasthan-hc-english": rhc("rajasthan-hc-english", "English"),
  "rajasthan-hc-hindi": rhc("rajasthan-hc-hindi", "Hindi"),
  "allahabad-hc-english": ahc("allahabad-hc-english", "English", 300),
  "allahabad-hc-hindi": ahc("allahabad-hc-hindi", "Hindi", 250),
  "bsf-hcm-english": bsfPattern("bsf-hcm-english"),
  "bsf-hcm-hindi": bsfPattern("bsf-hcm-hindi"),
  "cbse-jsa-english": cbsePattern("cbse-jsa-english", "English", 35),
  "cbse-jsa-hindi": cbsePattern("cbse-jsa-hindi", "Hindi", 30),
  "dda-direct-jsa-english": ddaDirect("dda-direct-jsa-english", "English", 35, "JSA/24"),
  "dda-direct-jsa-hindi": ddaDirect("dda-direct-jsa-hindi", "Hindi", 30, "JSA/24"),
  "dda-direct-steno-d-english": ddaDirect("dda-direct-steno-d-english", "English", 40, "Stenographer D/22"),
  "dda-direct-steno-d-hindi": ddaDirect("dda-direct-steno-d-hindi", "Hindi", 35, "Stenographer D/22"),
  "rrb-ntpc-ug-english": rrb("rrb-ntpc-ug-english", "English", 30, 300, true),
  "rrb-ntpc-ug-hindi": rrb("rrb-ntpc-ug-hindi", "Hindi", 25, 250, true),
  "rssb-2024-english-speed": rssb("rssb-2024-english-speed", "English"),
  "rssb-2024-hindi-speed": rssb("rssb-2024-hindi-speed", "Hindi"),
  "rhc-2022-english-speed": rhc2022("rhc-2022-english-speed", "English"),
  "rhc-2022-hindi-speed": rhc2022("rhc-2022-hindi-speed", "Hindi"),
  "ssc-cgl-dest": sscCgl("ssc-cgl-dest"),
});

export function getExamPolicyProvenance(profile: Pick<ExamProfile, "id" | "verification">): ExamPolicyProvenance {
  const known = Object.hasOwn(EXAM_POLICY_PROVENANCE, profile.id) ? EXAM_POLICY_PROVENANCE[profile.id] : undefined;
  if (known) return known;
  // An imported/custom profile must never inherit an official evidence badge.
  return policy("unregistered-profile", "Unreviewed local/imported profile", [], [],
    "No reviewed provenance is registered for this profile. Treat every setting as provisional practice.",
    ["No profile-specific official fact has been reviewed."], profile.verification === "practice" ? "local-practice" : "reference-only");
}
