import type { ExcelAcademyCriterion, ExcelAcademyLesson, WordAcademyCriterion, WordAcademyLesson } from "./office-academy";
import {
  evaluateOfficeWorkbook, getOfficeVisibleRows, isOfficeFormulaError, officeAddress, officeFormulaFunction, officeFormulaKey, parseOfficeRange,
  type OfficeCellValue, type OfficeWorkbook,
} from "./spreadsheet";
import { wordDocumentText, type WordBlock, type WordDocumentSnapshot, type WordParagraph, type WordRun, type WordTable } from "./word-pro-model";

export interface OfficeCriterionResult {
  readonly id: string;
  readonly label: string;
  readonly awarded: number;
  readonly points: number;
  readonly feedback?: string;
}

export interface OfficeAssessmentScore {
  readonly points: number;
  readonly maximumPoints: number;
  readonly criteria: readonly OfficeCriterionResult[];
}

type Mark = Pick<OfficeCriterionResult, "id" | "label" | "points">;

function assess<Criterion extends Mark>(
  criteria: readonly Criterion[], check: (criterion: Criterion) => boolean, explain: (criterion: Criterion) => string,
): OfficeAssessmentScore {
  const results = criteria.map(criterion => {
    const passed = check(criterion);
    return {
      id: criterion.id, label: criterion.label, points: criterion.points, awarded: passed ? criterion.points : 0,
      feedback: passed ? undefined : explain(criterion),
    };
  });
  return {
    points: results.reduce((total, result) => total + result.awarded, 0),
    maximumPoints: results.reduce((total, result) => total + result.points, 0),
    criteria: results,
  };
}

const normalizedText = (value: string) => value.normalize("NFC").trim().replace(/\s+/gu, " ");
const sameText = (a: string, b: string) => normalizedText(a) === normalizedText(b);
const paragraphText = (paragraph: WordParagraph) => paragraph.runs.map(run => run.text).join("");

function explainWord(criterion: WordAcademyCriterion): string {
  switch (criterion.kind) {
    case "inline": return criterion.exclusive
      ? "Check that the mark covers the entire target phrase and stops at both ends of it."
      : "Check that every character of the target phrase carries the required formatting.";
    case "paragraph": return "Place the caret inside the requested paragraph and review its paragraph settings.";
    case "heading": return "Select the required heading level in the Style menu for the title paragraph.";
    case "list": return "Check the list type, item order and text inside the list.";
    case "table": return "Check the table dimensions and the text at each required row and column.";
    case "page": return "Review the Page settings in the submitted document.";
    case "text": return criterion.match === "absent" ? "The original text is still present in the document." : "Check the spelling and the paragraph boundaries of the required text.";
  }
}

function allBlocks(blocks: readonly WordBlock[]): WordBlock[] {
  const result: WordBlock[] = [];
  function append(list: readonly WordBlock[]) {
    for (const block of list) {
      result.push(block);
      if (block.kind === "list") block.items.forEach(append);
      else if (block.kind === "table") block.rows.forEach(row => row.forEach(cell => append(cell.blocks)));
    }
  }
  append(blocks);
  return result;
}

function inlineValue(run: WordRun, property: Extract<WordAcademyCriterion, { kind: "inline" }>["property"]) {
  if (property === "fontSize") return run.fontSizePt;
  if (property === "subscript" || property === "superscript") return run.script === property;
  if (property === "bold" || property === "italic" || property === "underline") return run[property] ?? false;
  return run[property];
}

function matchesInline(paragraph: WordParagraph, criterion: Extract<WordAcademyCriterion, { kind: "inline" }>) {
  const text = paragraphText(paragraph);
  // Locate literal substrings first so tone marks and Unicode around a run keep their native positions.
  const target = criterion.text;
  const formatted: { start: number; stop: number; matches: boolean }[] = [];
  let offset = 0;
  for (const run of paragraph.runs) {
    const stop = offset + run.text.length;
    formatted.push({ start: offset, stop, matches: inlineValue(run, criterion.property) === criterion.value });
    offset = stop;
  }
  let start = text.indexOf(target);
  while (target && start >= 0) {
    const end = start + target.length;
    const selected = formatted.filter(run => run.start < end && run.stop > start);
    if (selected.length && selected.every(run => run.matches)
      && (!criterion.exclusive || formatted.every(run => !run.matches || (run.start >= start && run.stop <= end)))) return true;
    start = text.indexOf(target, end);
  }
  return false;
}

