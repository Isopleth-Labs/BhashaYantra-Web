import { splitPracticeGraphemes } from "./titan-practice";

export interface PracticeFeedbackText {
  readonly normalized: string;
  readonly units: string | readonly string[];
  readonly separatorOffset: number;
  readonly separatorIndex: number;
}

export const emptyPracticeFeedback: PracticeFeedbackText = { normalized: "", units: "", separatorOffset: -1, separatorIndex: -1 };

/** Use a known ordinary separator as the start of the resegmented suffix.
 * The unchanged prefix includes the separator, whose leading break was already
 * observed. Starting at the separator also lets a following mark attach to it. */
export function updatePracticeFeedbackText(previous: PracticeFeedbackText, text: string): PracticeFeedbackText {
  const normalized = text.normalize("NFC");
  if (normalized === previous.normalized) return previous;
  if (/^[\t\n\x20-\x7e]*$/u.test(normalized)) {
    const separator = Math.max(normalized.lastIndexOf(" "), normalized.lastIndexOf("\n"));
    return { normalized, units: normalized, separatorIndex: separator, separatorOffset: separator };
  }
  const canReuse = previous.separatorOffset >= 0 && normalized.startsWith(previous.normalized.slice(0, previous.separatorOffset + 1));
  const start = canReuse ? previous.separatorOffset : 0;
  const indexStart = canReuse ? previous.separatorIndex : 0;
  const suffix = splitPracticeGraphemes(normalized.slice(start));
  const leading = canReuse ? previous.units.slice(0, indexStart) : [];
  const units = typeof leading === "string" ? leading.split("").concat(suffix) : leading.concat(suffix);
  let separatorOffset = -1;
  let separatorIndex = -1;
  let offset = start;
  for (let index = 0; index < suffix.length; index += 1) {
    if (suffix[index] === " " || suffix[index] === "\n") {
      separatorOffset = offset;
      separatorIndex = indexStart + index;
    }
    offset += suffix[index].length;
  }
  return { normalized, units, separatorOffset, separatorIndex };
}
