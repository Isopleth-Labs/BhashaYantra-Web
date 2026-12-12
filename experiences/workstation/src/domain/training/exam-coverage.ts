/**
 * Public guide inventory is not an engine inventory. This dated, read-only
 * manifest connects names to real local profile IDs and keeps missing coverage
 * visible. It is deliberately not a route registry or entitlement grant.
 */
export type ExamCoverageStatus = "source-linked-partial" | "needs-primary-review"
  | "native-module-unavailable" | "local-practice";
export type ExamCoverageCategory = "central" | "railway" | "state" | "court" | "institution" | "local";

export interface ExamCoverageEntry {
  readonly id: string;
  readonly title: string;
  readonly category: ExamCoverageCategory;
  readonly inventoryKind: "vendor-guide" | "local-profile-group";
  /** A third-party discovery link, never the authority for an official rule. */
  readonly vendorGuideUrl?: string;
  readonly implementedProfileIds: readonly string[];
  readonly coverageStatus: ExamCoverageStatus;
  readonly limitation: string;
}

export const EXAM_COVERAGE_CHECKED_ON = "2026-10-12";
export const EXAM_COVERAGE_NOTICE = "Guide pages, language profiles and complete exam engines are different units. No entry certifies official software, authentic previous-year papers, current-cycle eligibility or complete examination qualification.";

const unresolved = "No dedicated local exam profile. Match the exact post/cycle to primary instructions, scoring, layouts and papers before enabling an exam claim.";
const localMatter = "Local original practice matter; no authentic previous-year typing paper is supplied.";

function guide(id: string, title: string, category: ExamCoverageCategory, path: string,
  implementedProfileIds: readonly string[] = [], coverageStatus: ExamCoverageStatus = "needs-primary-review",
  limitation = unresolved): ExamCoverageEntry {
  return Object.freeze({ id, title, category, inventoryKind: "vendor-guide" as const,
    vendorGuideUrl: `https://www.typingwale.com/exams/${path}`, implementedProfileIds: Object.freeze([...implementedProfileIds]),
    coverageStatus, limitation });
}

function local(id: string, title: string, category: ExamCoverageCategory, implementedProfileIds: readonly string[],
  coverageStatus: ExamCoverageStatus, limitation: string): ExamCoverageEntry {
  return Object.freeze({ id, title, category, inventoryKind: "local-profile-group" as const,
    implementedProfileIds: Object.freeze([...implementedProfileIds]), coverageStatus, limitation });
}

