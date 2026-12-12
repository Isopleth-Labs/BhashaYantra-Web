import { describe, expect, it } from "vitest";
import { EXAM_PAPER_SOURCE_INVENTORIES, getExamPaperSourceInventory } from "./exam-paper-sources";

describe("bounded linked official-paper research inventory", () => {
  it("never calls an instruction PDF or mock an authentic imported exam paper", () => {
    expect(EXAM_PAPER_SOURCE_INVENTORIES).toHaveLength(4);
    for (const item of EXAM_PAPER_SOURCE_INVENTORIES) {
      expect(item.authenticPaperAvailability).toBe("not-located");
      expect(item.authenticPaperCount).toBe(0);
      expect(item.sources.some((entry) => entry.kind === "actual-typing-paper")).toBe(false);
      expect(item.sources.every((entry) => entry.reuseLicence === "unknown" && entry.use === "link-only")).toBe(true);
      expect(Object.isFrozen(item)).toBe(true);
      expect(Object.isFrozen(item.sources)).toBe(true);
    }
  });
  it("maps only its four families and preserves unknown-profile absence", () => {
    expect(getExamPaperSourceInventory("bsf-hcm-hindi")?.family).toBe("bsf-hcm");
    expect(getExamPaperSourceInventory("cbse-jsa-english")?.family).toBe("cbse-junior-assistant");
    expect(getExamPaperSourceInventory("dsssb-802-23-hindi")?.family).toBe("dsssb-802-23");
    expect(getExamPaperSourceInventory("dda-direct-jsa-english")?.family).toBe("dda-2025");
    expect(getExamPaperSourceInventory("dda-direct-steno-d-hindi")?.family).toBe("dda-2025");
    expect(getExamPaperSourceInventory("dda-stenographer-english")?.family).toBe("dda-2025");
    for (const id of ["", "rrb-ntpc-english", "bsf-other-english", "dda-direct-jsa-other", "cbse-jsa-english/secret"]) {
      expect(getExamPaperSourceInventory(id)).toBeNull();
    }
  });
  it("keeps safe links, unique IDs and recruitment scopes with no client corpus", () => {
    const ids = new Set<string>();
    for (const item of EXAM_PAPER_SOURCE_INVENTORIES) {
      for (const entry of item.sources) {
        expect(ids.has(entry.id)).toBe(false);
        ids.add(entry.id);
        const url = new URL(entry.url);
        expect(url.protocol).toBe("https:");
        expect(url.username).toBe("");
        expect(url.password).toBe("");
        expect(["rectt.bsf.gov.in", "www.cbse.gov.in", "dsssb.delhi.gov.in", "dda.gov.in", "cdn4.digialm.com"]).toContain(url.hostname);
        expect(entry.checkedOn).toBe("2026-10-11");
        expect(entry.locator.length).toBeGreaterThan(8);
        expect(entry.recruitmentCycle.length).toBeGreaterThan(8);
        expect(Object.isFrozen(entry)).toBe(true);
        expect("passage" in entry).toBe(false);
      }
    }
  });
  it("distinguishes actual typing mock links from the BSF written CBT mock", () => {
    const dsssb = getExamPaperSourceInventory("dsssb-802-23-english")!;
    expect(dsssb.sources.find((entry) => entry.id === "dsssb-802-en-mock")?.url).toContain("M695");
    expect(dsssb.sources.find((entry) => entry.id === "dsssb-802-hi-mock")?.url).toContain("M696");
    const bsf = getExamPaperSourceInventory("bsf-hcm-english")!;
    expect(bsf.sources.find((entry) => entry.id === "bsf-2026-cbt-mock")?.note).toContain("not evidence of a typing passage");
    const dda = getExamPaperSourceInventory("dda-direct-jsa-hindi")!;
    expect(dda.sources.find((entry) => entry.id === "dda-departmental-29-2025")?.recruitmentCycle).toContain("departmental");
  });
});
