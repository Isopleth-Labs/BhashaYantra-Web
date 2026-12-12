import { describe, expect, it } from "vitest";
import JSZip from "jszip";

import { createOfficeXlsx } from "@/application/office-workbook-export";
import {
  changeOfficeAxis, createOfficeWorkbook, extendOfficeFill, getOfficeValidation, parseOfficeRange,
  pasteOfficeCells, setOfficeCell, setOfficeFrozenColumn, setOfficeFrozenRows, setOfficeValidation,
} from "./spreadsheet";
import { createOfficeCalculation } from "./office-recalculation";

const id = "sheet-1";

describe("professional spreadsheet operations", () => {
  it("makes validated writes atomic and moves rule coordinates during structural changes", () => {
    const empty = createOfficeWorkbook();
    let book = setOfficeValidation(empty, id, parseOfficeRange("B2:B5")!, { kind: "number", minimum: 0, maximum: 50 });
    expect(pasteOfficeCells(book, id, { row: 1, column: 1 }, "14\n78")).toBe(book);
    expect(pasteOfficeCells(book, id, { row: 1, column: 1 }, "14\n32").sheets[0].cells.B3).toMatchObject({ type: "number", value: 32 });
    expect(setOfficeCell(book, id, "B3", "=34")).toBe(book);
    book = setOfficeValidation(book, id, parseOfficeRange("B3:B3")!, { kind: "list", options: ["नया", "Checked"] });
    expect(getOfficeValidation(book.sheets[0], { row: 2, column: 1 })).toMatchObject({ kind: "list" });
    expect(getOfficeValidation(book.sheets[0], { row: 3, column: 1 })).toMatchObject({ kind: "number" });
    book = changeOfficeAxis(book, id, "row", 1, 1);
    expect(setOfficeCell(book, id, "B4", "नया").sheets[0].cells.B4).toMatchObject({ type: "text", value: "नया" });
    expect(getOfficeValidation(book.sheets[0], { row: 2, column: 1 })).toMatchObject({ kind: "number" });
    expect(getOfficeValidation(book.sheets[0], { row: 1, column: 1 })).toBeUndefined();
  });

  it("repeats a multi-row fill pattern without overwriting the seed and shifts only relative references", () => {
    const book = createOfficeWorkbook([[5], [2, "=$A$1*A2"], [3, "=$A$1+A3"], [4], [8]]);
    const calculator = createOfficeCalculation();
    calculator.evaluate(book);
    const filled = extendOfficeFill(book, id, parseOfficeRange("B2:B3")!, parseOfficeRange("B2:B5")!);
    const result = calculator.evaluate(filled)[id];
    expect(result).toMatchObject({ B2: 10, B3: 8, B4: 20, B5: 13 });
    expect(filled.sheets[0].cells.B4).toMatchObject({ formula: "$A$1*A4" });
    expect(filled.sheets[0].cells.B5).toMatchObject({ formula: "$A$1+A5" });
    expect(calculator.statistics()).toMatchObject({ mode: "incremental", evaluatedFormulas: 2, parsedFormulas: 2 });
  });

  it("writes the native two-axis frozen pane, validation rules and safe CONCAT syntax", async () => {
    let book = createOfficeWorkbook([["हिन्दी", "='नवीन'!A1"], ["=CONCAT(A1,\" office\")"]], "Office");
    book = setOfficeFrozenRows(book, id, 1);
    book = setOfficeFrozenColumn(book, id, true);
    book = setOfficeValidation(book, id, parseOfficeRange("C2:C3")!, { kind: "list", options: ["New", "जाँचा"] });
    book = setOfficeValidation(book, id, parseOfficeRange("D2:D3")!, { kind: "number", minimum: 0, maximum: 50 });
    const zip = await JSZip.loadAsync(await (await createOfficeXlsx(book)).arrayBuffer());
    const worksheet = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
    expect(worksheet).toContain('xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight"');
    expect(worksheet).toContain('<dataValidations count="2">');
    expect(worksheet).toContain("New,जाँचा");
    expect(worksheet).toContain("<formula2>50</formula2>");
    expect(worksheet).toContain('_xlfn.CONCAT(A1,&quot; office&quot;)');
  });
});
