import JSZip from "jszip";
import { describe, expect, it } from "vitest";

import { createOfficeDocx } from "@/application/office-word-export";
import { createOfficeXlsx } from "@/application/office-workbook-export";
import { OFFICE_DATA_ENTRY_LESSONS, dataEntryFieldId, scoreDataEntry } from "./office-academy";
import { assessOfficeWord } from "./office-pro-assessment";
import {
  addOfficeSheet, changeOfficeAxis, createOfficeWorkbook, evaluateOfficeWorkbook, fillOfficeRange, parseOfficeRange,
  renameOfficeSheet, setOfficeCell, setOfficeDimension, setOfficeFilter, setOfficeFormat, setOfficeFrozenRows,
} from "./spreadsheet";
import { WORD_DEFAULT_PAGE, type WordDocumentSnapshot } from "./word-pro-model";

async function unpack(blob: Blob) {
  return JSZip.loadAsync(await blob.arrayBuffer());
}

async function part(zip: JSZip, name: string) {
  const file = zip.file(name);
  expect(file, name).not.toBeNull();
  return file!.async("string");
}

describe("Office Pro independent acceptance fixtures", () => {
  it("reports a structural cycle through COUNT and COUNTA while applying ordinary error rules", () => {
    const book = createOfficeWorkbook([
      ["=COUNT(A1:A1)", "=COUNTA(B1)", "=COUNTIF(C1:C2,1)", "=IF(FALSE,D1,4)", "=1/0"],
      [4, "=COUNT(A2:E2)", 7, "", "=COUNT(E1:E1)"],
    ]);
    const result = evaluateOfficeWorkbook(book)["sheet-1"];
    expect(result).toMatchObject({
      A1: { error: "#CYCLE!" }, B1: { error: "#CYCLE!" }, C1: { error: "#CYCLE!" }, D1: { error: "#CYCLE!" },
      E1: { error: "#DIV/0!" }, B2: { error: "#CYCLE!" }, E2: 0,
    });
  });

  it("matches Excel SUMIF when the optional sum range supplies only a starting cell", () => {
    const book = createOfficeWorkbook([["Status", "Amount"], ["paid", 12], ["unpaid", 90], ["paid", 14]]);
    const withSum = setOfficeCell(book, "sheet-1", "D2", '=SUMIF(A2:A4,"paid",B2)');
    expect(evaluateOfficeWorkbook(withSum)["sheet-1"].D2).toBe(26);
  });

  it("carries ranges across quoted worksheet renames and preserves fixed axes during fill", () => {
    let book = createOfficeWorkbook([[6, 10, 12], [7, 20, 22], [8, 30, 32]], "Old Stock");
    book = addOfficeSheet(book);
    book = setOfficeCell(book, "sheet-2", "A1", "=SUM('Old Stock'!$A1:B$2)");
    book = renameOfficeSheet(book, "sheet-1", "गोदाम १");
    book = fillOfficeRange(book, "sheet-2", parseOfficeRange("A1:A2")!, "down");
    const pre = evaluateOfficeWorkbook(book)["sheet-2"];
    expect(pre.A1).toBe(43);
    expect(pre.A2).toBe(27);
    const inserted = changeOfficeAxis(book, "sheet-1", "row", 1, 1);
    const post = evaluateOfficeWorkbook(inserted)["sheet-2"];
    expect(post.A1).toBe(43);
    expect(post.A2).toBe(27);
  });

  it("writes literal typed content, compatible formulas, worksheet layouts and styles into the OOXML package", async () => {
    let book = createOfficeWorkbook([
      ["अभिलेख", "Item count", "Work date", "Eligible", "Total", "Literal", "Text escape"],
      ["खोला गया", 3, "1900-03-01", true, "=SUM(B2:B3)", "'=2+2", "_x0041_"],
      ["बंद", 5, "1900-02-28", false, '=IF(D3,5,11)', "=UNKNOWN(1)", "R&D <west>"],
    ], "अभिलेख");
    book = addOfficeSheet(book);
    book = setOfficeCell(book, "sheet-2", "A1", "='अभिलेख'!E2");
    book = setOfficeFormat(book, "sheet-1", parseOfficeRange("B2:B3")!, {
      bold: true, border: "thin", align: "right", fill: "#FFEE99", numberFormat: "currency", decimals: 3,
    });
    book = setOfficeFrozenRows(book, "sheet-1", 1);
    book = setOfficeDimension(book, "sheet-1", "row", 1, 44);
    book = setOfficeDimension(book, "sheet-1", "column", 1, 133);
    book = setOfficeFilter(book, "sheet-1", {
      range: parseOfficeRange("A1:G3")!, column: 0, operator: "equals", query: "खोला गया",
    });
    const file = await createOfficeXlsx(book);
    const zip = await unpack(file);
    expect(file.type).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    const first = await part(zip, "xl/worksheets/sheet1.xml");
    const other = await part(zip, "xl/worksheets/sheet2.xml");
    const styles = await part(zip, "xl/styles.xml");
    expect(await part(zip, "xl/workbook.xml")).toContain('<sheet name="अभिलेख" sheetId="1"');
    expect(first).toContain('<c r="A2" t="inlineStr"><is><t xml:space="preserve">खोला गया</t></is></c>');
    expect(first).toMatch(/<c r="B2" s="\d+" t="n"><v>3<\/v><\/c>/u);
    expect(first).toMatch(/<c r="C2" s="\d+" t="n"><v>61<\/v><\/c>/u);
    expect(first).toMatch(/<c r="C3" s="\d+" t="n"><v>59<\/v><\/c>/u);
    expect(first).toContain('<c r="D2" t="b"><v>1</v></c>');
    expect(first).toContain('<c r="E2" t="n"><f>SUM(B2:B3)</f><v>8</v></c>');
    expect(first).toContain('<t xml:space="preserve">=2+2</t>');
    expect(first).toContain('<t xml:space="preserve">=UNKNOWN(1)</t>');
    expect(first).toContain('<t xml:space="preserve">_x005F_x0041_</t>');
    expect(first).toContain('<t xml:space="preserve">R&amp;D &lt;west&gt;</t>');
    expect(other).toContain("<f>&apos;अभिलेख&apos;!E2</f><v>8</v>");
    expect(first).toContain('state="frozen" ySplit="1" topLeftCell="A2"');
    expect(first).toContain('min="2" max="2" width=');
    expect(first).toContain('<row r="2" ht="33" customHeight="1">');
    expect(first).toContain('<row r="3" hidden="1">');
    expect(first).toContain('<autoFilter ref="A1:G3">');
    expect(styles).toContain("&quot;₹&quot;#,##0.000");
    expect(styles).toContain("yyyy-mm-dd");
    expect(styles).toContain("FFFFEE99");
    expect(Object.keys(zip.files).some(fileName => /externalLink|vbaProject|connections\.xml/u.test(fileName))).toBe(false);
  });

  it("writes DOCX page furniture, table spans, literate Hindi and scoped character formatting", async () => {
    const doc: WordDocumentSnapshot = {
      page: { ...WORD_DEFAULT_PAGE, orientation: "landscape", header: "निरीक्षण <मंडल>", footer: "Signed & retained" },
      blocks: [
        { kind: "heading", level: 1, align: "right", runs: [
          { text: "मासिक ", bold: true, fontSizePt: 18, color: "#3A4080" },
          { text: "अभिलेख", underline: true },
        ] },
        { kind: "table", border: "grid", rows: [
          [{ header: false, colspan: 2, rowspan: 1, blocks: [{ kind: "paragraph", runs: [{ text: "Registry" }] }] }],
          [
            { header: false, colspan: 1, rowspan: 1, blocks: [{ kind: "paragraph", runs: [{ text: "इकाई" }] }] },
            { header: false, colspan: 1, rowspan: 1, blocks: [{ kind: "paragraph", runs: [{ text: "12" }] }] },
          ],
        ] },
        { kind: "pageBreak" },
      ],
    };
    const file = await createOfficeDocx(doc);
    expect(file.type).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    const zip = await unpack(file);
    const main = await part(zip, "word/document.xml");
    expect(main).toContain('<w:pStyle w:val="Heading1"/>');
    expect(main).toContain('<w:jc w:val="right"/>');
    expect(main).toContain('<w:sz w:val="36"/>');
    expect(main).toContain('<w:color w:val="3A4080"/>');
    expect(main).toMatch(/<w:r>[^]*?<w:b\/>[^]*?>मासिक <\/w:t><\/w:r><w:r>(?:(?!<w:b\/>).)*?<w:u[^>]*\/>[^]*?>अभिलेख<\/w:t><\/w:r>/u);
    expect(main).toContain('<w:gridSpan w:val="2"/>');
    expect(main).toContain(">इकाई</w:t>");
    expect(main).toContain('<w:br w:type="page"/>');
    expect(main).toContain('w:orient="landscape"');
    expect(await part(zip, "word/header1.xml")).toContain("निरीक्षण &lt;मंडल&gt;");
    expect(await part(zip, "word/footer1.xml")).toContain("Signed &amp; retained");
  });

  it("does not award exclusive wording marks for formatting its complete containing sentence", () => {
    const doc: WordDocumentSnapshot = { page: WORD_DEFAULT_PAGE, blocks: [
      { kind: "paragraph", runs: [{ text: "The register is verified.", bold: true }] },
    ] };
    expect(assessOfficeWord({
      id: "fixture", track: "word", category: "training", language: "en", level: 2, policyVersion: "fixture-v1", starter: [""],
      title: "Fixture", instructions: [],
      criteria: [
        { id: "exclusive", kind: "inline", text: "register", property: "bold", value: true, exclusive: true, points: 2, label: "Bold only register" },
        { id: "body", kind: "text", text: "The register is verified.", match: "exact", points: 1, label: "Preserve wording" },
      ],
    }, doc)).toMatchObject({ points: 1, maximumPoints: 3, criteria: [{ awarded: 0 }, { awarded: 1 }] });
  });

  it("keeps precision errors, omissions and eligible corrections separate", () => {
    const lesson = OFFICE_DATA_ENTRY_LESSONS.find(task => task.id === "data-04-salary")!;
    const rows = [
      ["EMP-014", "28450", "375.50", "1520.00"],
      ["", "32680.50", "-125.25", "1675.25"],
      ["EMP-108", "31895.25", "190.00", "1720.00"],
    ];
    expect(scoreDataEntry(lesson, rows, {
      elapsedMs: 4200, correctedFieldIds: new Set([dataEntryFieldId(0, 1), dataEntryFieldId(2, 1)]),
    })).toMatchObject({ maximumPoints: 12, points: 10, correctRecords: 1, incorrectFields: 1, omittedFields: 1, numericPrecisionErrors: 1, correctedFields: 1 });
  });
});
