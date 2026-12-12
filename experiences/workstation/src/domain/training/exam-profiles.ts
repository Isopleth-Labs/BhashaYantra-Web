import { getCurriculumCourse, type CurriculumExercise } from "@/domain/training/curriculum-catalog";
import { buildOfficialStylePassage, PASSAGE_PATTERN_LABELS, type ExamPassagePattern } from "@/domain/training/exam-passage-bank";
import { typingSourceToUnicode, unicodeToTypingSource } from "@/domain/typing/typing-engine";
import type { ReadyTypingLayoutId, TypingLanguageCode, UnicodeDisplayFontId } from "@/domain/typing/typing-profiles";
import { AHC_CLERICAL_2024 } from "./ahc-clerical-policy";
import { REVIEWED_EXAM_ADDITIONS } from "./reviewed-exam-additions";

export type BackspacePolicy = "full" | "current-word" | "disabled";
export type ExamCategory = ExamPassagePattern;
export type ExamScoringModel = "correct-wpm" | "net-wpm" | "kdph" | "rrb-wpm" | "dda-direct-wpm" | "rssb-speed-marks";
// Legacy catalogue classification: official-reference means a linked notice,
// not certified scoring. Use getExamPolicyProvenance for reviewed fact scopes.
export type ExamVerification = "practice" | "official-reference";

export interface ExamProfile {
  readonly id: string;
  readonly name: string;
  readonly shortName: string;
  readonly authority: string;
  readonly category: ExamCategory;
  readonly language: TypingLanguageCode;
  readonly durationSeconds: number;
  readonly targetWpm: number;
  readonly targetKdph?: number;
  readonly targetMarks?: number;
  readonly rehearsalUnavailableReason?: string;
  readonly minimumAccuracy: number;
  readonly scoringModel: ExamScoringModel;
  readonly backspacePolicy: BackspacePolicy;
  readonly expectedWords: number;
  readonly passageOffset: number;
  readonly tier: "free" | "pro";
  readonly verification: ExamVerification;
  /** Historical catalogue review date; current evidence lives in policy provenance. */
  readonly verifiedOn: string;
  readonly officialSourceUrl?: string;
  readonly officialSourceLabel?: string;
  readonly requiredLayoutLabel?: string;
  readonly requiredLayoutId?: ReadyTypingLayoutId;
  readonly allowedLayoutIds?: readonly ReadyTypingLayoutId[];
  readonly requiredDisplayFontId?: UnicodeDisplayFontId;
  readonly rules: readonly string[];
  readonly disclaimer: string;
}

const RULE_DISCLAIMER = "Source-linked practice simulation, not official exam software. Only the individually reviewed facts are verified; scoring, editing and layout implementation may differ. Compare the dated source with your own recruitment cycle.";
const PRACTICE_DISCLAIMER = "Flexible practice profile. This is not tied to a specific recruitment notice.";
const PATTERN_PRACTICE_DISCLAIMER = "Reference-only pattern practice, not official exam software. The score is a local correct Unicode-equivalent WPM proxy, not the official penalty or key-depression formula. Targets, editing and layouts are practice settings, not certified current-cycle rules. Native Microsoft Office testing is not implemented.";

