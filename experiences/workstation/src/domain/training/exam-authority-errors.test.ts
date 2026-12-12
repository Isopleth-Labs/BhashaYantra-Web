import { describe, expect, it } from "vitest";
import { classifySscAuthorityErrors, SSC_ERROR_CLASSIFIER_VERSION, SSC_ERROR_LIMITS } from "@/domain/training/exam-authority-errors";

const score = (expectedText: string, actualText: string, extra: Partial<Parameters<typeof classifySscAuthorityErrors>[0]> = {}) => classifySscAuthorityErrors({ expectedText, actualText, language: "en", ...extra });
describe("bounded SSC TT/DEST authority-category interpretation", () => {
  it("keeps exact scripts error free and freezes versioned nested output", () => {
    const result = score("Public records are useful.", "Public records are useful.");
    expect(result).toMatchObject({ classifierVersion: SSC_ERROR_CLASSIFIER_VERSION, authorityCertified: false, fullMistakes: 0, halfMistakes: 0, weightedMistakes: 0, pendingWords: 0 });
    for (const value of [result, result.details, result.notes]) expect(Object.isFrozen(value)).toBe(true);
  });
  it.each(["speling", "spellling", "xpelling", "speeling"])("counts spelling %s as full, never a half error", (typed) => {
    expect(score("spelling", typed)).toMatchObject({ fullMistakes: 1, halfMistakes: 0 });
  });
  it("counts omitted words and figures independently without shifting following matches", () => {
    const result = score("records 2026 remain safe", "records safe");
    expect(result).toMatchObject({ fullMistakes: 2, halfMistakes: 0 });
    expect(result.details.filter((detail) => detail.kind === "omission").reduce((sum, detail) => sum + detail.count, 0)).toBe(2);
  });
  it("distinguishes additional and repeated words", () => {
    expect(score("files stay safe", "files extra stay safe").details[0].kind).toBe("addition");
    expect(score("files stay safe", "files stay stay safe").details[0].kind).toBe("repetition");
  });
  it("treats an incomplete last word as one full mistake", () => {
    const result = score("files remain", "files rem");
    expect(result).toMatchObject({ fullMistakes: 1, halfMistakes: 0 });
    expect(result.details[0].kind).toBe("incomplete-word");
  });
  it("keeps missing word boundaries and inserted within-word boundaries half-errors", () => {
    expect(score("public records remain", "publicrecords remain")).toMatchObject({ fullMistakes: 0, halfMistakes: 1 });
    expect(score("public records remain", "pu blic records remain")).toMatchObject({ fullMistakes: 0, halfMistakes: 1 });
    expect(score("one two three stay", "onetwothree stay")).toMatchObject({ fullMistakes: 0, halfMistakes: 2 });
  });
  it("counts an undesired interword spacing boundary without word substitution", () => {
    expect(score("files remain safe", "files  remain safe")).toMatchObject({ fullMistakes: 0, halfMistakes: 1 });
  });
  it("counts English capitalisation half and does not impose it on Hindi scripts", () => {
    expect(score("India grows", "india grows")).toMatchObject({ fullMistakes: 0, halfMistakes: 1 });
    expect(score("भारत API", "भारत api", { language: "hi" })).toMatchObject({ fullMistakes: 0, halfMistakes: 0 });
  });
  it("counts omitted, added and substituted punctuation as half-errors", () => {
    for (const [expected, actual] of [["Records, remain.", "Records remain."], ["Records remain.", "Records, remain."], ["Records, remain.", "Records; remain."]]) expect(score(expected, actual)).toMatchObject({ fullMistakes: 0, halfMistakes: 1 });
  });
  it("retains several formatting categories rather than replacing them with one cheap full error", () => {
    expect(score("India,", "india")).toMatchObject({ fullMistakes: 0, halfMistakes: 2, weightedMistakes: 1 });
    expect(score("Public records", "publicrecords")).toMatchObject({ fullMistakes: 0, halfMistakes: 2 });
  });
  it("does not hide punctuation placed at the wrong location inside a word", () => {
    expect(score("records,", "re,cords")).toMatchObject({ fullMistakes: 0, halfMistakes: 1 });
  });
  it("classifies adjacent word transposition as half rather than two substitutions", () => {
    const result = score("Public records stay safe", "records Public stay safe");
    expect(result).toMatchObject({ fullMistakes: 0, halfMistakes: 1 });
    expect(result.details[0].kind).toBe("transposition");
    expect(score("Public records", "records public")).toMatchObject({ fullMistakes: 0, halfMistakes: 2 });
  });
  it("recognises paragraph tabs/manual indentation and newline differences", () => {
    expect(score("\tRecords stay safe.\n\tFiles remain useful.", "  Records stay safe.\n Files remain useful.")).toMatchObject({ fullMistakes: 0, halfMistakes: 2 });
    expect(score("\tRecords stay safe.", "Records stay safe.")).toMatchObject({ fullMistakes: 0, halfMistakes: 1 });
    expect(score("\tRecords stay safe.", "\t  Records stay safe.")).toMatchObject({ fullMistakes: 0, halfMistakes: 1 });
    expect(score("Records stay safe.\nFiles remain useful.", "Records stay safe. Files remain useful.")).toMatchObject({ fullMistakes: 0, halfMistakes: 1 });
  });
  it("uses explicit pending versus complete-master omission policy", () => {
    expect(score("one two three", "one")).toMatchObject({ fullMistakes: 0, pendingWords: 2, tailPolicy: "pending" });
    expect(score("one two three", "one", { tailPolicy: "count-as-omission" })).toMatchObject({ fullMistakes: 2, pendingWords: 0 });
    expect(score("one two", "", { tailPolicy: "count-as-omission" })).toMatchObject({ fullMistakes: 2, pendingWords: 0 });
    expect(score("\tone two", "", { tailPolicy: "count-as-omission" })).toMatchObject({ fullMistakes: 2, halfMistakes: 0, pendingWords: 0 });
  });
  it("does not infer official cutoffs, speed or a depression formula", () => {
    const result = score("one two", "one other");
    expect(result.notes.join(" ")).toContain("not an official evaluator");
    expect(result).not.toHaveProperty("passed");
    expect(result).not.toHaveProperty("errorPercentage");
    expect(result).not.toHaveProperty("wpm");
  });
  it("uses an explicitly approximate bounded fallback instead of an unbounded matrix", () => {
    const result = score("one ".repeat(1000), "one ".repeat(1000));
    expect(result).toMatchObject({ fullMistakes: 0, halfMistakes: 0, alignmentStrategy: "bounded-lookahead" });
    expect(result.notes.join(" ")).toContain("must not certify qualification");
  });
  it("rejects excessive input and invalid Unicode before allocation", () => {
    expect(() => score("one", "x".repeat(SSC_ERROR_LIMITS.codePoints + 1))).toThrow(RangeError);
    expect(() => score("one", "\uD800")).toThrow(RangeError);
    expect(() => score("one ".repeat(SSC_ERROR_LIMITS.words + 1), "one")).toThrow(RangeError);
  });
});
