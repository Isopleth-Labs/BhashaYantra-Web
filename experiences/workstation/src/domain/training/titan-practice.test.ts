import { expect, it } from "vitest";
import { listExamPapers } from "./exam-paper-catalog";
import { customPracticeError, getCollectionWords, makeWordPrompt, practicePaperId, practiceTokens, timedPracticePaper } from "./titan-practice";

it("produces a known seeded sequence and stable sequential practice", () => {
  const words = ["pan", "owl", "dew"];
  expect(makeWordPrompt(words, 5, "seeded", 1)).toBe("dew owl pan dew owl");
  expect(makeWordPrompt(words, 5, "sequential", 1)).toBe("pan owl dew pan owl");
  expect(makeWordPrompt(words, 5, "seeded", 2)).not.toBe(makeWordPrompt(words, 5, "seeded", 1));
});

it("keeps Hindi combinations and punctuation whole and validates private lists", () => {
  expect(getCollectionWords("hi", "combinations", "foundation")).toContain("कि");
  expect(practiceTokens("हाँ, नहीं।\nक़दम")).toEqual(["हाँ,", "नहीं।", "क़दम"]);
  expect(customPracticeError("हाँ,\nक़दम", true)).toBeNull();
  expect(customPracticeError(" ", true)).toMatch(/at least one/u);
  expect(customPracticeError("क".repeat(65), true)).toMatch(/64 graphemes/u);
});

it("starts the timed pool at the chosen reference and records reachable paper boundaries", () => {
  const available = listExamPapers("general-english");
  const first = available.find(paper => paper.length === "short")!;
  const combined = timedPracticePaper(first, available);
  expect(combined.reference.startsWith(first.text)).toBe(true);
  expect(combined.reference.length).toBeLessThanOrEqual(12_000);
  expect(combined.papers[0]).toEqual({ id: practicePaperId(first), startWord: 0, sourceTopics: first.provenance.sourceTopicIds });
  expect(combined.papers[1]?.startWord).toBe(first.wordCount);
  expect(new Set(combined.papers.map(paper => paper.id)).size).toBe(combined.papers.length);
});
