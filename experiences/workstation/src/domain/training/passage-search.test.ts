import { describe, expect, it } from "vitest";
import { passageSearchExcerpt, passageSearchParts, searchPassages } from "./passage-search";

describe("local passage search", () => {
  it("requires all terms across fields, without requiring query order", () => {
    const entries = [
      { value: "match", title: "Railway records", metadata: "Standard", text: "A clerk checks the register." },
      { value: "missing", title: "Railway records", text: "Passengers wait." },
    ];
    expect(searchPassages(entries, "  CLERK   railway ").map(item => item.value)).toEqual(["match"]);
    expect(searchPassages(entries, "railway clerk")).toEqual(searchPassages(entries, "clerk railway"));
  });

  it("ranks title before metadata before body and retains stable ties", () => {
    const entries = [
      { value: "body", title: "Copy work", text: "Court register" },
      { value: "metadata", title: "Copy work", metadata: "Court" },
      { value: "title-1", title: "Court office" },
      { value: "title-2", title: "Court registry" },
    ];
    expect(searchPassages(entries, "court").map(item => item.value)).toEqual(["title-1", "title-2", "metadata", "body"]);
    expect(searchPassages(entries, " \n\t ").map(item => item.value)).toEqual(entries.map(item => item.value));
    expect(entries[0].value).toBe("body");
  });

  it("normalizes canonical Hindi text and dashes without erasing vowel signs", () => {
    const entries = [{ value: 1, title: "क़लम — प्रपत्र", text: "कि" }];
    expect(searchPassages(entries, "क़लम -")).toHaveLength(1);
    expect(searchPassages(entries, "की")).toHaveLength(0);
    expect(searchPassages([{ value: 2, title: "café" }], "cafe\u0301")).toHaveLength(1);
  });

  it("treats regex punctuation as literal text", () => {
    expect(searchPassages([{ value: 1, title: "Practice (A+B) [2026]." }], "(a+b) [2026].")).toHaveLength(1);
    expect(searchPassages([{ value: 1, title: "Other text" }], ".*")).toHaveLength(0);
  });

  it("bounds huge queries and their term count deterministically", () => {
    expect(searchPassages([{ value: 1, title: "a".repeat(256) }], "a".repeat(256) + "b".repeat(100_000))).toHaveLength(1);
    const firstSixteen = Array.from({ length: 16 }, (_, n) => `term${n}`).join(" ");
    expect(searchPassages([{ value: 1, title: firstSixteen }], `${firstSixteen} absent`)).toHaveLength(1);
    expect(searchPassages([{ value: 1, title: "alpha" }], "alpha alpha")[0].score).toBe(1_000);
  });
});

describe("safe passage search presentation", () => {
  it("returns original text and whole graphemes after canonical composition and case expansion", () => {
    const original = "cafe\u0301, İSTANBUL, क़लम और कि";
    const parts = passageSearchParts(original, "CAFÉ i क़लम क");
    expect(parts.map(part => part.text).join("")).toBe(original);
    expect(parts.filter(part => part.match).map(part => part.text)).toEqual(["cafe\u0301", "İ", "क़लम", "कि"]);
    expect(passageSearchParts("a — b", "-")).toEqual([{ text: "a ", match: false }, { text: "—", match: true }, { text: " b", match: false }]);
  });

  it("merges overlapping matches and leaves HTML as plain text", () => {
    expect(passageSearchParts("banana", "ana nana")).toEqual([{ text: "b", match: false }, { text: "anana", match: true }]);
    const html = '<script>alert("x")</script>';
    expect(passageSearchParts(html, "<script>")[0]).toEqual({ text: "<script>", match: true });
    expect(passageSearchParts(html, " ")).toEqual([{ text: html, match: false }]);
  });

  it("shows context around a late match, staying bounded and preserving graphemes", () => {
    const text = `${"आरंभ 😀 ".repeat(50)}UNIQUE कि café ${"अंत ".repeat(50)}`;
    const excerpt = passageSearchExcerpt(text, "unique", 70);
    expect(excerpt).toContain("UNIQUE");
    expect(excerpt.startsWith("…")).toBe(true);
    expect(excerpt.endsWith("…")).toBe(true);
    expect(excerpt.length).toBeLessThanOrEqual(70);
    expect(excerpt).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u);
    expect(passageSearchExcerpt("short text", "text")).toBe("short text");
    expect(passageSearchExcerpt("x".repeat(1000), "", Infinity).length).toBeLessThanOrEqual(160);
  });

  it("clips at nearby whole words rather than showing a severed first or last word", () => {
    const text = `${"information ".repeat(20)}special-annexure ${"acknowledgement ".repeat(20)}`;
    const excerpt = passageSearchExcerpt(text, "annexure", 90);
    expect(excerpt).toContain("special-annexure");
    expect(excerpt.length).toBeLessThanOrEqual(90);
    const content = excerpt.replace(/^…|…$/gu, "");
    expect(text).toContain(content);
    const words = content.split(/\s+/u);
    expect(["information", "special-annexure", "acknowledgement"]).toContain(words[0]);
    expect(["information", "special-annexure", "acknowledgement"]).toContain(words[words.length - 1]);
    // Without nearby whitespace, retain the bounded grapheme-safe fallback.
    const unspaced = "किं".repeat(100);
    const clipped = passageSearchExcerpt(unspaced, "किं", 25);
    expect(clipped).toMatch(/^(?:किं)+…$/u);
    expect(clipped.length).toBeLessThanOrEqual(25);
  });
});
