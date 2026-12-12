import { describe, expect, it } from "vitest";
import { analyzePracticeResult, splitPracticeGraphemes } from "@/domain/training/titan-practice";
import { typingSourceToUnicode } from "./typing-engine";

describe("Unicode text units and scoped layout fixtures", () => {
  it("keeps the joiner sequence, virama, matras and reph in their Unicode clusters", () => {
    const joined = "क्\u200dष";
    const separated = "क्\u200cष";
    expect(splitPracticeGraphemes(joined)).toEqual([joined]);
    expect(splitPracticeGraphemes(separated)).toEqual(["क्\u200c", "ष"]);
    expect(splitPracticeGraphemes("र्क कि की क् क़")).toEqual(["र्क", " ", "कि", " ", "की", " ", "क्", " ", "क़"]);
    expect(Array.from(joined)).toHaveLength(4);
  });

  it("distinguishes canonical nukta spelling from a final unfinished nukta cluster", () => {
    const result = analyzePracticeResult("A क़लम कि क़", "A क़लम कि क", 12_000);
    expect(result.review.rows.map(row => row.kind)).toEqual(["correct", "correct", "correct", "incomplete"]);
    expect(result).toMatchObject({ grossWpm: 6, correctWpm: 5, accuracy: 100, graphemes: 9, codePoints: 11 });
    expect(result.review.mistakeWords).toEqual([]);
    expect(analyzePracticeResult("क़", "क ", 12_000).review.rows[0].kind).toBe("substitution");
  });

  it("preserves mixed-script text through the QWERTY source adapter", () => {
    expect(typingSourceToUnicode("Hi क़लम\r\nA", "english-qwerty").output).toBe("Hi क़लम\nA");
  });

  it("rechecks shipped InScript base and shift mappings with conjuncts and reph", () => {
    expect(typingSourceToUnicode("kf kd< jdl k] K F", "inscript").output).toBe("कि क्ष र्त क़ ख इ");
  });

  it("exercises the shared published GAIL base layer and the local CBI compatibility route", () => {
    const source = "df dh Zr d` K J";
    expect(typingSourceToUnicode(source, "remington-gail").output).toBe("कि की र्त क़ ज्ञ श्र");
    expect(typingSourceToUnicode(source, "remington-cbi").output).toBe("कि की र्त क़ ज्ञ श्र");
  });

  it("keeps the known KrutiDev key case distinct from application-managed phonetic input", () => {
    expect(typingSourceToUnicode("esjk uke", "classic-hindi").output).toBe("मेरा नाम");
    expect(typingSourceToUnicode("mera naam", "bhashayantra-smart").output).toBe("मेरा नाम");
  });
});