/** 44 distinct public guide leaves; hubs, quizzes and old SSC duplicate excluded. */
export const VENDOR_EXAM_GUIDE_COVERAGE: readonly ExamCoverageEntry[] = Object.freeze([
  guide("cpct", "MP CPCT", "state", "cpct-typing-test", ["cpct-english", "cpct-hindi"], "source-linked-partial",
    `Typing sections only. MCQ/full bilingual sitting, conflicting mock schedules and official word normalization are not certified. ${localMatter}`),
  guide("rrb-ntpc-graduate", "RRB NTPC Graduate", "railway", "rrb-ntpc-typing-test/graduate", ["rrb-ntpc-english", "rrb-ntpc-hindi"], "source-linked-partial",
    `CEN 05/2024 source-linked typing practice; amendments are cycle-specific. Error alignment and keyboard parity are local estimates. ${localMatter}`),
  guide("rrb-ntpc-undergraduate", "RRB NTPC Undergraduate", "railway", "rrb-ntpc-typing-test/under-graduate", ["rrb-ntpc-ug-english", "rrb-ntpc-ug-hindi"], "source-linked-partial",
    `CEN 06/2024 is separately mapped; its break must not inherit the graduate cycle. Error alignment remains local. ${localMatter}`),
  guide("rrb-gdce", "RRB GDCE", "railway", "rrb-gdce-typing-test"),
  guide("patna-high-court", "Patna High Court", "court", "patna-high-court-typing-test"),
  guide("bihar-civil-court", "Bihar Civil Court", "court", "bihar-civil-court-typing-test"),
  guide("bssc-inter-level", "BSSC Inter Level", "state", "bssc-inter-level-typing-test"),
  guide("upsssc-junior-assistant", "UPSSSC Junior Assistant", "state", "upsssc-junior-assistant-typing-test", [], "needs-primary-review",
    "Both-language speed targets have primary evidence; the exact duration, editor window, grace/errors and penalty formula still need matching primary instructions. No dedicated profile is enabled."),
  guide("up-police", "UP Police", "state", "up-police-typing-test"),
  guide("beltron-deo", "BELTRON DEO", "state", "beltron-deo-typing-test"),
  guide("bihar-vidhan-parishad", "Bihar Vidhan Parishad", "state", "bihar-vidhan-parishad-typing-test"),
  guide("bpssc-bihar-police", "BPSSC Bihar Police", "state", "bpssc-bihar-police-typing-test"),
  guide("bihar-vidhan-sabha", "Bihar Vidhan Sabha", "state", "bihar-vidhan-sabha-typing-test"),
  guide("mp-police-asi-ldc", "MP Police ASI/LDC", "state", "mp-police-asi-ldc-typing-test"),
  guide("mphc-jja", "MP High Court JJA", "court", "mphc-jja-typing-test"),
  guide("mphc-assistant-grade-3", "MP High Court Assistant Grade 3", "court", "mphc-assistant-grade-3-typing-test"),
  guide("bsf-hcm", "BSF Head Constable Ministerial", "central", "bsf-hcm-typing-test", ["bsf-hcm-english", "bsf-hcm-hindi"], "needs-primary-review",
    `Original pattern-practice profiles exist, not a verified printed exam/PYQ/native Word or authority penalty engine. Obtain the exact recruitment-cycle instructions. ${localMatter}`),
  guide("uppsc-ro-aro", "UPPSC RO/ARO", "state", "uppsc-ro-aro-typing-test"),
  guide("allahabad-hc-ro-aro", "Allahabad High Court RO/ARO", "court", "allahabad-high-court-ro-aro-typing-test"),
  guide("allahabad-hc-junior-assistant", "Allahabad High Court Junior Assistant", "court", "allahabad-high-court-junior-assistant-typing-test", ["allahabad-hc-english", "allahabad-hc-hindi"], "source-linked-partial",
    `2024-25 Group C source facts are mapped. Individual language practice is not the complete both-language marks/qualification sitting or official matcher. ${localMatter}`),
  guide("rhc-ldc-jja-ja", "Rajasthan High Court LDC/JJA/JA", "court", "rajasthan-high-court-typing-test/ldc-jja-ja",
    ["rajasthan-hc-english", "rajasthan-hc-hindi", "rhc-2022-english-speed", "rhc-2022-hindi-speed"], "native-module-unavailable",
    `2017 references and 2022-cycle speed parts remain distinct. Combined bilingual marks, category qualification and native Office efficiency are not a complete local sitting. ${localMatter}`),
  guide("rhc-system-assistant", "Rajasthan High Court System Assistant", "court", "rajasthan-high-court-typing-test/system-assistant", [], "native-module-unavailable",
    "No dedicated local profile or native Word/Excel efficiency grading. Do not substitute the LDC/JJA cycle; primary post-specific review remains required."),
  guide("rhc-stenographer", "Rajasthan High Court Stenographer", "court", "rajasthan-high-court-typing-test/stenographer", [], "native-module-unavailable",
    "No dedicated typing-exam profile. Generic local stenography/Office lessons do not establish this cycle's speed, shorthand or efficiency examination."),
  guide("rssb-ldc", "RSSB Clerk Grade II / Junior Assistant", "state", "rssb-ldc-typing-test", ["rssb-2024-english-speed", "rssb-2024-hindi-speed"], "native-module-unavailable",
    `Only the 2024 speed papers are mapped. Hindi requires unavailable verified DevLys rendering; two native Office efficiency papers and full four-paper qualification are missing. ${localMatter}`),
  guide("rsmssb-ia", "RSMSSB Informatics Assistant", "state", "rsmssb-ia-typing-test"),
  guide("ssc-chsl", "SSC CHSL", "central", "ssc-typing-test/chsl", ["ssc-chsl-english", "ssc-chsl-hindi", "ssc-dest-8000", "ssc-dest-15000"], "source-linked-partial",
    `LDC/JSA and DEO variants have separately dated sources. Depressions/error matching are local estimates, not certified SSC results or all accommodation/post cutoffs. ${localMatter}`),
  guide("ssc-cgl", "SSC CGL DEST", "central", "ssc-typing-test/cgl", ["ssc-cgl-dest"], "source-linked-partial",
    `CGL DEST is separate from CHSL high-depression variants. Category/post cutoffs and official matcher certification are not supplied. ${localMatter}`),
  guide("hartron-setc", "HARTRON SETC", "state", "hartron-setc-typing-test"),
  guide("psssb", "PSSSB", "state", "psssb-typing-test"),
  guide("cbse", "CBSE Junior Assistant", "institution", "cbse-typing-test", ["cbse-jsa-english", "cbse-jsa-hindi"], "source-linked-partial",
    `Recruitment speed targets have primary evidence; a browser printed-reference surface is not native Word, authentic exam paper, confirmed editor or official grading parity. ${localMatter}`),
  guide("ncert-ldc", "NCERT LDC", "institution", "ncert-ldc-typing-test"),
  guide("kvs-jsa", "KVS JSA", "institution", "kvs-typing-test"),
  guide("aiims-cre", "AIIMS CRE", "institution", "aiims-cre-typing-test"),
  guide("skau", "SKAU", "institution", "skau-typing-test"),
  guide("delhi-hc-spa-pa", "Delhi High Court SPA/PA", "court", "delhi-high-court-spa-pa-typing-test"),
  guide("bombay-hc-clerk", "Bombay High Court Clerk", "court", "bombay-high-court-clerk-typing-test"),
  guide("smvdsb-junior-assistant", "SMVDSB Junior Assistant", "institution", "smvdsb-junior-assistant-typing-test"),
  guide("supreme-court-jca", "Supreme Court JCA", "court", "supreme-court-jca-typing-test"),
  guide("nvs-jsa", "NVS JSA", "institution", "nvs-typing-test"),
  guide("emrs-jsa", "EMRS JSA", "institution", "emrs-typing-test"),
  guide("cg-ctsp", "Chhattisgarh CTSP", "state", "cg-ctsp-typing-test"),
  guide("epfo-ssa", "EPFO SSA", "central", "epfo-ssa-typing-test"),
  guide("dsssb", "DSSSB", "central", "dsssb-typing-test", ["dsssb-802-23-english", "dsssb-802-23-hindi"], "source-linked-partial",
    `Only post 802/23 source-linked practice is mapped, not every DSSSB post/cycle or official platform. ${localMatter}`),
  guide("bhu-junior-clerk", "BHU Junior Clerk", "institution", "bhu-junior-clerk-typing-test"),
]);

