import {
  evaluateOfficeFormula,
  isOfficeFormulaError,
  officeAddress,
  officeFormulaDependencies,
  OFFICE_FORMULA_LIMIT,
  OFFICE_MAX_COLUMNS,
  OFFICE_MAX_ROWS,
  offsetOfficeFormula,
  parseOfficeAddress,
  rewriteOfficeFormulaReferences,
  type OfficeAddress,
  type OfficeCellValue,
  type OfficeRange,
} from "./spreadsheet-formula";
import { OfficeAddressSnapshot, type OfficeAddressReader } from "./office-address-snapshot";

export * from "./spreadsheet-formula";

export const OFFICE_COLUMN_WIDTH = 112;
export const OFFICE_ROW_HEIGHT = 34;
export const OFFICE_CELL_TEXT_LIMIT = 8_192;
const MAX_SHEETS = 12;
const DEFAULT_ROWS = 40;
const DEFAULT_COLUMNS = 14;
const CALCULATION_BUDGET = 800_000;
const MS_PER_DAY = 86_400_000;
const DATE_EPOCH = Date.UTC(1899, 11, 31);

export type OfficeCellInput =
  | { readonly type: "blank" }
  | { readonly type: "text" | "date"; readonly value: string }
  | { readonly type: "number"; readonly value: number }
  | { readonly type: "boolean"; readonly value: boolean }
  | { readonly type: "formula"; readonly formula: string };

export interface OfficeCellFormat {
  readonly bold?: boolean;
  readonly italic?: boolean;
  readonly underline?: boolean;
  readonly fontSize?: number;
  readonly color?: string;
  readonly fill?: string;
  readonly border?: "none" | "thin" | "medium" | "double";
  readonly align?: "left" | "center" | "right";
  readonly wrap?: boolean;
  readonly numberFormat?: "general" | "number" | "currency" | "percent" | "date";
  readonly decimals?: number;
}

export type OfficeCell = OfficeCellInput & { readonly format?: OfficeCellFormat };

export interface OfficeSheetFilter {
  readonly range: OfficeRange;
  readonly column: number;
  readonly query: string;
  readonly operator: "equals" | "contains";
}

export interface OfficeSheetSort {
  readonly range: OfficeRange;
  readonly column: number;
  readonly direction: "asc" | "desc";
}

export type OfficeValidationRule =
  | { readonly kind: "list"; readonly options: readonly string[] }
  | { readonly kind: "number"; readonly minimum: number; readonly maximum: number };

export interface OfficeValidation {
  readonly range: OfficeRange;
  readonly rule: OfficeValidationRule;
}

export interface OfficeSheet {
  readonly id: string;
  readonly name: string;
  readonly rowCount: number;
  readonly columnCount: number;
  readonly cells: Readonly<Record<string, OfficeCell>>;
  readonly columnWidths: Readonly<Record<number, number>>;
  readonly rowHeights: Readonly<Record<number, number>>;
  readonly frozenRows: number;
  readonly frozenColumns?: 0 | 1;
  readonly validations?: readonly OfficeValidation[];
  readonly filter?: OfficeSheetFilter;
  readonly sort?: OfficeSheetSort;
}

export interface OfficeWorkbook {
  readonly title: string;
  readonly sheets: readonly OfficeSheet[];
}

const sheetCells = new WeakMap<OfficeSheet, OfficeAddressSnapshot<OfficeCell>>();

export function readOfficeCell(sheet: OfficeSheet, address: string): OfficeCell | undefined {
  const stored = sheetCells.get(sheet);
  return stored ? stored.get(address) : sheet.cells[address];
}

function snapshotCells(sheet: OfficeSheet) {
  const existing = sheetCells.get(sheet);
  if (existing) return existing;
  const snapshot = OfficeAddressSnapshot.from(sheet.cells);
  sheetCells.set(sheet, snapshot);
  return snapshot;
}

