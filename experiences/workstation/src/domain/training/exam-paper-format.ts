import type { ExamProfile } from "./exam-profiles";
import { applyWordLimit, countWords, formatExamText } from "./mock-exam-engine";

export interface ExamPaperFormat {
  readonly layout: "reference-above-answer";
  readonly materialOrigin: "original-practice";
  readonly sizing: "source-unit-extract" | "word-extract" | "whole-original-passage";
  readonly limit?: number;
  readonly sizeExplanation: string;
  readonly authenticPaperAvailable: false;
  readonly completion: "deadline" | "complete-or-deadline";
}

/** Speed targets are not automatically passage lengths. Actual papers remain unavailable. */
export function getExamPaperFormat(profile: ExamProfile): ExamPaperFormat {
  const base = { layout: "reference-above-answer", materialOrigin: "original-practice", authenticPaperAvailable: false } as const;
  if (profile.id === "ssc-dest-8000" || profile.id === "ssc-dest-15000" || profile.id === "ssc-cgl-dest") {
    const limit = profile.id === "ssc-dest-15000" ? 3750 : 2000;
    return Object.freeze({ ...base, sizing: "source-unit-extract", limit, completion: "deadline",
      sizeExplanation: `Original English extract around ${limit} retained source units, ending at a word boundary. Short drills are not the full published matter range. These units are not measured physical key depressions or an authentic SSC paper.` });
  }
  if (profile.category === "rrb" || profile.id.startsWith("allahabad-hc-") || profile.id.startsWith("rssb-2024-")) {
    return Object.freeze({ ...base, sizing: "word-extract", limit: profile.expectedWords, completion: "deadline",
      sizeExplanation: `Original rehearsal extract of up to ${profile.expectedWords} words. A training-sized extract is not an authenticated examination passage.` });
  }
  return Object.freeze({ ...base, sizing: "whole-original-passage", completion: profile.category === "cpct" ? "complete-or-deadline" : "deadline",
    sizeExplanation: "The full selected original passage is retained. Its length is not inferred from the WPM target; no authentic examination passage has been supplied." });
}

export function prepareExamReferenceMatter(profile: ExamProfile, source: string): string {
  const format = getExamPaperFormat(profile);
  const text = formatExamText(source, { allowParagraphs: true, allowTabs: true });
  if (format.sizing === "source-unit-extract") {
    const units = Array.from(text);
    let boundary = Math.min(format.limit!, units.length);
    while (boundary < units.length && !/\s/u.test(units[boundary])) boundary++;
    // If the boundary follows trailing whitespace, retain the following full
    // word rather than falling below the published minimum by trimming it.
    while (boundary < units.length && /\s/u.test(units[boundary - 1])) {
      while (boundary < units.length && /\s/u.test(units[boundary])) boundary++;
      while (boundary < units.length && !/\s/u.test(units[boundary])) boundary++;
    }
    return units.slice(0, boundary).join("").trimEnd();
  }
  if (format.sizing === "word-extract") return applyWordLimit(text, true, format.limit!);
  return text;
}

export function getRehearsalMatterReadiness(profile: ExamProfile, source: string, reference: string): Readonly<{ ready: boolean; reason: string }> {
  const format = getExamPaperFormat(profile);
  if (format.sizing === "source-unit-extract") {
    const minimum = profile.id === "ssc-dest-15000" ? 3700 : 2000;
    const maximum = profile.id === "ssc-dest-15000" ? 4000 : 2200;
    const units = Array.from(source).length;
    const ready = units >= minimum && units <= maximum;
    return Object.freeze({ ready, reason: ready ? "Original rehearsal matter fits the local source-unit range." : `Choose an extended paper: this template needs ${minimum}–${maximum} retained source units; this extract has ${units}. Source units remain a key-depression proxy.` });
  }
  if (profile.scoringModel === "rssb-speed-marks" || profile.id.startsWith("allahabad-hc-")) {
    const actualWords = countWords(reference);
    const ready = actualWords === profile.expectedWords;
    return Object.freeze({ ready, reason: ready ? "Original extract has the template's word count." : `Choose an extended paper for the ${profile.expectedWords}-word template; this extract has ${actualWords} words.` });
  }
  return Object.freeze({ ready: true, reason: "No verified fixed matter length is imposed by this local template." });
}

/** Independent completion adapter: word-count progress, not certified CPCT software tracking. */
export function hasExamReferenceWordCount(reference: string, answer: string): boolean {
  const required = countWords(reference);
  return required > 0 && countWords(answer) >= required;
}