/** These four groups are NOT extra TypingWale guide leaves or complete exams. */
export const ADDITIONAL_LOCAL_EXAM_COVERAGE: readonly ExamCoverageEntry[] = Object.freeze([
  local("local-baselines", "BhashaYantra language baselines", "local", ["general-english", "general-hindi"], "local-practice",
    "Flexible local diagnostics with original passages; no recruitment notice, official qualification or prior exam paper is implied."),
  local("dda-departmental-2025", "DDA Circular 29/2025 departmental typing", "central", ["dda-stenographer-english", "dda-stenographer-hindi"], "source-linked-partial",
    `A departmental Grade C/PA circular, not the direct-recruitment JSA/Steno D rule. Only a typing component is mapped. ${localMatter}`),
  local("dda-direct-jsa-2025", "DDA Direct Recruitment 2025 JSA, post 24", "central", ["dda-direct-jsa-english", "dda-direct-jsa-hindi"], "source-linked-partial",
    `Separate direct-recruitment source, phases and local scorer; not official key-event/mistake parity or an authentic question paper. ${localMatter}`),
  local("dda-direct-steno-d-2025", "DDA Direct Recruitment 2025 Stenographer D, post 22", "central", ["dda-direct-steno-d-english", "dda-direct-steno-d-hindi"], "source-linked-partial",
    `Typing component only; separate shorthand/transcription requirements are not fulfilled by the local typing profile. ${localMatter}`),
]);

export const EXAM_COVERAGE: readonly ExamCoverageEntry[] = Object.freeze([
  ...VENDOR_EXAM_GUIDE_COVERAGE, ...ADDITIONAL_LOCAL_EXAM_COVERAGE,
]);

export function getExamCoverage(id: string): ExamCoverageEntry | null {
  return EXAM_COVERAGE.find(entry => entry.id === id) ?? null;
}

export function getExamCoverageForProfile(profileId: string): ExamCoverageEntry | null {
  return EXAM_COVERAGE.find(entry => entry.implementedProfileIds.includes(profileId)) ?? null;
}

export function getExamCoverageSummary(): Readonly<{
  vendorGuideCount: number; additionalLocalGroupCount: number; mappedProfileCount: number;
  statusCounts: Readonly<Record<ExamCoverageStatus, number>>; certifiedSimulatorCount: 0;
  authenticPreviousYearPaperCount: 0; notice: string;
}> {
  const statusCounts: Record<ExamCoverageStatus, number> = {
    "source-linked-partial": 0, "needs-primary-review": 0, "native-module-unavailable": 0, "local-practice": 0,
  };
  for (const entry of EXAM_COVERAGE) statusCounts[entry.coverageStatus] += 1;
  return Object.freeze({ vendorGuideCount: VENDOR_EXAM_GUIDE_COVERAGE.length,
    additionalLocalGroupCount: ADDITIONAL_LOCAL_EXAM_COVERAGE.length,
    mappedProfileCount: new Set(EXAM_COVERAGE.flatMap(entry => [...entry.implementedProfileIds])).size,
    statusCounts: Object.freeze(statusCounts), certifiedSimulatorCount: 0, authenticPreviousYearPaperCount: 0,
    notice: EXAM_COVERAGE_NOTICE });
}
