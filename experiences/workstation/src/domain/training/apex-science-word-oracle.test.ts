import { describe, expect, it } from "vitest";

import { analyzePracticeResult } from "./titan-practice";
import { analyzeTypingWords, type WordReviewKind } from "./titan-word-analysis";

type Row = [WordReviewKind, number | null, number | null];

// Build the full reference-prefix table with two independent quantities per
// cell. Recover the path by looking for admissible edges in policy tie order.
// This oracle uses neither packed scores, diagonal pruning nor stored steps.
function referenceRows(reference: readonly string[], typed: readonly string[]): Row[] {
  const left = reference.map(word => word.normalize("NFC"));
  const right = typed.map(word => word.normalize("NFC"));
  const width = right.length + 1;
  const costs = new Uint16Array((left.length + 1) * width);
  const anchors = new Uint16Array(costs.length);
  const match = (i: number, j: number) => left[i - 1] === right[j - 1];
  const transpose = (i: number, j: number) => i >= 2 && j >= 2 && left[i - 1] !== left[i - 2]
    && left[i - 1] === right[j - 2] && left[i - 2] === right[j - 1];

  function consider(cell: number, predecessor: number, cost: number, matched: number) {
    const newCost = costs[predecessor] + cost;
    const newAnchors = anchors[predecessor] + matched;
    if (newCost < costs[cell] || (newCost === costs[cell] && newAnchors > anchors[cell])) {
      costs[cell] = newCost;
      anchors[cell] = newAnchors;
    }
  }

  for (let j = 0; j <= right.length; j += 1) costs[j] = j;
  for (let i = 1; i <= left.length; i += 1) {
    const row = i * width;
    costs[row] = i;
    for (let j = 1; j <= right.length; j += 1) {
      const cell = row + j;
      costs[cell] = costs[cell - 1] + 1;
      anchors[cell] = anchors[cell - 1];
      consider(cell, cell - width, 1, 0);
      consider(cell, cell - width - 1, match(i, j) ? 0 : 1, match(i, j) ? 1 : 0);
      if (transpose(i, j)) consider(cell, cell - 2 * width - 2, 1, 2);
    }
  }

  const candidates = Array.from({ length: left.length + 1 }, (_, i) => ({ i, cell: i * width + right.length }));
  candidates.sort((a, b) => costs[a.cell] - costs[b.cell] || anchors[b.cell] - anchors[a.cell]
    || Math.abs(a.i - right.length) - Math.abs(b.i - right.length) || b.i - a.i);
  let i = candidates[0].i;
  let j = right.length;
  const rows: Row[] = [];
  const last = right.at(-1);
  const equalCandidate = (predecessor: number, cost: number, matched: number) => {
    const cell = i * width + j;
    return costs[cell] === costs[predecessor] + cost && anchors[cell] === anchors[predecessor] + matched;
  };
  const bestPair = i > 0 && j > 0 && equalCandidate(i * width + j - width - 1, match(i, j) ? 0 : 1, match(i, j) ? 1 : 0);
  const bestSwap = !bestPair && transpose(i, j) && equalCandidate(i * width + j - 2 * width - 2, 1, 2);
  const laterAnchor = last === undefined || left[i - 1] === last || bestSwap ? -1 : left.indexOf(last, i);
  if (laterAnchor >= 0 && laterAnchor < i + 8) {
    i = laterAnchor;
    j -= 1;
    rows.push(["correct", i, j]);
  }
  const end = rows.length ? i + 1 : i;

  while (i > 0 || j > 0) {
    const cell = i * width + j;
    if (i > 0 && j > 0 && equalCandidate(cell - width - 1, match(i, j) ? 0 : 1, match(i, j) ? 1 : 0)) {
      rows.push([match(i, j) ? "correct" : "substitution", i - 1, j - 1]);
      i -= 1;
      j -= 1;
    } else if (transpose(i, j) && equalCandidate(cell - 2 * width - 2, 1, 2)) {
      rows.push(["substitution", i - 1, j - 1], ["substitution", i - 2, j - 2]);
      i -= 2;
      j -= 2;
    } else if (i > 0 && equalCandidate(cell - width, 1, 0)) {
      rows.push(["missing", i - 1, null]);
      i -= 1;
    } else if (j > 0 && equalCandidate(cell - 1, 1, 0)) {
      rows.push(["extra", null, j - 1]);
      j -= 1;
    } else {
      throw new Error(`Reference table has no path at (${i}, ${j})`);
    }
  }

  rows.reverse();
  for (let index = end; index < left.length; index += 1) rows.push(["unreached", index, null]);
  return rows;
}

