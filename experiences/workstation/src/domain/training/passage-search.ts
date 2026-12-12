/** Local passage search. Queries and derived indexes are never persisted. */
export interface PassageSearchEntry<T> {
  readonly value: T;
  readonly title: string;
  readonly metadata?: string;
  readonly text?: string;
}

export interface PassageSearchPart {
  readonly text: string;
  readonly match: boolean;
}

interface MappedText {
  readonly normalized: string;
  readonly starts: readonly number[];
  readonly ends: readonly number[];
}

const QUERY_LIMIT = 256;
const TERM_LIMIT = 16;
const DASHES = /[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/gu;
const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("en", { granularity: "grapheme" }) : undefined;

function* textSegments(text: string): Generator<{ readonly segment: string; readonly index: number }> {
  if (segmenter) {
    yield* segmenter.segment(text);
    return;
  }
  // Older browsers still search and preserve surrogate pairs, combining marks
  // and joined emoji. Full Unicode grapheme rules use the native segmenter.
  let segment = "";
  let index = 0;
  let offset = 0;
  for (const point of text) {
    if (segment && !/[\p{M}\p{Emoji_Modifier}\u200D]/u.test(point) && !segment.endsWith("\u200D") && !(segment === "\r" && point === "\n")) {
      yield { segment, index };
      segment = "";
      index = offset;
    }
    segment += point;
    offset += point.length;
  }
  if (segment) yield { segment, index };
}

function foldText(text: string): string {
  return text.normalize("NFC").toLowerCase().replace(/\u03c2/gu, "\u03c3").replace(DASHES, "-").replace(/\s+/gu, " ");
}

/** Map normalized UTF-16 offsets back to complete original graphemes. */
function mapText(text: string): MappedText {
  let normalized = "";
  const starts: number[] = [];
  const ends: number[] = [];
  for (const { segment, index } of textSegments(text)) {
    // Lowercase can expand, e.g. İ -> i + combining dot. Do not strip marks:
    // Devanagari vowel signs and nukta are meaningful searchable characters.
    const folded = foldText(segment);
    for (let offset = 0; offset < folded.length; offset++) {
      const unit = folded[offset];
      if (unit === " " && normalized.endsWith(" ")) {
        ends[ends.length - 1] = index + segment.length;
        continue;
      }
      normalized += unit;
      starts.push(index);
      ends.push(index + segment.length);
    }
  }
  return { normalized, starts, ends };
}

function searchTerms(query: string): readonly string[] {
  return [...new Set(foldText(query.slice(0, QUERY_LIMIT)).trim().split(" ").filter(Boolean))].slice(0, TERM_LIMIT);
}

/** Every term must occur in at least one field; ties retain input order. */
export function searchPassages<T>(entries: readonly PassageSearchEntry<T>[], query: string): readonly { readonly value: T; readonly score: number }[] {
  const terms = searchTerms(query);
  if (!terms.length) return entries.map(entry => ({ value: entry.value, score: 0 }));
  const matches = entries.flatMap((entry, order) => {
    const title = foldText(entry.title);
    const metadata = foldText(entry.metadata ?? "");
    const text = foldText(entry.text ?? "");
    let score = 0;
    for (const term of terms) {
      if (title.includes(term)) score += 1_000;
      else if (metadata.includes(term)) score += 32;
      else if (text.includes(term)) score += 1;
      else return [];
    }
    return [{ value: entry.value, score, order }];
  });
  return matches.sort((left, right) => right.score - left.score || left.order - right.order).map(({ value, score }) => ({ value, score }));
}

function matchRanges(text: string, query: string): readonly { readonly start: number; readonly end: number }[] {
  const terms = searchTerms(query);
  if (!terms.length || !text) return [];
  const mapped = mapText(text);
  const ranges: { start: number; end: number }[] = [];
  for (const term of terms) {
    let offset = 0;
    while (offset < mapped.normalized.length) {
      const found = mapped.normalized.indexOf(term, offset);
      if (found < 0) break;
      ranges.push({ start: mapped.starts[found], end: mapped.ends[found + term.length - 1] });
      offset = found + 1;
    }
  }
  ranges.sort((left, right) => left.start - right.start || left.end - right.end);
  const merged: { start: number; end: number }[] = [];
  for (const range of ranges) {
    const previous = merged[merged.length - 1];
    if (previous && range.start <= previous.end) previous.end = Math.max(previous.end, range.end);
    else merged.push({ ...range });
  }
  return merged;
}

/** Render each part as text or a React <mark>; never interpret it as HTML. */
export function passageSearchParts(text: string, query: string): readonly PassageSearchPart[] {
  const ranges = matchRanges(text, query);
  if (!ranges.length) return [{ text, match: false }];
  const parts: PassageSearchPart[] = [];
  let offset = 0;
  for (const { start, end } of ranges) {
    if (start > offset) parts.push({ text: text.slice(offset, start), match: false });
    parts.push({ text: text.slice(start, end), match: true });
    offset = end;
  }
  if (offset < text.length) parts.push({ text: text.slice(offset), match: false });
  return parts;
}

/** Prefer nearby whole words; use grapheme boundaries for unspaced/long text. */
export function passageSearchExcerpt(text: string, query: string, maxLength = 160): string {
  const limit = Number.isFinite(maxLength) ? Math.max(8, Math.min(480, Math.floor(maxLength))) : 160;
  if (text.length <= limit) return text;
  const firstMatch = matchRanges(text, query)[0];
  const first = firstMatch?.start ?? 0;
  const desiredStart = Math.max(0, first - Math.min(48, Math.floor(limit / 3)));
  const boundaries = [...textSegments(text)].map(item => item.index);
  boundaries.push(text.length);
  const floorBoundary = (maximum: number) => {
    let found = 0;
    for (const boundary of boundaries) {
      if (boundary > maximum) break;
      found = boundary;
    }
    return found;
  };
  const boundarySet = new Set(boundaries);
  const words = [...text.matchAll(/\S+/gu)];
  const nearby = Math.min(24, Math.floor(limit / 4));
  const start = words.map(word => word.index)
    .filter(index => index <= first && Math.abs(index - desiredStart) <= nearby && boundarySet.has(index))
    .sort((left, right) => Math.abs(left - desiredStart) - Math.abs(right - desiredStart) || left - right)[0]
    ?? floorBoundary(desiredStart);
  // Reserve both ellipses before clipping, so the result stays within the limit.
  const maximumEnd = floorBoundary(start + limit - 2);
  const wordEnds = words.map(word => word.index + word[0].length)
    .filter(index => index <= maximumEnd && maximumEnd - index <= nearby
      && index >= (firstMatch?.end ?? start) && boundarySet.has(index));
  const end = wordEnds[wordEnds.length - 1] ?? maximumEnd;
  return `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`;
}