function commitCells(sheet: OfficeSheet, snapshot: OfficeAddressSnapshot<OfficeCell>, dimensions?: Pick<OfficeSheet, "rowCount" | "columnCount">): OfficeSheet {
  // Copy sheet metadata without evaluating the previous cells getter. Readers
  // using the public record can still enumerate and structured-clone the sheet.
  const next: OfficeSheet = Object.defineProperties({}, {
    ...Object.getOwnPropertyDescriptors(sheet),
    ...(dimensions && {
      rowCount: { enumerable: true, configurable: true, writable: true, value: dimensions.rowCount },
      columnCount: { enumerable: true, configurable: true, writable: true, value: dimensions.columnCount },
    }),
    cells: { enumerable: true, configurable: true, get: () => snapshot.toRecord() },
  }) as OfficeSheet;
  sheetCells.set(next, snapshot);
  return next;
}

interface WorksheetEdit {
  readonly from: WeakRef<OfficeWorkbook>;
  readonly sheetId: string;
  readonly addresses: readonly string[];
}

// This metadata is local to an immutable workbook revision and never enters a
// workbook export, assessment snapshot or a retained undo chain.
const workbookEdits = new WeakMap<OfficeWorkbook, WorksheetEdit>();

export function getOfficeWorkbookEdit(before: OfficeWorkbook, after: OfficeWorkbook) {
  const forward = workbookEdits.get(after);
  if (forward?.from.deref() === before) return forward;
  const backward = workbookEdits.get(before);
  return backward?.from.deref() === after ? backward : undefined;
}

function editReceipt(before: OfficeWorkbook, after: OfficeWorkbook, sheetId: string, addresses: readonly string[]) {
  if (before !== after) workbookEdits.set(after, { from: new WeakRef(before), sheetId, addresses });
  return after;
}

const EMPTY_CELL = Object.freeze({ type: "blank" } as const);
const sheetKey = (name: string) => name.normalize("NFC").toLowerCase();
const insideSheet = (sheet: OfficeSheet, { row, column }: OfficeAddress) =>
  Number.isInteger(row) && row >= 0 && row < sheet.rowCount
  && Number.isInteger(column) && column >= 0 && column < sheet.columnCount;

export function validOfficeSheetName(name: string): boolean {
  return name.length > 0 && name.length <= 31 && name.trim() === name
    && !/[\[\]:*?/\\\u0000-\u001f]/u.test(name) && !name.startsWith("'") && !name.endsWith("'")
    && sheetKey(name) !== "history";
}

