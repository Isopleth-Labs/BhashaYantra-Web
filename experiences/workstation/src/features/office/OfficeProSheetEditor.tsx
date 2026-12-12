import { memo, useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { Bold, Filter, Italic, Plus, Redo2, Underline, Undo2 } from "lucide-react";

import {
  addOfficeSheet, changeOfficeAxis, extendOfficeFill, fillOfficeRange, getOfficeValidation, getOfficeVisibleRows, isOfficeFormulaError, normalizeOfficeValidationRule,
  officeAddress, officeCellInput, officeCellSource, officeCellTypeLabel, officeCellsInRange, officeColumnLabel, officeRangeBetween, officeRangeLabel,
  OFFICE_COLUMN_WIDTH, OFFICE_MAX_COLUMNS, OFFICE_MAX_ROWS, OFFICE_ROW_HEIGHT, parseOfficeAddress, parseOfficeRange, pasteOfficeCells, readOfficeCell, renameOfficeSheet,
  setOfficeCell, setOfficeCells, setOfficeDimension, setOfficeFilter, setOfficeFormat, setOfficeFrozenColumn, setOfficeFrozenRows,
  setOfficeValidation, sortOfficeRange, validateOfficeCellInput,
  type OfficeAddress, type OfficeCell, type OfficeCellFormat, type OfficeCellValue, type OfficeRange, type OfficeSheet, type OfficeWorkbook,
} from "@/domain/office/spreadsheet";
import { createOfficeCalculation } from "@/domain/office/office-recalculation";
import type { OfficeAddressReader } from "@/domain/office/office-address-snapshot";

import "./office-pro-sheet.css";

const FIRST = { row: 0, column: 0 };
const HISTORY_LIMIT = 24;
const NUMBER_FORMATS = ["general", "number", "currency", "percent", "date"] as const;
const SHEET_TOOLS = ["Cell", "Data", "Validation", "Worksheet"] as const;
const CLIPBOARD_LIMIT = 1_000_000;
const DATE_ORIGIN = Date.UTC(1899, 11, 31);
const MS_PER_DAY = 86_400_000;
const SHEET_HEADER_HEIGHT = 32;
const GRID_VIEW_WINDOW = 690;
const EMPTY_VALUES: OfficeAddressReader<OfficeCellValue> = { get: () => undefined };
const numberFormatter = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 12, useGrouping: false });

function formatCell(value: OfficeCellValue, format?: OfficeCellFormat) {
  if (value === null) return "";
  if (isOfficeFormulaError(value)) return value.error;
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (typeof value !== "number") return value;
  const decimals = format?.decimals;
  switch (format?.numberFormat) {
    case "date": {
      if (Math.floor(value) === 60) return "1900-02-29";
      const time = DATE_ORIGIN + (Math.floor(value) - Number(value >= 61)) * MS_PER_DAY;
      return Number.isFinite(time) && time >= DATE_ORIGIN && time <= Date.UTC(9999, 11, 31) ? new Date(time).toISOString().slice(0, 10) : "#NUM!";
    }
    case "currency": return new Intl.NumberFormat("en-IN", { currency: "INR", style: "currency", maximumFractionDigits: decimals ?? 2, minimumFractionDigits: decimals ?? 2 }).format(value);
    case "percent": return new Intl.NumberFormat("en-IN", { style: "percent", maximumFractionDigits: decimals ?? 2, minimumFractionDigits: decimals ?? 0 }).format(value);
    case "number": return value.toLocaleString("en-IN", { maximumFractionDigits: decimals ?? 2, minimumFractionDigits: decimals ?? 2 });
    default: return numberFormatter.format(value);
  }
}

function cellStyle(cell: OfficeCell | undefined, computed: OfficeCellValue, columnWidth: number): CSSProperties {
  const format = cell?.format;
  return {
    width: columnWidth,
    fontWeight: format?.bold ? 700 : undefined,
    fontStyle: format?.italic ? "italic" : undefined,
    fontSize: format?.fontSize ? format.fontSize + "pt" : undefined,
    textDecoration: format?.underline ? "underline" : undefined,
    color: format?.color,
    backgroundColor: format?.fill,
    textAlign: format?.align ?? (typeof computed === "number" ? "right" : "left"),
    whiteSpace: format?.wrap ? "pre-wrap" : undefined,
    boxShadow: format?.border && format.border !== "none" ? "inset 0 0 0 " + (format.border === "thin" ? 1 : 2) + "px #527082" : undefined,
    borderStyle: format?.border === "double" ? "double" : undefined,
  };
}

interface Edit {
  readonly target: "cell" | "formula";
  readonly address: OfficeAddress;
  readonly value: string;
}

function sheetRowGeometry(visibleRows: readonly number[], heights: OfficeSheet["rowHeights"], frozenRows: number) {
  const offsets = [0];
  const indexes = new Map<number, number>();
  let frozenCount = 0;
  visibleRows.forEach((row, index) => {
    indexes.set(row, index);
    offsets.push(offsets[index] + (heights[row] ?? OFFICE_ROW_HEIGHT));
    if (row < frozenRows) frozenCount++;
  });
  return { offsets, indexes, frozenCount };
}

