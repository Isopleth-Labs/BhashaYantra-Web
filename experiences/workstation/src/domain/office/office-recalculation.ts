import {
  compileOfficeFormula, getOfficeWorkbookEdit, isOfficeFormulaError, OFFICE_MAX_COLUMNS, officeAddress, officeDateSerial, officeTodaySerial, parseOfficeAddress, readOfficeCell,
  type OfficeAddress, type OfficeCell, type OfficeCellValue, type OfficeCompiledFormula, type OfficeEvaluatedSheet, type OfficeFormulaScope,
  type OfficeRange, type OfficeSheet, type OfficeWorkbook,
} from "./spreadsheet";
import { OfficeAddressSnapshot, type OfficeAddressReader } from "./office-address-snapshot";

type WorkbookValues = Readonly<Record<string, OfficeEvaluatedSheet>>;
type ValueDraft = ReturnType<OfficeAddressSnapshot<OfficeCellValue>["edit"]>;
type DependencyStatus = "ok" | "#CYCLE!" | "#LIMIT!";
type FormulaCell = Extract<OfficeCell, { type: "formula" }>;

interface FormulaLocation extends OfficeAddress {
  readonly address: string;
  readonly sheetId: string;
  readonly ordinal: number;
}

interface FormulaNode {
  readonly cell: FormulaLocation;
  readonly compiled: OfficeCompiledFormula;
  readonly links: ReferenceLink[];
  dirtyEpoch: number;
  inspectedEpoch: number;
  calculatedEpoch: number;
  inspecting: boolean;
  calculating: boolean;
  dependencyStatus: DependencyStatus;
  result: OfficeCellValue;
  referenceCost: number;
  evaluationCost: number;
}

interface ReferenceLink {
  readonly owner: FormulaNode;
  readonly sheetId: string;
  readonly range: OfficeRange;
  readonly pointOrdinal?: number;
}

interface SheetSubscriptions {
  readonly points: Map<number, Set<ReferenceLink>>;
  readonly bands: Map<number, Set<ReferenceLink>>;
}

const BAND_SIZE = 128;
const DEPTH_LIMIT = 192;
const WORK_BUDGET = 800_000;
const emptyValues = new OfficeAddressSnapshot<OfficeCellValue>();
const sheetKey = (name: string) => name.normalize("NFC").toLowerCase();
const cellOrdinal = (row: number, column: number) => row * OFFICE_MAX_COLUMNS + column;
const band = (row: number) => Math.floor(row / BAND_SIZE);
const atPoint = (range: OfficeRange) => range.top === range.bottom && range.left === range.right;

function location(sheetId: string, address: string): FormulaLocation | undefined {
  const position = parseOfficeAddress(address);
  return position ? { ...position, address, sheetId, ordinal: cellOrdinal(position.row, position.column) } : undefined;
}

function changeSet<Key>(map: Map<Key, Set<ReferenceLink>>, key: Key, link: ReferenceLink, add: boolean) {
  if (add) {
    const set = map.get(key);
    if (set) set.add(link);
    else map.set(key, new Set([link]));
  } else {
    const set = map.get(key);
    set?.delete(link);
    if (set?.size === 0) map.delete(key);
  }
}

function cellValue(cell: OfficeCell | undefined, reference: boolean): OfficeCellValue {
  if (!cell || cell.type === "blank" || cell.type === "formula") return null;
  if (cell.type === "date" && reference) return officeDateSerial(cell.value) ?? { error: "#VALUE!" };
  return cell.value;
}

function dependencyError(value: OfficeCellValue | undefined): DependencyStatus {
  if (value && isOfficeFormulaError(value) && (value.error === "#CYCLE!" || value.error === "#LIMIT!")) return value.error;
  return "ok";
}

export interface OfficeCalculationStatistics {
  readonly mode: "rebuild" | "incremental" | "cached";
  readonly changedCells: number;
  readonly affectedFormulas: number;
  readonly evaluatedFormulas: number;
  readonly parsedFormulas: number;
}

/** Incremental calculation for one mounted workspace. The materialized values are
 * immutable to callers. An unrelated workbook or a topology edit rebuilds the index. */
