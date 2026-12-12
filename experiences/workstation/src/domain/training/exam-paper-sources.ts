/** Linked-source inventory, not an embedded paper bank or a rule-certification
 * registry. Only these four reviewed authority families are covered here.
 * No retrieved public notice authorizes copying an entire typing-paper corpus.
 */
export type ExamPaperAuthorityFamily = "bsf-hcm" | "cbse-junior-assistant" | "dsssb-802-23" | "dda-2025";
export type ExamPaperSourceKind = "rule-notice" | "actual-typing-paper" | "mock-guide" | "authority-index";

export interface ExamPaperLinkedSource {
  readonly id: string;
  readonly title: string;
  readonly url: string;
  readonly kind: ExamPaperSourceKind;
  readonly recruitmentCycle: string;
  readonly issuedOn?: string;
  readonly checkedOn: "2026-10-11";
  readonly locator: string;
  readonly availability: "reviewed" | "listed" | "unavailable";
  readonly reuseLicence: "unknown";
  readonly use: "link-only";
  readonly note: string;
}

export interface ExamPaperSourceInventory {
  readonly family: ExamPaperAuthorityFamily;
  readonly recruitmentCycle: string;
  readonly authenticPaperAvailability: "not-located";
  readonly authenticPaperCount: 0;
  readonly sources: readonly ExamPaperLinkedSource[];
  readonly limitation: string;
}

function source(value: Omit<ExamPaperLinkedSource, "checkedOn" | "reuseLicence" | "use">): ExamPaperLinkedSource {
  return Object.freeze({ ...value, checkedOn: "2026-10-11", reuseLicence: "unknown", use: "link-only" });
}

function inventory(value: Omit<ExamPaperSourceInventory, "authenticPaperAvailability" | "authenticPaperCount">): ExamPaperSourceInventory {
  return Object.freeze({ ...value, authenticPaperAvailability: "not-located", authenticPaperCount: 0, sources: Object.freeze(value.sources) });
}