function firstOffsetAfter(offsets: readonly number[], position: number) {
  let low = 0;
  let high = offsets.length;
  while (low < high) {
    const midpoint = (low + high) >>> 1;
    if (offsets[midpoint] <= position) low = midpoint + 1;
    else high = midpoint;
  }
  return low;
}

const WorksheetCell = memo(function WorksheetCell({
  id, address, column, active, selected, frozen, fillHandle, fillPreview, width, height, cell, value, editor,
}: {
  id: string; address: string; column: number; active: boolean; selected: boolean; frozen: boolean; fillHandle: boolean; fillPreview: boolean;
  width: number; height: number; cell?: OfficeCell; value: OfficeCellValue; editor?: ReactNode;
}) {
  const display = formatCell(value, cell?.format);
  return <td role="gridcell" id={id} aria-colindex={column + 2} aria-selected={selected}
    aria-label={display ? address + ": " + display : address} data-cell={address} data-active={active || undefined}
    data-frozen-column={frozen || undefined} data-fill-preview={fillPreview || undefined}
    style={cellStyle(cell, value, width)}>
    {editor ?? <span style={cell?.format?.wrap ? { maxHeight: height - 3 } : undefined}
      className={isOfficeFormulaError(value) ? "office-cell-error" : undefined}>{display}</span>}
    {fillHandle && <span data-fill-handle aria-hidden="true" title="Drag to fill the selection" />}
  </td>;
});

type RowProps = {
  id: string; row: number; height: number; top: number; frozen: boolean; freezeColumn: boolean;
  widths: readonly number[]; activeColumn: number; selectionLeft: number; selectionRight: number;
  previewLeft: number; previewRight: number; fillColumn: number;
  cells: readonly (OfficeCell | undefined)[]; values: readonly OfficeCellValue[]; editing?: string; editor?: ReactNode;
};

const WorksheetRow = memo(function WorksheetRow({
  id, row, height, top, frozen, freezeColumn, widths, activeColumn,
  selectionLeft, selectionRight, previewLeft, previewRight, fillColumn, cells, values, editing, editor,
}: RowProps) {
  return <tr role="row" aria-rowindex={row + 2} className={frozen ? "office-sheet-frozen" : undefined}
    style={{ height, "--office-freeze-top": top + "px" } as CSSProperties}>
    <th scope="row" role="rowheader" aria-colindex={1}>{row + 1}</th>
    {widths.map((width, column) => {
      const address = officeAddress(row, column);
      const selected = column >= selectionLeft && column <= selectionRight;
      return <WorksheetCell key={column} id={id + "-cell-" + row + "-" + column} address={address}
        column={column} width={width} height={height} active={column === activeColumn} selected={selected}
        frozen={freezeColumn && column === 0} fillHandle={column === fillColumn}
        fillPreview={!selected && column >= previewLeft && column <= previewRight}
        cell={cells[column]} value={values[column]} editor={editing === address ? editor : undefined} />;
    })}
  </tr>;
}, (before, after) => {
  if (before.id !== after.id || before.row !== after.row || before.height !== after.height || before.top !== after.top
    || before.frozen !== after.frozen || before.freezeColumn !== after.freezeColumn || before.widths !== after.widths
    || before.activeColumn !== after.activeColumn || before.selectionLeft !== after.selectionLeft || before.selectionRight !== after.selectionRight
    || before.previewLeft !== after.previewLeft || before.previewRight !== after.previewRight || before.fillColumn !== after.fillColumn
    || before.editing !== after.editing || before.editor !== after.editor) return false;
  return after.cells.every((cell, column) => before.cells[column] === cell && Object.is(before.values[column], after.values[column]));
});

const WorksheetRows = memo(function WorksheetRows({
  id, visibleRows, offsets, indexes, frozenCount, first, end, widths, activeRow, activeColumn, range, readCell, readValue, editing, editor,
  freezeColumn, allowFill, fillPreview,
}: {
  id: string; visibleRows: readonly number[]; offsets: readonly number[]; frozenCount: number; first: number; end: number;
  indexes: ReadonlyMap<number, number>;
  widths: readonly number[]; activeRow: number; activeColumn: number; range: OfficeRange;
  readCell: (address: string) => OfficeCell | undefined;
  readValue: (address: string) => OfficeCellValue | undefined;
  editing?: string; editor?: ReactNode;
  freezeColumn: boolean; allowFill: boolean; fillPreview: OfficeRange | null;
}) {
  const editorRow = editing ? parseOfficeAddress(editing)?.row : undefined;
  function rowAt(index: number) {
    const row = visibleRows[index];
    const rowCells: (OfficeCell | undefined)[] = [];
    const rowValues: OfficeCellValue[] = [];
    for (let column = 0; column < widths.length; column++) {
      const address = officeAddress(row, column);
      rowCells.push(readCell(address));
      rowValues.push(readValue(address) ?? null);
    }
    const selected = range.top <= row && row <= range.bottom;
    const preview = fillPreview && fillPreview.top <= row && row <= fillPreview.bottom ? fillPreview : null;
    return <WorksheetRow key={row} id={id} row={row} widths={widths} height={offsets[index + 1] - offsets[index]}
      top={SHEET_HEADER_HEIGHT + offsets[index]} frozen={index < frozenCount} freezeColumn={freezeColumn}
      activeColumn={row === activeRow ? activeColumn : -1}
      selectionLeft={selected ? range.left : -1} selectionRight={selected ? range.right : -1}
      previewLeft={preview?.left ?? -1} previewRight={preview?.right ?? -1}
      fillColumn={allowFill && row === range.bottom ? range.right : -1}
      cells={rowCells} values={rowValues} editing={row === editorRow ? editing : undefined}
      editor={row === editorRow ? editor : undefined} />;
  }
  // Keep the native input in its logical row while wheel scrolling. A flat
  // keyed row list lets React retain its focus, selection and composition.
  const editorIndex = editorRow === undefined ? undefined : indexes.get(editorRow);
  const children: ReactNode[] = [];
  function appendGap(start: number, stop: number) {
    if (start >= stop) return;
    children.push(<tr key={"gap-" + start} aria-hidden="true"><td className="office-grid-spacer"
      colSpan={widths.length + 1} style={{ height: offsets[stop] - offsets[start] }} /></tr>);
  }
  function appendGapWithEditor(start: number, stop: number) {
    if (editorIndex === undefined || editorIndex < start || editorIndex >= stop) {
      appendGap(start, stop);
      return;
    }
    appendGap(start, editorIndex);
    children.push(rowAt(editorIndex));
    appendGap(editorIndex + 1, stop);
  }
  for (let index = 0; index < frozenCount; index++) children.push(rowAt(index));
  appendGapWithEditor(frozenCount, first);
  for (let index = first; index < end; index++) children.push(rowAt(index));
  appendGapWithEditor(end, visibleRows.length);
  return <tbody>{children}</tbody>;
});

