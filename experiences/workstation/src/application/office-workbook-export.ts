import JSZip from "jszip";

import {
  evaluateOfficeWorkbook, getOfficeVisibleRows, isOfficeFormulaError, officeAddress,
  officeDateSerial, officeRangeLabel, officeXlsxFormula, parseOfficeAddress,
  type OfficeCell, type OfficeCellValue, type OfficeSheet, type OfficeWorkbook,
} from "@/domain/office/spreadsheet";

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const OPC = "http://schemas.openxmlformats.org/package/2006/relationships";
const RELS_TYPE = "application/vnd.openxmlformats-package.relationships+xml";

function escapeXml(value: string) {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/gu, "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}

function excelText(value: string) {
  // SpreadsheetML treats literal _xHHHH_ in strings as a special escape.
  return escapeXml(value.replace(/_x([\da-f]{4})_/giu, "_x005F_x$1_"));
}

const color = (value?: string) => value && /^#[\da-f]{6}$/iu.test(value) ? "FF" + value.slice(1).toUpperCase() : undefined;

function cellStyles() {
  const fontRecords = ['<font><sz val="11"/><name val="Nirmala UI"/><family val="2"/></font>'];
  const fillRecords = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  const borderRecords = ["<border><left/><right/><top/><bottom/><diagonal/></border>"];
  const formats: string[] = [];
  const xfRecords = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  const indexFor = (records: string[], source: string) => {
    const index = records.indexOf(source);
    return index >= 0 ? index : records.push(source) - 1;
  };

  function id(cell: OfficeCell) {
    const style = cell.format ?? {};
    const fontColor = color(style.color);
    const fillColor = color(style.fill);
    const font = style.bold || style.italic || style.underline || fontColor || style.fontSize
      ? indexFor(fontRecords, "<font>" + (style.bold ? "<b/>" : "") + (style.italic ? "<i/>" : "") + (style.underline ? "<u/>" : "")
        + '<sz val="' + (style.fontSize ?? 11) + '"/>' + (fontColor ? '<color rgb="' + fontColor + '"/>' : "")
        + '<name val="Nirmala UI"/><family val="2"/></font>') : 0;
    const fill = fillColor ? indexFor(fillRecords, '<fill><patternFill patternType="solid"><fgColor rgb="' + fillColor + '"/><bgColor indexed="64"/></patternFill></fill>') : 0;
    const border = style.border && style.border !== "none" ? indexFor(borderRecords, "<border>"
      + ["left", "right", "top", "bottom"].map(edge => "<" + edge + ' style="' + style.border + '"><color rgb="FF527082"/></' + edge + ">").join("")
      + "<diagonal/></border>") : 0;
    const format = (cell.type === "date" && (!style.numberFormat || style.numberFormat === "general")) ? "date" : style.numberFormat;
    const decimals = Math.max(0, Math.min(6, style.decimals ?? (format === "percent" ? 0 : 2)));
    const fraction = decimals ? "." + "0".repeat(decimals) : "";
    const pattern = format === "date" ? "yyyy-mm-dd" : format === "currency" ? '"₹"#,##0' + fraction
      : format === "percent" ? "0" + fraction + "%" : format === "number" ? "#,##0" + fraction : undefined;
    const num = pattern ? 164 + indexFor(formats, pattern) : 0;
    const extra = Number(Boolean(style.align || style.wrap));
    const alignment = extra ? "<alignment" + (style.align ? ' horizontal="' + style.align + '"' : "") + (style.wrap ? ' wrapText="1"' : "") + "/>" : "";
    const base = '<xf numFmtId="' + num + '" fontId="' + font + '" fillId="' + fill + '" borderId="' + border + '" xfId="0"';
    const apply = (font ? ' applyFont="1"' : "") + (fill ? ' applyFill="1"' : "") + (border ? ' applyBorder="1"' : "")
      + (num ? ' applyNumberFormat="1"' : "") + (extra ? ' applyAlignment="1"' : "");
    return indexFor(xfRecords, base + apply + (alignment ? ">" + alignment + "</xf>" : "/>"));
  }

  const section = (name: string, records: readonly string[]) => "<" + name + ' count="' + records.length + '">' + records.join("") + "</" + name + ">";
  return {
    id,
    xml: () => XML + '<styleSheet xmlns="' + MAIN + '">'
      + (formats.length ? section("numFmts", formats.map((format, index) => '<numFmt numFmtId="' + (164 + index) + '" formatCode="' + escapeXml(format) + '"/>')) : "")
      + section("fonts", fontRecords) + section("fills", fillRecords) + section("borders", borderRecords)
      + section("cellStyleXfs", ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>']) + section("cellXfs", xfRecords)
      + section("cellStyles", ['<cellStyle name="Normal" xfId="0" builtinId="0"/>']) + "</styleSheet>",
  };
}

function nativeError(value: Extract<OfficeCellValue, { error: string }>) {
  if (value.error === "#CYCLE!") return "#REF!";
  if (value.error === "#FORMULA!") return "#VALUE!";
  if (value.error === "#LIMIT!") return "#NUM!";
  return value.error;
}

function encodeCell(address: string, cell: OfficeCell, evaluated: OfficeCellValue, style: number) {
  const base = '<c r="' + address + '"' + (style ? ' s="' + style + '"' : "");
  const inline = (text: string) => base + ' t="inlineStr"><is><t xml:space="preserve">' + excelText(text) + "</t></is></c>";
  if (cell.type === "blank") return style ? base + "/>" : "";
  if (cell.type === "text") return inline(cell.value);
  if (cell.type === "date") {
    const serial = officeDateSerial(cell.value);
    return serial !== undefined ? base + ' t="n"><v>' + serial + "</v></c>" : inline(cell.value);
  }
  if (cell.type === "number") return base + ' t="n"><v>' + cell.value + "</v></c>";
  if (cell.type === "boolean") return base + ' t="b"><v>' + Number(cell.value) + "</v></c>";
  if (cell.type !== "formula") return "";
  const formula = officeXlsxFormula(cell.formula);
  if (!formula) return inline("=" + cell.formula);
  const value = isOfficeFormulaError(evaluated) ? nativeError(evaluated) : typeof evaluated === "boolean" ? String(Number(evaluated)) : String(evaluated ?? 0);
  const type = isOfficeFormulaError(evaluated) ? "e" : typeof evaluated === "boolean" ? "b" : typeof evaluated === "string" ? "str" : "n";
  return base + ' t="' + type + '"><f>' + escapeXml(formula) + "</f><v>" + excelText(value) + "</v></c>";
}

function viewPane(sheet: OfficeSheet) {
  const columns = sheet.frozenColumns ?? 0;
  if (!sheet.frozenRows && !columns) return "";
  const pane = sheet.frozenRows ? columns ? "bottomRight" : "bottomLeft" : "topRight";
  const anchor = officeAddress(sheet.frozenRows, columns);
  return '<pane state="frozen"' + (columns ? ' xSplit="' + columns + '"' : "")
    + (sheet.frozenRows ? ' ySplit="' + sheet.frozenRows + '"' : "")
    + ' topLeftCell="' + anchor + '" activePane="' + pane + '"/><selection pane="' + pane + '" activeCell="' + anchor + '" sqref="' + anchor + '"/>';
}

function workbookValidations(sheet: OfficeSheet) {
  const items = sheet.validations;
  if (!items?.length) return "";
  const inner = items.map(({ range, rule }) => {
    const reference = officeRangeLabel(range);
    const base = ' allowBlank="1" showErrorMessage="1" sqref="' + reference + '">';
    return rule.kind === "list"
      ? '<dataValidation type="list"' + base + "<formula1>" + escapeXml('"' + rule.options.join(",") + '"') + "</formula1></dataValidation>"
      : '<dataValidation type="decimal" operator="between"' + base + "<formula1>" + rule.minimum + "</formula1><formula2>" + rule.maximum + "</formula2></dataValidation>";
  }).join("");
  return '<dataValidations count="' + items.length + '">' + inner + "</dataValidations>";
}

function property(name: string, size: number, unit: "column" | "row") {
  const value = unit === "column" ? Math.round(((size - 5) / 7) * 256) / 256 : Math.round(size * .75 * 100) / 100;
  return ' ' + name + '="' + Math.max(1, value) + '"';
}

export function createOfficeXlsx(workbook: OfficeWorkbook) {
  const zip = new JSZip();
  const styles = cellStyles();
  const evaluated = evaluateOfficeWorkbook(workbook);
  const relationship = (id: string, type: string, target: string) => '<Relationship Id="' + id + '" Type="' + REL + "/" + type + '" Target="' + target + '"/>';
  const count = workbook.sheets.length;
  const contentType = (name: string, type: string) => '<Override PartName="' + name + '" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.' + type + '+xml"/>';

  zip.file("[Content_Types].xml", XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="' + RELS_TYPE + '"/><Default Extension="xml" ContentType="application/xml"/>'
    + contentType("/xl/workbook.xml", "sheet.main") + contentType("/xl/styles.xml", "styles")
    + workbook.sheets.map((_, index) => contentType("/xl/worksheets/sheet" + (index + 1) + ".xml", "worksheet")).join("") + "</Types>");
  zip.file("_rels/.rels", XML + '<Relationships xmlns="' + OPC + '">' + relationship("rId1", "officeDocument", "xl/workbook.xml") + "</Relationships>");
  zip.file("xl/workbook.xml", XML + '<workbook xmlns="' + MAIN + '" xmlns:r="' + REL + '"><bookViews><workbookView activeTab="0"/></bookViews><sheets>'
    + workbook.sheets.map((sheet, index) => '<sheet name="' + excelText(sheet.name) + '" sheetId="' + (index + 1) + '" r:id="rId' + (index + 1) + '"/>').join("")
    + '</sheets><calcPr calcId="191029" calcMode="auto"/></workbook>');
  zip.file("xl/_rels/workbook.xml.rels", XML + '<Relationships xmlns="' + OPC + '">'
    + workbook.sheets.map((_, index) => relationship("rId" + (index + 1), "worksheet", "worksheets/sheet" + (index + 1) + ".xml")).join("")
    + relationship("rId" + (count + 1), "styles", "styles.xml") + "</Relationships>");

  workbook.sheets.forEach((sheet, index) => {
    const values = evaluated[sheet.id];
    const visible = new Set(getOfficeVisibleRows(sheet, values));
    const cellRows: (string | undefined)[][] = Array.from({ length: sheet.rowCount }, () => []);
    let lastRow = 0;
    let lastColumn = 0;
    for (const [address, cell] of Object.entries(sheet.cells)) {
      const position = parseOfficeAddress(address);
      if (!position || position.row >= sheet.rowCount || position.column >= sheet.columnCount) continue;
      cellRows[position.row][position.column] = encodeCell(address, cell, values[address] ?? null, styles.id(cell));
      lastRow = Math.max(lastRow, position.row);
      lastColumn = Math.max(lastColumn, position.column);
    }
    const cols = Object.entries(sheet.columnWidths).map(([index, size]) => {
      const column = Number(index) + 1;
      return '<col min="' + column + '" max="' + column + '"' + property("width", size, "column") + ' customWidth="1"/>';
    }).join("");
    const rows = cellRows.map((cells, row) => {
      const contents = cells.join("");
      const height = sheet.rowHeights[row];
      if (!contents && !height && visible.has(row)) return "";
      return '<row r="' + (row + 1) + '"' + (height ? property("ht", height, "row") + ' customHeight="1"' : "")
        + (visible.has(row) ? "" : ' hidden="1"') + ">" + contents + "</row>";
    }).join("");
    const pane = viewPane(sheet);
    const filter = sheet.filter;
    const escaped = filter?.query.replace(/[~*?]/gu, "~$&");
    const query = filter?.operator === "contains" ? "*" + escaped + "*" : escaped;
    const autoFilter = filter
      ? '<autoFilter ref="' + officeRangeLabel(filter.range) + '"><filterColumn colId="' + (filter.column - filter.range.left)
        + '"><customFilters><customFilter operator="equal" val="' + excelText(query ?? "") + '"/></customFilters></filterColumn></autoFilter>'
      : "";
    zip.file("xl/worksheets/sheet" + (index + 1) + ".xml", XML + '<worksheet xmlns="' + MAIN + '"><dimension ref="A1:' + officeAddress(lastRow, lastColumn)
      + '"/><sheetViews><sheetView workbookViewId="0">' + pane + "</sheetView></sheetViews>"
      + (cols ? "<cols>" + cols + "</cols>" : "") + "<sheetData>" + rows + "</sheetData>" + autoFilter + workbookValidations(sheet) + "</worksheet>");
  });

  zip.file("xl/styles.xml", styles.xml());
  return zip.generateAsync({ type: "blob", mimeType: XLSX_TYPE, compression: "DEFLATE", compressionOptions: { level: 6 } });
}
