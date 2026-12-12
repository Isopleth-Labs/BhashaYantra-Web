import { describe, expect, it } from "vitest";

import {
  compileOfficeFormula, evaluateOfficeFormula, isOfficeExportableFormula, officeAddress, officeXlsxFormula,
  type OfficeCellValue, type OfficeFormulaScope,
} from "./spreadsheet-formula";

// Expected values were checked in a fresh desktop Excel workbook with a 1900 date system.
const input: Readonly<Record<string, OfficeCellValue>> = {
  A1: "Alpha", A2: "Beta", A3: "alpha", A4: "A*literal", A5: "Beta", A7: "Gamma",
  B1: 10, B2: 18, B3: 7, B4: 21, B5: 6, B6: 0, B7: 11,
  C1: "Open", C2: "Paid", C3: "Paid", C4: "Paid", C5: "Open", C6: "Open", C7: "Paid",
  D2: 0, D3: "0", D4: false, D5: "", D6: "Text", D7: { error: "#DIV/0!" }, D8: { error: "#N/A" },
  E1: 10, E2: 20, E3: 20, E4: 30, F1: "low", F2: "first", F3: "second", F4: "high",
  H1: "alpha", I1: "beta", J1: "gamma", H2: 101, I2: 102, J2: 103, K1: 20, K2: 20, K3: 10,
};

function scope(today = 46_359): OfficeFormulaScope {
  return {
    today: () => today,
    consume: () => true,
    read: ({ row, column }, sheet) => {
      const address = officeAddress(row, column);
      if (sheet === undefined) return input[address] ?? null;
      if (sheet !== "Rates 2026") return { error: "#REF!" };
      return address === "B2" ? 9 : address === "C2" ? 5 : null;
    },
  };
}

const evaluated: Array<readonly [string, OfficeCellValue]> = [
  ["COUNTBLANK(D1:D8)", 2],
  ['COUNTIF(D1:D8,"")', 2],
  ['COUNTIF(D1:D8,"<>")', 7],
  ["COUNTIF(D1:D8,0)", 2],
  ['COUNTIF(D1:D8,"<>0")', 7],
  ["COUNTIF(D1:D8,D1)", 2],
  ['COUNTIF(D1:D8,"#DIV/0!")', 1],
  ["COUNTIF(D1:D8,#DIV/0!)", 1],
  ["COUNTIF(D1:D8,FALSE)", 1],
  ['COUNTIF(D1:D8,"FALSE")', 1],
  ['COUNTIF(A1:A7,"A~*literal")', 1],
  ['COUNTIFS(A1:A7,"<>",B1:B7,">10")', 3],
  ['COUNTIFS(A1:A7,"alpha",C1:C6,"Paid")', { error: "#VALUE!" }],
  ['COUNTIFS(B1:B2,">5",B1:C1,">5")', { error: "#VALUE!" }],
  ['SUMIFS(B1:B7,C1:C7,"Paid",A1:A7,"beta")', 18],
  ['SUMIFS(D1:D8,D1:D8,"#DIV/0!")', { error: "#DIV/0!" }],
  ['AVERAGEIF(A1:A7,"beta",B1)', 12],
  ['AVERAGEIF(A1:A7,"absent",B1:B7)', { error: "#DIV/0!" }],
  ['IFERROR(1/0,"missing")', "missing"],
  ["IFERROR(42,1/0)", 42],
  ["NOT(D1)", true],
  ["ROUNDUP(-12.345,2)", -12.35],
  ["ROUNDDOWN(-12.345,2)", -12.34],
  ["INT(-2.9)", -3],
  ["MOD(11,-3)", -1],
  ['ABS("invalid")', { error: "#VALUE!" }],
  ['LEN("😀")', 2],
  ['LEN("हिंदी")', 5],
  ['LEFT("invoice",3.9)', "inv"],
  ['RIGHT("00017",3)', "017"],
  ['MID("kitchen",2,3)', "itc"],
  ['TRIM("   North    Desk   ")', "North Desk"],
  ['TRIM("A' + "\t" + '  B")', "A\t B"],
  ['CONCAT("Q-",H2:J2,"-OK")', "Q-101102103-OK"],
  ['UPPER("Office01")', "OFFICE01"],
  ['LOWER("ExcelABC")', "excelabc"],
  ["VLOOKUP(20,E1:F4,2,FALSE)", "first"],
  ["VLOOKUP(25,E1:F4,2,TRUE)", "second"],
  ['VLOOKUP("20",E1:F4,2,FALSE)', { error: "#N/A" }],
  ['HLOOKUP("B?TA",H1:J2,2,FALSE)', 102],
  ["MATCH(20,E1:E4,1)", 3],
  ["MATCH(20,K1:K3,-1)", 1],
  ["MATCH(15,K1:K3,-1)", 2],
  ['MATCH("",D1:D8,0)', 5],
  ["INDEX(H1:J1,2)", "beta"],
  ["INDEX(D1:D1,1)", 0],
  ["DATE(2026,2,29)", 46_082],
  ["DATE(1900,3,0)", 60],
  ["DATE(1900,2,30)", 61],
  ["DATE(1900,3,-1)", 59],
  ["DATE(1900,0,31)", { error: "#NUM!" }],
  ["DATE(-0.1,1,1)", { error: "#NUM!" }],
  ["DAY(60.9)", 29],
  ["MONTH(0)", 1],
  ['YEAR("2026-11-01")', 2026],
  ["SUM('Rates 2026'!B2:'Rates 2026'!C2)", 14],
  ["ROUNDUP('Rates 2026'!B2/2,0)", 5],
];