export function normalizeOfficeValidationRule(rule: OfficeValidationRule): OfficeValidationRule | null {
  if (rule.kind === "number") {
    return Number.isFinite(rule.minimum) && Number.isFinite(rule.maximum) && rule.minimum <= rule.maximum ? rule : null;
  }
  const options = [...new Set(rule.options.map(value => value.trim().normalize("NFC")).filter(Boolean))];
  return options.length > 0 && options.length <= 30 && options.join(",").length <= 250
    && options.every(value => !/[,"\r\n\u0000-\u001f]/u.test(value)) ? { kind: "list", options } : null;
}

function includesAddress(range: OfficeRange, at: OfficeAddress) {
  return at.row >= range.top && at.row <= range.bottom && at.column >= range.left && at.column <= range.right;
}

export function getOfficeValidation(sheet: OfficeSheet, at: OfficeAddress) {
  return sheet.validations?.find(item => includesAddress(item.range, at))?.rule;
}

export function validateOfficeCellInput(sheet: OfficeSheet, at: OfficeAddress, input: OfficeCellInput): string | undefined {
  if (input.type === "blank") return undefined;
  const rule = getOfficeValidation(sheet, at);
  if (!rule) return undefined;
  const address = officeAddress(at.row, at.column);
  if (rule.kind === "list") {
    if (input.type === "text" && rule.options.some(option => sheetKey(option) === sheetKey(input.value))) return undefined;
    return address + " requires one of the listed text values.";
  }
  if (input.type === "number" && input.value >= rule.minimum && input.value <= rule.maximum) return undefined;
  return address + " requires a number from " + rule.minimum + " to " + rule.maximum + ".";
}

function splitForReplacement(source: OfficeRange, edited: OfficeRange): OfficeRange[] {
  const top = Math.max(source.top, edited.top);
  const bottom = Math.min(source.bottom, edited.bottom);
  const left = Math.max(source.left, edited.left);
  const right = Math.min(source.right, edited.right);
  if (top > bottom || left > right) return [source];
  return [
    { ...source, bottom: top - 1 }, { ...source, top: bottom + 1 },
    { top, bottom, left: source.left, right: left - 1 }, { top, bottom, left: right + 1, right: source.right },
  ].filter(region => region.top <= region.bottom && region.left <= region.right);
}

export function setOfficeValidation(workbook: OfficeWorkbook, sheetId: string, range: OfficeRange, rule?: OfficeValidationRule) {
  const normalized = rule && normalizeOfficeValidationRule(rule);
  if (rule && !normalized) return workbook;
  const next = replaceSheet(workbook, sheetId, sheet => {
    if (!insideSheet(sheet, { row: range.top, column: range.left }) || !insideSheet(sheet, { row: range.bottom, column: range.right })) return sheet;
    const validations = (sheet.validations ?? []).flatMap(item => splitForReplacement(item.range, range).map(retained => ({ ...item, range: retained })));
    if (normalized) validations.push({ range, rule: normalized });
    return validations.length <= 128 ? { ...sheet, validations } : sheet;
  });
  return editReceipt(workbook, next, sheetId, []);
}

function dateTime(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value) || value < "1900-01-01") return undefined;
  const time = Date.parse(value + "T00:00:00.000Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : undefined;
}

export function officeDateSerial(value: string): number | undefined {
  const time = dateTime(value);
  if (time === undefined) return undefined;
  const days = (time - DATE_EPOCH) / MS_PER_DAY;
  return days + (value >= "1900-03-01" ? 1 : 0);
}

export function officeTodaySerial(date = new Date()): number {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return officeDateSerial(year + "-" + month + "-" + day) ?? 0;
}

export function officeCellInput(value: string | number | boolean): OfficeCellInput {
  if (typeof value === "number") return Number.isFinite(value) ? { type: "number", value } : EMPTY_CELL;
  if (typeof value === "boolean") return { type: "boolean", value };
  const source = value.slice(0, OFFICE_CELL_TEXT_LIMIT).replace(/[\uD800-\uDBFF]$/u, "");
  const trimmed = source.trim();
  if (!source) return EMPTY_CELL;
  if (source.startsWith("'")) return { type: "text", value: source.slice(1) };
  if (trimmed.startsWith("=")) {
    // Keep invalid or too-long input visible as text or a formula error, never execute it.
    return trimmed.length <= OFFICE_FORMULA_LIMIT + 1 ? { type: "formula", formula: trimmed.slice(1) } : { type: "text", value: source };
  }
  if (/^(true|false)$/iu.test(trimmed)) return { type: "boolean", value: trimmed.toUpperCase() === "TRUE" };
  if (dateTime(trimmed) !== undefined) return { type: "date", value: trimmed };
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/u.test(trimmed) && Number.isFinite(Number(trimmed))) {
    return { type: "number", value: Number(trimmed) };
  }
  return { type: "text", value: source };
}

export function officeCellSource(cell: OfficeCell | undefined): string {
  if (!cell || cell.type === "blank") return "";
  if (cell.type === "formula") return "=" + cell.formula;
  if (cell.type === "text") {
    return cell.value.startsWith("'") || officeCellInput(cell.value).type !== "text" ? "'" + cell.value : cell.value;
  }
  if (cell.type === "boolean") return cell.value ? "TRUE" : "FALSE";
  return String(cell.value);
}

function createSheet(id: string, name: string): OfficeSheet {
  return { id, name, rowCount: DEFAULT_ROWS, columnCount: DEFAULT_COLUMNS, cells: {}, columnWidths: {}, rowHeights: {}, frozenRows: 0 };
}

export function createOfficeWorkbook(rows: readonly (readonly (string | number | boolean)[])[] = [], sheetName = "Sheet 1"): OfficeWorkbook {
  const initial = createSheet("sheet-1", validOfficeSheetName(sheetName) ? sheetName : "Sheet 1");
  const cells: Record<string, OfficeCell> = {};
  let columnCount = initial.columnCount;
  rows.slice(0, OFFICE_MAX_ROWS).forEach((values, row) => {
    columnCount = Math.max(columnCount, Math.min(values.length, OFFICE_MAX_COLUMNS));
    values.slice(0, OFFICE_MAX_COLUMNS).forEach((value, column) => {
      const input = officeCellInput(value);
      if (input.type !== "blank") cells[officeAddress(row, column)] = input;
    });
  });
  return { title: "Workbook", sheets: [{ ...initial, cells, columnCount, rowCount: Math.max(initial.rowCount, Math.min(rows.length, OFFICE_MAX_ROWS)) }] };
}

