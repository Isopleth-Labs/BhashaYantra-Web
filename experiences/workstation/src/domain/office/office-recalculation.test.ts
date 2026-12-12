import { describe, expect, it } from "vitest";

import { createOfficeCalculation } from "./office-recalculation";
import {
  addOfficeSheet, createOfficeWorkbook, evaluateOfficeWorkbook, getOfficeVisibleRows, pasteOfficeCells, readOfficeCell, renameOfficeSheet, setOfficeCell,
  setOfficeCells, setOfficeFormat,
} from "./spreadsheet";

describe("incremental Office calculation", () => {
  it("isolates literal edits, recalculates only dependency descendants, and keeps old results immutable", () => {
    const original = createOfficeWorkbook([[2, "=A1+3", "=B1*2", "=SUM(A1:A2)", "=30+1", "ready"], [8]]);
    const calculator = createOfficeCalculation(() => 46241);
    const originalResults = calculator.evaluate(original);
    expect(originalResults["sheet-1"]).toMatchObject({ B1: 5, C1: 10, D1: 10, E1: 31 });
    expect(calculator.statistics()).toMatchObject({ mode: "rebuild", evaluatedFormulas: 4, parsedFormulas: 4 });

    const independent = setOfficeCell(original, "sheet-1", "F1", "review");
    expect(calculator.evaluate(independent)["sheet-1"]).toMatchObject({ C1: 10, F1: "review" });
    expect(calculator.statistics()).toMatchObject({ mode: "incremental", changedCells: 1, evaluatedFormulas: 0, parsedFormulas: 0 });
    const changed = setOfficeCell(independent, "sheet-1", "A1", 11);
    expect(calculator.evaluate(changed)["sheet-1"]).toMatchObject({ B1: 14, C1: 28, D1: 19, E1: 31 });
    expect(calculator.statistics()).toMatchObject({ mode: "incremental", changedCells: 1, evaluatedFormulas: 3, parsedFormulas: 0 });
    expect(originalResults["sheet-1"].C1).toBe(10);
    expect(calculator.evaluate(independent)["sheet-1"].C1).toBe(10);
    expect(calculator.statistics()).toMatchObject({ changedCells: 1, evaluatedFormulas: 3 });
  });

  it("preserves undo snapshots for repeated edits and shares equivalent calculated results", () => {
    let original = createOfficeWorkbook([[2, "=A1*2", "=1/0"]]);
    original = setOfficeFormat(original, "sheet-1", { top: 0, bottom: 0, left: 0, right: 0 }, { bold: true });
    const calculator = createOfficeCalculation(() => 46241);
    const previous = calculator.evaluate(original);
    expect(setOfficeCell(original, "sheet-1", "A1", 2)).toBe(original);
    expect(setOfficeCell(original, "sheet-1", "C2", "")).toBe(original);
    const edited = setOfficeCells(original, "sheet-1", [
      { row: 0, column: 1, input: { type: "formula", formula: "A1+A1" } },
      { row: 0, column: 2, input: { type: "formula", formula: "2/0" } },
    ]);
    expect(edited).not.toBe(original);
    expect(calculator.evaluate(edited)).toBe(previous);
    expect(calculator.statistics()).toMatchObject({ evaluatedFormulas: 2, parsedFormulas: 2 });
    const changed = setOfficeCell(edited, "sheet-1", "A1", 7);
    expect(calculator.evaluate(changed)["sheet-1"].B1).toBe(14);
    expect(previous["sheet-1"].B1).toBe(4);
  });

  it("re-indexes changed formulas and resolves a cross-sheet cycle and its dependent", () => {
    let workbook = createOfficeWorkbook([[5, "=A1+3", "=B1*2", "=100"]], "Ledger");
    workbook = addOfficeSheet(workbook);
    workbook = setOfficeCell(workbook, "sheet-2", "A1", "=Ledger!B1+1");
    const calculator = createOfficeCalculation();
    expect(calculator.evaluate(workbook)["sheet-2"].A1).toBe(9);

    workbook = setOfficeCell(workbook, "sheet-1", "B1", "=IF(FALSE,'Sheet 2'!A1,A1)");
    expect(calculator.evaluate(workbook)).toMatchObject({
      "sheet-1": { B1: { error: "#CYCLE!" }, C1: { error: "#CYCLE!" }, D1: 100 },
      "sheet-2": { A1: { error: "#CYCLE!" } },
    });
    expect(calculator.statistics()).toMatchObject({ affectedFormulas: 3, evaluatedFormulas: 0, parsedFormulas: 1 });

    workbook = setOfficeCell(workbook, "sheet-1", "B1", "=A1*4");
    expect(calculator.evaluate(workbook)).toMatchObject({ "sheet-1": { C1: 40 }, "sheet-2": { A1: 21 } });
    workbook = renameOfficeSheet(workbook, "sheet-1", "नया लेखा");
    expect(calculator.evaluate(workbook)["sheet-2"].A1).toBe(21);
    expect(calculator.statistics().mode).toBe("rebuild");
  });

  it("handles covered and disjoint range edits, fill-sized pastes and format-only changes", () => {
    let workbook = createOfficeWorkbook([[1, "=SUM(A1:A513)", "=99"]]);
    const calculator = createOfficeCalculation();
    calculator.evaluate(workbook);
    // A bulk paste grows the worksheet into an already-declared dependency range.
    workbook = pasteOfficeCells(workbook, "sheet-1", { row: 1, column: 0 }, Array.from({ length: 550 }, () => "2").join("\n"));
    const result = calculator.evaluate(workbook);
    expect(result["sheet-1"].B1).toBe(1025);
    expect(calculator.statistics()).toMatchObject({ changedCells: 550, evaluatedFormulas: 1, parsedFormulas: 0 });
    workbook = setOfficeFormat(workbook, "sheet-1", { top: 0, left: 0, bottom: 0, right: 0 }, { bold: true });
    expect(calculator.evaluate(workbook)).toBe(result);
    expect(calculator.statistics()).toMatchObject({ evaluatedFormulas: 0, parsedFormulas: 0 });
    workbook = setOfficeCell(workbook, "sheet-1", "A544", 9);
    expect(calculator.evaluate(workbook)["sheet-1"].B1).toBe(1025);
    expect(calculator.statistics().evaluatedFormulas).toBe(0);
  });

  it("agrees with isolated full calculation on corrections, removals and undo", () => {
    let workbook = createOfficeWorkbook([[2, "=A1*2", "=B1+1", "=AVERAGE(A1:C1)"], [1, "=IF(A2>0,D1,0)"]]);
    const calculator = createOfficeCalculation(() => 46001);
    const variants = [workbook];
    for (const [cell, value] of [["A1", 11], ["B1", "=A1"], ["A2", ""], ["D1", "=1/0"], ["D1", "=SUM(A2:B2)"], ["A2", 4]] as const) {
      workbook = setOfficeCell(workbook, "sheet-1", cell, value);
      variants.push(workbook);
    }
    for (const book of [...variants, ...variants.slice().reverse()]) {
      expect(calculator.evaluate(book)).toEqual(evaluateOfficeWorkbook(book, () => 46001));
    }
  });

  it("rebuilds if accumulated reference or evaluation costs can exceed the shared budget", () => {
    const tokens = Array.from({ length: 10_000 }, (_, index) =>
      index < 76 ? [index === 0 ? 5 : "", "=SUM(A1:A10000)"] : [""],
    );
    const original = createOfficeWorkbook(tokens);
    const calculator = createOfficeCalculation();
    expect(calculator.evaluate(original)["sheet-1"].B76).toBe(5);
    const next = setOfficeCells(original, "sheet-1", Array.from({ length: 8 }, (_, index) => ({
      row: 76 + index, column: 1, input: { type: "formula", formula: "SUM(A1:A10000)" },
    })));
    const result = calculator.evaluate(next)["sheet-1"];
    expect(result.B84).toEqual({ error: "#LIMIT!" });
    expect(result).toEqual(evaluateOfficeWorkbook(next)["sheet-1"]);
    expect(calculator.statistics().mode).toBe("rebuild");
  });

  it("preserves worksheet record and structured clone semantics across edited row bands", () => {
    const base = pasteOfficeCells(createOfficeWorkbook(), "sheet-1", { row: 30, column: 0 },
      "2\t=A31*3\told\n5\n11\t=SUM(A31:A33)\tuntouched");
    const source = base.sheets[0];
    const initial = createOfficeCalculation();
    const before = initial.readSheet(base, source.id);
    const materialized = initial.evaluate(base);
    expect(before.get("B33")).toBe(18);

    const edited = setOfficeCells(base, source.id, [
      { row: 30, column: 2, input: { type: "blank" } },
      { row: 32, column: 0, input: { type: "number", value: 18 } },
      { row: 30, column: 2, input: { type: "text", value: "new" } },
    ]);
    const after = initial.readSheet(edited, source.id);
    const sheet = edited.sheets[0];
    expect(after.get("B33")).toBe(25);
    expect(before.get("B33")).toBe(18);
    expect(materialized[source.id].B33).toBe(18);
    expect(readOfficeCell(sheet, "C33")).toBe(readOfficeCell(source, "C33"));
    expect(Object.keys(sheet.cells)).toEqual(["A31", "B31", "A32", "A33", "B33", "C33", "C31"]);
    expect(structuredClone(edited)).toEqual(JSON.parse(JSON.stringify(edited)));
    expect(structuredClone(initial.evaluate(edited))).toEqual(evaluateOfficeWorkbook(edited));
    expect(getOfficeVisibleRows({
      rowCount: 34,
      filter: { range: { top: 30, bottom: 33, left: 0, right: 2 }, column: 1, query: "25", operator: "equals" },
    }, after).slice(30)).toEqual([30, 32]);

    const removed = setOfficeCell(edited, source.id, "A33", "");
    expect(initial.readSheet(removed, source.id).get("A33")).toBeUndefined();
    expect(initial.evaluate(removed)[source.id].B33).toBe(7);
    expect(initial.readSheet(edited, source.id).get("B33")).toBe(25);
  });

  it("publishes snapshot readers for cross-sheet fan-out, cycles and restored edges", () => {
    let workbook = createOfficeWorkbook([[4, "=A1+2"], [], [9]], "Ledger");
    workbook = addOfficeSheet(workbook);
    workbook = setOfficeCell(workbook, "sheet-2", "A1", "=SUM(Ledger!A1:B3)");
    workbook = setOfficeCell(workbook, "sheet-2", "B1", "=A1/2");
    const calculator = createOfficeCalculation();
    const initial = calculator.readSheet(workbook, "sheet-2");
    expect(initial.get("B1")).toBe(9.5);

    const cycle = setOfficeCell(workbook, "sheet-1", "B1", "='Sheet 2'!B1");
    expect(calculator.readSheet(cycle, "sheet-2").get("B1")).toEqual({ error: "#CYCLE!" });
    const broken = setOfficeCell(cycle, "sheet-1", "B1", "=#REF!");
    expect(calculator.readSheet(broken, "sheet-2").get("B1")).toEqual({ error: "#REF!" });
    const corrected = setOfficeCell(broken, "sheet-1", "B1", "=A1*2");
    expect(calculator.readSheet(corrected, "sheet-2").get("B1")).toBe(10.5);
    expect(initial.get("B1")).toBe(9.5);
  });
});
