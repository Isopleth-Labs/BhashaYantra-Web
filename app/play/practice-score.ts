import { segmentText } from './typing-engine';

export const practiceScorePolicy = 'focus-prefix-v1';
const alignmentCellLimit = 1_000_000;

function closestPrefix(expected: readonly string[], typed: readonly string[]) {
  if (typed.every((grapheme, index) => grapheme === expected[index])) {
    return { attempted: typed.length, correct: typed.length, edits: 0 };
  }
  const width = expected.length + 1;
  if (width * (typed.length + 1) > alignmentCellLimit) return null;
  let previousCost = Uint32Array.from({ length: width }, (_, index) => index);
  let previousMatches = new Uint32Array(width);
  let currentCost = new Uint32Array(width);
  let currentMatches = new Uint32Array(width);
  for (let row = 1; row <= typed.length; row++) {
    currentCost[0] = row;
    currentMatches[0] = 0;
    for (let column = 1; column < width; column++) {
      const equal = typed[row - 1] === expected[column - 1];
      let cost = previousCost[column - 1] + (equal ? 0 : 1);
      let matches = previousMatches[column - 1] + (equal ? 1 : 0);
      const extraCost = previousCost[column] + 1;
      const extraMatches = previousMatches[column];
      if (extraCost < cost || (extraCost === cost && extraMatches > matches)) {
        cost = extraCost;
        matches = extraMatches;
      }
      const omissionCost = currentCost[column - 1] + 1;
      const omissionMatches = currentMatches[column - 1];
      if (omissionCost < cost || (omissionCost === cost && omissionMatches > matches)) {
        cost = omissionCost;
        matches = omissionMatches;
      }
      currentCost[column] = cost;
      currentMatches[column] = matches;
    }
    [previousCost, currentCost] = [currentCost, previousCost];
    [previousMatches, currentMatches] = [currentMatches, previousMatches];
  }

  let attempted = 0;
  for (let column = 1; column < width; column++) {
    const cost = previousCost[column];
    const matches = previousMatches[column];
    const betterMatch = matches > previousMatches[attempted];
    // Iteration order makes the longer prefix win a final tie.
    const closerLength = Math.abs(column - typed.length) <= Math.abs(attempted - typed.length);
    if (cost < previousCost[attempted] || (cost === previousCost[attempted]
      && (betterMatch || (matches === previousMatches[attempted] && closerLength)))) {
      attempted = column;
    }
  }
  return { attempted, correct: previousMatches[attempted], edits: previousCost[attempted] };
}

/** Final transcript comparison. This policy does not grade examination runs. */
export function scorePracticeTranscript(reference: string, transcript: string, elapsedMs: number) {
  const expected = segmentText(reference.replace(/\r\n?/g, '\n'));
  const typed = segmentText(transcript.replace(/\r\n?/g, '\n'));
  const alignment = closestPrefix(expected, typed);
  if (!alignment) return null;

  const { attempted, correct, edits } = alignment;
  const substitutions = typed.length + attempted - 2 * correct - edits;
  const hasDuration = Number.isFinite(elapsedMs) && elapsedMs > 0;
  return Object.freeze({
    policy: practiceScorePolicy,
    typed: typed.length,
    attempted,
    correct,
    substitutions,
    extras: typed.length - correct - substitutions,
    omissions: attempted - correct - substitutions,
    unreached: expected.length - attempted,
    accuracy: correct + edits > 0 ? correct * 100 / (correct + edits) : null,
    grossWpm: hasDuration ? typed.length * 12000 / elapsedMs : null,
    correctWpm: hasDuration ? correct * 12000 / elapsedMs : null,
  });
}