export function createOfficeCalculation(today = officeTodaySerial) {
  const parsed = new WeakMap<FormulaCell, OfficeCompiledFormula>();
  const nodes = new Set<FormulaNode>();
  const formulaSheets = new Map<string, Map<number, FormulaNode>>();
  const subscriptions = new Map<string, SheetSubscriptions>();
  const volatile = new Set<FormulaLocation>();
  let epoch = 0;
  let referenceTotal = 0;
  let evaluationTotal = 0;
  let sheets = new Map<string, OfficeSheet>();
  let names = new Map<string, string>();
  let previous: OfficeWorkbook | undefined;
  let previousDay: number | undefined;
  let exceededSharedLimit = false;
  let values: WorkbookValues = {};
  const valueSnapshots = new Map<string, OfficeAddressSnapshot<OfficeCellValue>>();
  let stats: OfficeCalculationStatistics = { mode: "cached", changedCells: 0, affectedFormulas: 0, evaluatedFormulas: 0, parsedFormulas: 0 };

  function updateSubscription(link: ReferenceLink, add: boolean) {
    let index = subscriptions.get(link.sheetId);
    if (!index) {
      if (!add) return;
      index = { points: new Map(), bands: new Map() };
      subscriptions.set(link.sheetId, index);
    }
    const { range } = link;
    if (link.pointOrdinal !== undefined) changeSet(index.points, link.pointOrdinal, link, add);
    else for (let group = band(range.top); group <= band(range.bottom); group++) changeSet(index.bands, group, link, add);
  }

  function updateFormula(at: FormulaLocation, cell: OfficeCell | undefined) {
    let sheetNodes = formulaSheets.get(at.sheetId);
    const current = sheetNodes?.get(at.ordinal);
    if (current && cell?.type === "formula" && current.compiled === parsed.get(cell)) return 0;
    if (current) {
      current.links.forEach(link => updateSubscription(link, false));
      volatile.delete(current.cell);
      nodes.delete(current);
      sheetNodes?.delete(at.ordinal);
      referenceTotal -= current.referenceCost;
      evaluationTotal -= current.evaluationCost;
    }
    if (cell?.type !== "formula") return 0;
    let compiled = parsed.get(cell);
    const neededParse = !compiled;
    if (!compiled) {
      compiled = compileOfficeFormula(cell.formula);
      parsed.set(cell, compiled);
    }
    const node: FormulaNode = {
      cell: at, compiled, links: [], dirtyEpoch: 0, inspectedEpoch: 0, calculatedEpoch: 0,
      inspecting: false, calculating: false, dependencyStatus: "ok", result: null, referenceCost: 0, evaluationCost: 0,
    };
    for (const ref of compiled.dependencies) {
      const sheetId = ref.sheet === undefined ? at.sheetId : names.get(sheetKey(ref.sheet));
      if (!sheetId) continue;
      const { range } = ref;
      const link = { owner: node, sheetId, range,
        pointOrdinal: atPoint(range) ? cellOrdinal(range.top, range.left) : undefined };
      node.links.push(link);
      updateSubscription(link, true);
    }
    if (!sheetNodes) {
      sheetNodes = new Map();
      formulaSheets.set(at.sheetId, sheetNodes);
    }
    sheetNodes.set(at.ordinal, node);
    nodes.add(node);
    if (compiled.volatile) volatile.add(at);
    return Number(neededParse);
  }

  function affectedCells(edits: readonly FormulaLocation[]) {
    const affected: FormulaNode[] = [];
    const queue = [...edits];
    function mark(node: FormulaNode) {
      if (node.dirtyEpoch === epoch) return false;
      node.dirtyEpoch = epoch;
      affected.push(node);
      return true;
    }
    for (const edit of edits) {
      const node = formulaSheets.get(edit.sheetId)?.get(edit.ordinal);
      if (node) mark(node);
    }
    function enqueue({ owner }: ReferenceLink) {
      if (mark(owner)) queue.push(owner.cell);
    }
    for (let index = 0; index < queue.length; index++) {
      const cell = queue[index];
      const bySheet = subscriptions.get(cell.sheetId);
      if (!bySheet) continue;
      bySheet.points.get(cell.ordinal)?.forEach(enqueue);
      bySheet.bands.get(band(cell.row))?.forEach(link => {
        const { range } = link;
        if (cell.row >= range.top && cell.row <= range.bottom && cell.column >= range.left && cell.column <= range.right) enqueue(link);
      });
    }
    return affected;
  }

  function evaluate(workbook: OfficeWorkbook): WorkbookValues {
    const day = today();
    const delta = previous && getOfficeWorkbookEdit(previous, workbook);
    const sameWorkbook = previous === workbook;
    if (sameWorkbook && (day === previousDay || volatile.size === 0)) {
      stats = { mode: "cached", changedCells: 0, affectedFormulas: 0, evaluatedFormulas: 0, parsedFormulas: 0 };
      return values;
    }
    epoch++;

    const rebuild = exceededSharedLimit || (!sameWorkbook && !delta);
    const edited: FormulaLocation[] = [];
    const staged = new Map<string, ValueDraft>();
    let parsedFormulas = 0;
    let affectedFormulas = 0;
    let evaluatedFormulas = 0;

    sheets = new Map(workbook.sheets.map(sheet => [sheet.id, sheet]));
    names = new Map(workbook.sheets.map(sheet => [sheetKey(sheet.name), sheet.id]));

    function draft(sheetId: string) {
      const existing = staged.get(sheetId);
      if (existing) return existing;
      const next = (valueSnapshots.get(sheetId) ?? emptyValues).edit();
      staged.set(sheetId, next);
      return next;
    }

    function readValue(sheetId: string, address: string) {
      return (staged.get(sheetId) ?? valueSnapshots.get(sheetId))?.get(address);
    }

    function write(sheetId: string, address: string, value: OfficeCellValue) {
      const prior = readValue(sheetId, address);
      if (Object.is(prior, value) || (prior !== undefined && isOfficeFormulaError(prior) && isOfficeFormulaError(value) && prior.error === value.error)) return;
      draft(sheetId).set(address, value);
    }

    if (rebuild) {
      values = {};
      valueSnapshots.clear();
      nodes.clear();
      formulaSheets.clear();
      subscriptions.clear();
      volatile.clear();
      referenceTotal = 0;
      evaluationTotal = 0;
      for (const sheet of workbook.sheets) {
        draft(sheet.id);
        for (const [address, cell] of Object.entries(sheet.cells)) {
          if (cell.type === "formula") {
            const at = location(sheet.id, address);
            if (at) parsedFormulas += updateFormula(at, cell);
          } else write(sheet.id, address, cellValue(cell, false));
        }
      }
    } else if (delta) {
      const sheet = sheets.get(delta.sheetId);
      if (sheet) for (const address of delta.addresses) {
        const at = location(sheet.id, address);
        if (!at) continue;
        const cell = readOfficeCell(sheet, address);
        parsedFormulas += updateFormula(at, cell);
        if (cell?.type !== "formula") {
          if (cell) write(sheet.id, address, cellValue(cell, false));
          else if (readValue(sheet.id, address) !== undefined) draft(sheet.id).delete(address);
        }
        edited.push(at);
      }
    }

    const changed = day !== previousDay && !rebuild ? [...edited, ...volatile] : edited;
    const dirty = rebuild ? nodes : affectedCells(changed);
    let inspectionDepth = 0;
    let calculationDepth = 0;
    let references = 0;
    let operations = 0;
    let exceededDepth = false;
    let activeSheet: OfficeSheet | undefined;
    let activeNodes: Map<number, FormulaNode> | undefined;
    let activeWork = 0;

    function inspect(node: FormulaNode): DependencyStatus {
      if (!rebuild && node.dirtyEpoch !== epoch) return dependencyError(node.result);
      if (node.inspectedEpoch === epoch) return node.dependencyStatus;
      if (node.inspecting) return "#CYCLE!";
      if (inspectionDepth >= DEPTH_LIMIT) { exceededDepth = true; return "#LIMIT!"; }
      node.inspecting = true;
      inspectionDepth++;
      let status: DependencyStatus = "ok";
      let ownReferences = 0;
      referencesLoop: for (const { range, sheetId, pointOrdinal } of node.links) {
        const target = sheets.get(sheetId);
        if (!target) continue;
        const targetNodes = formulaSheets.get(sheetId);
        const bottom = Math.min(range.bottom, target.rowCount - 1);
        const right = Math.min(range.right, target.columnCount - 1);
        for (let row = range.top; row <= bottom; row++) {
          for (let column = range.left; column <= right; column++) {
            ownReferences++;
            if (++references > WORK_BUDGET) { status = "#LIMIT!"; break referencesLoop; }
            const other = targetNodes?.get(pointOrdinal ?? cellOrdinal(row, column));
            if (!other) continue;
            status = inspect(other);
            if (status !== "ok") break referencesLoop;
          }
        }
      }
      inspectionDepth--;
      node.inspecting = false;
      node.inspectedEpoch = epoch;
      node.dependencyStatus = status;
      referenceTotal += ownReferences - node.referenceCost;
      node.referenceCost = ownReferences;
      return status;
    }

    // One scope serves a complete recalculation. Nested evaluations restore
    // their caller before returning so the work budget remains per formula.
    const scope: OfficeFormulaScope = {
      today: () => day,
      read(address, name) {
        const sheetId = name === undefined ? undefined : names.get(sheetKey(name));
        const target = name === undefined ? activeSheet : sheetId ? sheets.get(sheetId) : undefined;
        if (!target) return { error: "#REF!" };
        const targetNodes = name === undefined ? activeNodes : formulaSheets.get(target.id);
        const dependency = targetNodes?.get(cellOrdinal(address.row, address.column));
        return dependency ? calculate(dependency) : cellValue(readOfficeCell(target, officeAddress(address.row, address.column)), true);
      },
      consume(steps) {
        activeWork += steps;
        operations += steps;
        return operations <= WORK_BUDGET;
      },
    };

    function calculate(node: FormulaNode): OfficeCellValue {
      const at = node.cell;
      if ((!rebuild && node.dirtyEpoch !== epoch) || node.calculatedEpoch === epoch) return node.result;
      const status = inspect(node);
      if (status !== "ok") {
        const value = { error: status } as const;
        write(at.sheetId, at.address, value);
        node.calculatedEpoch = epoch;
        node.result = value;
        evaluationTotal -= node.evaluationCost;
        node.evaluationCost = 0;
        return value;
      }
      if (node.calculating) return { error: "#CYCLE!" };
      if (calculationDepth >= DEPTH_LIMIT) { exceededDepth = true; return { error: "#LIMIT!" }; }
      node.calculating = true;
      calculationDepth++;
      evaluatedFormulas++;
      const callerSheet = activeSheet;
      const callerNodes = activeNodes;
      const callerWork = activeWork;
      activeSheet = sheets.get(at.sheetId);
      activeNodes = formulaSheets.get(at.sheetId);
      activeWork = 0;
      let value: OfficeCellValue;
      try {
        value = node.compiled.evaluate(scope);
        evaluationTotal += activeWork - node.evaluationCost;
        node.evaluationCost = activeWork;
      } finally {
        activeSheet = callerSheet;
        activeNodes = callerNodes;
        activeWork = callerWork;
        calculationDepth--;
        node.calculating = false;
      }
      node.calculatedEpoch = epoch;
      node.result = value;
      write(at.sheetId, at.address, value);
      return value;
    }

    for (const node of dirty) {
      affectedFormulas++;
      calculate(node);
    }

    exceededSharedLimit = exceededDepth || references > WORK_BUDGET || operations > WORK_BUDGET
      || referenceTotal > WORK_BUDGET || evaluationTotal > WORK_BUDGET;
    if (!rebuild && exceededSharedLimit) {
      // A workbook-wide budget result depends on the full traversal. Rebuild
      // instead of preserving arbitrary cached errors from an edit's subset.
      previous = undefined;
      return evaluate(workbook);
    }
    if (staged.size) {
      for (const [sheetId, next] of staged) valueSnapshots.set(sheetId, next.finish());
      values = Object.defineProperties({}, Object.fromEntries(
        [...valueSnapshots].map(([sheetId, snapshot]) => [sheetId, { enumerable: true, get: () => snapshot.toRecord() }]),
      )) as WorkbookValues;
    }
    previous = workbook;
    previousDay = day;
    stats = { mode: rebuild ? "rebuild" : "incremental", changedCells: edited.length, affectedFormulas, evaluatedFormulas, parsedFormulas };
    return values;
  }

  return {
    evaluate,
    readSheet(workbook: OfficeWorkbook, sheetId: string): OfficeAddressReader<OfficeCellValue> {
      evaluate(workbook);
      return valueSnapshots.get(sheetId) ?? emptyValues;
    },
    statistics: () => stats,
  };
}