function replaceSheet(workbook: OfficeWorkbook, id: string, transform: (sheet: OfficeSheet) => OfficeSheet): OfficeWorkbook {
  const index = workbook.sheets.findIndex(sheet => sheet.id === id);
  if (index < 0) return workbook;
  const sheet = transform(workbook.sheets[index]);
  if (sheet === workbook.sheets[index]) return workbook;
  const sheets = workbook.sheets.slice();
  sheets[index] = sheet;
  return { ...workbook, sheets };
}

export function addOfficeSheet(workbook: OfficeWorkbook): OfficeWorkbook {
  if (workbook.sheets.length >= MAX_SHEETS) return workbook;
  let index = workbook.sheets.length + 1;
  while (workbook.sheets.some(sheet => sheetKey(sheet.name) === "sheet " + index || sheet.id === "sheet-" + index)) index++;
  return { ...workbook, sheets: [...workbook.sheets, createSheet("sheet-" + index, "Sheet " + index)] };
}

function mapSheetFormulas(sheet: OfficeSheet, transform: (formula: string) => string): OfficeSheet {
  let cells: Record<string, OfficeCell> | undefined;
  for (const [address, cell] of Object.entries(sheet.cells)) {
    if (cell.type !== "formula") continue;
    const formula = transform(cell.formula);
    if (formula !== cell.formula) {
      cells ??= { ...sheet.cells };
      cells[address] = { ...cell, formula };
    }
  }
  return cells ? { ...sheet, cells } : sheet;
}

export function renameOfficeSheet(workbook: OfficeWorkbook, id: string, name: string): OfficeWorkbook {
  const selected = workbook.sheets.find(sheet => sheet.id === id);
  const newName = name.trim();
  if (!selected || selected.name === newName || !validOfficeSheetName(newName)
    || workbook.sheets.some(sheet => sheet.id !== id && sheetKey(sheet.name) === sheetKey(newName))) return workbook;
  return { ...workbook, sheets: workbook.sheets.map(sheet => {
    const renamed = sheet.id === id ? { ...sheet, name: newName } : sheet;
    return mapSheetFormulas(renamed, formula => rewriteOfficeFormulaReferences(formula, ref => ref.sheet !== undefined && sheetKey(ref.sheet) === sheetKey(selected.name)
      ? { ...ref, sheet: newName } : ref));
  }) };
}

export interface OfficeCellEdit extends OfficeAddress { readonly input: OfficeCellInput }

type CellDraft = ReturnType<OfficeAddressSnapshot<OfficeCell>["edit"]>;

function writeCell(cells: CellDraft, address: string, input: OfficeCellInput, format = cells.get(address)?.format) {
  if (input.type === "blank" && !format) cells.delete(address);
  else cells.set(address, { ...input, format });
}

function sameCellInput(cell: OfficeCell | undefined, input: OfficeCellInput) {
  if (!cell) return input.type === "blank";
  if (cell.type !== input.type) return false;
  if (input.type === "blank") return true;
  if (input.type === "formula") return cell.type === "formula" && cell.formula === input.formula;
  return "value" in cell && Object.is(cell.value, input.value);
}

export function setOfficeCells(workbook: OfficeWorkbook, sheetId: string, edits: readonly OfficeCellEdit[]): OfficeWorkbook {
  const addresses = new Set<string>();
  const next = replaceSheet(workbook, sheetId, sheet => {
    if (edits.length === 0) return sheet;
    if (edits.some(edit => insideSheet(sheet, edit) && validateOfficeCellInput(sheet, edit, edit.input))) return sheet;
    let cells: CellDraft | undefined;
    for (const edit of edits) {
      if (!insideSheet(sheet, edit)) continue;
      const address = officeAddress(edit.row, edit.column);
      if (sameCellInput(cells ? cells.get(address) : readOfficeCell(sheet, address), edit.input)) continue;
      cells ??= snapshotCells(sheet).edit();
      writeCell(cells, address, edit.input);
      addresses.add(address);
    }
    return cells ? commitCells(sheet, cells.finish()) : sheet;
  });
  return editReceipt(workbook, next, sheetId, [...addresses]);
}