function matchesTable(table: WordTable, criterion: Extract<WordAcademyCriterion, { kind: "table" }>, page: WordDocumentSnapshot["page"]) {
  if (table.rows.length !== criterion.rows) return false;
  const grid: (string | undefined)[][] = Array.from({ length: criterion.rows }, () => Array<string | undefined>(criterion.columns).fill(undefined));
  for (const [rowIndex, row] of table.rows.entries()) {
    let column = 0;
    for (const cell of row) {
      while (column < criterion.columns && grid[rowIndex][column] !== undefined) column++;
      if (column + cell.colspan > criterion.columns || rowIndex + cell.rowspan > criterion.rows) return false;
      if (criterion.cells && (cell.colspan !== 1 || cell.rowspan !== 1)) return false;
      const text = wordDocumentText({ blocks: cell.blocks, page });
      for (let rowOffset = 0; rowOffset < cell.rowspan; rowOffset++) {
        for (let columnOffset = 0; columnOffset < cell.colspan; columnOffset++) {
          const index = column + columnOffset;
          if (grid[rowIndex + rowOffset][index] !== undefined) return false;
          grid[rowIndex + rowOffset][index] = text;
        }
      }
      column += cell.colspan;
    }
  }
  return grid.every((row, rowIndex) => row.every((text, columnIndex) =>
    text !== undefined && (!criterion.cells || sameText(text, criterion.cells[rowIndex][columnIndex]))));
}

export function assessOfficeWord(lesson: WordAcademyLesson, snapshot: WordDocumentSnapshot): OfficeAssessmentScore {
  const blocks = allBlocks(snapshot.blocks);
  const paragraphs = blocks.filter((b): b is WordParagraph => b.kind === "paragraph" || b.kind === "heading");
  const paragraphDefaults = { align: "left", indentPt: 0, lineSpacing: 1.15, spaceAfterPt: 0 };
  return assess(lesson.criteria, criterion => {
    switch (criterion.kind) {
      case "page": return sameText(snapshot.page[criterion.property], criterion.value);
      case "heading": return paragraphs.some(block => block.kind === "heading" && block.level === criterion.level && sameText(paragraphText(block), criterion.text));
      case "list": return blocks.some(block => block.kind === "list" && block.ordered === criterion.ordered
        && block.items.length === criterion.items.length
        && block.items.every((child, index) => sameText(wordDocumentText({ blocks: child, page: snapshot.page }), criterion.items[index])));
      case "table": return blocks.some(block => block.kind === "table" && matchesTable(block, criterion, snapshot.page));
      case "paragraph": return paragraphs.some(block => sameText(paragraphText(block), criterion.text)
        && (block[criterion.property] ?? paragraphDefaults[criterion.property]) === criterion.value);
      case "inline": return paragraphs.some(block => matchesInline(block, criterion));
      case "text": {
        const expected = normalizedText(criterion.text);
        if (criterion.paragraphIndex !== undefined) {
          const target = snapshot.blocks[criterion.paragraphIndex];
          return (target?.kind === "paragraph" || target?.kind === "heading") && sameText(paragraphText(target), expected);
        }
        const content = normalizedText(wordDocumentText(snapshot));
        if (criterion.match === "absent") return !content.includes(expected);
        if (criterion.match === "includes") return content.includes(expected);
        return criterion.text.includes("\n") ? content === expected : paragraphs.some(block => sameText(paragraphText(block), expected));
      }
    }
  }, explainWord);
}

