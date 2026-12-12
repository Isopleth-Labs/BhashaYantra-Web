import { expect, it } from "vitest";
import { emptyPracticeFeedback, updatePracticeFeedbackText } from "./practice-feedback-text";

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const full = (text: string) => Array.from(segmenter.segment(text.normalize("NFC")), item => item.segment);

it("keeps feedback units exact through Hindi and mixed-script tail or middle edits", () => {
  const edits = ["Quick ", "Quick क", "Quick क्", "Quick क्‍षि", "Quick क्‌षि", "Quick क़", "Quick क़लम ",
    "Quick क़लम र्", "Quick क़लम र्श", "Quick क़लम र्श।", "Quick क़लम", "Quick", "प्रि क़लम", "प्रि क़लम \u0301",
    "प्रि क़लम \u0301🇮🇳", "प्रि   क़लम\nहिन्दी", "प्रि\r\nहिन्दी", "प्रि\r\n", "New\nReport", ""];
  let view = emptyPracticeFeedback;
  for (const text of edits) {
    view = updatePracticeFeedbackText(view, text);
    expect(Array.from(view.units), text).toEqual(full(text));
  }
});

it("keeps identical normalized projections stable without changing editor offsets", () => {
  const first = updatePracticeFeedbackText(emptyPracticeFeedback, "क़लम café");
  expect(updatePracticeFeedbackText(first, "क़लम cafe\u0301")).toBe(first);
  expect(first.normalized).toBe("क़लम café");
});