export function setOfficeCell(workbook: OfficeWorkbook, sheetId: string, address: string, input: OfficeCellInput | string | number | boolean) {
  const location = parseOfficeAddress(address);
  return location ? setOfficeCells(workbook, sheetId, [{ ...location, input: typeof input === "object" ? input : officeCellInput(input) }]) : workbook;
}

export function officeCellsInRange(range: OfficeRange): OfficeAddress[] {
  const addresses: OfficeAddress[] = [];
  for (let row = range.top; row <= range.bottom; row++) {
    for (let column = range.left; column <= range.right; column++) addresses.push({ row, column });
  }
  return addresses;
}

export function pasteOfficeCells(workbook: OfficeWorkbook, sheetId: string, at: OfficeAddress, tsv: string) {
  const addresses: string[] = [];
  const next = replaceSheet(workbook, sheetId, sheet => {
    if (!insideSheet(sheet, at) || tsv.length > 1_000_000) return sheet;
    const lines = tsv.replace(/\r\n?/gu, "\n").replace(/\n$/u, "").split("\n", OFFICE_MAX_ROWS - at.row);
    const cells = snapshotCells(sheet).edit();
    let columnCount = sheet.columnCount;
    let invalid = false;
    lines.forEach((line, offset) => {
      const fields = line.split("\t", OFFICE_MAX_COLUMNS - at.column);
      columnCount = Math.max(columnCount, at.column + fields.length);
      fields.forEach((value, index) => {
        const atCell = { row: at.row + offset, column: at.column + index };
        const address = officeAddress(atCell.row, atCell.column);
        const input = officeCellInput(value);
        if (validateOfficeCellInput(sheet, atCell, input)) invalid = true;
        writeCell(cells, address, input);
        addresses.push(address);
      });
    });
    if (invalid) return sheet;
    return commitCells(sheet, cells.finish(), { columnCount, rowCount: Math.max(sheet.rowCount, at.row + lines.length) });
  });
  return editReceipt(workbook, next, sheetId, addresses);
}

export function setOfficeFormat(workbook: OfficeWorkbook, sheetId: string, range: OfficeRange, patch: Partial<OfficeCellFormat>) {
  const next = replaceSheet(workbook, sheetId, sheet => {
    const cells = snapshotCells(sheet).edit();
    for (const location of officeCellsInRange(range)) {
      if (!insideSheet(sheet, location)) continue;
      const address = officeAddress(location.row, location.column);
      const prior = cells.get(address);
      cells.set(address, { ...(prior ?? EMPTY_CELL), format: { ...prior?.format, ...patch } });
    }
    return commitCells(sheet, cells.finish());
  });
  return editReceipt(workbook, next, sheetId, []);
}

export function officeCellTypeLabel(cell: OfficeCell | undefined) {
  return cell?.type === "blank" || !cell ? "Empty" : cell.type[0].toUpperCase() + cell.type.slice(1);
}

export function setOfficeDimension(workbook: OfficeWorkbook, sheetId: string, axis: "row" | "column", index: number, size: number) {
  if (!Number.isFinite(size) || !Number.isInteger(index)) return workbook;
  const next = replaceSheet(workbook, sheetId, sheet => {
    if (axis === "row" && index >= 0 && index < sheet.rowCount) {
      return { ...sheet, rowHeights: { ...sheet.rowHeights, [index]: Math.max(26, Math.min(180, Math.round(size))) } };
    }
    if (axis === "column" && index >= 0 && index < sheet.columnCount) {
      return { ...sheet, columnWidths: { ...sheet.columnWidths, [index]: Math.max(56, Math.min(360, Math.round(size))) } };
    }
    return sheet;
  });
  return editReceipt(workbook, next, sheetId, []);
}

export function setOfficeFrozenRows(workbook: OfficeWorkbook, sheetId: string, count: number) {
  const next = replaceSheet(workbook, sheetId, sheet => ({ ...sheet, frozenRows: Math.max(0, Math.min(sheet.rowCount - 1, 2, count)) }));
  return editReceipt(workbook, next, sheetId, []);
}

