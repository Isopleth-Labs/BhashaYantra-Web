import JSZip from "jszip";
import { describe, expect, it } from "vitest";

import { createOfficeXlsx } from "@/application/office-workbook-export";
import { dataEntryFieldId, scoreDataEntry, type ExcelAcademyLesson } from "./office-academy";
import { assessOfficeExcel, assessOfficeWord } from "./office-pro-assessment";
import { OFFICE_PROFESSIONAL_ACADEMY, officeLessonGuide } from "./office-professional-curriculum";
import { createOfficeCalculation } from "./office-recalculation";
import {
  addOfficeSheet, changeOfficeAxis, createOfficeWorkbook, extendOfficeFill, getOfficeValidation, officeCellInput,
  parseOfficeAddress, parseOfficeRange, pasteOfficeCells, setOfficeCell, setOfficeCells, setOfficeFormat,
  setOfficeFrozenColumn, setOfficeFrozenRows, setOfficeValidation,
} from "./spreadsheet";
import { WORD_DEFAULT_PAGE, type WordBlock, type WordDocumentSnapshot } from "./word-pro-model";

const FIRST = "sheet-1";

function workbookFor(lesson: ExcelAcademyLesson) {
  const workbook = createOfficeWorkbook([], lesson.starter.sheetName);
  return setOfficeCells(workbook, FIRST, Object.entries(lesson.starter.cells).map(([address, value]) => ({
    ...parseOfficeAddress(address)!, input: officeCellInput(value),
  })));
}

const paragraph = (text: string): WordBlock => ({ kind: "paragraph", runs: [{ text }] });
const cell = (text: string) => ({ colspan: 1, rowspan: 1, header: false, blocks: [paragraph(text)] });

