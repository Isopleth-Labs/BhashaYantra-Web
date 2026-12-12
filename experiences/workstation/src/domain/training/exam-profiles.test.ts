import { describe, expect, it } from "vitest";

import {
  EXAM_PROFILES,
  getExamProfilesForLanguage,
  getExamProfilesForLayout,
  isExamProfileCompatibleWithLayout,
} from "./exam-profiles";

describe("exam profile catalog", () => {
  it("shows the complete Hindi catalog before the candidate chooses a layout", () => {
    const profiles = getExamProfilesForLanguage("hi");
    expect(profiles.map((profile) => profile.id)).toContain("ssc-chsl-hindi");
    expect(profiles.map((profile) => profile.id)).toContain("allahabad-hc-hindi");
  });

  it("keeps the layout-filtered helper strict for compatible simulations", () => {
    expect(getExamProfilesForLayout("remington-gail").map((profile) => profile.id)).not.toContain("allahabad-hc-hindi");
    expect(getExamProfilesForLayout("inscript").map((profile) => profile.id)).toContain("allahabad-hc-hindi");
  });

  it("rejects an official profile when its required layout is not selected", () => {
    const profile = getExamProfilesForLanguage("hi").find((item) => item.id === "allahabad-hc-hindi");
    expect(profile).toBeDefined();
    expect(isExamProfileCompatibleWithLayout(profile!, "remington-gail")).toBe(false);
    expect(isExamProfileCompatibleWithLayout(profile!, "inscript")).toBe(true);
  });

  it("keeps source-linked practice disclaimers explicit without changing catalogue access", () => {
    expect(EXAM_PROFILES).toHaveLength(33);
    for (const profile of EXAM_PROFILES.filter((item) => item.verification === "official-reference")) {
      expect(profile.disclaimer).toContain("not official exam software");
      expect(profile.tier).toBe("pro");
    }
    expect(EXAM_PROFILES.find((item) => item.id === "ssc-chsl-english")?.backspacePolicy).toBe("full");
    expect(EXAM_PROFILES.find((item) => item.id === "dsssb-802-23-hindi")?.officialSourceLabel).toContain("15 July 2026");
  });

  it("adds four explicitly labelled BSF/CBSE pattern practices without official scoring or source claims", () => {
    const additions = EXAM_PROFILES.filter(({ id }) => /^(bsf-hcm|cbse-jsa)-/u.test(id));
    expect(additions.map(({ id }) => id)).toEqual([
      "bsf-hcm-english", "bsf-hcm-hindi", "cbse-jsa-english", "cbse-jsa-hindi",
    ]);
    for (const profile of additions) {
      expect(profile.name).toContain("pattern practice");
      expect(profile.verification).toBe("practice");
      expect(profile.category).toBe("general");
      expect(profile.scoringModel).toBe("correct-wpm");
      expect(profile.durationSeconds).toBe(600);
      expect(profile.targetWpm).toBe(profile.language === "en" ? 35 : 30);
      expect(profile.expectedWords).toBe(profile.language === "en" ? 350 : 300);
      expect(profile.minimumAccuracy).toBe(0);
      expect(profile.backspacePolicy).toBe("full");
      expect(profile.targetKdph).toBeUndefined();
      expect(profile.officialSourceUrl).toBeUndefined();
      expect(profile.officialSourceLabel).toBeUndefined();
      expect(profile.disclaimer).toContain("local correct Unicode-equivalent WPM proxy");
      expect(profile.disclaimer).toContain("not the official penalty");
      expect(profile.disclaimer).toContain("Native Microsoft Office testing is not implemented");
    }
  });

  it("bounds the new pattern practices to their explicit local language/layout choices", () => {
    for (const id of ["bsf-hcm-english", "cbse-jsa-english"]) {
      const profile = EXAM_PROFILES.find((item) => item.id === id)!;
      expect(profile.allowedLayoutIds).toEqual(["english-qwerty"]);
      expect(isExamProfileCompatibleWithLayout(profile, "english-qwerty")).toBe(true);
      expect(isExamProfileCompatibleWithLayout(profile, "inscript")).toBe(false);
    }
    for (const id of ["bsf-hcm-hindi", "cbse-jsa-hindi"]) {
      const profile = EXAM_PROFILES.find((item) => item.id === id)!;
      expect(profile.allowedLayoutIds).toEqual(["classic-hindi", "inscript", "remington-gail"]);
      for (const layout of ["classic-hindi", "inscript", "remington-gail"] as const) {
        expect(isExamProfileCompatibleWithLayout(profile, layout)).toBe(true);
      }
      for (const layout of ["bhashayantra-smart", "remington-cbi", "english-qwerty"] as const) {
        expect(isExamProfileCompatibleWithLayout(profile, layout)).toBe(false);
      }
    }
  });
});
