import { describe, expect, it } from "vitest";
import {
  addOfficeSheet, changeOfficeAxis, createOfficeWorkbook, evaluateOfficeWorkbook, fillOfficeRange, getOfficeVisibleRows,
  isOfficeExportableFormula, officeCellInput, officeCellSource, parseOfficeRange, pasteOfficeCells, renameOfficeSheet,
  setOfficeCell, setOfficeFilter, sortOfficeRange,
} from "./spreadsheet";

const sheetId = "sheet-1";
const evaluate = (book: ReturnType<typeof createOfficeWorkbook>) => evaluateOfficeWorkbook(book)[sheetId];

describe("Office spreadsheet model", () => {
  it("calculates arithmetic, ranges, typed values and the supported function families", () => {
    const book = createOfficeWorkbook([
      [4, 10, "=SUM(A1:B2)", "=COUNT(A1:B3)", "=COUNTA(A1:B3)"],
      [6, 1, "=AVERAGE(A1:B2)", "=MIN(A1:B2)", "=MAX(A1:B2)"],
      ["'4", true, "=COUNTIF(A1:A3,\">4\")", "=SUMIF(A1:A2,\">4\",B1:B2)", "=ROUND(-1.235,2)"],
      ["2026-08-04", "=A4+1", "=IF(A1>3,8,1/0)", "=AND(A1=4,B1=10)", "=OR(FALSE,A1=4)"],
      ["=2+3*4", "=(-2)^3", "=(A2-A1)/2", "=A2/0", "=A1&\" units\""],
    ]);
    expect(evaluate(book)).toMatchObject({
      C1: 21, D1: 4, E1: 6,
      C2: 5.25, D2: 1, E2: 10,
      C3: 1, D3: 1, E3: -1.24,
      A4: "2026-08-04", B4: 46239, C4: 8, D4: true, E4: true,
      A5: 14, B5: -8, C5: 1, D5: { error: "#DIV/0!" }, E5: "4 units",
    });
  });

  it("recalculates a transitive dependency and locates cycles and missing sheets", () => {
    let book = createOfficeWorkbook([[2, "=A1*3", "=B1+1"], ["=B2", "=A2", "='Missing'!A1"]]);
    expect(evaluate(book)).toMatchObject({ C1: 7, A2: { error: "#CYCLE!" }, B2: { error: "#CYCLE!" }, C2: { error: "#REF!" } });
    book = setOfficeCell(book, sheetId, "A1", "9");
    expect(evaluate(book)).toMatchObject({ B1: 27, C1: 28 });
  });

  it("preserves absolute references on fill and shifts insert/delete coordinates in dependent sheets", () => {
    let book = createOfficeWorkbook([[5, "=$A$1+A1"], [3], [8]]);
    book = fillOfficeRange(book, sheetId, parseOfficeRange("B1:B3")!, "down");
    expect(book.sheets[0].cells.B3).toMatchObject({ formula: "$A$1+A3" });
    expect(evaluate(book)).toMatchObject({ B1: 10, B2: 8, B3: 13 });
    book = addOfficeSheet(book);
    book = setOfficeCell(book, "sheet-2", "A1", "='Sheet 1'!B1");
    book = renameOfficeSheet(book, sheetId, "हिन्दी आँकड़े");
    book = changeOfficeAxis(book, sheetId, "row", 0, 1);
    expect(book.sheets[0].cells.B4).toMatchObject({ formula: "$A$2+A4" });
    expect(evaluateOfficeWorkbook(book)["sheet-2"].A1).toBe(10);
    book = changeOfficeAxis(book, sheetId, "column", 1, -1);
    expect(evaluateOfficeWorkbook(book)["sheet-2"].A1).toEqual({ error: "#REF!" });
  });

  it("sorts whole records, then filters only within the chosen range", () => {
    const range = parseOfficeRange("A1:C5")!;
    const source = createOfficeWorkbook([["Item", "Units", "Depot"], ["Box", 14, "North"], ["Folder", 32, "North"], ["Tray", 8, "South"], ["Label", 19, "South"]]);
    const sorted = sortOfficeRange(source, sheetId, { range, column: 1, direction: "asc" });
    const filtered = setOfficeFilter(sorted, sheetId, { range, column: 2, operator: "equals", query: "north" });
    const values = evaluate(filtered);
    expect([values.A2, values.A3, values.A4, values.A5]).toEqual(["Tray", "Box", "Label", "Folder"]);
    expect(getOfficeVisibleRows(filtered.sheets[0], values).slice(0, 4)).toEqual([0, 2, 4, 5]);
  });

  it("round-trips text that resembles data or a formula and keeps unsupported syntax inert", () => {
    const book = pasteOfficeCells(createOfficeWorkbook(), sheetId, { row: 0, column: 0 }, "'001\t'=SUM(A1:A2)\t=UNKNOWN(1)\ttext");
    expect(evaluate(book).A1).toBe("001");
    expect(evaluate(book).B1).toBe("=SUM(A1:A2)");
    expect(evaluate(book).C1).toEqual({ error: "#NAME?" });
    expect(officeCellInput(officeCellSource(book.sheets[0].cells.B1))).toMatchObject({ type: "text", value: "=SUM(A1:A2)" });
    expect(isOfficeExportableFormula("UNKNOWN(1)")).toBe(false);
    expect(isOfficeExportableFormula("'[sample.xlsx]Sheet'!A1")).toBe(false);
    expect(isOfficeExportableFormula("SUM(A1:A2)")).toBe(true);
  });
});
