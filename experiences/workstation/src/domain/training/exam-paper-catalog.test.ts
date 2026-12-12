import { describe, expect, it } from "vitest";

import { EXAM_PROFILES, isExamProfileCompatibleWithLayout } from "./exam-profiles";
import { examPaperSearchEntry, getExamPaper, getExamPaperCatalogueSummary, getExamPaperSource, listExamPapers, searchExamPapers } from "./exam-paper-catalog";
import { searchPassages } from "./passage-search";

describe("original exam paper catalogue", () => {
  it("binds exactly the retained profiles without inventing certified papers", () => {
    expect(getExamPaperCatalogueSummary()).toEqual({ profileCount: EXAM_PROFILES.length,
      topicsPerLanguage: 8, authoredTopicEssays: 16, papersPerProfile: 16,
      profilePaperBindings: EXAM_PROFILES.length * 16, authenticPreviousYearPapers: 0,
      contentRevision: "2026-10-11.v1" });
    for (const profile of EXAM_PROFILES) {
      const papers = listExamPapers(profile.id);
      expect(papers).toHaveLength(16);
      expect(new Set(papers.map((paper) => paper.id)).size).toBe(16);
      expect(new Set(papers.map((paper) => paper.text)).size).toBe(16);
      expect(papers.every((paper) => paper.language === profile.language)).toBe(true);
      expect(papers.every((paper) => paper.provenance.kind === "original-practice")).toBe(true);
      expect(papers.every((paper) => paper.provenance.authoredOn === "2026-10-11")).toBe(true);
      expect(papers.every((paper) => paper.referenceCycle.length > 10)).toBe(true);
      for (const paper of papers) {
        expect(paper.compatibleLayoutIds.every((layout) => isExamProfileCompatibleWithLayout(profile, layout))).toBe(true);
      }
    }
  });

  it("counts content units from actual text and never repeats paragraph filler", () => {
    for (const profile of EXAM_PROFILES) {
      for (const paper of listExamPapers(profile.id)) {
        const words = paper.text.trim().split(/\s+/u);
        const paragraphs = paper.text.split("\n\n");
        expect(paper.wordCount).toBe(words.length);
        expect(paper.unicodeCodePointCount).toBe(Array.from(paper.text).length);
        expect(paper.averageWordLength).toBeGreaterThan(1);
        expect(new Set(paragraphs).size).toBe(paragraphs.length);
        expect(new Set(paper.provenance.sourceTopicIds).size).toBe(paper.provenance.sourceTopicIds.length);
        expect(paper.text).toBe(paper.text.normalize("NFC"));
        expect(paper.text.length).toBeLessThan(12_000);
        if (paper.length === "full") expect(paper.wordCount).toBeGreaterThanOrEqual(Math.max(500, profile.expectedWords + 80));
        else expect(paper.wordCount).toBeLessThan(250);
      }
    }
  });

  it("keeps stable IDs and frozen records across repeated queries", () => {
    const first = listExamPapers("rrb-ntpc-english");
    const second = listExamPapers("rrb-ntpc-english");
    expect(first[0].topic).toBe("railways");
    expect(first[0].length).toBe("full");
    expect(first[0]).toBe(second[0]);
    expect(first[0].id).toBe("rrb-ntpc-english:v1:railways:full");
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first[0])).toBe(true);
    expect(Object.isFrozen(first[0].provenance)).toBe(true);
    expect(Object.isFrozen(first[0].provenance.sourceTopicIds)).toBe(true);
    expect(Object.isFrozen(first[0].compatibleLayoutIds)).toBe(true);
  });

  it("rejects unknown profiles, prototype keys and mismatched paper IDs", () => {
    const known = listExamPapers("general-english")[0];
    expect(listExamPapers("new-unverified-exam")).toEqual([]);
    expect(listExamPapers("toString")).toEqual([]);
    expect(listExamPapers("__proto__")).toEqual([]);
    expect(getExamPaper("general-hindi", known.id)).toBeUndefined();
    expect(getExamPaper("general-english", known.id)).toBe(known);
    expect(getExamPaper("general-english", "missing-paper")).toBeUndefined();
  });

  it("filters metadata without changing the selected text or identity", () => {
    const papers = searchExamPapers("general-english", { topic: "courts", length: "short", difficulty: "advanced", query: " COURT " });
    expect(papers).toHaveLength(1);
    expect(papers[0].id).toBe("general-english:v1:courts:short");
    expect(listExamPapers("general-english", { layoutId: "inscript" })).toEqual([]);
    expect(listExamPapers("allahabad-hc-hindi", { layoutId: "remington-gail" })).toEqual([]);
    expect(listExamPapers("rajasthan-hc-hindi", { query: "2017", length: "full" })).toHaveLength(8);
    expect(listExamPapers("general-english", { query: "x".repeat(100_000) })).toEqual([]);
  });

  it("finds remembered body words with metadata and shares the visible library's field projection", () => {
    const query = "  ANNEXURE   COURT ";
    const filters = { query, length: "short" as const, difficulty: "advanced" as const };
    const matches = searchExamPapers("general-english", filters);
    expect(matches.map(paper => paper.id)).toEqual(["general-english:v1:courts:short"]);
    expect(matches[0].title.toLowerCase()).not.toContain("annexure");
    expect(searchExamPapers("general-english", { ...filters, query: "court annexure" })).toEqual(matches);
    const visibleEntries = listExamPapers("general-english", { length: "short", difficulty: "advanced" }).map(examPaperSearchEntry);
    expect(searchPassages(visibleEntries, query).map(result => result.value)).toEqual(matches);
    expect(searchExamPapers("general-english", { query: matches[0].id })).toEqual(matches);
    expect(searchExamPapers("general-hindi", { query: matches[0].id })).toEqual([]);
    expect(searchExamPapers("general-english", { query, layoutId: "inscript" })).toEqual([]);
  });

  it("keeps English source exact with explicit code-point/source-unit counts", () => {
    const paper = listExamPapers("general-english")[0];
    const source = getExamPaperSource(paper, "english-qwerty");
    expect(source.paperId).toBe(paper.id);
    expect(source.target).toBe(paper.text);
    expect(source.keys).toBe(paper.text);
    expect(source.roundTripExact).toBe(true);
    expect(source.conversionWarnings).toBe(0);
    expect(source.punctuationAdjusted).toBe(false);
    expect(source.characterCount).toBe(Array.from(source.keys).length);
    expect(source.wordCount).toBe(paper.wordCount);
  });

  it("converts Hindi through the actual adapter and reports unsupported mappings", () => {
    for (const layout of ["classic-hindi", "inscript", "remington-gail", "remington-cbi"] as const) {
      const paper = listExamPapers("general-hindi", { length: "short" })[0];
      const source = getExamPaperSource(paper, layout);
      expect(source.target).toBe(paper.text);
      expect(source.wordCount).toBe(paper.wordCount);
      expect(source.keys.length).toBeGreaterThan(0);
      expect(source.characterCount).toBe(Array.from(source.keys).length);
      // The map is not certified by the catalogue; strict UI must inspect this.
      if (!source.roundTripExact) expect(source.conversionWarnings).toBeGreaterThan(0);
    }
    expect(() => getExamPaperSource(listExamPapers("general-hindi")[0], "english-qwerty")).toThrow("incompatible");
    expect(() => getExamPaperSource(listExamPapers("allahabad-hc-hindi")[0], "classic-hindi")).toThrow("incompatible");
  });

  it("keeps all authored Hindi papers round-trip exact on InScript", () => {
    const failures = listExamPapers("general-hindi").filter((paper) => !getExamPaperSource(paper, "inscript").roundTripExact).map((paper) => paper.id);
    expect(failures).toEqual([]);
  });

  it("keeps the curated Hindi corpus reproducible on the retained compatibility maps", () => {
    const failures = ["classic-hindi", "remington-gail", "remington-cbi"] as const;
    for (const layoutId of failures) {
      expect(listExamPapers("general-hindi").filter((paper) => !getExamPaperSource(paper, layoutId).roundTripExact).map((paper) => paper.id)).toEqual([]);
    }
  });

  it("separates the authored date from historical rule-reference cycles", () => {
    expect(listExamPapers("general-english")[0].cycleKind).toBe("untied-practice");
    const historical = listExamPapers("rajasthan-hc-hindi")[0];
    expect(historical.cycleKind).toBe("historical-reference-practice");
    expect(historical.referenceCycle).toContain("2017");
    expect(historical.provenance.authoredOn).toBe("2026-10-11");
    expect(historical.provenance.note).toContain("Not a previous-year paper");
  });
});
