import { expect, it } from "vitest";
import { getCompactHighlightSegments, getHighlightSegments, getLivePracticeFeedback, type PassageHighlightMode } from "./mock-exam-engine";
import { calculateTrainingScore } from "./training-engine";

it("preserves every displayed code point, state and current marker while grouping spans", () => {
  function expand(segments: ReturnType<typeof getHighlightSegments>) {
    return segments.flatMap(segment => Array.from(segment.text, point => [point, segment.state, segment.current]));
  }
  for (const mode of ["none", "letter", "word", "error-word"] satisfies PassageHighlightMode[]) {
    for (const [expected, typed] of [["letters arrive again", "letters ariv"], ["paperwork", ""], ["extra  words", "extra words"],
      ["क़दम क्षि।\nपत्र", "क़दम क्षि।"], ["🌼 starts here", "\ud83c"], ["finished", "finished"]]) {
      expect(expand(getCompactHighlightSegments(expected, typed, mode))).toEqual(expand(getHighlightSegments(expected, typed, mode)));
    }
  }
  const long = "An original letter. ".repeat(100);
  expect(getCompactHighlightSegments(long, "An ori", "letter")).toHaveLength(3);
});

it("keeps live feedback aligned with scoring across edits and composition updates", () => {
  for (const [expected, updates] of [
    ["किताब पढ़ें", ["", "क", "कि", "कति", "कित", "किताब", "किताब पढ़ें"]],
    ["a🙂a b", ["a\ud83d", "a🙂", "aab", "a🙂xa", "a🙂a b", "a🙂a b!"]],
    ["letters arrive", ["let", "leters", "let", "letterss", "letters arive"]],
  ] as const) {
    for (const typed of updates) {
      const score = calculateTrainingScore(expected, typed, "live");
      for (const mode of ["letter", "word", "error-word", "none"] as const) {
        const { stats, segments } = getLivePracticeFeedback(expected, typed, mode);
        expect(score).toMatchObject(stats);
        expect(segments).toEqual(getCompactHighlightSegments(expected, typed, mode));
      }
    }
  }
});

it("keeps the untyped suffix in a single span after a mistake", () => {
  const tail = "book ".repeat(990);
  const { stats, segments } = getLivePracticeFeedback("abc" + tail, "xb", "letter");
  expect(stats).toEqual({ correctCharacters: 1, substitutedCharacters: 1, extraCharacters: 0 });
  expect(segments).toEqual([
    { text: "a", state: "error", current: false },
    { text: "b", state: "correct", current: false },
    { text: "c", state: "current", current: true },
    { text: tail, state: "pending", current: false },
  ]);
});
