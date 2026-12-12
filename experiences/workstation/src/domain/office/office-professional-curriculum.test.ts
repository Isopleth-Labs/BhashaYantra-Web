import { describe, expect, it } from "vitest";

import { OFFICE_PROFESSIONAL_ACADEMY, officeLessonGuide } from "./office-professional-curriculum";
import { scoreDataEntry } from "./office-academy";

describe("Office Professional curriculum", () => {
  it("provides unique, versioned lessons with usable phases and prerequisites", () => {
    const lessons = Object.values(OFFICE_PROFESSIONAL_ACADEMY).flat();
    const ids = new Set(lessons.map(lesson => lesson.id));
    expect(lessons).toHaveLength(52);
    expect(ids.size).toBe(lessons.length);
    for (const lesson of lessons) {
      const definition = officeLessonGuide(lesson);
      expect(definition.objective).not.toBe("");
      expect(definition.explanation).not.toBe("");
      expect(definition.provenance).toBe("Original BhashaYantra training");
      expect(definition.revision).toBe(1);
      expect(definition.difficulty).toBeTruthy();
      expect(definition.reviewStatus).toBe("authored");
      expect(definition.prerequisites.every(id => ids.has(id))).toBe(true);
      expect(definition.phase === "timed" ? definition.steps.length : definition.steps.length > 0).toBe(definition.phase === "timed" ? 0 : true);
      expect(lesson.instructions.length).toBeGreaterThan(0);
      if (lesson.track === "data") {
        for (const row of [...lesson.rows, ...(lesson.sourceRows ?? [])]) expect(row).toHaveLength(lesson.columns.length);
      }
    }
  });

  it("scores duplicate records, missing audit status and elapsed throughput separately", () => {
    const exercise = OFFICE_PROFESSIONAL_ACADEMY.data.find(lesson => lesson.id === "data-pro-06-duplicates")!;
    const rows = [
      ["RC-0042", "2026-10-02", "First copy"],
      ["RC-0049", "2026-10-03", "Unique"],
      ["RC-0042", "2026-10-02", ""],
    ];
    const result = scoreDataEntry(exercise, rows, { elapsedMs: 30_000 });
    expect(result).toMatchObject({ points: 8, correctRecords: 2, totalRecords: 3, correctRecordsPerMinute: 4, omittedFields: 1 });
    expect(result.fields.at(-1)?.status).toBe("omitted");
  });
});
