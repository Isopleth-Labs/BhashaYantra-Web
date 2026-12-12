import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { learningPassageKey, listLearningPassages, searchLearningPassages } from "./apex-passages";
import { loadVocabulary, vocabularyFor } from "./apex-vocabulary";
import { practiceLevels, practiceReferenceMatchesLayout } from "./titan-practice";

describe("practice vocabulary", () => {
  it.each(["en", "hi"] as const)("keeps %s levels distinct, normalized and reproducible", async language => {
    const data = await loadVocabulary(language);
    const method = language === "en" ? "english-qwerty" : "native-hi";
    const levels = practiceLevels.map(level => vocabularyFor(data, level, method));
    expect(levels.map(group => group.length)).toEqual([1000, 2500, 1500]);
    const words = levels.flat();
    expect(new Set(words).size).toBe(5000);
    expect(words.every(word => word === word.normalize("NFC") && (language === "en" ? /^[a-z]+$/u : /^[\p{Script=Devanagari}]+$/u).test(word))).toBe(true);
  });

  it("agrees with the active mapped Hindi engine and keeps unvalidated Smart entries out", async () => {
    const data = await loadVocabulary("hi");
    expect(vocabularyFor(data, "advanced", "bhashayantra-smart")).toEqual([]);
    for (const layout of ["classic-hindi", "inscript", "remington-gail", "remington-cbi"] as const) {
      const words = vocabularyFor(data, "standard", layout);
      expect(words.length).toBeGreaterThan(2000);
      expect(words.filter((_, index) => index % 127 === 0).every(word => practiceReferenceMatchesLayout(word, layout))).toBe(true);
    }
  });
});

describe("topic passages", () => {
  it.each(["en", "hi"] as const)("%s separates topic practice from transfer and verifies every fingerprint", language => {
    const method = language === "en" ? "english-qwerty" : "native-hi";
    const practice = listLearningPassages(language, method, "practice");
    const transfer = listLearningPassages(language, method, "transfer");
    expect(practice).toHaveLength(10);
    expect(transfer).toHaveLength(10);
    expect(practice.map(row => row.topic)).toEqual(transfer.map(row => row.topic));
    const all = [...practice, ...transfer];
    expect(new Set(all.map(learningPassageKey)).size).toBe(20);
    expect(new Set(all.map(row => row.stats.sha256)).size).toBe(20);
    const segmenter = new Intl.Segmenter(language, { granularity: "grapheme" });
    for (const { text, stats } of all) {
      expect(text).toBe(text.normalize("NFC"));
      expect(stats).toEqual({ sha256: createHash("sha256").update(text).digest("hex"), words: text.split(/\s+/u).length,
        codePoints: [...text].length, graphemes: Array.from(segmenter.segment(text)).length });
    }
    expect(searchLearningPassages(practice, practice[0].title)[0]).toBe(practice[0]);
    expect(searchLearningPassages(practice, transfer[0].title)).not.toContain(transfer[0]);
  });
});
