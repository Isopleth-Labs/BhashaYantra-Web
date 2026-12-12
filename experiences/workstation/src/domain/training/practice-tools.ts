import { CUSTOM_PASSAGE_LIMIT, WORKSPACE_TEXT_LIMIT } from "@/application/workspace-input";
import type { ExamPaper } from "./exam-paper-catalog";
import type { ExamWordReview } from "./exam-result";

export type PracticeLengthUnit = "words" | "unicode-codepoints";
export interface PracticeExcerpt {
  readonly text: string;
  readonly wordCount: number;
  readonly unicodeCodePoints: number;
  readonly shortened: boolean;
}

export function practiceReferenceError(text: string): string | null {
  if (typeof text !== "string" || text.length > WORKSPACE_TEXT_LIMIT * 2 || Array.from(text).length > WORKSPACE_TEXT_LIMIT) return "Practice references must contain at most 12,000 Unicode code points.";
  if (/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(text)) return "The reference contains incomplete Unicode. Replace the affected character.";
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/u.test(text)) return "Remove unsupported control characters from the reference.";
  return null;
}

/** Practice length uses text units, never a claimed count of physical keys. */
export function createPracticeExcerpt(text: string, unit: PracticeLengthUnit, limit: number): PracticeExcerpt {
  const error = practiceReferenceError(text);
  if (error) throw new RangeError(error);
  if (unit !== "words" && unit !== "unicode-codepoints") throw new TypeError("Unknown practice length unit.");
  if (!Number.isSafeInteger(limit) || limit < 0 || limit > WORKSPACE_TEXT_LIMIT) throw new RangeError("Invalid practice length.");
  const normalized = text.replace(/\s+/gu, " ").trim();
  let selected = normalized;
  if (limit > 0 && unit === "words") selected = normalized.split(" ").slice(0, limit).join(" ");
  if (limit > 0 && unit === "unicode-codepoints") {
    // Preserve complete user-perceived clusters even when their code-point
    // count spans several units. The fallback never cuts a surrogate pair.
    const pieces = typeof Intl.Segmenter === "function"
      ? Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(normalized), item => item.segment)
      : Array.from(normalized);
    let used = 0;
    selected = "";
    for (const piece of pieces) {
      const size = Array.from(piece).length;
      if (used + size > limit) break;
      selected += piece; used += size;
    }
    selected = selected.trimEnd();
  }
  return Object.freeze({ text: selected, wordCount: selected ? selected.split(" ").length : 0,
    unicodeCodePoints: Array.from(selected).length, shortened: selected !== normalized });
}

export interface MistakePractice {
  readonly text: string;
  readonly wordCount: number;
  readonly uniqueWords: number;
}

/** Expected words only: never train an incorrect answer or an unattempted tail. */
export function createMistakePractice(review: readonly ExamWordReview[]): MistakePractice {
  if (!Array.isArray(review) || review.length > WORKSPACE_TEXT_LIMIT) throw new RangeError("Invalid mistake review.");
  const words: string[] = [];
  const seen = new Set<string>();
  for (const item of review) {
    if (!item || typeof item !== "object") throw new TypeError("Invalid mistake review row.");
    if (item.kind !== "wrong" && item.kind !== "omitted") continue;
    const expected = item.expected?.trim();
    if (!expected || practiceReferenceError(expected) || /\s/u.test(expected) || Array.from(expected).length > 100 || seen.has(expected)) continue;
    seen.add(expected); words.push(expected);
    if (words.length === 40) break;
  }
  // Repeat the same ordered set; stable spacing/punctuation remains visible.
  const text = [...words, ...words].join(" ");
  if (text.length > CUSTOM_PASSAGE_LIMIT) {
    // Keep complete words rather than returning a truncated cluster or token.
    const bounded: string[] = [];
    for (const word of [...words, ...words]) {
      if ([...bounded, word].join(" ").length > CUSTOM_PASSAGE_LIMIT) break;
      bounded.push(word);
    }
    return Object.freeze({ text: bounded.join(" "), wordCount: bounded.length, uniqueWords: new Set(bounded).size });
  }
  return Object.freeze({ text, wordCount: words.length * 2, uniqueWords: words.length });
}

/** Stable original-material rotation. This is not a news or PYQ generator. */
export function getDailyPracticePaper(papers: readonly ExamPaper[], day: string): ExamPaper | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(day)) throw new RangeError("Use an ISO calendar day for daily practice.");
  const date = new Date(`${day}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) throw new RangeError("Invalid calendar day.");
  const candidates = [...papers].filter(paper => paper.length === "short").sort((a, b) => a.id.localeCompare(b.id));
  if (!candidates.length) return undefined;
  const dayIndex = Math.floor(date.getTime() / 86_400_000);
  return candidates[((dayIndex % candidates.length) + candidates.length) % candidates.length];
}