export function setOfficeFrozenColumn(workbook: OfficeWorkbook, sheetId: string, frozen: boolean) {
  const next = replaceSheet(workbook, sheetId, sheet => ({ ...sheet, frozenColumns: frozen && sheet.columnCount > 1 ? 1 : 0 }));
  return editReceipt(workbook, next, sheetId, []);
}

export function changeOfficeAxis(workbook: OfficeWorkbook, sheetId: string, axis: "row" | "column", index: number, change: 1 | -1) {
  const selected = workbook.sheets.find(sheet => sheet.id === sheetId);
  const limit = axis === "row" ? OFFICE_MAX_ROWS : OFFICE_MAX_COLUMNS;
  const count = selected ? axis === "row" ? selected.rowCount : selected.columnCount : 0;
  if (!selected || !Number.isInteger(index) || index < 0 || index >= count + (change > 0 ? 1 : 0)
    || count + change <= 0 || count + change > limit) return workbook;

  function moveIndex(value: number) {
    if (change < 0 && value === index) return undefined;
    return value >= index ? value + change : value;
  }
  function adjustSize(sizes: Readonly<Record<number, number>>) {
    return Object.fromEntries(Object.entries(sizes).flatMap(([old, size]) => {
      const moved = moveIndex(Number(old));
      return moved === undefined ? [] : [[moved, size]];
    }));
  }
  function moveLocation<T extends OfficeAddress>(location: T): T | null {
    const moved = moveIndex(location[axis]);
    return moved === undefined ? null : { ...location, [axis]: moved };
  }

  function moveValidation(item: OfficeValidation): OfficeValidation[] {
    const start = axis === "row" ? "top" : "left";
    const stop = axis === "row" ? "bottom" : "right";
    const first = item.range[start];
    const last = item.range[stop];
    if (change < 0 && first === last && first === index) return [];
    return [{ ...item, range: {
      ...item.range,
      [start]: moveIndex(first) ?? index,
      [stop]: moveIndex(last) ?? index - 1,
    } }];
  }

  return { ...workbook, sheets: workbook.sheets.map(sheet => {
    const target = sheet.id === sheetId;
    let edited = sheet;
    if (target) {
      const cells: Record<string, OfficeCell> = {};
      for (const [address, cell] of Object.entries(sheet.cells)) {
        const location = parseOfficeAddress(address);
        const destination = location && moveLocation(location);
        if (destination) cells[officeAddress(destination.row, destination.column)] = cell;
      }
      const revised = { ...sheet, cells, filter: undefined, sort: undefined, validations: sheet.validations?.flatMap(moveValidation) };
      edited = axis === "row"
        ? { ...revised, rowCount: count + change, rowHeights: adjustSize(sheet.rowHeights), frozenRows: Math.min(sheet.frozenRows, count + change - 1) }
        : { ...revised, columnCount: count + change, columnWidths: adjustSize(sheet.columnWidths), frozenColumns: count + change > 1 ? sheet.frozenColumns : 0 };
    }
    const targetReference = (owner?: string) => owner === undefined ? target : sheetKey(owner) === sheetKey(selected.name);
    return mapSheetFormulas(edited, formula => rewriteOfficeFormulaReferences(formula,
      (ref, owner) => targetReference(owner) ? moveLocation(ref) : ref,
      (first, last) => {
        if (!targetReference(first.sheet)) return [first, last];
        if (change === -1 && first[axis] === index && last[axis] === index) return null;
        const nextFirst = moveLocation(first) ?? { ...first, [axis]: first[axis] < last[axis] ? index : index - 1 };
        const nextLast = moveLocation(last) ?? { ...last, [axis]: first[axis] < last[axis] ? index - 1 : index };
        return [nextFirst, nextLast];
      },
    ));
  }) };
}

export function fillOfficeRange(workbook: OfficeWorkbook, sheetId: string, range: OfficeRange, direction: "down" | "right") {
  const addresses: string[] = [];
  const next = replaceSheet(workbook, sheetId, sheet => {
    const cells = { ...sheet.cells };
    for (const location of officeCellsInRange(range)) {
      const row = direction === "down" ? range.top : location.row;
      const column = direction === "right" ? range.left : location.column;
      if (!insideSheet(sheet, location) || (row === location.row && column === location.column)) continue;
      const source = sheet.cells[officeAddress(row, column)] ?? EMPTY_CELL;
      const address = officeAddress(location.row, location.column);
      if (validateOfficeCellInput(sheet, location, source)) return sheet;
      addresses.push(address);
      if (source.type === "blank" && !("format" in source && source.format)) delete cells[address];
      else cells[address] = source.type === "formula"
        ? { ...source, formula: offsetOfficeFormula(source.formula, location.row - row, location.column - column) }
        : source;
    }
    return { ...sheet, cells };
  });
  return editReceipt(workbook, next, sheetId, addresses);
}

