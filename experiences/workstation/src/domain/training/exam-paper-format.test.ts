import { describe, expect, it } from "vitest";
import { EXAM_PROFILES } from "./exam-profiles";
import { getExamPaperFormat, getRehearsalMatterReadiness, hasExamReferenceWordCount, prepareExamReferenceMatter } from "./exam-paper-format";
import { getExamPaperSource, listExamPapers } from "./exam-paper-catalog";

const profile = (id: string) => EXAM_PROFILES.find(item => item.id === id)!;
describe("exam reference format", () => {
  it("prepares correctly sized extended matter for every bounded template, including CGL", () => {
    for (const id of ["ssc-dest-8000", "ssc-dest-15000", "ssc-cgl-dest", "rssb-2024-english-speed", "rssb-2024-hindi-speed", "allahabad-hc-english", "allahabad-hc-hindi"]) {
      const selected = profile(id); const paper = listExamPapers(id)[0];
      const layout = paper.compatibleLayoutIds[0];
      const source = getExamPaperSource(paper, layout);
      const prepared = prepareExamReferenceMatter(selected, source.keys);
      // Size is a separate gate from font/key-map availability and certification.
      const target = selected.language === "en" ? prepared : prepareExamReferenceMatter(selected, source.target);
      expect(getRehearsalMatterReadiness(selected, prepared, target).ready, id).toBe(true);
    }
    expect(getExamPaperFormat(profile("ssc-cgl-dest")).limit).toBe(2000);
  });
  it("stacks every profile without inventing an authentic paper", () => {
    for (const item of EXAM_PROFILES) expect(getExamPaperFormat(item)).toMatchObject({ layout: "reference-above-answer", authenticPaperAvailable: false });
  });
  it("does not mistake BSF/CBSE speed targets for paper word limits", () => {
    const source = "paper ".repeat(510).trim();
    for (const id of ["bsf-hcm-english", "cbse-jsa-english"]) expect(prepareExamReferenceMatter(profile(id), source)).toBe(source);
  });
  it("sizes DEST by source units without applying the old additional word cap", () => {
    const source = "a ".repeat(2500).trim();
    expect(Array.from(prepareExamReferenceMatter(profile("ssc-dest-8000"), source)).length).toBe(2001);
    expect(Array.from(prepareExamReferenceMatter(profile("ssc-dest-15000"), source)).length).toBe(3751);
  });
  it("rejects undersized strict templates without inventing filler or truncating words", () => {
    expect(getRehearsalMatterReadiness(profile("rssb-2024-english-speed"), "short", "short").ready).toBe(false);
    expect(getRehearsalMatterReadiness(profile("ssc-dest-8000"), "short", "short").ready).toBe(false);
    const matter = prepareExamReferenceMatter(profile("ssc-dest-8000"), "whole ".repeat(500));
    expect(matter.endsWith("whole")).toBe(true);
    expect(getRehearsalMatterReadiness(profile("ssc-dest-8000"), matter, matter).ready).toBe(true);
    expect(getRehearsalMatterReadiness(profile("rssb-2024-english-speed"), "word ".repeat(500), "word ".repeat(500)).ready).toBe(true);
  });
  it("labels local word extracts and preserves paragraph boundaries", () => {
    const source = "one\n\ntwo\tthree";
    expect(prepareExamReferenceMatter(profile("bsf-hcm-english"), source)).toBe(source);
    expect(prepareExamReferenceMatter(profile("rrb-ntpc-english"), "word ".repeat(400)).split(/\s+/)).toHaveLength(300);
  });
  it("tracks local completion only by a nonempty reference word count", () => {
    expect(hasExamReferenceWordCount("one two", "one")).toBe(false);
    expect(hasExamReferenceWordCount("one two", "one wrong")).toBe(true);
    expect(hasExamReferenceWordCount("", "words")).toBe(false);
    expect(getExamPaperFormat(profile("cpct-english")).completion).toBe("complete-or-deadline");
  });
});