function fillDestination(selection: OfficeRange, point: OfficeAddress) {
  const vertical = Math.max(selection.top - point.row, point.row - selection.bottom, 0);
  const horizontal = Math.max(selection.left - point.column, point.column - selection.right, 0);
  if (vertical === 0 && horizontal === 0) return null;
  return vertical >= horizontal
    ? { ...selection, top: Math.min(point.row, selection.top), bottom: Math.max(point.row, selection.bottom) }
    : { ...selection, left: Math.min(point.column, selection.left), right: Math.max(point.column, selection.right) };
}

function useWorksheetView(sheet: OfficeSheet, values: OfficeAddressReader<OfficeCellValue>, active: OfficeAddress, anchor: OfficeAddress) {
  const { row: activeRow, column: activeColumn } = active;
  const { row: anchorRow, column: anchorColumn } = anchor;
  const { rowCount, columnCount, rowHeights, columnWidths, frozenRows, filter } = sheet;
  const range = useMemo(() => officeRangeBetween(
    { row: Math.min(anchorRow, rowCount - 1), column: Math.min(anchorColumn, columnCount - 1) },
    { row: activeRow, column: activeColumn },
  ), [activeRow, activeColumn, anchorRow, anchorColumn, rowCount, columnCount]);
  const filterValues = filter ? values : EMPTY_VALUES;
  const visibleRows = useMemo(() => getOfficeVisibleRows({ rowCount, filter }, filterValues), [rowCount, filter, filterValues]);
  const geometry = useMemo(() => sheetRowGeometry(visibleRows, rowHeights, frozenRows), [visibleRows, rowHeights, frozenRows]);
  const widths = useMemo(() => Array.from({ length: columnCount }, (_, col) => columnWidths[col] ?? OFFICE_COLUMN_WIDTH), [columnCount, columnWidths]);
  return { range, visibleRows, geometry, widths };
}

interface WorksheetEditingProps {
  readonly onChange: (workbook: OfficeWorkbook) => void;
  readonly readOnly?: boolean;
}

export function OfficeProSheetEditor({ workbook, ...props }: WorksheetEditingProps & {
  readonly workbook: OfficeWorkbook;
}) {
  return <Worksheet readWorkbook={() => workbook} {...props} />;
}

export function OfficeProSheetRun({ initial, onCommit }: {
  readonly initial: OfficeWorkbook;
  readonly onCommit: (workbook: OfficeWorkbook) => boolean;
}) {
  // Keep immutable revisions local to the editor. The attempt can accept or
  // reject each revision without republishing the Office catalog state.
  const [readWorkbook, setReader] = useState(() => () => initial);
  return <Worksheet readWorkbook={readWorkbook} onChange={next => {
    if (onCommit(next)) setReader(() => () => next);
  }} />;
}

