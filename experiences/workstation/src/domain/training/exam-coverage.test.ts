import { describe, expect, it } from "vitest";
import { EXAM_PROFILES } from "./exam-profiles";
import { ADDITIONAL_LOCAL_EXAM_COVERAGE, EXAM_COVERAGE, EXAM_COVERAGE_CHECKED_ON, EXAM_COVERAGE_NOTICE,
  VENDOR_EXAM_GUIDE_COVERAGE, getExamCoverage, getExamCoverageForProfile, getExamCoverageSummary } from "./exam-coverage";

describe("honest public-guide and implemented-profile coverage", () => {
  it("counts distinct guide leaves separately from local groups and language profiles", () => {
    expect(VENDOR_EXAM_GUIDE_COVERAGE).toHaveLength(44);
    expect(ADDITIONAL_LOCAL_EXAM_COVERAGE).toHaveLength(4);
    expect(getExamCoverageSummary()).toMatchObject({ vendorGuideCount: 44, additionalLocalGroupCount: 4,
      mappedProfileCount: 33, certifiedSimulatorCount: 0, authenticPreviousYearPaperCount: 0 });
    expect(EXAM_COVERAGE_CHECKED_ON).toBe("2026-10-12");
  });

  it("has unique stable IDs and unique non-hub discovery URLs", () => {
    expect(new Set(EXAM_COVERAGE.map(entry => entry.id)).size).toBe(EXAM_COVERAGE.length);
    expect(new Set(VENDOR_EXAM_GUIDE_COVERAGE.map(entry => entry.vendorGuideUrl)).size).toBe(44);
    for (const entry of VENDOR_EXAM_GUIDE_COVERAGE) {
      expect(entry.inventoryKind).toBe("vendor-guide");
      expect(entry.vendorGuideUrl).toMatch(/^https:\/\/www\.typingwale\.com\/exams\/[^?#]+$/);
      expect(entry.vendorGuideUrl).not.toMatch(/\/quiz\/?$/);
      expect(entry.vendorGuideUrl).not.toMatch(/\/(?:ssc-typing-test|rajasthan-high-court-typing-test|rrb-ntpc-typing-test)\/?$/);
    }
    expect(ADDITIONAL_LOCAL_EXAM_COVERAGE.every(entry => !entry.vendorGuideUrl && entry.inventoryKind === "local-profile-group")).toBe(true);
  });

  it("maps every actual profile exactly once without claiming unknown IDs", () => {
    const mapped = EXAM_COVERAGE.flatMap(entry => [...entry.implementedProfileIds]);
    expect(new Set(mapped).size).toBe(mapped.length);
    expect([...mapped].sort()).toEqual(EXAM_PROFILES.map(profile => profile.id).sort());
    for (const profile of EXAM_PROFILES) expect(getExamCoverageForProfile(profile.id)?.implementedProfileIds).toContain(profile.id);
  });

  it("returns null for unknown guide/profile instead of inventing support", () => {
    expect(getExamCoverage("not-an-exam")).toBeNull();
    expect(getExamCoverageForProfile("bhu-english-certified")).toBeNull();
    expect(getExamCoverageForProfile("")).toBeNull();
  });

  it("keeps missing native examinations and pattern-only BSF explicit", () => {
    for (const id of ["rssb-ldc", "rhc-ldc-jja-ja", "rhc-system-assistant", "rhc-stenographer"]) {
      expect(getExamCoverage(id)?.coverageStatus).toBe("native-module-unavailable");
    }
    expect(getExamCoverage("rssb-ldc")?.limitation).toContain("four-paper");
    expect(getExamCoverage("bsf-hcm")).toMatchObject({ coverageStatus: "needs-primary-review" });
    expect(getExamCoverage("bsf-hcm")?.limitation).toContain("not a verified printed exam/PYQ");
    expect(getExamCoverage("upsssc-junior-assistant")?.implementedProfileIds).toEqual([]);
  });

  it("cannot turn source-linked partial status into exam certification", () => {
    expect(EXAM_COVERAGE_NOTICE).toContain("No entry certifies");
    expect(EXAM_COVERAGE.every(entry => entry.limitation.trim().length > 30)).toBe(true);
    const summary = getExamCoverageSummary();
    expect(Object.values(summary.statusCounts).reduce((sum, count) => sum + count, 0)).toBe(48);
    expect(summary.certifiedSimulatorCount).toBe(0);
    expect(summary.authenticPreviousYearPaperCount).toBe(0);
  });

  it("freezes records, nested mappings and summaries", () => {
    expect(Object.isFrozen(EXAM_COVERAGE)).toBe(true);
    for (const entry of EXAM_COVERAGE) {
      expect(Object.isFrozen(entry)).toBe(true);
      expect(Object.isFrozen(entry.implementedProfileIds)).toBe(true);
    }
    expect(Object.isFrozen(getExamCoverageSummary())).toBe(true);
    expect(Object.isFrozen(getExamCoverageSummary().statusCounts)).toBe(true);
  });
});
