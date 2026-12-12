import { expect, it } from "vitest";
import { getCompactHighlightSegments, getHighlightSegments, type PassageHighlightMode } from "./mock-exam-engine";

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
