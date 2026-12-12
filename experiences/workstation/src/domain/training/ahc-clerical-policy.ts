/** Group C clerical cadre, 01/2024. This cycle does not govern RO/ARO or stenography. */
export const AHC_CLERICAL_2024 = Object.freeze({
  cycle: "Allahabad High Court Group C clerical cadre 2024–25",
  version: "ahc-group-c-2024-25@2026-12-03.v1",
  durationSeconds: 600,
  maxMarks: 25,
  minimumMarks: 10,
  penaltyScale: 10_000,
  authorityOrder: "unpublished",
  modules: Object.freeze({
    en: Object.freeze({
      profileId: "allahabad-hc-english", label: "English", words: 300, minimumNetWpm: 30,
      layoutId: "english-qwerty", fontId: "segoe-ui", penaltyUnits: 833, publishedPenalty: "0.0833",
    }),
    hi: Object.freeze({
      profileId: "allahabad-hc-hindi", label: "Hindi", words: 250, minimumNetWpm: 25,
      layoutId: "inscript", fontId: "mangal", penaltyUnits: 1_000, publishedPenalty: "0.100",
    }),
  }),
  sources: Object.freeze({
    selection: "https://www.allahabadhighcourt.in/event/Detailed_Advt_Group_C_Posts.pdf#page=11",
    marking: "https://www.allahabadhighcourt.in/event/Detailed_Advt_Group_C_Posts.pdf#page=13",
    schedule: "https://exams.nta.ac.in/AHCRE/images/public-notice-dated-01032025-for-issuance-of-admit-card-to-the-candidates-wsawtr2025.pdf#page=1",
    cutoffs: "https://www.allahabadhighcourt.in/event/event_23668_17-10-2025.html",
  }),
} as const);

export type AhcComponentLanguage = keyof typeof AHC_CLERICAL_2024.modules;
export const AHC_AUTHORITY_QUALIFICATION_GATE =
  "Allahabad High Court marks and qualification require verified mistake handling and both language components.";

export function isAhcClerical2024Profile(id: string): boolean {
  return id === AHC_CLERICAL_2024.modules.en.profileId || id === AHC_CLERICAL_2024.modules.hi.profileId;
}