export function extendOfficeFill(workbook: OfficeWorkbook, sheetId: string, source: OfficeRange, destination: OfficeRange) {
  const addresses: string[] = [];
  const next = replaceSheet(workbook, sheetId, sheet => {
    const cells = { ...sheet.cells };
    const height = source.bottom - source.top + 1;
    const width = source.right - source.left + 1;
    const wrap = (value: number, size: number) => (value % size + size) % size;
    for (const location of officeCellsInRange(destination)) {
      if (!insideSheet(sheet, location) || includesAddress(source, location)) continue;
      const row = source.top + wrap(location.row - source.top, height);
      const column = source.left + wrap(location.column - source.left, width);
      const seed = sheet.cells[officeAddress(row, column)] ?? EMPTY_CELL;
      const address = officeAddress(location.row, location.column);
      if (validateOfficeCellInput(sheet, location, seed)) return sheet;
      addresses.push(address);
      if (seed.type === "blank" && !("format" in seed && seed.format)) delete cells[address];
      else cells[address] = seed.type === "formula" ? { ...seed, formula: offsetOfficeFormula(seed.formula, location.row - row, location.column - column) } : seed;
    }
    return addresses.length ? { ...sheet, cells } : sheet;
  });
  return editReceipt(workbook, next, sheetId, addresses);
}

export type OfficeEvaluatedSheet = Readonly<Record<string, OfficeCellValue>>;

/** The lazy dependency traversal shares calculated values for the entire workbook. */
export function evaluateOfficeWorkbook(workbook: OfficeWorkbook, today = officeTodaySerial): Readonly<Record<string, OfficeEvaluatedSheet>> {
  const byName = new Map(workbook.sheets.map(sheet => [sheetKey(sheet.name), sheet]));
  const byId: Record<string, Record<string, OfficeCellValue>> = Object.fromEntries(workbook.sheets.map(sheet => [sheet.id, {}]));
  const visiting = new Set<string>();
  const checking = new Set<string>();
  const inspected = new Map<string, "ok" | "#CYCLE!" | "#LIMIT!">();
  let steps = 0;
  let referenceSteps = 0;
  const day = today();

  // Inspect declared dependencies before evaluating values. Excel rejects a structural
  // cycle even if an aggregate would ignore its value or IF would skip its branch.
  function inspect(sheet: OfficeSheet, key: string): "ok" | "#CYCLE!" | "#LIMIT!" {
    const cell = sheet.cells[key];
    if (cell?.type !== "formula") return "ok";
    const id = sheet.id + ":" + key;
    const prior = inspected.get(id);
    if (prior) return prior;
    if (checking.has(id)) return "#CYCLE!";
    if (checking.size >= 192) return "#LIMIT!";
    checking.add(id);
    let status: "ok" | "#CYCLE!" | "#LIMIT!" = "ok";
    references: for (const { range, sheet: name } of officeFormulaDependencies(cell.formula)) {
      const dependency = name === undefined ? sheet : byName.get(sheetKey(name));
      if (!dependency) continue;
      for (let row = range.top; row <= Math.min(range.bottom, dependency.rowCount - 1); row++) {
        for (let column = range.left; column <= Math.min(range.right, dependency.columnCount - 1); column++) {
          if (++referenceSteps > CALCULATION_BUDGET) { status = "#LIMIT!"; break references; }
          status = inspect(dependency, officeAddress(row, column));
          if (status !== "ok") break references;
        }
      }
    }
    checking.delete(id);
    inspected.set(id, status);
    return status;
  }

  function read(sheet: OfficeSheet, address: OfficeAddress, reference: boolean): OfficeCellValue {
    const key = officeAddress(address.row, address.column);
    const cell = sheet.cells[key];
    if (!cell || cell.type === "blank") return null;
    if (cell.type === "date") return reference ? officeDateSerial(cell.value) ?? { error: "#VALUE!" } : cell.value;
    if (cell.type !== "formula") return cell.value;
    const computed = byId[sheet.id];
    if (Object.hasOwn(computed, key)) return computed[key];
    const dependencyStatus = inspect(sheet, key);
    if (dependencyStatus !== "ok") return computed[key] = { error: dependencyStatus };
    const id = sheet.id + ":" + key;
    if (visiting.has(id)) return { error: "#CYCLE!" };
    if (visiting.size >= 192) return { error: "#LIMIT!" };
    visiting.add(id);
    const value = evaluateOfficeFormula(cell.formula, {
      today: () => day,
      read: (location, name) => {
        const dependency = name === undefined ? sheet : byName.get(sheetKey(name));
        return dependency ? read(dependency, location, true) : { error: "#REF!" };
      },
      consume(amount) {
        steps += amount;
        return steps <= CALCULATION_BUDGET;
      },
    });
    visiting.delete(id);
    computed[key] = value;
    return value;
  }

  for (const sheet of workbook.sheets) {
    for (const key of Object.keys(sheet.cells)) {
      const address = parseOfficeAddress(key);
      if (address) byId[sheet.id][key] = read(sheet, address, false);
    }
  }
  return byId;
}

