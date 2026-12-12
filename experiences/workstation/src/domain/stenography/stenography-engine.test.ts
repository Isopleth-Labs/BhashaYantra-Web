import { describe, expect, it } from "vitest";

import { calculateTranscriptWpm, dictationIntervalMs, scoreTranscript, tokenizeStenographyText } from "./stenography-engine";
import { buildOriginalStenographyScript, STENOGRAPHY_PROFILES } from "./stenography-profiles";

// Enumerate edit paths on tiny texts independently of the production DP. This
// protects the retained minimum-edit / maximum-match scoring policy on ties.
function referenceCounts(expected: readonly string[], actual: readonly string[]) {
  let best = { cost: Infinity, correct: -1, substitutions: 0, missing: 0, extra: 0 };
  function visit(a: number, b: number, cost: number, correct: number, substitutions: number, missing: number, extra: number) {
    if (cost > best.cost) return;
    if (a === expected.length && b === actual.length) {
      if (cost < best.cost || (cost === best.cost && correct > best.correct)) best = { cost, correct, substitutions, missing, extra };
      return;
    }
    if (a < expected.length && b < actual.length) {
      const match = expected[a] === actual[b];
      visit(a + 1, b + 1, cost + Number(!match), correct + Number(match), substitutions + Number(!match), missing, extra);
    }
    if (a < expected.length) visit(a + 1, b, cost + 1, correct, substitutions, missing + 1, extra);
    if (b < actual.length) visit(a, b + 1, cost + 1, correct, substitutions, missing, extra + 1);
  }
  visit(0, 0, 0, 0, 0, 0, 0);
  return { correct: best.correct, substitutions: best.substitutions, missing: best.missing, extra: best.extra };
}

describe("stenography engine", () => {
  it("normalizes punctuation and Unicode text before scoring", () => {
    expect(tokenizeStenographyText("भारत, एक देश है।")).toEqual(["भारत", "एक", "देश", "है"]);
  });

  it("reports exact transcripts at full accuracy", () => {
    expect(scoreTranscript("A clear record is useful.", "A clear record is useful")).toMatchObject({
      correct: 5,
      substitutions: 0,
      missing: 0,
      extra: 0,
      accuracy: 100,
    });
  });

  it("separates substitutions, missing words, and extra words", () => {
    expect(scoreTranscript("one two three four", "one too four extra")).toMatchObject({
      correct: 2,
      substitutions: 1,
      missing: 1,
      extra: 1,
      accuracy: 50,
    });
  });

  it("calculates safe pacing and transcript speed", () => {
    expect(dictationIntervalMs(120)).toBe(500);
    expect(dictationIntervalMs(0)).toBe(3000);
    expect(calculateTranscriptWpm(40, 120)).toBe(20);
  });

  it("retains exact error counts for ambiguous and repeated-word alignments", () => {
    const sequences: string[][] = [[]];
    for (let length = 1; length <= 3; length += 1) {
      for (let pattern = 0; pattern < 2 ** length; pattern += 1) {
        sequences.push(Array.from({ length }, (_, index) => pattern & (1 << index) ? "a" : "b"));
      }
    }
    for (const expected of sequences) for (const actual of sequences) {
      expect(scoreTranscript(expected.join(" "), actual.join(" "))).toMatchObject(referenceCounts(expected, actual));
    }
  });

  it("supports every bundled session without changing its exact score", () => {
    for (const profile of STENOGRAPHY_PROFILES) {
      const script = buildOriginalStenographyScript(profile);
      const words = tokenizeStenographyText(script).length;
      expect(scoreTranscript(script, script), profile.id).toMatchObject({ correct: words, accuracy: 100, substitutions: 0, missing: 0, extra: 0 });
    }
  });

  it("scores a maximum-size short-word transcript with bounded row storage", () => {
    expect(scoreTranscript("a ".repeat(1000), "a ".repeat(6000))).toMatchObject({ correct: 1000, extra: 5000, missing: 0, substitutions: 0 });
  });

  it("rejects work above its computation budget before allocating alignment rows", () => {
    expect(() => scoreTranscript("a ".repeat(1500), "a ".repeat(6000))).toThrow(/safe scoring budget/u);
    expect(() => scoreTranscript("one", "x".repeat(12_001))).toThrow(/supported scoring limit/u);
    expect(() => scoreTranscript("one", "\ud800")).toThrow(/invalid Unicode/u);
  });
});
