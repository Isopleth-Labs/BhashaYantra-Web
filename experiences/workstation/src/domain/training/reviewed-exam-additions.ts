import type { ExamProfile } from "./exam-profiles";
import { DDA_DIRECT_SOURCE_URL, getDdaDirectFormat, type DdaDirectPost } from "./dda-direct-format";
import { STATE_EXAM_SOURCES } from "./state-exam-format";

const disclaimer = "Source-linked practice simulation, not official exam software. Only cited rule facts are reviewed; original matter, local word classification and browser keyboard/font rendering are not certified. A partial module result is not full exam qualification.";

function dda(post: DdaDirectPost, language: "en" | "hi"): ExamProfile {
  const format = getDdaDirectFormat(post, language);
  const stem = post === "jsa-24" ? "dda-direct-jsa" : "dda-direct-steno-d";
  const title = post === "jsa-24" ? "JSA, post 24" : "Stenographer D, post 22";
  return Object.freeze<ExamProfile>({
    id: `${stem}-${language === "en" ? "english" : "hindi"}`,
    name: `DDA Direct 2025 ${title} — ${language === "en" ? "English" : "Hindi"}`,
    shortName: `DDA Direct ${post === "jsa-24" ? "JSA" : "Steno D"} ${language.toUpperCase()}`,
    authority: "DDA Direct Recruitment 2025", category: "dda", language,
    durationSeconds: 600, targetWpm: format.targetWpm, minimumAccuracy: 0,
    scoringModel: "dda-direct-wpm", backspacePolicy: "full", expectedWords: format.targetWpm * 10,
    passageOffset: post === "jsa-24" ? 55 : 57, tier: "pro", verification: "official-reference", verifiedOn: "2026-10-11",
    officialSourceUrl: DDA_DIRECT_SOURCE_URL, officialSourceLabel: "DDA Direct Recruitment 2025, Annexure typing instructions",
    allowedLayoutIds: language === "en" ? ["english-qwerty"] : ["remington-gail"],
    ...(language === "hi" ? { requiredLayoutId: "remington-gail", requiredDisplayFontId: "mangal" } as const : {}),
    rules: ["2-minute trial, 10-minute break, then 10-minute evaluated typing", "Full correction; current-word guidance and red/green feedback are described by this source",
      "Net speed = (gross key strokes / 5 − incorrect words × 10) / 10; no mistake allowance",
      "Original local reference; gross Unicode/source counts and mistake segmentation remain proxies, not official results"],
    disclaimer,
  });
}

function rrbUg(language: "en" | "hi"): ExamProfile {
  return Object.freeze<ExamProfile>({
    id: `rrb-ntpc-ug-${language === "en" ? "english" : "hindi"}`,
    name: `RRB CEN 06/2024 UG — ${language === "en" ? "English" : "Hindi"}`,
    shortName: `RRB UG ${language.toUpperCase()}`, authority: "Railway Recruitment Boards — UG CEN 06/2024",
    category: "rrb", language, durationSeconds: 600, targetWpm: language === "en" ? 30 : 25,
    minimumAccuracy: 0, scoringModel: "rrb-wpm", backspacePolicy: "disabled", expectedWords: language === "en" ? 300 : 250,
    passageOffset: 61, tier: "pro", verification: "official-reference", verifiedOn: "2026-10-11",
    officialSourceUrl: "https://www.rrbthiruvananthapuram.gov.in/assets/pdf/Special_Instructions_to_CBTST_CEN_062024_6_2_2026.pdf",
    officialSourceLabel: "RRB CEN 06/2024 special instructions, 6 February 2026",
    allowedLayoutIds: language === "en" ? ["english-qwerty"] : ["classic-hindi", "inscript"],
    rules: ["1-minute trial, FIVE-minute break, then 10-minute evaluated typing", "Repeat reference after completion; editing tools are restricted",
      "300 English / 250 Hindi retained minimum words; local weighted-error classification remains provisional"], disclaimer,
  });
}