function words(count: number, initial = "a") {
  return Array.from({ length: count }, (_, index) => `${initial}${index.toString(36).padStart(2, "0")}`);
}

function assertIndependentPath(reference: string[], typed: string[], referenceText = reference.join(" ")) {
  const expected = referenceRows(reference, typed);
  // A committed final separator keeps this an alignment comparison. The
  // separate rule for an unfinished final word is covered by existing tests.
  const actual = analyzeTypingWords(referenceText, `${typed.join(" ")} `);
  expect(actual.strategy).toBe("exact-prefix");
  expect(actual.rows.map(row => [row.kind, row.referenceIndex, row.typedIndex])).toEqual(expected);
  return actual;
}

describe("Apex independent full-table alignment", () => {
  it("keeps the 1,025-word nine-omission contract and its exact transcript indices", () => {
    const reference = words(1025);
    const typed = [...reference.slice(0, 500), ...reference.slice(509)];
    assertIndependentPath(reference, typed);
    const result = analyzePracticeResult(reference.join(" "), typed.join(" "), 60_000);
    expect(result.review.summary).toMatchObject({ correct: 1016, missing: 9, extra: 0, substitution: 0 });
    expect(result).toMatchObject({ grossWpm: 610, correctWpm: 610, accuracy: 99.1 });
  });

  it("preserves the same local edit path on both sides of the full-table cutoff", () => {
    for (const length of [999, 1000]) {
      const prefix = words(length - 7);
      const reference = [...prefix, "क़लम", "आज", "आज", "quiet", "draft", "report", "end"];
      const typed = [...prefix, "क़लम", "आज", "fresh", "draft", "quiet", "report", "end"];
      const result = assertIndependentPath(reference, typed);
      expect(result.summary).toMatchObject({ correct: length - 3, substitution: 3 });
      expect(result.rows.flatMap(row => row.differences).filter(item => item.kind === "transposition")).toHaveLength(2);
    }
  });

  it("realigns a 122-word omission followed by hundreds of retained words", () => {
    const reference = words(1130);
    const typed = [...reference.slice(0, 500), ...reference.slice(622)];
    const result = assertIndependentPath(reference, typed);
    expect(result.summary).toMatchObject({ correct: 1008, missing: 122, substitution: 0, extra: 0 });
  });

  it("certifies 128 inserted words and labels a 129-word span as an estimate", () => {
    const reference = words(1024);
    const withInsertions = (length: number) => [...reference.slice(0, 512), ...words(length, "x"), ...reference.slice(512)];
    const atLimit = assertIndependentPath(reference, withInsertions(128));
    expect(atLimit.summary).toMatchObject({ correct: 1024, extra: 128, substitution: 0, missing: 0 });
    const overLimit = withInsertions(129);
    // Every x-word is absent from the reference; the full table is outside
    // its storage budget, and no <=128-edit path can consume this transcript.
    expect(overLimit.filter(word => !reference.includes(word))).toHaveLength(129);
    expect(analyzeTypingWords(reference.join(" "), overLimit.join(" ")).strategy).toBe("bounded-lookahead");
  });

  it("supports the custom passage size limit with exact matched indices", () => {
    const reference = words(1250);
    const typed = reference.slice(0, -1);
    const referenceText = `${reference.join(" ")} `;
    expect(referenceText.length).toBe(5000);
    const actual = assertIndependentPath(reference, typed, referenceText);
    expect(actual.summary).toMatchObject({ correct: 1249, unreached: 1 });
    expect(actual.rows.at(-1)).toMatchObject({ referenceIndex: 1249, typedIndex: null, kind: "unreached" });
  });
});