export const EXAM_PROFILES: readonly ExamProfile[] = [
  {
    id: "general-english", name: "English Baseline", shortName: "Baseline EN", authority: "BhashaYantra",
    category: "general", language: "en", durationSeconds: 300, targetWpm: 30, minimumAccuracy: 90,
    scoringModel: "correct-wpm", backspacePolicy: "full", expectedWords: 300, passageOffset: 0, tier: "free",
    verification: "practice", verifiedOn: "2026-08-03", rules: ["Flexible five-minute diagnostic", "Full correction enabled"], disclaimer: PRACTICE_DISCLAIMER,
  },
  {
    id: "general-hindi", name: "Hindi Baseline", shortName: "Baseline HI", authority: "BhashaYantra",
    category: "general", language: "hi", durationSeconds: 300, targetWpm: 25, minimumAccuracy: 90,
    scoringModel: "correct-wpm", backspacePolicy: "full", expectedWords: 250, passageOffset: 1, tier: "free",
    verification: "practice", verifiedOn: "2026-08-03", rules: ["Flexible five-minute diagnostic", "Full correction enabled"], disclaimer: PRACTICE_DISCLAIMER,
  },
  {
    id: "ssc-chsl-english", name: "SSC CHSL 2026 LDC/JSA — English", shortName: "SSC CHSL EN", authority: "Staff Selection Commission",
    category: "ssc", language: "en", durationSeconds: 600, targetWpm: 35, targetKdph: 10500, minimumAccuracy: 0,
    scoringModel: "correct-wpm", backspacePolicy: "full", expectedWords: 350, passageOffset: 7, tier: "pro",
    verification: "official-reference", verifiedOn: "2026-08-03",
    officialSourceUrl: "https://ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/Notice_of_adv_chsl_2026.pdf",
    officialSourceLabel: "SSC CHSL 2026 notice",
    rules: ["10-minute typing test", "35 WPM equals about 10,500 KDPH", "Practice correction is enabled; this notice does not certify the editing behavior"], disclaimer: RULE_DISCLAIMER,
  },
  {
    id: "ssc-chsl-hindi", name: "SSC CHSL 2026 LDC/JSA — Hindi", shortName: "SSC CHSL HI", authority: "Staff Selection Commission",
    category: "ssc", language: "hi", durationSeconds: 600, targetWpm: 30, targetKdph: 9000, minimumAccuracy: 0,
    scoringModel: "correct-wpm", backspacePolicy: "full", expectedWords: 300, passageOffset: 9, tier: "pro",
    verification: "official-reference", verifiedOn: "2026-10-11", requiredDisplayFontId: "mangal", allowedLayoutIds: ["inscript", "remington-gail", "remington-cbi"],
    officialSourceUrl: "https://ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/Notice_of_adv_chsl_2026.pdf",
    officialSourceLabel: "SSC CHSL 2026 notice; Mangal-only Hindi clause",
    rules: ["10-minute typing test", "30 WPM equals about 9,000 KDPH", "Practice correction is enabled; this notice does not certify the editing behavior"], disclaimer: RULE_DISCLAIMER,
  },
  {
    id: "rrb-ntpc-english", name: "RRB NTPC CBTST 2025 — English", shortName: "RRB NTPC EN", authority: "Railway Recruitment Boards",
    category: "rrb", language: "en", durationSeconds: 600, targetWpm: 30, minimumAccuracy: 0,
    scoringModel: "rrb-wpm", backspacePolicy: "disabled", expectedWords: 300, passageOffset: 11, tier: "pro",
    verification: "official-reference", verifiedOn: "2026-08-04", allowedLayoutIds: ["english-qwerty"],
    officialSourceUrl: "https://www.rrbcdg.gov.in/uploads/2024/05-NTPCG/052024-CBTST_Instructions.pdf",
    officialSourceLabel: "RRB NTPC CBTST instructions dated 22 December 2025",
    rules: ["One-minute warm-up, ONE-minute break, then a 10-minute evaluated test (24 December amendment)", "All transcripts are evaluated irrespective of whole-paragraph completion (30 December clarification)", "Editing tools and spell-check are not permitted", "Local weighted-error classification is provisional; original 300-word threshold remains a training condition"], disclaimer: RULE_DISCLAIMER,
  },
  {
    id: "rrb-ntpc-hindi", name: "RRB NTPC CBTST 2025 — Hindi", shortName: "RRB NTPC HI", authority: "Railway Recruitment Boards",
    category: "rrb", language: "hi", durationSeconds: 600, targetWpm: 25, minimumAccuracy: 0,
    scoringModel: "rrb-wpm", backspacePolicy: "disabled", expectedWords: 250, passageOffset: 12, tier: "pro",
    verification: "official-reference", verifiedOn: "2026-08-04", allowedLayoutIds: ["classic-hindi", "inscript"],
    requiredLayoutLabel: "KrutiDev or Mangal, as listed in the RRB notice",
    officialSourceUrl: "https://www.rrbcdg.gov.in/uploads/2024/05-NTPCG/052024-CBTST_Instructions.pdf",
    officialSourceLabel: "RRB NTPC CBTST instructions dated 22 December 2025",
    rules: ["One-minute warm-up, ONE-minute break, then a 10-minute evaluated test (24 December amendment)", "All transcripts are evaluated irrespective of whole-paragraph completion (30 December clarification)", "Editing tools and spell-check are not permitted", "Local weighted-error classification is provisional; original 250-word threshold remains a training condition"], disclaimer: RULE_DISCLAIMER,
  },
  {
    id: "dda-stenographer-english", name: "DDA Stenographer Grade C/PA 2025 — English", shortName: "DDA EN", authority: "Delhi Development Authority",
    category: "dda", language: "en", durationSeconds: 600, targetWpm: 40, targetKdph: 12000, minimumAccuracy: 0,
    scoringModel: "correct-wpm", backspacePolicy: "full", expectedWords: 400, passageOffset: 15, tier: "pro",
    verification: "official-reference", verifiedOn: "2026-08-04", allowedLayoutIds: ["english-qwerty"],
    officialSourceUrl: "https://dda.gov.in/sites/default/files/Personnel/circular_no_2911062025.pdf",
    officialSourceLabel: "DDA Circular 29/2025",
    rules: ["10-minute typing speed test", "English qualifying speed is 40 WPM", "The circular specifies the SSC CGL/CHSL module in Soni Typing Tutor"], disclaimer: RULE_DISCLAIMER,
  },
  {
    id: "dda-stenographer-hindi", name: "DDA Stenographer Grade C/PA 2025 — Hindi", shortName: "DDA HI", authority: "Delhi Development Authority",
    category: "dda", language: "hi", durationSeconds: 600, targetWpm: 35, targetKdph: 10500, minimumAccuracy: 0,
    scoringModel: "correct-wpm", backspacePolicy: "full", expectedWords: 350, passageOffset: 16, tier: "pro",
    verification: "official-reference", verifiedOn: "2026-08-04", allowedLayoutIds: ["remington-gail", "inscript", "remington-cbi"],
    requiredLayoutLabel: "Remington GAIL, InScript, or Remington CBI",
    officialSourceUrl: "https://dda.gov.in/sites/default/files/Personnel/circular_no_2911062025.pdf",
    officialSourceLabel: "DDA Circular 29/2025",
    rules: ["10-minute typing speed test", "Hindi qualifying speed is 35 WPM", "The circular specifies the SSC CGL/CHSL Soni module and three Hindi keyboard layouts"], disclaimer: RULE_DISCLAIMER,
  },
  {
    id: "dsssb-802-23-english", name: "DSSSB Post Code 802/23 — English", shortName: "DSSSB EN", authority: "Delhi Subordinate Services Selection Board",
    category: "dsssb", language: "en", durationSeconds: 600, targetWpm: 35, targetKdph: 10500, minimumAccuracy: 0,
    scoringModel: "correct-wpm", backspacePolicy: "full", expectedWords: 350, passageOffset: 19, tier: "pro",
    verification: "official-reference", verifiedOn: "2026-08-04", allowedLayoutIds: ["english-qwerty"],
    officialSourceUrl: "https://dsssb.delhi.gov.in/dsssb/general-instructions-candidates-typing-skill-test-various-posts-grade-ivjunior-0",
    officialSourceLabel: "DSSSB 802/23 instructions issued 15 July 2026",
    rules: ["Screen-to-screen computer typing test", "10-minute duration at 35 WPM in English", "DSSSB provides the computer and keyboard; use its live mock to confirm the current interface"], disclaimer: RULE_DISCLAIMER,
  },
  {
    id: "dsssb-802-23-hindi", name: "DSSSB Post Code 802/23 — Hindi", shortName: "DSSSB HI", authority: "Delhi Subordinate Services Selection Board",
    category: "dsssb", language: "hi", durationSeconds: 600, targetWpm: 30, targetKdph: 9000, minimumAccuracy: 0,
    scoringModel: "correct-wpm", backspacePolicy: "full", expectedWords: 300, passageOffset: 20, tier: "pro",
    verification: "official-reference", verifiedOn: "2026-08-04", allowedLayoutIds: ["classic-hindi", "remington-gail", "inscript"],
    requiredLayoutLabel: "KrutiDev or Mangal using Remington GAIL or InScript",
    officialSourceUrl: "https://dsssb.delhi.gov.in/dsssb/general-instructions-candidates-typing-skill-test-various-posts-grade-ivjunior-0",
    officialSourceLabel: "DSSSB 802/23 instructions issued 15 July 2026",
    rules: ["Screen-to-screen computer typing test", "10-minute duration at 30 WPM in Hindi", "The instructions list KrutiDev/Mangal with Remington GAIL/InScript"], disclaimer: RULE_DISCLAIMER,
  },
  {
    id: "ssc-dest-8000", name: "SSC Data Entry — 8,000 KDPH", shortName: "SSC DEST 8K", authority: "Staff Selection Commission",
    category: "ssc", language: "en", durationSeconds: 900, targetWpm: 27, targetKdph: 8000, minimumAccuracy: 0,
    scoringModel: "kdph", backspacePolicy: "full", expectedWords: 440, passageOffset: 13, tier: "pro",
    verification: "official-reference", verifiedOn: "2026-08-03",
    officialSourceUrl: "https://ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/Notice_of_adv_chsl_2026.pdf",
    officialSourceLabel: "SSC CHSL 2026 notice",
    rules: ["15-minute skill test", "Printed or on-screen matter contains about 2,000–2,200 key depressions", "Target is based on correct key depressions"], disclaimer: RULE_DISCLAIMER,
  },
  {
    id: "ssc-dest-15000", name: "SSC Data Entry — 15,000 KDPH", shortName: "SSC DEST 15K", authority: "Staff Selection Commission",
    category: "ssc", language: "en", durationSeconds: 900, targetWpm: 50, targetKdph: 15000, minimumAccuracy: 0,
    scoringModel: "kdph", backspacePolicy: "full", expectedWords: 800, passageOffset: 17, tier: "pro",
    verification: "official-reference", verifiedOn: "2026-08-03",
    officialSourceUrl: "https://ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/Notice_of_adv_chsl_2026.pdf",
    officialSourceLabel: "SSC CHSL 2026 notice",
    rules: ["15-minute skill test", "Matter contains about 3,700–4,000 key depressions", "Target is based on correct key depressions"], disclaimer: RULE_DISCLAIMER,
  },
  {
    id: "cpct-english", name: "MP CPCT — English", shortName: "CPCT EN", authority: "MAP_IT / CPCT",
    category: "cpct", language: "en", durationSeconds: 900, targetWpm: 30, minimumAccuracy: 0,
    scoringModel: "net-wpm", backspacePolicy: "full", expectedWords: 450, passageOffset: 21, tier: "pro",
    verification: "official-reference", verifiedOn: "2026-08-03",
    officialSourceUrl: "https://www.cpct.mp.gov.in/per/g01/pub/1172/ASM/WebPortal/1/Hindi/PDF/CPCT_Rule_book-V1.4.pdf",
    officialSourceLabel: "CPCT Rule Book v1.4",
    rules: ["15-minute English typing module", "Minimum qualifying speed is 30 NWPM", "Unrestricted typing permits correction and deletion"], disclaimer: RULE_DISCLAIMER,
  },
  {
    id: "cpct-hindi", name: "MP CPCT — Hindi Unicode", shortName: "CPCT HI", authority: "MAP_IT / CPCT",
    category: "cpct", language: "hi", durationSeconds: 900, targetWpm: 20, minimumAccuracy: 0,
    scoringModel: "net-wpm", backspacePolicy: "full", expectedWords: 300, passageOffset: 25, tier: "pro",
    verification: "official-reference", verifiedOn: "2026-08-03", requiredLayoutLabel: "Unicode Hindi; practise the layout named in the current CPCT instructions",
    officialSourceUrl: "https://www.cpct.mp.gov.in/per/g01/pub/1172/ASM/WebPortal/1/Hindi/PDF/CPCT_Rule_book-V1.4.pdf",
    officialSourceLabel: "CPCT Rule Book v1.4",
    rules: ["15-minute Hindi typing module", "Minimum qualifying speed is 20 NWPM", "Unrestricted typing permits correction and deletion"], disclaimer: RULE_DISCLAIMER,
  },
  {
    id: "rajasthan-hc-english", name: "Rajasthan HC historical 2017 — English approximation", shortName: "RHC 2017 EN", authority: "Rajasthan High Court — historical practice",
    category: "rajasthan-court", language: "en", durationSeconds: 600, targetWpm: 27, targetKdph: 8000, minimumAccuracy: 0,
    scoringModel: "kdph", backspacePolicy: "disabled", expectedWords: 270, passageOffset: 31, tier: "pro",
    verification: "official-reference", verifiedOn: "2026-08-03",
    officialSourceUrl: "https://hcraj.nic.in/hcraj/latestupdates/rulessubcourts08022017.pdf",
    officialSourceLabel: "Rajasthan subordinate-court rules",
    rules: ["10-minute speed paper", "Minimum speed is 8,000 KDPH", "Correction and navigation restrictions are simulated"], disclaimer: RULE_DISCLAIMER,
  },
  {
    id: "rajasthan-hc-hindi", name: "Rajasthan HC historical 2017 — Hindi", shortName: "RHC 2017 HI", authority: "Rajasthan High Court — historical practice",
    category: "rajasthan-court", language: "hi", durationSeconds: 600, targetWpm: 27, targetKdph: 8000, minimumAccuracy: 0,
    scoringModel: "kdph", backspacePolicy: "disabled", expectedWords: 270, passageOffset: 35, tier: "pro",
    verification: "official-reference", verifiedOn: "2026-08-03",
    officialSourceUrl: "https://hcraj.nic.in/hcraj/recruitment/Instructions-ldc-26102017.pdf",
    officialSourceLabel: "Rajasthan High Court speed-test instructions",
    rules: ["10-minute Hindi speed test; dual-language candidates receive five minutes per language", "Backspace and navigation keys are disabled", "The software stops automatically when time expires"], disclaimer: RULE_DISCLAIMER,
  },
  {
    id: AHC_CLERICAL_2024.modules.en.profileId, name: "Allahabad HC Group C 2024-25 — English part", shortName: "AHC Group C EN", authority: "Allahabad High Court",
    category: "allahabad-court", language: "en", durationSeconds: AHC_CLERICAL_2024.durationSeconds, targetWpm: AHC_CLERICAL_2024.modules.en.minimumNetWpm, minimumAccuracy: 0,
    scoringModel: "net-wpm", backspacePolicy: "full", expectedWords: AHC_CLERICAL_2024.modules.en.words, passageOffset: 41, tier: "pro",
    verification: "official-reference", verifiedOn: "2026-08-03",
    officialSourceUrl: "https://www.allahabadhighcourt.in/event/Detailed_Advt_Group_C_Posts.pdf",
    officialSourceLabel: "Allahabad HC Group C 2024-25 detailed advertisement, section 5.1 and chapter 6",
    rules: ["English part: about 300 words / 10 minutes, target 30 net WPM", "Both Hindi and English parts are required, each 25 marks with minimum 10", "Chapter 6 deducts 0.0833 marks per English error. The workstation reports local practice speed."], disclaimer: RULE_DISCLAIMER,
  },
  {
    id: AHC_CLERICAL_2024.modules.hi.profileId, name: "Allahabad HC Group C 2024-25 — Hindi part", shortName: "AHC Group C HI", authority: "Allahabad High Court",
    category: "allahabad-court", language: "hi", durationSeconds: AHC_CLERICAL_2024.durationSeconds, targetWpm: AHC_CLERICAL_2024.modules.hi.minimumNetWpm, minimumAccuracy: 0,
    scoringModel: "net-wpm", backspacePolicy: "full", expectedWords: AHC_CLERICAL_2024.modules.hi.words, passageOffset: 45, tier: "pro",
    verification: "official-reference", verifiedOn: "2026-08-03", requiredLayoutLabel: "InScript keyboard with Mangal font in the referenced official instructions",
    requiredLayoutId: AHC_CLERICAL_2024.modules.hi.layoutId, requiredDisplayFontId: AHC_CLERICAL_2024.modules.hi.fontId,
    officialSourceUrl: "https://www.allahabadhighcourt.in/event/Detailed_Advt_Group_C_Posts.pdf",
    officialSourceLabel: "Allahabad HC Group C 2024-25 detailed advertisement, section 5.1 and chapter 6",
    rules: ["Hindi part: about 250 words / 10 minutes, target 25 net WPM", "InScript with Mangal; both language parts required, minimum 10/25 in each", "Chapter 6 deducts 0.100 marks per Hindi error. The workstation reports local practice speed."], disclaimer: RULE_DISCLAIMER,
  },
  {
    id: "bsf-hcm-english", name: "BSF HCM — English pattern practice", shortName: "BSF EN practice", authority: "BSF HCM pattern practice",
    rehearsalUnavailableReason: "Detailed BSF direct-cycle timing, editor, font and penalty rules are not primary-verified. Only clearly labelled practice is available until matching official instructions are obtained.",
    category: "general", language: "en", durationSeconds: 600, targetWpm: 35, minimumAccuracy: 0,
    scoringModel: "correct-wpm", backspacePolicy: "full", expectedWords: 350, passageOffset: 49, tier: "pro",
    verification: "practice", verifiedOn: "2026-10-11", allowedLayoutIds: ["english-qwerty"],
    rules: ["Ten-minute local paper-to-screen pattern practice", "Original BhashaYantra practice paper, not an official or previous-year paper", "Local correct Unicode-equivalent WPM only; the advertised BSF tolerance/penalty formula is not implemented"], disclaimer: PATTERN_PRACTICE_DISCLAIMER,
  },
  {
    id: "bsf-hcm-hindi", name: "BSF HCM — Hindi pattern practice", shortName: "BSF HI practice", authority: "BSF HCM pattern practice",
    rehearsalUnavailableReason: "Detailed BSF direct-cycle timing, editor, font and penalty rules are not primary-verified. Only clearly labelled practice is available until matching official instructions are obtained.",
    category: "general", language: "hi", durationSeconds: 600, targetWpm: 30, minimumAccuracy: 0,
    scoringModel: "correct-wpm", backspacePolicy: "full", expectedWords: 300, passageOffset: 51, tier: "pro",
    verification: "practice", verifiedOn: "2026-10-11", allowedLayoutIds: ["classic-hindi", "inscript", "remington-gail"],
    rules: ["Ten-minute local paper-to-screen pattern practice", "Legacy KrutiDev is offered for local practice, not asserted as an accepted BSF exam font", "Local correct Unicode-equivalent WPM only; official font/layout and penalty rules require primary-source review"], disclaimer: PATTERN_PRACTICE_DISCLAIMER,
  },
  {
    id: "cbse-jsa-english", name: "CBSE Junior Assistant — English pattern practice", shortName: "CBSE EN practice", authority: "CBSE Junior Assistant pattern practice",
    rehearsalUnavailableReason: "CBSE Junior Assistant speed targets are verified, but exact timing, paper medium and evaluation instructions are unresolved. Only clearly labelled practice is available until that source gap is resolved.",
    category: "general", language: "en", durationSeconds: 600, targetWpm: 35, minimumAccuracy: 0,
    scoringModel: "correct-wpm", backspacePolicy: "full", expectedWords: 350, passageOffset: 53, tier: "pro",
    verification: "practice", verifiedOn: "2026-10-11", allowedLayoutIds: ["english-qwerty"],
    rules: ["Ten-minute local paper-to-screen pattern practice", "Original practice material and full correction are local settings", "Browser input is not a native Microsoft Word/Office exam; scoring is a Unicode-equivalent practice proxy"], disclaimer: PATTERN_PRACTICE_DISCLAIMER,
  },
  {
    id: "cbse-jsa-hindi", name: "CBSE Junior Assistant — Hindi pattern practice", shortName: "CBSE HI practice", authority: "CBSE Junior Assistant pattern practice",
    rehearsalUnavailableReason: "CBSE Junior Assistant speed targets are verified, but exact timing, paper medium and evaluation instructions are unresolved. Only clearly labelled practice is available until that source gap is resolved.",
    category: "general", language: "hi", durationSeconds: 600, targetWpm: 30, minimumAccuracy: 0,
    scoringModel: "correct-wpm", backspacePolicy: "full", expectedWords: 300, passageOffset: 55, tier: "pro",
    verification: "practice", verifiedOn: "2026-10-11", allowedLayoutIds: ["classic-hindi", "inscript", "remington-gail"],
    rules: ["Ten-minute local paper-to-screen pattern practice", "The offered Hindi layouts are local practice choices, not certified CBSE settings", "Browser input is not native Microsoft Word/Office; official error, font and category rules remain unverified"], disclaimer: PATTERN_PRACTICE_DISCLAIMER,
  },
  ...REVIEWED_EXAM_ADDITIONS,
] as const;

