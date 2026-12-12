import { describe, expect, it } from "vitest";
import { CUSTOM_PASSAGE_LIMIT } from "@/application/workspace-input";
import { createPrivatePassage, MAX_PRIVATE_PASSAGES, normalizePrivatePassageDraft, normalizePrivatePassageText, parsePrivatePassageLibrary, PRIVATE_PASSAGE_FILE_LIMIT, privatePassageFileError, serializePrivatePassageLibrary, updatePrivatePassage } from "./private-passage-library";

const at = new Date("2026-11-05T10:00:00.000Z");
const draft = { title: "My practice", text: "A passage for focused practice.", layoutId: "english-qwerty" as const };

describe("private passage content and import boundary", () => {
  it("normalizes NFC, line endings, title whitespace and a text-file BOM", () => {
    const result = normalizePrivatePassageDraft({ ...draft, title: "  Cafe\u0301   practice  ", text: "\uFEFF  Cafe\u0301\r\nline two\rline three  " });
    expect(result.title).toBe("Café practice");
    expect(result.text).toBe("Café\nline two\nline three");
    expect(Object.isFrozen(result)).toBe(true);
  });

  it.each(["", "   ", "bad\u0000text", "bad\u0085text", "bad\u202Etext", "bad\u2066text", "bad\uD800text", "bad\uDC00text"])("rejects empty or unsafe Unicode: %j", value => {
    expect(() => normalizePrivatePassageText(value)).toThrow();
  });

  it("preserves valid conjuncts, joiners and astral characters without splitting them", () => {
    expect(normalizePrivatePassageText("हिन्दी क्\u200Dष 😀")).toBe("हिन्दी क्\u200Dष 😀");
  });

  it("enforces the shared editor limit after normalization", () => {
    expect(normalizePrivatePassageText("a".repeat(CUSTOM_PASSAGE_LIMIT))).toHaveLength(CUSTOM_PASSAGE_LIMIT);
    expect(() => normalizePrivatePassageText("a".repeat(CUSTOM_PASSAGE_LIMIT + 1))).toThrow();
    expect(() => normalizePrivatePassageText("😀".repeat(CUSTOM_PASSAGE_LIMIT))).toThrow();
  });

  it("uses code-point title limits and rejects multiline/control titles", () => {
    expect(Array.from(normalizePrivatePassageDraft({ ...draft, title: "😀".repeat(100) }).title)).toHaveLength(100);
    expect(() => normalizePrivatePassageDraft({ ...draft, title: "😀".repeat(101) })).toThrow();
    expect(() => normalizePrivatePassageDraft({ ...draft, title: "line\nbreak" })).toThrow();
  });

  it("requires plain-text file metadata and a bounded non-empty file before reading", () => {
    expect(privatePassageFileError({ name: "notes.txt", type: "text/plain", size: PRIVATE_PASSAGE_FILE_LIMIT })).toBeNull();
    expect(privatePassageFileError({ name: "notes.TXT", type: "", size: 1 })).toBeNull();
    for (const file of [
      { name: "notes.json", type: "text/plain", size: 4 },
      { name: "notes.txt", type: "text/html", size: 4 },
      { name: "notes.txt", type: "text/plain", size: 0 },
      { name: "notes.txt", type: "text/plain", size: PRIVATE_PASSAGE_FILE_LIMIT + 1 },
    ]) expect(privatePassageFileError(file)).not.toBeNull();
  });
});

describe("private passage schema", () => {
  it("associates language with the actual saved layout and keeps identity on edits", () => {
    const passage = createPrivatePassage({ ...draft, layoutId: "inscript", text: "हिन्दी अभ्यास" }, "private-one", at);
    expect(passage.language).toBe("hi");
    const later = new Date("2026-11-06T10:00:00.000Z");
    const edited = updatePrivatePassage(passage, { ...draft, title: "Changed" }, later);
    expect(edited).toMatchObject({ id: passage.id, createdAt: at.toISOString(), updatedAt: later.toISOString(), language: "en", title: "Changed" });
  });

  it("round-trips a strict immutable library without retaining incidental fields", () => {
    const passage = createPrivatePassage(draft, "private-one", at);
    const parsed = parsePrivatePassageLibrary(serializePrivatePassageLibrary([passage]));
    expect(parsed).toEqual([passage]);
    expect(Object.isFrozen(parsed)).toBe(true);
    expect(Object.isFrozen(parsed[0])).toBe(true);
    expect(parsePrivatePassageLibrary(null)).toEqual([]);
  });

  it("rejects unrelated auth fields, duplicate IDs, invalid language and unsupported versions", () => {
    const passage = createPrivatePassage(draft, "private-one", at);
    for (const payload of [
      { schemaVersion: 1, passages: [{ ...passage, accessToken: true }] },
      { schemaVersion: 1, passages: [passage, passage] },
      { schemaVersion: 1, passages: [{ ...passage, language: "hi" }] },
      { schemaVersion: 2, passages: [passage] },
      { schemaVersion: 1, passages: [passage], session: "synthetic-only" },
      { schemaVersion: 1, passages: [{ ...passage, updatedAt: "invalid" }] },
      { schemaVersion: 1, passages: [{ ...passage, layoutId: "unknown-layout" }] },
    ]) expect(() => parsePrivatePassageLibrary(JSON.stringify(payload))).toThrow();
  });

  it("rejects unbounded or malformed libraries rather than silently filtering records", () => {
    expect(() => parsePrivatePassageLibrary("not json")).toThrow();
    const passages = Array.from({ length: MAX_PRIVATE_PASSAGES + 1 }, (_, index) => createPrivatePassage(draft, `p-${index}`, at));
    expect(() => serializePrivatePassageLibrary(passages)).toThrow();
    expect(() => parsePrivatePassageLibrary(" ".repeat(400_000))).toThrow();
  });
});