function rssb(language: "en" | "hi"): ExamProfile {
  return Object.freeze<ExamProfile>({
    id: `rssb-2024-${language === "en" ? "english" : "hindi"}-speed`,
    name: `RSSB Clerk/JA 2024 — ${language === "en" ? "English" : "Hindi"} speed paper ONLY`,
    shortName: `RSSB ${language.toUpperCase()} speed`, authority: "RSSB 2024 — speed modules only", category: "general", language,
    durationSeconds: 600, targetWpm: language === "en" ? 18 : 14.4, targetMarks: 9, minimumAccuracy: 0,
    scoringModel: "rssb-speed-marks", backspacePolicy: "current-word", expectedWords: language === "en" ? 500 : 400,
    passageOffset: 65, tier: "pro", verification: "official-reference", verifiedOn: "2026-10-11",
    officialSourceUrl: STATE_EXAM_SOURCES.rssb2024.url, officialSourceLabel: "RSSB Phase-II guidelines, 12 December 2024",
    allowedLayoutIds: language === "en" ? ["english-qwerty"] : ["classic-hindi"],
    rehearsalUnavailableReason: language === "hi" ? "The source requires DevLys 010. A licensed DevLys font and verified keyboard adapter are not present; only explicitly approximate practice is available." : undefined,
    rules: ["One speed paper: 10 minutes, maximum 25 marks, standard minimum 9 marks", language === "en" ? "500 words; each correctly typed word earns 0.05 mark" : "400 words; each correctly typed word earns 0.0625 mark",
      "Space/Enter commits and locks a word; older completed words cannot be edited", "All four required modules: Hindi speed → English speed → Hindi efficiency → English efficiency",
      "Native Word/Excel efficiency and complete four-paper qualification are not implemented"], disclaimer,
  });
}

export const REVIEWED_EXAM_ADDITIONS: readonly ExamProfile[] = Object.freeze([
  dda("jsa-24", "en"), dda("jsa-24", "hi"), dda("stenographer-d-22", "en"), dda("stenographer-d-22", "hi"),
  rrbUg("en"), rrbUg("hi"), rssb("en"), rssb("hi"),
  ...(["en", "hi"] as const).map(language => Object.freeze<ExamProfile>({
    id: `rhc-2022-${language === "en" ? "english" : "hindi"}-speed`,
    name: `Rajasthan HC 2022 cycle — ${language === "en" ? "English" : "Hindi"} speed part ONLY`,
    shortName: `RHC 2022 ${language.toUpperCase()}`, authority: "Rajasthan High Court 2022 cycle — separate speed parts", category: "rajasthan-court", language,
    durationSeconds: 300, targetWpm: 8000 / 300, targetKdph: 8000, minimumAccuracy: 0,
    scoringModel: "kdph", backspacePolicy: "current-word", expectedWords: 250, passageOffset: 66,
    tier: "pro", verification: "official-reference", verifiedOn: "2026-10-11",
    officialSourceUrl: "https://hcraj.nic.in/hcraj/hcraj_admin/uploadfile/recruitment/cns176899653055.pdf",
    officialSourceLabel: "Rajasthan HC 2022-cycle computer-test instructions, posted 21 January 2026",
    allowedLayoutIds: language === "en" ? ["english-qwerty"] : ["classic-hindi"],
    rules: ["This is one five-minute speed part, not a full examination", "Both speed parts: Hindi five minutes → confirmation / optional two-minute break → English five minutes",
      "Only the current word can be corrected until Space; delete/navigation/spell-check are restricted", "The passage may be repeated if time remains",
      "After both speed parts, a five-minute distribution gap precedes the ten-minute printed-question native Office efficiency paper; it is not implemented",
      "Hindi KrutiDev 010 / English Calibri are native source fonts; retained Unicode/source adapters are not pixel-identical legacy-font testing",
      "Speed marks and combined category qualification are not inferred from the KDPH practice proxy"], disclaimer,
  })),
  Object.freeze({
    id: "ssc-cgl-dest", name: "SSC CGL DEST 2026 — English matter practice", shortName: "CGL DEST", authority: "Staff Selection Commission",
    category: "ssc", language: "en", durationSeconds: 900, targetWpm: 8000 / 300, targetKdph: 8000,
    minimumAccuracy: 0, scoringModel: "kdph", backspacePolicy: "full", expectedWords: 440, passageOffset: 68,
    tier: "pro", verification: "official-reference", verifiedOn: "2026-10-11", allowedLayoutIds: ["english-qwerty"],
    officialSourceUrl: "https://ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/Notice_of_adv_cgl_2026.pdf",
    officialSourceLabel: "SSC CGL 2026 notice, sections 13.9.10.1–7",
    rules: ["15-minute DEST; matter of about 2,000 key depressions", "This is not CHSL's 15,000-KDPH post variant",
      "8,000 local units/hour is an arithmetic training equivalent, not the category/post-specific official error cutoff", "Revised SSC full/half error categories are reviewed separately; local classifier is not certified"], disclaimer,
  } as ExamProfile),
]);
