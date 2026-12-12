import { describe, expect, it } from "vitest";
import { OFFICE_DATA_ENTRY_LESSONS, OFFICE_EXCEL_LESSONS, OFFICE_WORD_LESSONS, scoreDataEntry } from "./office-academy";
import { assessOfficeExcel, assessOfficeWord } from "./office-pro-assessment";
import { createOfficeWorkbook } from "./spreadsheet";
import { createWordDocument, type WordDocumentSnapshot } from "./word-pro-model";

describe("Office Academy independent scoring", () => {
  it("checks the actual formatted selection and assigns partial credit", () => {
    const lesson = OFFICE_WORD_LESSONS.find(task => task.id === "word-02-selective-emphasis")!;
    const initial = createWordDocument(lesson.starter.join("\n"));
    const target = lesson.starter.find(text => text.includes("verified register"))!;
    const [before, after] = target.split("verified register");
    const proper: WordDocumentSnapshot = { ...initial, blocks: [{
      kind: "paragraph", runs: [{ text: before }, { text: "verified ", bold: true }, { text: "register", bold: true }, { text: after }],
    }] };
    const broad: WordDocumentSnapshot = { ...initial, blocks: [{ kind: "paragraph", runs: [{ text: target, bold: true }] }] };
    expect(assessOfficeWord(lesson, proper).criteria[0]).toMatchObject({ id: "bold-register", awarded: 2 });
    expect(assessOfficeWord(lesson, broad).criteria[0]).toMatchObject({ awarded: 0 });
    expect(assessOfficeWord(lesson, initial).points).toBe(0);
  });

  it("scores actual table cells and rejects the same text outside the required grid", () => {
    const lesson = OFFICE_WORD_LESSONS.find(task => task.id === "word-07-timed-office-note")!;
    const initial = createWordDocument("Ref Status\nREG-08 Filed");
    const table = (value: string): WordDocumentSnapshot => ({ ...initial, blocks: [{
      kind: "table", border: "grid", rows: [["Ref", "Status"], ["REG-08", value]].map(row => row.map(text => ({
        header: false, colspan: 1, rowspan: 1, blocks: [{ kind: "paragraph", runs: [{ text }] }],
      }))),
    }] });
    expect(assessOfficeWord(lesson, initial).points).toBe(0);
    expect(assessOfficeWord(lesson, table("Pending")).points).toBe(0);
    expect(assessOfficeWord(lesson, table("Filed")).points).toBe(2);
  });

  it("accepts exact formula tokens across harmless spacing, while rejecting a memorized value and another range", () => {
    const lesson = OFFICE_EXCEL_LESSONS.find(task => task.id === "excel-05-aggregates")!;
    const correct = createOfficeWorkbook([["Volume"], [10, "", "=sum( A2 : A5 )"], [12], [14], [20]], lesson.starter.sheetName);
    const fixed = createOfficeWorkbook([["Volume"], [10, "", 56], [12], [14], [20]], lesson.starter.sheetName);
    const wrong = createOfficeWorkbook([["Volume"], [10, "", "=SUM(A5,A5,A3,4)"], [12], [14], [20]], lesson.starter.sheetName);
    expect(assessOfficeExcel(lesson, correct).criteria[0].awarded).toBe(2);
    expect(assessOfficeExcel(lesson, fixed).criteria[0].awarded).toBe(0);
    expect(assessOfficeExcel(lesson, wrong).criteria[0].awarded).toBe(0);
  });

  it("preserves data entry precision, omissions, corrections and record-level marks independently", () => {
    const task = OFFICE_DATA_ENTRY_LESSONS.find(item => item.id === "data-04-salary")!;
    const rows = task.rows.map(row => [...row]);
    const amount = task.columns.findIndex(column => column.kind === "number");
    rows[0][amount] = String(Number(rows[0][amount]));
    rows[1][0] = "";
    const score = scoreDataEntry(task, rows, { elapsedMs: 41_000, correctedFieldIds: new Set(["2:0", "3:0"]) });
    expect(score).toMatchObject({
      incorrectFields: 1, omittedFields: 1, correctRecords: 1, numericPrecisionErrors: 1, elapsedMs: 41_000,
    });
    expect(score.points).toBe(score.maximumPoints - 2);
  });
});