export const EXAM_PAPER_SOURCE_INVENTORIES: readonly ExamPaperSourceInventory[] = Object.freeze([
  inventory({
    family: "bsf-hcm", recruitmentCycle: "CAPF common direct recruitment 2024; retained BSF HCM practice pattern",
    sources: [
      source({ id: "bsf-public-portal", title: "BSF recruitment portal - public notices", url: "https://rectt.bsf.gov.in/", kind: "authority-index", recruitmentCycle: "Public recruitment index checked October 2026", locator: "Public landing-page notices", availability: "reviewed", note: "Public HTTP fallback was reviewed after the web reader returned 403. No authenticated candidate record was opened. The direct-2024 detailed notice and authentic skill-test paper were not located." }),
      source({ id: "bsf-2026-cbt-mock", title: "BSF 2026 Steno/Ministerial public CBT mock (not typing paper)", url: "https://cdn4.digialm.com/OnlineAssessment/index.html?1258@@M706", kind: "mock-guide", recruitmentCycle: "2026 CBT for 2024 direct entry and LDCE", locator: "Linked by BSF public recruitment portal", availability: "listed", note: "This is listed as the written-examination static mock. It is not evidence of a typing passage, skill-test editing controls or PYQ reuse rights." }),
    ],
    limitation: "No authentic public BSF direct-recruitment typing paper/PYQ was located. A different LDCE 2024 notice must not be substituted for the direct-recruitment rule cycle.",
  }),
  inventory({
    family: "cbse-junior-assistant", recruitmentCycle: "CBSE 31 December 2024 recruitment, Junior Assistant post 11/24",
    sources: [
      source({ id: "cbse-ja-2024-advert", title: "CBSE Superintendent / Junior Assistant detailed advertisement", url: "https://www.cbse.gov.in/cbsenew/documents/Detailed_Notification_SUPDT_JA_31122024.pdf", kind: "rule-notice", recruitmentCycle: "31 December 2024 recruitment; Junior Assistant 11/24", issuedOn: "2024-12-31", locator: "Printed page 5, recruitment rules; page 9, Junior Assistant selection", availability: "reviewed", note: "Establishes qualifying 35 English / 30 Hindi WPM and five-key equivalents. Does not establish a ten-minute printed-paper/native-Word interface or full/half penalty schedule." }),
      source({ id: "cbse-ja-july-2025-schedule", title: "CBSE Junior Assistant typing skill schedule", url: "https://www.cbse.gov.in/cbsenew/documents/Public_Notice_Tier_2_2024_2025_09062025.pdf", kind: "rule-notice", recruitmentCycle: "CBSE recruitment 2024-2025, Junior Assistant", issuedOn: "2025-06-09", locator: "Page 1, skill-test schedule paragraph", availability: "reviewed", note: "Schedules the Junior Assistant skill test in Delhi, 3-5 July 2025. It is not the passage paper or an evaluation/keyboard manual." }),
      source({ id: "cbse-recruitment-index", title: "CBSE official recruitment archive", url: "https://www.cbse.gov.in/cbsenew/recruitment.html", kind: "authority-index", recruitmentCycle: "Multiple separately labelled cycles", locator: "Recruitment listing, 2024-2026", availability: "reviewed", note: "Tier-1/Tier-2 written question-paper links are not authenticated typing skill-test passages. DRQ2026 and KVS/NVS conducted by CBSE are different recruitments." }),
    ],
    limitation: "No authentic public CBSE Junior Assistant typing passage/PYQ was located. Printed format, ten-minute duration, Hindi font, editing, replay and precise error schedule remain unverified for this cycle.",
  }),
  inventory({
    family: "dsssb-802-23", recruitmentCycle: "DSSSB post 802/23; July 2026 typing skill test",
    sources: [
      source({ id: "dsssb-802-instructions", title: "DSSSB 802/23 official typing skill-test instructions", url: "https://dsssb.delhi.gov.in/sites/default/files/DSSSB/circulars-orders/general_instructions_1978_1.pdf", kind: "rule-notice", recruitmentCycle: "Post 802/23, July 2026", issuedOn: "2026-07-15", locator: "All six pages reviewed; pages 1-2, Important Note and items 9-14", availability: "reviewed", note: "Scanned PDF was visually inspected. Screen-to-screen, normal ten-minute / eligible PwBD fifteen-minute duration, 35/30 WPM and Hindi font/layout options are established; exact penalty scoring is not." }),
      source({ id: "dsssb-802-en-mock-listing", title: "DSSSB official English typing mock listing", url: "https://dsssb.delhi.gov.in/node/72904", kind: "mock-guide", recruitmentCycle: "Post 802/23, July 2026", issuedOn: "2026-07-15", locator: "Official listing and public mock URL M695", availability: "reviewed", note: "Authority-listed public interface familiarisation. Not an authentic examination PYQ PDF or a licence to reproduce its sample text." }),
      source({ id: "dsssb-802-hi-mock-listing", title: "DSSSB official Hindi typing mock listing", url: "https://dsssb.delhi.gov.in/node/72905", kind: "mock-guide", recruitmentCycle: "Post 802/23, July 2026", issuedOn: "2026-07-15", locator: "Official listing and public mock URL M696", availability: "listed", note: "Primary listing is indexed; a fresh reader request timed out. The listed sample's corpus reuse licence was not established." }),
      source({ id: "dsssb-802-en-mock", title: "Authority-linked English typing mock - external", url: "https://cdn4.digialm.com/OnlineAssessment/index.html?1258@@M695", kind: "mock-guide", recruitmentCycle: "Post 802/23, July 2026", locator: "DSSSB official English mock listing", availability: "listed", note: "Public JavaScript mock linked by DSSSB; runtime and sample text were not imported into BhashaYantra." }),
      source({ id: "dsssb-802-hi-mock", title: "Authority-linked Hindi typing mock - external", url: "https://cdn4.digialm.com/OnlineAssessment/index.html?1258@@M696", kind: "mock-guide", recruitmentCycle: "Post 802/23, July 2026", locator: "DSSSB official Hindi mock listing", availability: "listed", note: "Public JavaScript mock linked by DSSSB; runtime and sample text were not imported into BhashaYantra." }),
    ],
    limitation: "Official public mock links are located, but no authentic past typing-test PDF or permission for copying the sample/corpus was located. Mock links and original local practice sets remain distinct.",
  }),
  inventory({
    family: "dda-2025", recruitmentCycle: "DDA 2025: direct recruitment and retained departmental examination are separate",
    sources: [
      source({ id: "dda-direct-2025-notice", title: "DDA Direct Recruitment 2025 final notification", url: "https://dda.gov.in/sites/default/files/latest_jobs/dda_final_notification_dr_2025_dated_26_sep_2025.pdf", kind: "rule-notice", recruitmentCycle: "Direct Recruitment 2025, JSA 24 / Stenographer Grade D 22", issuedOn: "2025-09-26", locator: "Printed pages 72-75 (Steno D), 79-82 (JSA)", availability: "reviewed", note: "Full relevant pages visually reviewed after public PDF retrieval. Named direct-recruitment stages/controls/formula are not applicable to departmental Circular 29/2025." }),
      source({ id: "dda-departmental-29-2025", title: "DDA Circular 29/2025 - departmental Stenographer C/PA", url: "https://dda.gov.in/sites/default/files/Personnel/circular_no_2911062025.pdf", kind: "rule-notice", recruitmentCycle: "Limited departmental Stenographer C/PA 2025", issuedOn: "2025-05-29", locator: "Page 1, Paper II and paragraphs 3-4", availability: "reviewed", note: "Retained earlier primary review: ten-minute 40/35 WPM, named layouts; evaluation details deferred. This is a different post/cycle, not direct JSA or Steno D." }),
      source({ id: "dda-official-jobs-index", title: "DDA official latest jobs", url: "https://dda.gov.in/latest-jobs", kind: "authority-index", recruitmentCycle: "Direct Recruitment 2025 and other separate recruitment listings", locator: "Job category Direct Recruitment 2025", availability: "reviewed", note: "Rules refer candidates here for a mock if published. Historical 2020/2023 mocks are not interchangeable with the 2025 cycle. No 2025 authentic typing paper was located." }),
    ],
    limitation: "The reviewed 2025 rule PDF contains instructions, not the actual passage paper. No authentic public 2025 typing passage/PYQ or reusable passage licence was located; do not relabel original practice as official.",
  }),
]);

export function getExamPaperSourceInventory(profileId: string): ExamPaperSourceInventory | null {
  let family: ExamPaperAuthorityFamily | null = null;
  if (/^bsf-hcm-(english|hindi)$/.test(profileId)) family = "bsf-hcm";
  if (/^cbse-jsa-(english|hindi)$/.test(profileId)) family = "cbse-junior-assistant";
  if (/^dsssb-802-23-(english|hindi)$/.test(profileId)) family = "dsssb-802-23";
  if (/^dda-(stenographer|direct-jsa|direct-steno-d|direct-stenographer)-(english|hindi)$/.test(profileId)) family = "dda-2025";
  return EXAM_PAPER_SOURCE_INVENTORIES.find((value) => value.family === family) ?? null;
}