function sameCellValue(value: OfficeCellValue | undefined, expected: string | number | boolean) {
  if (typeof value === "number" && typeof expected === "number") {
    return Math.abs(value - expected) <= 1e-9 * Math.max(1, Math.abs(expected));
  }
  if (typeof value === "string" && typeof expected === "string") return value.normalize("NFC") === expected.normalize("NFC");
  return value === expected;
}

export function assessOfficeExcel(lesson: ExcelAcademyLesson, workbook: OfficeWorkbook): OfficeAssessmentScore {
  // The starter sheet retains its first position across edits, including renaming and adding sheets.
  const sheet = workbook.sheets[0];
  const values = sheet ? evaluateOfficeWorkbook(workbook)[sheet.id] : {};
  function matches(criterion: ExcelAcademyCriterion): boolean {
    if (!sheet) return false;
    if (criterion.kind === "sheet") return sheet.name === criterion.name;
    if (criterion.kind === "format") return sheet.cells[criterion.address]?.format?.[criterion.property] === criterion.value;
    if (criterion.kind === "cell") {
      return sameCellValue(values[criterion.address], criterion.value)
        && (!criterion.cellType || sheet.cells[criterion.address]?.type === criterion.cellType);
    }
    if (criterion.kind === "formula") {
      const cell = sheet.cells[criterion.address];
      if (cell?.type !== "formula" || !sameCellValue(values[criterion.address], criterion.value)) return false;
      if (criterion.requiredFunction && officeFormulaFunction(cell.formula) !== criterion.requiredFunction) return false;
      if (criterion.formula) {
        const signature = officeFormulaKey(cell.formula);
        if (signature === undefined || signature !== officeFormulaKey(criterion.formula)) return false;
      }
      return !criterion.probes || criterion.probes.every(probe => {
        const cells = { ...sheet.cells };
        for (const [address, value] of Object.entries(probe.cells)) cells[address] = { type: "number", value };
        const trial = { ...workbook, sheets: [{ ...sheet, cells }, ...workbook.sheets.slice(1)] };
        return sameCellValue(evaluateOfficeWorkbook(trial)[sheet.id][criterion.address], probe.value);
      });
    }
    const range = parseOfficeRange(criterion.range);
    if (!range || range.left !== range.right) return false;
    if (criterion.kind === "row-order") {
      return criterion.values.length === range.bottom - range.top + 1
        && criterion.values.every((value, index) => sameCellValue(values[officeAddress(range.top + index, range.left)], value));
    }
    if (!sheet.filter || sheet.filter.column !== range.left || sheet.filter.range.top >= range.top || sheet.filter.range.bottom < range.bottom) return false;
    const rows = getOfficeVisibleRows(sheet, values).filter(row => row >= range.top && row <= range.bottom).map(row => row + 1);
    return rows.length === criterion.visibleRows.length && rows.every((row, index) => row === criterion.visibleRows[index]);
  }
  function explain(criterion: ExcelAcademyCriterion): string {
    if (criterion.kind === "formula") {
      if (sheet?.cells[criterion.address]?.type !== "formula") return criterion.address + " needs a formula entered with an equals sign.";
      const value = values[criterion.address];
      if (value !== undefined && isOfficeFormulaError(value)) return criterion.address + " evaluated to " + value.error + ". Check its function arguments and references.";
      return sameCellValue(value, criterion.value)
        ? "The value matches. Check that the required cell references drive the result when their values change."
        : "The result in " + criterion.address + " differs from the expected value. Review the referenced cells.";
    }
    if (criterion.kind === "cell") return "Review the value and required data type at " + criterion.address + ".";
    if (criterion.kind === "format") return "Check the selected cell and its formatting at " + criterion.address + ".";
    if (criterion.kind === "row-order") return "Review the sort column, direction and the complete rows in " + criterion.range + ".";
    if (criterion.kind === "filter") return "Review the selected filter column and which records remain visible.";
    return "Check the name of the first worksheet.";
  }
  return assess(lesson.criteria, matches, explain);
}
