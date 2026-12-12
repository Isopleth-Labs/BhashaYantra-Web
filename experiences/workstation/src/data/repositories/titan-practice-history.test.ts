import { afterEach, describe, expect, it } from "vitest";
import { getAccountStorageScope, setAccountStorageScope } from "@/data/browser-storage";
import { clearTitanHistory, practiceMastery, readTitanHistory, saveTitanHistory, type PracticeHistoryEntry } from "./titan-practice-history";

const record: PracticeHistoryEntry = {
  id: "trial-1", at: 100, area: "words", language: "hi", layout: "native-hi", title: "Common words",
  elapsedMs: 30_000, correctWpm: 12, accuracy: 75, papers: [], missed: ["किताब"], recovered: [],
};

afterEach(() => setAccountStorageScope(null));

describe("workstation practice history", () => {
  it("isolates account reads and rejects a stale write or clear after scope changes", () => {
    setAccountStorageScope("titan-test-a");
    const scopeA = getAccountStorageScope();
    expect(saveTitanHistory(record, scopeA)).toEqual({ history: [record], persisted: false });
    setAccountStorageScope("titan-test-b");
    expect(readTitanHistory()).toEqual([]);
    expect(saveTitanHistory(record, scopeA)).toBeNull();
    expect(clearTitanHistory(scopeA, "hi", "native-hi")).toBe(false);
    setAccountStorageScope("titan-test-a");
    expect(readTitanHistory()).toEqual([record]);
    clearTitanHistory(scopeA, "hi", "native-hi");
    expect(readTitanHistory()).toEqual([]);
  });

  it("clears only the active language and input method from existing history", () => {
    setAccountStorageScope("titan-test-methods");
    const scope = getAccountStorageScope();
    const mapped = { ...record, id: "mapped-run", layout: "inscript" };
    const english = { ...record, id: "english-run", language: "en" as const, layout: "english-qwerty", missed: [] };
    for (const attempt of [record, mapped, english]) saveTitanHistory(attempt, scope);

    clearTitanHistory(scope, "hi", "native-hi");

    expect(readTitanHistory()).toEqual([english, mapped]);
    expect(clearTitanHistory(scope, "hi", "native-hi")).toBe(true);
  });

  it("counts mistakes and successful drills per language and input method", () => {
    const recovered = { ...record, id: "trial-2", missed: [], recovered: ["किताब"] };
    const otherLayout = { ...record, id: "trial-3", layout: "inscript" };
    expect(practiceMastery([otherLayout, recovered, record], "hi", "native-hi")).toEqual([
      { word: "किताब", misses: 1, correct: 1, last: "correct" },
    ]);
    expect(practiceMastery([otherLayout], "en", "english-qwerty")).toEqual([]);
  });

  it("distinguishes delayed repeated success from immediate or estimated drills", () => {
    const recovered = { ...record, id: "try-2", missed: [], recovered: ["किताब"] };
    expect(practiceMastery([{ ...recovered, at: record.at + 60_000 }, record], "hi", "native-hi")[0].delayedRepeat).toBeUndefined();
    const later = { ...recovered, at: record.at + 86_400_000 };
    expect(practiceMastery([later, record], "hi", "native-hi")[0].delayedRepeat).toBe(true);
    expect(practiceMastery([{ ...later, estimated: true }, record], "hi", "native-hi")[0].delayedRepeat).toBeUndefined();
  });
});
