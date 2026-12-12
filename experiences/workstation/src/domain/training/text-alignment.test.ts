import { describe, expect, it } from "vitest";
import { alignText } from "./text-alignment";

/** Exhaustive edit search for short strings. No lookahead or alignment tie breaks. */
function referenceDistance(expected: readonly string[], actual: readonly string[]): number {
  if (!expected.length || !actual.length) return expected.length + actual.length;
  const expectedTail = expected.slice(1);
  const actualTail = actual.slice(1);
  return Math.min(
    1 + referenceDistance(expectedTail, actual),
    1 + referenceDistance(expected, actualTail),
    Number(expected[0] !== actual[0]) + referenceDistance(expectedTail, actualTail),
  );
}

describe("local code-point comparison", () => {
  it.each([
    ["bake cakes", "bike cakes", 1, "a", "i", 9],
    ["cab", "aab", 0, "c", "a", 2],
    ["नाक", "काक", 0, "न", "क", 2],
    ["Hi  there", "Hi! there", 2, " ", "!", 8],
    ["a🙂a", "aaa", 1, "🙂", "a", 2],
  ] as const)("scores %s → %s as a single substitution", (expected, actual, index, wrong, typed, correct) => {
    const operations = alignText(expected, actual);
    expect(operations.filter(operation => operation.kind === "correct")).toHaveLength(correct);
    expect(operations.filter(operation => operation.kind !== "correct")).toEqual([
      { kind: "substitution", expected: wrong, actual: typed, expectedIndex: index, actualIndex: index },
    ]);
  });

  it("matches the exhaustive edit-distance oracle for every single replacement in a small alphabet", () => {
    const alphabet = ["a", "b", " "];
    let words = [""];
    for (let length = 1; length <= 4; length += 1) {
      words = words.flatMap(word => alphabet.map(letter => word + letter));
      for (const word of words) {
        const expected = Array.from(word);
        for (const [index, original] of expected.entries()) {
          for (const replacement of alphabet.filter(letter => letter !== original)) {
            const actual = [...expected];
            actual[index] = replacement;
            const distance = referenceDistance(expected, actual);
            const differences = alignText(word, actual.join("")).filter(operation => operation.kind !== "correct");
            expect(differences.map(operation => operation.kind), JSON.stringify([word, actual.join("")]))
              .toEqual(Array.from({ length: distance }, () => "substitution"));
          }
        }
      }
    }
  });

  it("preserves attempted omissions, insertions and the unattempted tail", () => {
    expect(alignText("abcde", "acde").filter(operation => operation.kind !== "correct")).toEqual([
      { kind: "missing", expected: "b", expectedIndex: 1, actualIndex: 1 },
    ]);
    expect(alignText("abcd", "axbcd").filter(operation => operation.kind !== "correct")).toEqual([
      { kind: "extra", actual: "x", expectedIndex: 1, actualIndex: 1 },
    ]);
    expect(alignText("aaaaaa", "aaa").filter(operation => operation.kind !== "correct")).toEqual([
      { kind: "missing", expected: "a", expectedIndex: 3 },
      { kind: "missing", expected: "a", expectedIndex: 4 },
      { kind: "missing", expected: "a", expectedIndex: 5 },
    ]);
    expect(alignText("a", "")).toEqual([{ kind: "missing", expected: "a", expectedIndex: 0 }]);
    expect(alignText("", "")).toEqual([]);
  });

  it("classifies one replacement at the supported length boundary", () => {
    const suffix = "a".repeat(59_999);
    const operations = alignText(`b${suffix}`, `a${suffix}`);
    expect(operations).toHaveLength(60_000);
    expect(operations[0]).toMatchObject({ kind: "substitution", expectedIndex: 0, actualIndex: 0 });
    expect(operations.at(-1)).toMatchObject({ kind: "correct", expectedIndex: 59_999, actualIndex: 59_999 });
  });
});