describe("Office Professional independent acceptance", () => {
  it("checks that every authored lesson has a usable guide and known prerequisites", () => {
    const { word, excel, data } = OFFICE_PROFESSIONAL_ACADEMY;
    const lessons = [...word, ...excel, ...data];
    expect([word.length, excel.length, data.length]).toEqual([14, 23, 15]);
    const ids = new Set(lessons.map(lesson => lesson.id));
    expect(ids.size).toBe(52);
    for (const lesson of lessons) {
      const guide = officeLessonGuide(lesson);
      expect(guide.objective.trim().length, lesson.id).toBeGreaterThan(12);
      expect(guide.explanation.trim().length, lesson.id).toBeGreaterThan(22);
      expect(lesson.policyVersion, lesson.id).toMatch(/^office-/u);
      expect(lesson.instructions.length, lesson.id).toBeGreaterThan(0);
      expect(guide.prerequisites.every(id => id !== lesson.id && ids.has(id)), lesson.id).toBe(true);
      if (guide.phase === "timed") {
        expect(lesson.durationSeconds, lesson.id).toBeGreaterThan(0);
        expect(guide.steps, lesson.id).toHaveLength(0);
      }
    }
  });

  it("refreshes volatile descendants on a clock-only change at the 10,000-row boundary", () => {
    let day = 46238;
    let workbook = createOfficeWorkbook(Array.from({ length: 10_000 }, (_, index) => {
      if (index === 0) return [2, "=SUM(A1:A10000)", "=B1+4", "=TODAY()", "=D1+7", "=3*7"];
      return index === 9999 ? [14] : [];
    }), "Year log");
    workbook = addOfficeSheet(workbook);
    workbook = setOfficeCell(workbook, "sheet-2", "A1", "='Year log'!C1+'Year log'!E1");
    const engine = createOfficeCalculation(() => day);

    const initial = engine.evaluate(workbook);
    expect(initial[FIRST]).toMatchObject({ A10000: 14, B1: 16, C1: 20, D1: 46238, E1: 46245, F1: 21 });
    expect(initial["sheet-2"].A1).toBe(46265);
    expect(engine.statistics()).toMatchObject({ mode: "rebuild", parsedFormulas: 6 });

    day = 46239;
    const tomorrow = engine.evaluate(workbook);
    expect(tomorrow[FIRST]).toMatchObject({ B1: 16, C1: 20, D1: 46239, E1: 46246, F1: 21 });
    expect(tomorrow["sheet-2"].A1).toBe(46266);
    expect(initial["sheet-2"].A1).toBe(46265);
    expect(engine.statistics()).toMatchObject({ mode: "incremental", changedCells: 0, evaluatedFormulas: 3, parsedFormulas: 0 });

    const updated = setOfficeCell(workbook, FIRST, "A10000", 44);
    expect(engine.evaluate(updated)[FIRST]).toMatchObject({ B1: 46, C1: 50, E1: 46246, F1: 21 });
    expect(engine.evaluate(updated)["sheet-2"].A1).toBe(46296);
    expect(engine.statistics()).toMatchObject({ mode: "cached", evaluatedFormulas: 0 });
  });

  it("invalidates both range and exact lookup subscriptions and recovers after Undo", () => {
    let workbook = createOfficeWorkbook([["P", 10, "S", 21], ["Q", 8, "Q", 44], ["S", 3, "P", 53]], "Inventory");
    workbook = setOfficeCell(workbook, FIRST, "E2", "=VLOOKUP(C2,A1:B3,2,FALSE)");
    workbook = setOfficeCell(workbook, FIRST, "F2", '=SUMIFS(D1:D3,C1:C3,"Q")');
    workbook = setOfficeCell(workbook, FIRST, "G2", "=E2+F2");
    const engine = createOfficeCalculation();
    expect(engine.evaluate(workbook)[FIRST]).toMatchObject({ E2: 8, F2: 44, G2: 52 });
    const edited = setOfficeCells(workbook, FIRST, [
      { row: 1, column: 1, input: { type: "number", value: 19 } },
      { row: 1, column: 3, input: { type: "number", value: 31 } },
    ]);
    expect(engine.evaluate(edited)[FIRST]).toMatchObject({ E2: 19, F2: 31, G2: 50 });
    expect(engine.statistics()).toMatchObject({ changedCells: 2, evaluatedFormulas: 3, parsedFormulas: 0 });
    expect(engine.evaluate(workbook)[FIRST]).toMatchObject({ E2: 8, F2: 44, G2: 52 });
  });

  it("rebases old work-limit errors after unrelated expensive formulas are removed", () => {
    const overloaded = createOfficeWorkbook(Array.from({ length: 10000 }, (_, row) => [
      row === 0 ? 1 : row === 9999 ? 4 : "", row < 85 ? "=SUM(A1:A10000)" : "",
    ]));
    const engine = createOfficeCalculation();
    expect(engine.evaluate(overloaded)[FIRST].B85).toEqual({ error: "#LIMIT!" });
    const reduced = setOfficeCells(overloaded, FIRST, Array.from({ length: 10 }, (_, row) => ({
      row, column: 1, input: { type: "blank" },
    })));
    expect(engine.evaluate(reduced)[FIRST].B85).toBe(5);
    expect(engine.statistics().mode).toBe("rebuild");
  });

  it("keeps the fill period, offsets only relative rows and permits validation to reject a complete paste", () => {
    let workbook = createOfficeWorkbook([["Unit", "Cost", 3], [2, "=A2*$C$1"], [6, "=A3*$C$1"], [11], [7]], "Supplies");
    const engine = createOfficeCalculation();
    engine.evaluate(workbook);
    workbook = extendOfficeFill(workbook, FIRST, parseOfficeRange("B2:B3")!, parseOfficeRange("B2:B5")!);
    expect(engine.evaluate(workbook)[FIRST]).toMatchObject({ B2: 6, B3: 18, B4: 33, B5: 21 });
    workbook = setOfficeValidation(workbook, FIRST, parseOfficeRange("D2:D4")!, { kind: "number", minimum: 1, maximum: 12.5 });
    const invalid = pasteOfficeCells(workbook, FIRST, { row: 1, column: 2 }, "ready\t2\nqueued\t13");
    expect(invalid).toBe(workbook);
    expect(workbook.sheets[0].cells.C2).toBeUndefined();
    const valid = pasteOfficeCells(workbook, FIRST, { row: 1, column: 2 }, "ready\t2\nqueued\t12.5");
    expect(engine.evaluate(valid)[FIRST]).toMatchObject({ C2: "ready", C3: "queued", D2: 2, D3: 12.5, B5: 21 });
  });

  it("preserves nonoverlapping validation cells when overriding, clearing and inserting a row", () => {
    let workbook = createOfficeWorkbook();
    const number = { kind: "number", minimum: 0, maximum: 3 } as const;
    const list = { kind: "list", options: ["जारी", "लंबित"] } as const;
    workbook = setOfficeValidation(workbook, FIRST, parseOfficeRange("B2:D6")!, number);
    workbook = setOfficeValidation(workbook, FIRST, parseOfficeRange("C3:C4")!, list);
    workbook = setOfficeValidation(workbook, FIRST, parseOfficeRange("C4")!);
    workbook = changeOfficeAxis(workbook, FIRST, "row", 1, 1);
    const sheet = workbook.sheets[0];
    const validation = (address: string) => getOfficeValidation(sheet, parseOfficeAddress(address)!);
    expect(validation("C2")).toBeUndefined();
    expect(validation("C3")).toEqual(number);
    expect(validation("C4")).toEqual(list);
    expect(validation("C5")).toBeUndefined();
    expect(validation("B5")).toEqual(number);
    expect(setOfficeCell(workbook, FIRST, "C4", "unknown")).toBe(workbook);
    expect(setOfficeCell(workbook, FIRST, "C4", "जारी").sheets[0].cells.C4).toMatchObject({ value: "जारी" });
  });

  it("awards Hindi structure and selected marks separately and gives useful feedback for wrong text", () => {
    const task = OFFICE_PROFESSIONAL_ACADEMY.word.find(item => item.id === "word-pro-06-hindi-report")!;
    const template: WordDocumentSnapshot = {
      page: WORD_DEFAULT_PAGE,
      blocks: [
        { kind: "heading", level: 1, runs: [{ text: "भंडार सत्यापन" }] },
        { kind: "paragraph", runs: [{ text: "प्राप्त सामग्री की " }, { text: "जाँच पूरी हुई", underline: true }, { text: "।" }] },
        { kind: "table", border: "grid", rows: [[cell("वस्तु"), cell("मात्रा")], [cell("फाइल"), cell("12")]] },
      ],
    };
    expect(assessOfficeWord(task, template)).toMatchObject({ points: 7, maximumPoints: 7 });
    const wrong = assessOfficeWord(task, { ...template, blocks: [
      template.blocks[0],
      { kind: "paragraph", runs: [{ text: "प्राप्त सामग्री की जाँच पूरी हुई।", underline: true }] },
      { kind: "table", border: "grid", rows: [[cell("वस्तु"), cell("मात्रा")], [cell("फाइल"), cell("21")]] },
    ] });
    expect(wrong.points).toBe(2);
    expect(wrong.criteria.find(item => item.id === "phrase")).toMatchObject({ awarded: 0, feedback: expect.stringContaining("stops") });
    expect(wrong.criteria.find(item => item.id === "stock-table")).toMatchObject({ awarded: 0, feedback: expect.stringContaining("table dimensions") });
  });

  it("credits an exact lookup and INR formatting independently and rejects the same number from the wrong formula", () => {
    const task = OFFICE_PROFESSIONAL_ACADEMY.excel.find(item => item.id === "excel-pro-10-price")!;
    let workbook = workbookFor(task);
    workbook = setOfficeFormat(workbook, FIRST, parseOfficeRange("F2")!, { numberFormat: "currency" });
    workbook = setOfficeCell(workbook, FIRST, "F2", "=C3");
    expect(assessOfficeExcel(task, workbook)).toMatchObject({ points: 1, maximumPoints: 3 });
    const literal = setOfficeCell(workbook, FIRST, "F2", 7.25);
    expect(assessOfficeExcel(task, literal).criteria.find(item => item.id === "lookup")?.feedback).toContain("equals sign");
    workbook = setOfficeCell(workbook, FIRST, "F2", "=vlookup ( E2 , A2:C4 , 3 , false )");
    expect(assessOfficeExcel(task, workbook)).toMatchObject({ points: 3, maximumPoints: 3 });
  });

  it("credits a commuted stock calculation while rejecting constants and decorative references", () => {
    const task = OFFICE_PROFESSIONAL_ACADEMY.excel.find(item => item.id === "excel-pro-03-stock-amount")!;
    const workbook = workbookFor(task);
    const scoreFirst = (formula: string) => assessOfficeExcel(task, setOfficeCell(workbook, FIRST, "D2", formula))
      .criteria.find(criterion => criterion.id === "first")?.awarded;
    expect(scoreFirst("=C2*B2")).toBe(2);
    expect(scoreFirst("=112.5")).toBe(0);
    expect(scoreFirst("=112.5+B2-B2+C2-C2")).toBe(0);
    expect(scoreFirst("=B2*6.25+C2-C2")).toBe(0);
  });

  it("credits the relative timed-stock difference and rejects a formula hard-coded to the starting answer", () => {
    const task = OFFICE_PROFESSIONAL_ACADEMY.excel.find(item => item.id === "excel-pro-15-timed-stock")!;
    const workbook = workbookFor(task);
    const scoreDifference = (formula: string) => assessOfficeExcel(task, setOfficeCell(workbook, FIRST, "E3", formula))
      .criteria.find(criterion => criterion.id === "diff")?.awarded;
    expect(scoreDifference("=ABS(C3-B3)")).toBe(2);
    expect(scoreDifference("=ABS(B3-C3)")).toBe(2);
    expect(scoreDifference("=16")).toBe(0);
    expect(scoreDifference("=ABS(C3-64)+B3-B3")).toBe(0);
  });

  it("credits the existing dispatch sentence only in its required second paragraph", () => {
    const task = OFFICE_PROFESSIONAL_ACADEMY.word.find(item => item.id === "word-pro-01-navigation")!;
    const ending = paragraph("Counter opens at 08:45.");
    const existing = paragraph("Collections close at 09:15.");
    const heading = paragraph("Dispatch desk");
    const inPlace = assessOfficeWord(task, { page: WORD_DEFAULT_PAGE, blocks: [heading, existing, ending] });
    const moved = assessOfficeWord(task, { page: WORD_DEFAULT_PAGE, blocks: [existing, heading, ending] });
    expect(inPlace).toMatchObject({ points: 3, maximumPoints: 3 });
    expect(moved).toMatchObject({ points: 2, maximumPoints: 3 });
  });

  it("scores duplicate detection, omitted values, corrections and records per minute independently", () => {
    const task = OFFICE_PROFESSIONAL_ACADEMY.data.find(item => item.id === "data-pro-06-duplicates")!;
    const scores = scoreDataEntry(task, [
      ["RC-0042", "2026-10-02", "First copy"],
      ["RC-0049", "", "Unique"],
      ["RC-0042", "2026-10-02", "Unique"],
    ], { elapsedMs: 80000, correctedFieldIds: new Set([dataEntryFieldId(0, 0), dataEntryFieldId(2, 2)]) });
    expect(scores).toMatchObject({
      points: 7, maximumPoints: 9, incorrectFields: 1, omittedFields: 1, correctRecords: 1,
      correctRecordsPerMinute: 0.75, correctedFields: 1,
    });
    expect(scoreDataEntry(task, task.rows, { elapsedMs: 45700 }).correctRecordsPerMinute).toBe(3.94);
  });

  it("writes a typed date, native validation ranges, dual panes and modern formula caches to XLSX", async () => {
    let workbook = createOfficeWorkbook([["State", "Price", "Date", "Display"], [
      "जारी", 19.5, "2026-08-04", '=CONCAT("श्रेणी ",A2)', "'=2+5",
    ]], "हिन्दी Ledger");
    workbook = setOfficeFormat(workbook, FIRST, parseOfficeRange("B2")!, { numberFormat: "currency", decimals: 2 });
    workbook = setOfficeValidation(workbook, FIRST, parseOfficeRange("A2:A8")!, { kind: "list", options: ["जारी", "लंबित"] });
    workbook = setOfficeValidation(workbook, FIRST, parseOfficeRange("B2:B8")!, { kind: "number", minimum: 2, maximum: 75.25 });
    workbook = setOfficeFrozenRows(workbook, FIRST, 1);
    workbook = setOfficeFrozenColumn(workbook, FIRST, true);
    workbook = addOfficeSheet(workbook);
    workbook = setOfficeCell(workbook, "sheet-2", "A1", "='हिन्दी Ledger'!B2*2");
    const file = await createOfficeXlsx(workbook);
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const paths = Object.keys(zip.files);
    const first = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
    const second = await zip.file("xl/worksheets/sheet2.xml")!.async("string");
    expect(first).toContain('<pane state="frozen" xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight"/>');
    expect(first).toMatch(/<c r="C2" s="\d+" t="n"><v>46238<\/v><\/c>/u);
    expect(first).toContain('<f>_xlfn.CONCAT(&quot;श्रेणी &quot;,A2)</f><v>श्रेणी जारी</v>');
    expect(first).toContain('<c r="E2" t="inlineStr"><is><t xml:space="preserve">=2+5</t>');
    expect(first).toContain('sqref="A2:A8"><formula1>&quot;जारी,लंबित&quot;</formula1>');
    expect(first).toContain('sqref="B2:B8"><formula1>2</formula1><formula2>75.25</formula2>');
    expect(second).toContain("<f>&apos;हिन्दी Ledger&apos;!B2*2</f><v>39</v>");
    expect(paths.some(path => /externalLink|vbaProject|connections\.xml/u.test(path))).toBe(false);
  });
});
