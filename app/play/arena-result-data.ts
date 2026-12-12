export type ArenaTimelineDatum = Readonly<{
  second: number;
  wpm: number | null;
  rawWpm: number;
  errors: number;
}>;

export type ArenaTimelineBucket = Readonly<{
  start: number;
  end: number;
  wpm: number | null;
  rawWpm: number;
  errors: number;
}>;

/** The engine reports per-interval rates, including a possibly partial final interval. */
export function summarizeTimeline(points: readonly ArenaTimelineDatum[], maxBars = 44): ArenaTimelineBucket[] {
  if (!points.length) return [];
  const size = Math.ceil(points.length / maxBars);
  let previousEnd = Math.ceil(points[0].second) - 1;
  const buckets: ArenaTimelineBucket[] = [];
  for (let first = 0; first < points.length; first += size) {
    const start = previousEnd;
    let correct = 0;
    let raw = 0;
    let errors = 0;
    let hasCorrectScore = true;
    for (const point of points.slice(first, first + size)) {
      const span = point.second - previousEnd;
      correct += (point.wpm ?? 0) * span;
      raw += point.rawWpm * span;
      errors += point.errors;
      hasCorrectScore &&= point.wpm !== null;
      previousEnd = point.second;
    }
    const duration = previousEnd - start;
    if (duration > 0) buckets.push({
      start, end: previousEnd, wpm: hasCorrectScore ? correct / duration : null, rawWpm: raw / duration, errors,
    });
  }
  return buckets;
}

export function compareFinalWords(reference: string, response: string, timed: boolean) {
  const words = (text: string) => text.trim().normalize('NFC').split(/\s+/u).filter(Boolean);
  const expected = words(reference);
  const actual = words(response);
  const practice = new Set<string>();
  let matching = 0;
  let mismatching = 0;
  for (let index = 0; index < Math.min(expected.length, actual.length); index++) {
    if (expected[index] === actual[index]) matching++;
    else {
      mismatching++;
      practice.add(expected[index]);
    }
  }
  if (!timed) {
    for (const omitted of expected.slice(actual.length)) {
      if (practice.size >= 12) break;
      practice.add(omitted);
    }
  }
  return {
    matching, mismatching, extra: Math.max(0, actual.length - expected.length),
    unentered: timed ? null : Math.max(0, expected.length - actual.length),
    practice: [...practice].slice(0, 12),
  };
}

/** Counts positions in a finished buffer, independent of typing method or physical keys. */
export function summarizeFinalPatterns(expected: readonly string[], actual: readonly (string | undefined)[]) {
  const singles = new Map<string, number>();
  const pairs = new Map<string, number>();
  const limit = Math.min(expected.length, actual.length);
  for (let index = 0; index < limit; index++) {
    const current = expected[index];
    if (actual[index] === undefined) continue;
    const mismatch = actual[index] !== current;
    if (mismatch && current.trim()) singles.set(current, (singles.get(current) ?? 0) + 1);
    const previous = expected[index - 1];
    if (previous?.trim() && actual[index - 1] !== undefined && current.trim() && (mismatch || actual[index - 1] !== previous)) {
      const pair = previous + current;
      pairs.set(pair, (pairs.get(pair) ?? 0) + 1);
    }
  }
  const mostFrequent = (counts: ReadonlyMap<string, number>) => [...counts].sort((a, b) => b[1] - a[1]).slice(0, 8);
  return { singles: mostFrequent(singles), pairs: mostFrequent(pairs).filter(([, count]) => count > 1) };
}