function Worksheet({ readWorkbook, onChange, readOnly = false }: WorksheetEditingProps & {
  readonly readWorkbook: () => OfficeWorkbook;
}) {
  const workbook = readWorkbook();
  const id = useId();
  const [sheetId, setSheetId] = useState(workbook.sheets[0].id);
  const sheet = workbook.sheets.find(item => item.id === sheetId) ?? workbook.sheets[0];
  const [activeCell, setActiveCell] = useState<OfficeAddress>(FIRST);
  const active = { row: Math.min(activeCell.row, sheet.rowCount - 1), column: Math.min(activeCell.column, sheet.columnCount - 1) };
  const [anchor, setAnchor] = useState<OfficeAddress>(FIRST);
  const { row: activeRow, column: activeColumn } = active;
  const [tool, setTool] = useState<typeof SHEET_TOOLS[number]>("Cell");
  const [edit, setEdit] = useState<Edit | null>(null);
  const editRef = useRef<Edit | null>(null);
  const [nameDraft, setNameDraft] = useState<string>();
  const [column, setColumn] = useState<number>();
  const [filterQuery, setFilterQuery] = useState("");
  const [filterOperator, setFilterOperator] = useState<"equals" | "contains">("equals");
  const [validationType, setValidationType] = useState<"list" | "number">("list");
  const [validationOptions, setValidationOptions] = useState("");
  const [validationStart, setValidationStart] = useState("");
  const [validationEnd, setValidationEnd] = useState("");
  const [fillPreview, setFillPreview] = useState<OfficeRange | null>(null);
  const fillPointer = useRef<{ readonly pointer: number; readonly selection: OfficeRange; readonly destination: OfficeRange | null } | null>(null);
  const [status, setStatus] = useState("");
  const [scrollTop, setScrollTop] = useState(0);
  const grid = useRef<HTMLDivElement>(null);
  const inline = useRef<HTMLInputElement>(null);
  const [history, setHistory] = useState<{ readonly past: readonly OfficeWorkbook[]; readonly future: readonly OfficeWorkbook[] }>({ past: [], future: [] });
  const [calculation] = useState(createOfficeCalculation);
  const values = useMemo(() => calculation.readSheet(workbook, sheet.id), [calculation, workbook, sheet.id]);
  const readCell = useCallback((address: string) => readOfficeCell(sheet, address), [sheet]);
  const readValue = useCallback((address: string) => values.get(address), [values]);
  const { range, visibleRows, geometry, widths } = useWorksheetView(sheet, values, active, anchor);
  const currentAddress = officeAddress(active.row, active.column);
  const activeInput = readOfficeCell(sheet, currentAddress);
  const activeValidation = getOfficeValidation(sheet, active);
  const format = activeInput?.format;
  const rangeLabel = officeRangeLabel(range);
  const rowHeight = (row: number) => sheet.rowHeights[row] ?? OFFICE_ROW_HEIGHT;
  const gridWidth = widths.reduce((sum, width) => sum + width, 48);
  const { offsets, indexes, frozenCount } = geometry;
  const first = Math.min(visibleRows.length, Math.max(frozenCount, firstOffsetAfter(offsets, scrollTop - 136) - 1));
  const end = Math.min(visibleRows.length, Math.max(first, firstOffsetAfter(offsets, scrollTop + GRID_VIEW_WINDOW + 204)));

  function track(next: OfficeWorkbook) {
    if (readOnly || next === workbook) return;
    setHistory(current => ({ past: [...current.past.slice(1 - HISTORY_LIMIT), workbook], future: [] }));
    onChange(next);
  }

  function revert(direction: "undo" | "redo") {
    if (readOnly) return;
    const previous = (direction === "undo" ? history.past : history.future).at(-1);
    if (!previous) return;
    setHistory(direction === "undo"
      ? { past: history.past.slice(0, -1), future: [...history.future, workbook] }
      : { past: [...history.past, workbook], future: history.future.slice(0, -1) });
    onChange(previous);
    setStatus(direction === "undo" ? "Change undone" : "Change restored");
  }

  function bringIntoView(address: OfficeAddress) {
    const scroller = grid.current;
    if (!scroller) return;
    const visibleIndex = indexes.get(address.row);
    if (visibleIndex !== undefined && visibleIndex >= frozenCount) {
      const top = SHEET_HEADER_HEIGHT + offsets[visibleIndex];
      const frozenHeight = SHEET_HEADER_HEIGHT + offsets[frozenCount];
      if (top < scroller.scrollTop + frozenHeight) scroller.scrollTop = top - frozenHeight;
      else if (top + rowHeight(address.row) > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = top + rowHeight(address.row) - scroller.clientHeight;
    }
    if (address.column > 0 || !sheet.frozenColumns) {
      const left = widths.slice(0, address.column).reduce((sum, width) => sum + width, 48);
      const frozenWidth = 48 + (sheet.frozenColumns ? widths[0] : 0);
      if (left < scroller.scrollLeft + frozenWidth) scroller.scrollLeft = left - frozenWidth;
      else if (left + widths[address.column] > scroller.scrollLeft + scroller.clientWidth) scroller.scrollLeft = left + widths[address.column] - scroller.clientWidth;
    }
  }

  function select(address: OfficeAddress, extend = false, reveal = false) {
    setActiveCell(address);
    if (!extend) setAnchor(address);
    setNameDraft(undefined);
    if (reveal) bringIntoView(address);
  }

  function move(rowDelta: number, columnDelta: number, extend = false) {
    const current = indexes.get(active.row) ?? -1;
    const rowIndex = Math.min(visibleRows.length - 1, Math.max(0, current < 0 ? 0 : current + rowDelta));
    select({ row: visibleRows[rowIndex] ?? active.row, column: Math.max(0, Math.min(sheet.columnCount - 1, active.column + columnDelta)) }, extend, true);
  }

  function updateDraft(next: Edit | null) {
    editRef.current = next;
    setEdit(next);
  }

  function begin(target: Edit["target"], value = officeCellSource(activeInput)) {
    if (!readOnly) updateDraft({ address: active, target, value });
  }

  function commit() {
    const current = editRef.current;
    if (!current) return;
    updateDraft(null);
    const address = officeAddress(current.address.row, current.address.column);
    if (officeCellSource(readOfficeCell(sheet, address)) === current.value) return;
    const input = officeCellInput(current.value);
    const invalid = validateOfficeCellInput(sheet, current.address, input);
    if (invalid) { setStatus(invalid); return; }
    setStatus("");
    track(setOfficeCell(workbook, sheet.id, address, input));
  }

  function editKeys(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      updateDraft(null);
      grid.current?.focus({ preventScroll: true });
    } else if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      commit();
      move(event.key === "Enter" ? (event.shiftKey ? -1 : 1) : 0, event.key === "Tab" ? (event.shiftKey ? -1 : 1) : 0);
      grid.current?.focus({ preventScroll: true });
    }
  }

  useLayoutEffect(() => {
    if (edit?.target === "cell" && document.activeElement !== inline.current) {
      inline.current?.focus({ preventScroll: true });
      inline.current?.setSelectionRange(edit.value.length, edit.value.length);
    }
  }, [edit]);

  function gridKeys(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || event.nativeEvent.isComposing) return;
    const key = event.key;
    const command = event.ctrlKey || event.metaKey;
    if (command && (key.toLowerCase() === "z" || key.toLowerCase() === "y")) {
      event.preventDefault();
      revert(key.toLowerCase() === "y" || event.shiftKey ? "redo" : "undo");
      return;
    }
    if (key.startsWith("Arrow")) {
      event.preventDefault();
      move(key === "ArrowUp" ? -1 : key === "ArrowDown" ? 1 : 0, key === "ArrowLeft" ? -1 : key === "ArrowRight" ? 1 : 0, event.shiftKey);
    } else if (key === "Enter" || key === "F2") {
      event.preventDefault();
      begin("cell");
    } else if (key === "Delete" || key === "Backspace") {
      event.preventDefault();
      track(setOfficeCells(workbook, sheet.id, officeCellsInRange(range).map(location => ({ ...location, input: { type: "blank" } }))));
    } else if (!command && !event.altKey && key.length === 1) {
      event.preventDefault();
      begin("cell", key);
    }
  }

  function copy(event: ClipboardEvent<HTMLDivElement>, cut = false) {
    if (event.target !== event.currentTarget || (cut && readOnly)) return;
    const lines: string[] = [];
    let bytes = 0;
    event.preventDefault();
    for (let row = range.top; row <= range.bottom; row++) {
      const fields: string[] = [];
      for (let col = range.left; col <= range.right; col++) {
        const source = officeCellSource(readOfficeCell(sheet, officeAddress(row, col))).replace(/[\t\r\n]/gu, " ");
        bytes += source.length + 1;
        if (bytes > CLIPBOARD_LIMIT) { setStatus("This selection is too large to copy."); return; }
        fields.push(source);
      }
      lines.push(fields.join("\t"));
    }
    event.clipboardData.setData("text/plain", lines.join("\n"));
    if (cut) track(setOfficeCells(workbook, sheet.id, officeCellsInRange(range).map(location => ({ ...location, input: { type: "blank" } }))));
    setStatus((cut ? "Cut " : "Copied ") + rangeLabel);
  }

  function paste(event: ClipboardEvent<HTMLDivElement>) {
    if (readOnly || event.target !== event.currentTarget) return;
    event.preventDefault();
    const text = event.clipboardData.getData("text/plain");
    if (!text) return;
    if (text.length > CLIPBOARD_LIMIT) { setStatus("Paste a smaller range."); return; }
    const next = pasteOfficeCells(workbook, sheet.id, { row: range.top, column: range.left }, text);
    track(next);
    setStatus(next === workbook ? "Paste exceeds worksheet limits or contains an invalid value." : "Pasted at " + officeAddress(range.top, range.left));
  }

  function applyName(value: string) {
    const next = parseOfficeRange(value);
    if (!next || next.bottom >= sheet.rowCount || next.right >= sheet.columnCount) { setStatus("Enter a cell or range within this worksheet."); return; }
    select({ row: next.bottom, column: next.right }, true, true);
    setAnchor({ row: next.top, column: next.left });
    grid.current?.focus({ preventScroll: true });
    setStatus("");
  }

  function applyFormat(patch: Partial<OfficeCellFormat>) {
    track(setOfficeFormat(workbook, sheet.id, range, patch));
  }

  let dataRange = range;
  if (tool === "Data" && rangeLabel === currentAddress) {
    let bottom = 1;
    let right = active.column;
    for (const [address, input] of Object.entries(sheet.cells)) {
      if (input.type === "blank") continue;
      const location = parseOfficeAddress(address);
      if (location) { bottom = Math.max(bottom, location.row); right = Math.max(right, location.column); }
    }
    dataRange = { top: 0, left: 0, bottom: Math.min(sheet.rowCount - 1, bottom), right };
  }
  const dataColumn = column !== undefined && column >= dataRange.left && column <= dataRange.right ? column : Math.min(dataRange.right, Math.max(dataRange.left, active.column));
  const nameId = (row: number, col: number) => id + "-cell-" + row + "-" + col;
  const focusedRow = indexes.get(activeRow);
  const visibleActive = focusedRow !== undefined && (focusedRow < frozenCount || (focusedRow >= first && focusedRow < end));
  const focusSheet = (nextId: string) => {
    setSheetId(nextId); setActiveCell(FIRST); setAnchor(FIRST); setNameDraft(undefined); setStatus(""); setColumn(undefined); setFilterQuery("");
    grid.current?.scrollTo(0, 0);
  };

  function selectByPointer(event: MouseEvent<HTMLDivElement>) {
    const target = event.target;
    if (!(target instanceof Element) || target.closest("input, [data-fill-handle]")) return;
    const address = target.closest<HTMLElement>("[data-cell]")?.dataset.cell;
    const position = address && parseOfficeAddress(address);
    if (!position) return;
    select(position, event.shiftKey);
    grid.current?.focus({ preventScroll: true });
    if (event.type === "dblclick" && !readOnly) updateDraft({ target: "cell", address: position, value: officeCellSource(readOfficeCell(sheet, address)) });
  }

  function startFill(event: PointerEvent<HTMLDivElement>) {
    if (readOnly || event.button !== 0 || !(event.target instanceof Element) || !event.target.closest("[data-fill-handle]")) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    fillPointer.current = { pointer: event.pointerId, selection: { ...range }, destination: null };
  }

  function previewFill(event: PointerEvent<HTMLDivElement>) {
    const fill = fillPointer.current;
    if (!fill || fill.pointer !== event.pointerId) return;
    const hovered = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-cell]");
    if (!hovered?.dataset.cell || !event.currentTarget.contains(hovered)) return;
    const position = parseOfficeAddress(hovered.dataset.cell);
    if (!position) return;
    const destination = fillDestination(fill.selection, position);
    fillPointer.current = { ...fill, destination };
    setFillPreview(old => old && destination && officeRangeLabel(old) === officeRangeLabel(destination) ? old : destination);
  }

  function endFill(event: PointerEvent<HTMLDivElement>) {
    const fill = fillPointer.current;
    if (!fill || fill.pointer !== event.pointerId) return;
    fillPointer.current = null;
    setFillPreview(null);
    if (event.type !== "pointerup" || !fill.destination || readOnly) return;
    const next = extendOfficeFill(workbook, sheet.id, fill.selection, fill.destination);
    track(next);
    setStatus(next === workbook ? "Fill blocked by cell validation." : "Filled " + officeRangeLabel(fill.destination));
  }

  function applyValidation() {
    const rule = validationType === "list" ? normalizeOfficeValidationRule({ kind: "list", options: validationOptions.split(",") })
      : validationStart.trim() && validationEnd.trim()
        ? normalizeOfficeValidationRule({ kind: "number", minimum: Number(validationStart), maximum: Number(validationEnd) }) : null;
    if (!rule) { setStatus("Enter valid choices or an ordered numeric range."); return; }
    const next = setOfficeValidation(workbook, sheet.id, range, rule);
    track(next);
    setStatus(next === workbook ? "Worksheet validation limit reached." : "Validation applied to " + rangeLabel);
  }
  const inlineAddress = edit?.target === "cell" ? officeAddress(edit.address.row, edit.address.column) : undefined;
  const inlineEditor = inlineAddress && edit ? <input ref={inline} aria-label={"Edit " + inlineAddress} maxLength={8192} value={edit.value}
    onChange={event => updateDraft({ ...edit, value: event.target.value })} onKeyDown={editKeys} onBlur={commit} /> : undefined;

  return <section className="office-pro-editor office-pro-sheet" aria-label="Spreadsheet editor">
    <div className="office-editor-top">
      <div className="office-editor-tabs" aria-label="Spreadsheet commands">
        {SHEET_TOOLS.map(tab => <button key={tab} type="button" aria-pressed={tool === tab} onClick={() => setTool(tab)}>{tab}</button>)}
      </div>
      <div className="office-editor-actions">
        <button aria-label="Undo" title="Undo" type="button" disabled={readOnly || !history.past.length} onClick={() => revert("undo")}><Undo2 /></button>
        <button aria-label="Redo" title="Redo" type="button" disabled={readOnly || !history.future.length} onClick={() => revert("redo")}><Redo2 /></button>
      </div>
    </div>
    <fieldset className="office-editor-tools" aria-label={tool + " tools"} disabled={readOnly}>
      {tool === "Cell" && <>
        <div className="office-format-buttons">
          {([["bold", "Bold", Bold], ["italic", "Italic", Italic], ["underline", "Underline", Underline]] as const).map(([property, label, Icon]) =>
            <button type="button" key={property} aria-label={label} title={label} aria-pressed={Boolean(format?.[property])} onClick={() => applyFormat({ [property]: !format?.[property] })}><Icon /></button>)}
        </div>
        <label>Size<select aria-label="Cell font size" value={format?.fontSize ?? 11} onChange={event => applyFormat({ fontSize: Number(event.target.value) })}>{[9, 10, 11, 12, 14, 16, 18, 24].map(value => <option key={value} value={value}>{value} pt</option>)}</select></label>
        <label>Alignment<select aria-label="Cell alignment" value={format?.align ?? ""} onChange={event => applyFormat({ align: (event.target.value || undefined) as OfficeCellFormat["align"] })}><option value="">Automatic</option><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></label>
        <label>Number format<select aria-label="Number format" value={format?.numberFormat ?? "general"} onChange={event => applyFormat({ numberFormat: event.target.value as OfficeCellFormat["numberFormat"] })}>{NUMBER_FORMATS.map(value => <option key={value} value={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}</select></label>
        <label>Decimals<select aria-label="Decimals" value={format?.decimals ?? ""} onChange={event => applyFormat({ decimals: event.target.value === "" ? undefined : Number(event.target.value) })}><option value="">Auto</option>{[0, 1, 2, 3, 4, 5, 6].map(value => <option key={value}>{value}</option>)}</select></label>
        <label>Border<select aria-label="Cell border" value={format?.border ?? "none"} onChange={event => applyFormat({ border: event.target.value as OfficeCellFormat["border"] })}><option value="none">None</option><option value="thin">Thin grid</option><option value="medium">Medium grid</option><option value="double">Double grid</option></select></label>
        <label>Text colour<input type="color" value={format?.color ?? "#202833"} onChange={event => applyFormat({ color: event.target.value.toUpperCase() })} /></label>
        <label>Fill<input type="color" value={format?.fill ?? "#FFFFFF"} onChange={event => applyFormat({ fill: event.target.value.toUpperCase() })} /></label>
        <button type="button" aria-pressed={Boolean(format?.wrap)} onClick={() => applyFormat({ wrap: !format?.wrap })}>Wrap</button>
      </>}
      {tool === "Data" && <>
        <label>Column<select aria-label="Column" value={dataColumn} onChange={event => setColumn(Number(event.target.value))}>
          {Array.from({ length: dataRange.right - dataRange.left + 1 }, (_, index) => dataRange.left + index).map(col => {
            const heading = values.get(officeAddress(dataRange.top, col));
            return <option key={col} value={col}>{officeColumnLabel(col)}{heading ? " · " + formatCell(heading).slice(0, 26) : ""}</option>;
          })}
        </select></label>
        <button type="button" onClick={() => track(sortOfficeRange(workbook, sheet.id, { range: dataRange, column: dataColumn, direction: "asc" }))}>Sort ascending</button>
        <button type="button" onClick={() => track(sortOfficeRange(workbook, sheet.id, { range: dataRange, column: dataColumn, direction: "desc" }))}>Sort descending</button>
        <label>Match<select aria-label="Filter operator" value={filterOperator} onChange={event => setFilterOperator(event.target.value === "contains" ? "contains" : "equals")}><option value="equals">Equals</option><option value="contains">Contains</option></select></label>
        <label>Filter value<input type="text" maxLength={120} value={filterQuery} onChange={event => setFilterQuery(event.target.value)} /></label>
        <button type="button" onClick={() => track(setOfficeFilter(workbook, sheet.id, { range: dataRange, column: dataColumn, operator: filterOperator, query: filterQuery }))}><Filter /> Apply filter</button>
        <button type="button" disabled={!sheet.filter} onClick={() => track(setOfficeFilter(workbook, sheet.id))}>Clear filter</button>
        <button type="button" disabled={range.top === range.bottom} onClick={() => track(fillOfficeRange(workbook, sheet.id, range, "down"))}>Fill down</button>
        <button type="button" disabled={range.left === range.right} onClick={() => track(fillOfficeRange(workbook, sheet.id, range, "right"))}>Fill right</button>
      </>}
      {tool === "Validation" && <>
        <label>Allowed values<select aria-label="Validation type" value={validationType}
          onChange={event => setValidationType(event.target.value === "number" ? "number" : "list")}>
          <option value="list">Text list</option><option value="number">Number range</option>
        </select></label>
        {validationType === "list" ? <label>Choices (comma-separated)<input aria-label="Validation choices" type="text" maxLength={250}
          placeholder="Received, Checked" value={validationOptions} onChange={event => setValidationOptions(event.target.value)} /></label>
          : <>
            <label>Minimum<input aria-label="Validation minimum" type="number" value={validationStart} onChange={event => setValidationStart(event.target.value)} /></label>
            <label>Maximum<input aria-label="Validation maximum" type="number" value={validationEnd} onChange={event => setValidationEnd(event.target.value)} /></label>
          </>}
        <button type="button" onClick={applyValidation}>Apply validation</button>
        <button type="button" disabled={!sheet.validations?.length} onClick={() => { track(setOfficeValidation(workbook, sheet.id, range)); setStatus("Validation cleared for " + rangeLabel); }}>Clear validation</button>
        {activeValidation?.kind === "list" && <label>Enter a choice<select aria-label="Enter a validation choice" value=""
          onChange={event => track(setOfficeCell(workbook, sheet.id, currentAddress, { type: "text", value: event.target.value }))}>
          <option value="" disabled>Choose</option>{activeValidation.options.map(option => <option key={option}>{option}</option>)}
        </select></label>}
      </>}
      {tool === "Worksheet" && <>
        <label>Sheet name<input key={sheet.id + sheet.name} type="text" maxLength={31} defaultValue={sheet.name} onBlur={event => {
          const renamed = renameOfficeSheet(workbook, sheet.id, event.target.value);
          if (renamed === workbook && event.target.value !== sheet.name) { setStatus("Choose a unique worksheet name."); event.target.value = sheet.name; }
          track(renamed);
        }} onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} /></label>
        <button type="button" disabled={sheet.rowCount >= OFFICE_MAX_ROWS} onClick={() => track(changeOfficeAxis(workbook, sheet.id, "row", active.row, 1))}>Insert row above</button>
        <button type="button" disabled={sheet.rowCount <= 1} onClick={() => track(changeOfficeAxis(workbook, sheet.id, "row", active.row, -1))}>Delete row</button>
        <button type="button" disabled={sheet.columnCount >= OFFICE_MAX_COLUMNS} onClick={() => track(changeOfficeAxis(workbook, sheet.id, "column", active.column, 1))}>Insert column before</button>
        <button type="button" disabled={sheet.columnCount <= 1} onClick={() => track(changeOfficeAxis(workbook, sheet.id, "column", active.column, -1))}>Delete column</button>
        <label>Row height<input key={"row-" + active.row + "-" + rowHeight(active.row)} type="number" min={26} max={180} defaultValue={rowHeight(active.row)} onBlur={event => track(setOfficeDimension(workbook, sheet.id, "row", active.row, event.target.valueAsNumber))} onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} /></label>
        <label>Column width<input key={"col-" + active.column + "-" + widths[active.column]} type="number" min={56} max={360} defaultValue={widths[active.column]} onBlur={event => track(setOfficeDimension(workbook, sheet.id, "column", active.column, event.target.valueAsNumber))} onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} /></label>
        <button type="button" aria-pressed={sheet.frozenRows > 0} onClick={() => track(setOfficeFrozenRows(workbook, sheet.id, sheet.frozenRows ? 0 : 1))}>Freeze top row</button>
        <button type="button" aria-pressed={Boolean(sheet.frozenColumns)} disabled={sheet.columnCount < 2}
          onClick={() => track(setOfficeFrozenColumn(workbook, sheet.id, !sheet.frozenColumns))}>Freeze first column</button>
      </>}
    </fieldset>
    <div className="office-formula-bar">
      <form aria-label="Go to cell or range" onSubmit={event => { event.preventDefault(); applyName(nameDraft ?? rangeLabel); }}>
        <input aria-label="Cell or range" value={nameDraft ?? rangeLabel} maxLength={18} onChange={event => setNameDraft(event.target.value)} onBlur={() => setNameDraft(undefined)} />
      </form>
      <span aria-hidden="true">ƒx</span>
      <input aria-label="Formula bar" placeholder="Enter a value or =SUM(A1:A5)" value={edit?.target === "formula" ? edit.value : officeCellSource(activeInput)}
        readOnly={readOnly} maxLength={8192} onFocus={() => begin("formula")} onChange={event => updateDraft({ address: active, target: "formula", value: event.target.value })} onKeyDown={editKeys} onBlur={commit} />
    </div>
    <div className="office-sheet-grid" ref={grid} role="grid" aria-label={sheet.name + " worksheet"} aria-readonly={readOnly}
      aria-rowcount={sheet.rowCount + 1} aria-colcount={sheet.columnCount + 1}
      aria-activedescendant={visibleActive ? nameId(active.row, active.column) : undefined} aria-describedby={id + "-help"}
      tabIndex={0} onKeyDown={gridKeys} onCopy={event => copy(event)} onCut={event => copy(event, true)} onPaste={paste} onClick={selectByPointer} onDoubleClick={selectByPointer}
      onPointerDown={startFill} onPointerMove={previewFill} onPointerUp={endFill} onPointerCancel={endFill} onLostPointerCapture={endFill}
      onScroll={event => setScrollTop(event.currentTarget.scrollTop)}>
      <table role="presentation" style={{ width: gridWidth }}>
        <colgroup><col style={{ width: 48 }} />{widths.map((width, col) => <col key={col} style={{ width }} />)}</colgroup>
        <thead><tr role="row" aria-rowindex={1}><th scope="col" role="columnheader" aria-label="Row number">#</th>
          {widths.map((_, index) => <th key={index} scope="col" role="columnheader" aria-colindex={index + 2} data-frozen-column={Boolean(sheet.frozenColumns) && index === 0 || undefined}
            data-selected={index >= range.left && index <= range.right || undefined}>{officeColumnLabel(index)}</th>)}
        </tr></thead>
        <WorksheetRows id={id} visibleRows={visibleRows} offsets={offsets} indexes={indexes} frozenCount={frozenCount} first={first} end={end}
          widths={widths} activeRow={activeRow} activeColumn={activeColumn} range={range} readCell={readCell} readValue={readValue}
          editing={inlineAddress} editor={inlineEditor} freezeColumn={Boolean(sheet.frozenColumns)} allowFill={!readOnly} fillPreview={fillPreview} />
      </table>
    </div>
    <div className="office-sheet-tabs" aria-label="Worksheets">
      {workbook.sheets.map(item => <button type="button" key={item.id} aria-pressed={sheet.id === item.id} onClick={() => focusSheet(item.id)}>{item.name}</button>)}
      <button type="button" aria-label="Add worksheet" disabled={readOnly || workbook.sheets.length >= 12} onClick={() => {
        const next = addOfficeSheet(workbook);
        track(next);
        if (next !== workbook) focusSheet(next.sheets[next.sheets.length - 1].id);
      }}><Plus /></button>
    </div>
    <div className="office-editor-status"><span role="status">{status || (rangeLabel + " · " + officeCellTypeLabel(activeInput) + (activeValidation ? " · Validated cell" : "") + (sheet.filter ? " · Filter active" : ""))}</span>
      <span id={id + "-help"}>Arrows move · Shift + arrows select · Enter edits · Tab commits</span></div>
  </section>;
}
