import type { HighlightSegment } from "@/domain/training/mock-exam-engine";

const segmenter = typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;

// Only boundaries inside a cluster need adjustment. Cache them per reference,
// never per keystroke. All offsets are DOM (UTF-16) positions.
export function clusterInteriors(text: string) {
  if (!segmenter || !/[^\x00-\x7f]/u.test(text)) return null;
  const interiors = new Map<number, { start: number; end: number }>();
  for (const { index, segment } of segmenter.segment(text)) {
    if (segment.length === 1) continue;
    const cluster = { start: index, end: index + segment.length };
    for (let i = index + 1; i < cluster.end; i++) interiors.set(i, cluster);
  }
  return interiors;
}

// Display only. A pending matra keeps the whole current syllable together.
// An earlier error must remain visible once the caret moves past that syllable.
export function practiceSpans(text: string, parts: readonly HighlightSegment[], interiors: ReturnType<typeof clusterInteriors>) {
  if (!interiors?.size) return parts;
  const runs: HighlightSegment[] = [];
  let offset = 0;
  let emitted = 0;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    offset += part.text.length;
    if (offset <= emitted) continue;
    const crossing = interiors.get(offset);
    const end = crossing?.start ?? offset;
    if (end > emitted) runs.push({ ...part, text: text.slice(emitted, end) });
    emitted = end;
    if (!crossing) continue;
    let current = part.current;
    let error = part.state === "error";
    for (let j = i + 1, pos = offset; pos < crossing.end && j < parts.length; j++) {
      current ||= parts[j].current;
      error ||= parts[j].state === "error";
      pos += parts[j].text.length;
    }
    runs.push({ text: text.slice(end, crossing.end), current, state: current ? "current" : error ? "error" : part.state });
    emitted = crossing.end;
  }
  return runs;
}
