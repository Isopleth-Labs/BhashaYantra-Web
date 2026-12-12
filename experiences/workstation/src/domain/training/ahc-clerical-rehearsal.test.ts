import { describe, expect, it } from "vitest";
import { AHC_AUTHORITY_QUALIFICATION_GATE, AHC_CLERICAL_2024, type AhcComponentLanguage } from "./ahc-clerical-policy";
import {
  createAhcRehearsal, createAhcRehearsalReport, getAhcNextPart, getAhcPartAttemptId, recordAhcPart, type AhcRehearsal,
} from "./ahc-clerical-rehearsal";
import { createExamResultSnapshot, type ExamResultInput } from "./exam-result";

const completedAt = "2026-12-04T09:00:00.000Z";
const firstWords = (text: string, count: number) => text.trim().split(/\s+/u).slice(0, count).join(" ");

function result(rehearsal: AhcRehearsal, language: AhcComponentLanguage, overrides: Partial<ExamResultInput> = {}) {
  const { reference, sourceKeys, profile } = rehearsal.passages[language];
  return createExamResultSnapshot({
    profile, layoutId: language === "en" ? "english-qwerty" : "inscript",
    expectedText: reference, actualText: firstWords(reference, 6), sourceText: firstWords(sourceKeys, 6),
    elapsedSeconds: 30, configuredDurationSeconds: 600, experienceMode: "exam", corrections: 0, endReason: "submitted",
    attemptId: getAhcPartAttemptId(rehearsal, language), completedAt, paperNumber: 1,
    policyVersion: rehearsal.policyVersion, ...overrides,
  });
}

describe("Allahabad High Court 2024–25 paired clerical rehearsal", () => {
  it("cannot record an expiry before the full component window", () => {
    const pair = createAhcRehearsal("early-expiry", "en");
    const earlyExpiry = result(pair, "en", { endReason: "expired", elapsedSeconds: 599.99 });
    expect(recordAhcPart(pair, "en", earlyExpiry)).toBe(pair);
    const expiry = result(pair, "en", { endReason: "expired", elapsedSeconds: 600 });
    expect(getAhcNextPart(recordAhcPart(pair, "en", expiry))).toBe("hi");
  });

  it("prepares cycle-sized original references and distinguishes practice choice from authority order", () => {
    const pair = createAhcRehearsal("cycle-one", "en");
    expect(pair.order).toEqual(["en", "hi"]);
    expect(getAhcNextPart(pair)).toBe("en");
    expect(pair.passages.en.reference.match(/\S+/gu)).toHaveLength(300);
    expect(pair.passages.hi.reference.match(/\S+/gu)).toHaveLength(250);
    expect(pair.passages.hi.reference).toMatch(/\p{Script=Devanagari}/u);
    expect(pair.passages.hi.sourceKeys).not.toBe(pair.passages.hi.reference);
    for (const part of Object.values(pair.passages)) expect(part.version).toContain(part.paper.contentRevision);
    expect(createAhcRehearsalReport(pair)).toMatchObject({
      authorityOrder: "unpublished", materialOrigin: "original-practice", officialCombinedQualification: null, results: [],
    });
  });

  it("retains independent elapsed-to-submit and deadline rates without authority marks", () => {
    const englishFirst = createAhcRehearsal("cycle-two", "en");
    const english = result(englishFirst, "en");
    expect(english).toMatchObject({ timeBasis: "elapsed-time", scoringSeconds: 30, qualificationEligible: false, passed: false });
    expect(english.rawMetrics.netWpm).toBe(12);
    const partial = recordAhcPart(englishFirst, "en", english);
    expect(getAhcNextPart(partial)).toBe("hi");
    const hindi = result(partial, "hi", { endReason: "expired", elapsedSeconds: 600 });
    const complete = recordAhcPart(partial, "hi", hindi);
    expect(getAhcNextPart(complete)).toBeUndefined();
    expect(complete.results.en).toMatchObject({
      netCorrectWords: 6, elapsedSeconds: 30, alignedNetWpm: 12, transcript: english.actualText,
      fontId: "segoe-ui", markDeduction: { publishedPerMistake: "0.0833", officialTotal: null },
    });
    expect(complete.results.hi).toMatchObject({
      netCorrectWords: 6, elapsedSeconds: 600, alignedNetWpm: 0.6, endReason: "expired", fontId: "mangal",
      layoutId: "inscript", markDeduction: { publishedPerMistake: "0.100", officialTotal: null },
    });
    const report = createAhcRehearsalReport(complete);
    expect(report.results.map(part => part.attemptId)).toEqual(["cycle-two:en", "cycle-two:hi"]);
    expect(report.officialCombinedQualification).toBeNull();
    expect(Object.isFrozen(report.results)).toBe(true);
    expect(Object.isFrozen(report.results[1].markDeduction)).toBe(true);
    expect(Object.isFrozen(report.results[1].errors)).toBe(true);
  });

  it("rejects mismatched, out-of-order and duplicate component receipts", () => {
    const hindiFirst = createAhcRehearsal("cycle-three", "hi");
    expect(getAhcNextPart(hindiFirst)).toBe("hi");
    expect(recordAhcPart(hindiFirst, "en", result(hindiFirst, "en"))).toBe(hindiFirst);
    for (const changed of [
      { attemptId: "other-session:hi" }, { policyVersion: "other-policy" }, { configuredDurationSeconds: 480 },
      { configurationModified: true }, { layoutId: "classic-hindi" }, { experienceMode: "practice" },
    ] satisfies Partial<ExamResultInput>[]) {
      expect(recordAhcPart(hindiFirst, "hi", result(hindiFirst, "hi", changed))).toBe(hindiFirst);
    }
    const accepted = result(hindiFirst, "hi");
    const next = recordAhcPart(hindiFirst, "hi", accepted);
    expect(next).not.toBe(hindiFirst);
    expect(recordAhcPart(next, "hi", accepted)).toBe(next);
    expect(hindiFirst.results).toEqual({});
  });

  it("keeps the existing single part diagnostic even at its exact speed threshold", () => {
    const pair = createAhcRehearsal("cycle-four", "en");
    const reference = pair.passages.en.reference;
    const single = result(pair, "en", {
      attemptId: "single-part", policyVersion: "single-policy", actualText: reference, sourceText: reference,
      endReason: "expired", elapsedSeconds: 600,
    });
    expect(single.measuredSpeedRaw).toBe(30);
    expect(single.qualificationReasons).toContain(AHC_AUTHORITY_QUALIFICATION_GATE);
    expect(single.passed).toBe(false);
    expect(AHC_CLERICAL_2024.minimumMarks).toBe(10);
    expect(AHC_CLERICAL_2024.maxMarks).toBe(25);
  });
});