function compareCells(a: OfficeCellValue, b: OfficeCellValue) {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "en", { numeric: true, sensitivity: "base" });
}

export function sortOfficeRange(workbook: OfficeWorkbook, sheetId: string, sort: OfficeSheetSort) {
  const values = evaluateOfficeWorkbook(workbook)[sheetId];
  return replaceSheet(workbook, sheetId, sheet => {
    const { range, column, direction } = sort;
    if (range.bottom <= range.top || column < range.left || column > range.right) return sheet;
    const missing = (value: OfficeCellValue) => value === null || value === "" || isOfficeFormulaError(value);
    const order = Array.from({ length: range.bottom - range.top }, (_, offset) => range.top + 1 + offset);
    order.sort((a, b) => {
      const left = values[officeAddress(a, column)] ?? null;
      const right = values[officeAddress(b, column)] ?? null;
      if (missing(left) || missing(right)) return Number(missing(left)) - Number(missing(right));
      return compareCells(left, right) * (direction === "asc" ? 1 : -1);
    });
    const cells = { ...sheet.cells };
    let invalidDestination = false;
    order.forEach((source, offset) => {
      const row = range.top + 1 + offset;
      for (let col = range.left; col <= range.right; col++) {
        const from = sheet.cells[officeAddress(source, col)];
        const address = officeAddress(row, col);
        if (from && validateOfficeCellInput(sheet, { row, column: col }, from)) invalidDestination = true;
        if (!from) delete cells[address];
        else cells[address] = from.type === "formula" ? { ...from, formula: offsetOfficeFormula(from.formula, row - source, 0) } : from;
      }
    });
    return invalidDestination ? sheet : { ...sheet, cells, sort };
  });
}

export function setOfficeFilter(workbook: OfficeWorkbook, sheetId: string, filter?: OfficeSheetFilter) {
  const next = replaceSheet(workbook, sheetId, sheet => ({ ...sheet, filter }));
  return editReceipt(workbook, next, sheetId, []);
}

export function getOfficeVisibleRows(sheet: Pick<OfficeSheet, "rowCount" | "filter">, values: OfficeEvaluatedSheet | OfficeAddressReader<OfficeCellValue>): number[] {
  const filter = sheet.filter;
  const get = typeof values.get === "function" ? values.get.bind(values) : (address: string) => (values as OfficeEvaluatedSheet)[address];
  const visible: number[] = [];
  for (let row = 0; row < sheet.rowCount; row++) {
    if (!filter || row <= filter.range.top || row > filter.range.bottom) visible.push(row);
    else {
      const value = get(officeAddress(row, filter.column)) ?? "";
      const text = isOfficeFormulaError(value) ? value.error : String(value);
      const normalized = sheetKey(text);
      const query = sheetKey(filter.query);
      if (filter.operator === "equals" ? normalized === query : normalized.includes(query)) visible.push(row);
    }
  }
  return visible;
}