describe("desktop-checked Office formula subset", () => {
  it.each(evaluated)("matches the desktop result for %s", (formula, expected) => {
    expect(evaluateOfficeFormula(formula, scope())).toEqual(expected);
    expect(compileOfficeFormula(formula).evaluate(scope())).toEqual(expected);
  });

  it("records the actual anchored range and injected day without retaining workbook state", () => {
    const compiled = compileOfficeFormula("SUMIF(A1:A7,\"Beta\",'Rates 2026'!B1)+TODAY()");
    expect(compiled.dependencies).toEqual([
      { range: { top: 0, left: 0, bottom: 6, right: 0 } },
      { range: { top: 0, left: 1, bottom: 6, right: 1 }, sheet: "Rates 2026" },
    ]);
    expect(compiled.volatile).toBe(true);
    expect(compiled.evaluate(scope(46_359))).toBe(46_368);
    expect(compiled.evaluate(scope(46_360))).toBe(46_369);
    expect(compileOfficeFormula("TODAY()").evaluate({ read: () => null, consume: () => true })).toEqual({ error: "#VALUE!" });
  });

  it("returns an explicit calculation budget error instead of a partial result", () => {
    const compiled = compileOfficeFormula("SUM(A1:A7)");
    let remaining = 4;
    const bounded = { ...scope(), consume: (steps: number) => (remaining -= steps) >= 0 };
    expect(compiled.evaluate(bounded)).toEqual({ error: "#LIMIT!" });
  });

  it("encodes only supported formula call tokens for XLSX", () => {
    expect(officeXlsxFormula('concat("CONCAT(A1)",CONCAT(A2,"!"))')).toBe('_xlfn.CONCAT("CONCAT(A1)",_xlfn.CONCAT(A2,"!"))');
    expect(officeXlsxFormula("SUM(A1:A10000)")).toBe("SUM(A1:A10000)");
    expect(isOfficeExportableFormula("SUM(A1:A10001)")).toBe(false);
    expect(officeXlsxFormula("SUM('A'!A1:'B'!A2)")).toBeUndefined();
    expect(evaluateOfficeFormula("MATCH(1,'A'!A1:'B'!A2,0)", scope())).toEqual({ error: "#REF!" });
    expect(officeXlsxFormula("'[fixture.xlsx]Input'!A1")).toBeUndefined();
    expect(officeXlsxFormula('UNSUPPORTED("A1")')).toBeUndefined();
  });
});
