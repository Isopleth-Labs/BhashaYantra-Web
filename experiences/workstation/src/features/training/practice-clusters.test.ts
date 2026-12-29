import { describe, expect, it } from "vitest";
import { getLivePracticeFeedback, type HighlightSegment } from "@/domain/training/mock-exam-engine";
import { clusterInteriors, practiceSpans } from "./practice-clusters";

describe("practice display boundaries", () => {
  it.each(["कि", "क्ष", "👩🏽‍💻", "e\u0301", "عَ", "কী"])("keeps %s together during input and correction", cluster => {
    const source = "a" + cluster + "b";
    const map = clusterInteriors(source);
    for (const typed of ["", "a", "a" + Array.from(cluster)[0], "ax", "a" + cluster, source]) {
      const live = getLivePracticeFeedback(source, typed, "letter");
      const saved = structuredClone(live);
      const spans = practiceSpans(source, live.segments, map);
      expect(spans.map(part => part.text).join("")).toBe(source);
      expect(spans.some(part => part.text.includes(cluster))).toBe(true);
      expect(spans.filter(part => part.current)).toHaveLength(saved.segments.filter(part => part.current).length);
      expect(live).toEqual(saved);
    }
  });

  it("retains errors after leaving a cluster, without spilling into the next", () => {
    const parts: HighlightSegment[] = [
      { text: "क", state: "error", current: false },
      { text: "िक", state: "correct", current: false },
      { text: "ी", state: "current", current: true },
    ];
    expect(practiceSpans("किकी", parts, clusterInteriors("किकी"))).toEqual([
      { text: "कि", state: "error", current: false },
      { text: "की", state: "current", current: true },
    ]);
    expect(practiceSpans("", parts, null)).toBe(parts);
    expect(clusterInteriors("abc")).toBeNull();
  });
});