function sortExamProfiles(profiles: readonly ExamProfile[]) {
  return [...profiles].sort((left, right) => {
    if (left.verification !== right.verification) return left.verification === "official-reference" ? -1 : 1;
    return EXAM_PROFILES.indexOf(left) - EXAM_PROFILES.indexOf(right);
  });
}

export function isExamProfileCompatibleWithLayout(profile: ExamProfile, layoutId: ReadyTypingLayoutId) {
  const language: TypingLanguageCode = layoutId === "english-qwerty" ? "en" : "hi";
  return profile.language === language
    && (layoutId !== "bhashayantra-smart" || profile.verification === "practice")
    && (!profile.allowedLayoutIds || profile.allowedLayoutIds.includes(layoutId))
    && (!profile.requiredLayoutId || profile.requiredLayoutId === layoutId);
}

export function getExamProfilesForLanguage(language: TypingLanguageCode) {
  return sortExamProfiles(EXAM_PROFILES.filter((profile) => profile.language === language));
}

export function getExamProfilesForLayout(layoutId: ReadyTypingLayoutId) {
  return sortExamProfiles(EXAM_PROFILES.filter((profile) => isExamProfileCompatibleWithLayout(profile, layoutId)));
}

export function getExamPassage(profile: ExamProfile, layoutId: ReadyTypingLayoutId, attemptIndex = 0): CurriculumExercise {
  const course = getCurriculumCourse(layoutId);
  const paragraphs = course.stages.find((stage) => stage.id === "paragraphs")?.exercises ?? [];
  if (paragraphs.length === 0) throw new Error(`No paragraph exercises exist for ${layoutId}.`);
  const requiredWords = Math.max(profile.expectedWords + 80, 500);
  const seed = paragraphs[(profile.passageOffset + attemptIndex) % paragraphs.length];

  if (layoutId !== "bhashayantra-smart") {
    const rawTarget = buildOfficialStylePassage(profile.language, profile.passageOffset + attemptIndex, requiredWords, profile.category);
    // KrutiDev-derived key maps use the physical comma key for ए. Keep official
    // practice copy limited to punctuation the selected layout can reproduce.
    const target = layoutId === "classic-hindi" || layoutId === "remington-gail"
      ? rawTarget.replaceAll(",", "")
      : rawTarget;
    const sourceResult = unicodeToTypingSource(target, layoutId);
    const roundTrip = typingSourceToUnicode(sourceResult.output, layoutId);
    const keys = sourceResult.output;
    return {
      ...seed,
      id: `${layoutId}-${profile.id}-mock-${String(attemptIndex + 1).padStart(3, "0")}`,
      sequence: attemptIndex + 1,
      title: `${profile.name} · Paper ${attemptIndex + 1}`,
      keys,
      target,
      drillBlocks: [{
        label: `${PASSAGE_PATTERN_LABELS[profile.category]} pattern paper`,
        purpose: "Original BhashaYantra practice content shaped to the selected public exam rule profile; it is not a past official question paper.",
        keys,
        target,
      }],
      focusKeys: Array.from(new Set(Array.from(keys.toLocaleLowerCase()).filter((key) => /[^\s]/u.test(key)))).slice(0, 18),
      estimatedSeconds: profile.durationSeconds,
      wordCount: target.trim().split(/\s+/u).length,
      characterCount: Array.from(keys).length,
      tier: profile.tier,
      conversionWarnings: sourceResult.warnings.length + roundTrip.warnings.length + (roundTrip.output === target ? 0 : 1),
    };
  }

  const selected: CurriculumExercise[] = [];
  let wordCount = 0;
  let offset = 0;

  while (wordCount < requiredWords && offset < paragraphs.length) {
    const paragraph = paragraphs[(profile.passageOffset + attemptIndex + offset) % paragraphs.length];
    selected.push(paragraph);
    wordCount += paragraph.target.trim().split(/\s+/u).length;
    offset += 1;
  }

  const smartSeed = selected[0];
  return {
    ...smartSeed,
    id: `${layoutId}-${profile.id}-mock-${String(attemptIndex + 1).padStart(3, "0")}`,
    sequence: attemptIndex + 1,
    title: `${profile.name} · Paper ${attemptIndex + 1}`,
    keys: selected.map((paragraph) => paragraph.keys).join("\n\n"),
    target: selected.map((paragraph) => paragraph.target).join("\n\n"),
    focusKeys: Array.from(new Set(selected.flatMap((paragraph) => paragraph.focusKeys))).slice(0, 18),
    estimatedSeconds: profile.durationSeconds,
    tier: profile.tier,
    conversionWarnings: selected.reduce((total, paragraph) => total + paragraph.conversionWarnings, 0),
  };
}
