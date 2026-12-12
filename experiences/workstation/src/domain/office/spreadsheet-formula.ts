export const OFFICE_MAX_ROWS = 10_000;
export const OFFICE_MAX_COLUMNS = 64;
export const OFFICE_FORMULA_LIMIT = 1_024;
const TOKEN_LIMIT = 256;
const RANGE_LIMIT = 65_536;
const FORMULA_TEXT_LIMIT = 8_192;

export type OfficeFormulaError = "#REF!" | "#DIV/0!" | "#VALUE!" | "#NAME?" | "#NUM!" | "#N/A" | "#NULL!"
  | "#FORMULA!" | "#CYCLE!" | "#LIMIT!";
export type OfficeCellValue = string | number | boolean | null | { readonly error: OfficeFormulaError };

export interface OfficeAddress { readonly row: number; readonly column: number }
export interface OfficeRange { readonly top: number; readonly left: number; readonly bottom: number; readonly right: number }

interface Reference extends OfficeAddress {
  readonly kind: "ref";
  readonly sheet?: string;
  readonly absoluteRow: boolean;
  readonly absoluteColumn: boolean;
  readonly start: number;
  readonly end: number;
}

type Argument = OfficeCellValue | { readonly values: readonly OfficeCellValue[] };
type RangeExpression = { readonly kind: "range"; readonly first: Reference; readonly last: Reference };
type Expression =
  | { readonly kind: "literal"; readonly value: OfficeCellValue }
  | Reference
  | RangeExpression
  | { readonly kind: "unary"; readonly operator: string; readonly inner: Expression }
  | { readonly kind: "binary"; readonly operator: string; readonly left: Expression; readonly right: Expression }
  | { readonly kind: "call"; readonly name: string; readonly args: readonly Expression[] };

const formulaNames = [
  "SUM", "AVERAGE", "MIN", "MAX", "COUNT", "COUNTA", "COUNTBLANK", "COUNTIF", "COUNTIFS", "SUMIF", "SUMIFS", "AVERAGEIF",
  "IF", "IFERROR", "AND", "OR", "NOT", "ROUND", "ROUNDUP", "ROUNDDOWN", "INT", "MOD", "ABS",
  "LEN", "LEFT", "RIGHT", "MID", "TRIM", "CONCAT", "UPPER", "LOWER",
  "VLOOKUP", "HLOOKUP", "INDEX", "MATCH", "DATE", "DAY", "MONTH", "YEAR", "TODAY",
] as const;
export const OFFICE_SUPPORTED_FORMULAS: readonly string[] = formulaNames;
const allowedNames = new Set<string>(formulaNames);

const error = (code: OfficeFormulaError) => ({ error: code });
export function isOfficeFormulaError(value: Argument): value is { readonly error: OfficeFormulaError } {
  return value !== null && typeof value === "object" && "error" in value;
}

export function officeColumnLabel(column: number): string {
  let result = "";
  for (let index = column + 1; index > 0; index = Math.floor((index - 1) / 26)) {
    result = String.fromCharCode(65 + (index - 1) % 26) + result;
  }
  return result;
}

const worksheetColumnLabels = Array.from({ length: OFFICE_MAX_COLUMNS }, (_, column) => officeColumnLabel(column));
export const officeAddress = (row: number, column: number) =>
  `${worksheetColumnLabels[column] ?? officeColumnLabel(column)}${row + 1}`;

const addressPattern = /^(\$?)([A-Za-z]{1,3})(\$?)([0-9]{1,7})$/;

function decodeAddress(source: string) {
  const match = addressPattern.exec(source);
  if (!match) return undefined;
  const column = [...match[2].toUpperCase()].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1;
  return { column, row: Number(match[4]) - 1, absoluteRow: Boolean(match[3]), absoluteColumn: Boolean(match[1]) };
}

function isAddressValid({ row, column }: OfficeAddress) {
  return Number.isInteger(row) && row >= 0 && row < OFFICE_MAX_ROWS && Number.isInteger(column) && column >= 0 && column < OFFICE_MAX_COLUMNS;
}

export function parseOfficeAddress(source: string): OfficeAddress | undefined {
  const parsed = decodeAddress(source.trim());
  return parsed && isAddressValid(parsed) ? { row: parsed.row, column: parsed.column } : undefined;
}

export function officeRangeBetween(a: OfficeAddress, b: OfficeAddress = a): OfficeRange {
  return { top: Math.min(a.row, b.row), left: Math.min(a.column, b.column), bottom: Math.max(a.row, b.row), right: Math.max(a.column, b.column) };
}

export function parseOfficeRange(value: string): OfficeRange | undefined {
  const [first, last, extra] = value.split(":");
  const from = parseOfficeAddress(first);
  const to = last === undefined ? from : parseOfficeAddress(last);
  return extra === undefined && from && to ? officeRangeBetween(from, to) : undefined;
}

export function officeRangeLabel(range: OfficeRange) {
  const start = officeAddress(range.top, range.left);
  const finish = officeAddress(range.bottom, range.right);
  return start === finish ? start : `${start}:${finish}`;
}

type TokenKind = "number" | "string" | "sheet" | "word" | "punctuation" | "error";
interface Token { readonly kind: TokenKind; readonly value: string; readonly start: number; readonly end: number }

const lexemes: readonly [TokenKind, RegExp][] = [
  ["string", /"(?:[^"]|"")*"/y],
  ["sheet", /'(?:[^']|'')*'/y],
  ["number", /(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y],
  ["word", /[\p{L}_$][\p{L}\p{M}\p{N}_.$]*/uy],
  ["error", /#(?:REF!|DIV\/0!|VALUE!|NAME\?|NUM!|N\/A|NULL!)/iy],
  ["punctuation", /(?:<=|>=|<>|[+\-*/^%&=<>:!,()])/y],
];
const formulaPriority = new Map([["=", 1], ["<>", 1], ["<", 1], ["<=", 1], [">", 1], [">=", 1], ["&", 2], ["+", 3], ["-", 3], ["*", 4], ["/", 4], ["^", 5], ["%", 6]]);

class FormulaIssue {
  constructor(readonly code: OfficeFormulaError) {}
}

function lex(source: string): Token[] {
  if (source.length > OFFICE_FORMULA_LIMIT) throw new FormulaIssue("#LIMIT!");
  const tokens: Token[] = [];
  let start = 0;
  while (start < source.length) {
    if (/\s/.test(source[start])) { start++; continue; }
    if (tokens.length >= TOKEN_LIMIT) throw new FormulaIssue("#LIMIT!");
    const initial = start;
    for (const [kind, pattern] of lexemes) {
      pattern.lastIndex = start;
      const match = pattern.exec(source);
      if (!match) continue;
      start = pattern.lastIndex;
      tokens.push({ kind, value: match[0], start: initial, end: start });
      break;
    }
    if (start === initial) throw new FormulaIssue("#FORMULA!");
  }
  return tokens;
}

function decodeQuoted(source: string) {
  return source.slice(1, -1).replaceAll(source[0].repeat(2), source[0]);
}

function parse(source: string, requireKnownFunctions = false): Expression {
  const tokens = lex(source);
  let cursor = 0;
  function expect(value: string) {
    if (tokens[cursor]?.value !== value) throw new FormulaIssue("#FORMULA!");
    cursor++;
  }
  function reference(): Reference {
    const startToken = tokens[cursor++];
    let coordinate = startToken;
    let sheet: string | undefined;
    if (tokens[cursor]?.value === "!") {
      if (startToken?.kind !== "word" && startToken?.kind !== "sheet") throw new FormulaIssue("#REF!");
      sheet = startToken.kind === "sheet" ? decodeQuoted(startToken.value) : startToken.value;
      cursor++;
      coordinate = tokens[cursor++];
    }
    const address = coordinate?.kind === "word" ? decodeAddress(coordinate.value) : undefined;
    if (!address || (requireKnownFunctions && !isAddressValid(address))) throw new FormulaIssue("#REF!");
    return { ...address, kind: "ref", sheet, start: startToken.start, end: coordinate.end };
  }
  function primary(depth: number): Expression {
    const token = tokens[cursor];
    if (!token) throw new FormulaIssue("#FORMULA!");
    if (token.value === "+" || token.value === "-") {
      cursor++;
      return { kind: "unary", operator: token.value, inner: expression(7, depth + 1) };
    }
    if (token.value === "(") {
      cursor++;
      const inner = expression(1, depth + 1);
      expect(")");
      return inner;
    }
    if (token.kind === "number" || token.kind === "string" || token.kind === "error") {
      cursor++;
      const value = token.kind === "number" ? Number(token.value) : token.kind === "string" ? decodeQuoted(token.value) : error(token.value.toUpperCase() as OfficeFormulaError);
      return { kind: "literal", value: typeof value === "number" && !Number.isFinite(value) ? error("#NUM!") : value };
    }
    if (token.kind === "word") {
      const name = token.value.toUpperCase();
      if (tokens[cursor + 1]?.value === "(") {
        if (requireKnownFunctions && !allowedNames.has(name)) throw new FormulaIssue("#NAME?");
        cursor += 2;
        const args: Expression[] = [];
        if (tokens[cursor]?.value !== ")") {
          do {
            args.push(expression(1, depth + 1));
            if (tokens[cursor]?.value !== ",") break;
            cursor++;
          } while (true);
        }
        expect(")");
        return { kind: "call", name, args };
      }
      if (tokens[cursor + 1]?.value !== "!" && (name === "TRUE" || name === "FALSE")) {
        cursor++;
        return { kind: "literal", value: name === "TRUE" };
      }
      if (tokens[cursor + 1]?.value !== "!" && !decodeAddress(token.value)) throw new FormulaIssue("#NAME?");
    }
    if (token.kind !== "sheet" && token.kind !== "word") throw new FormulaIssue("#FORMULA!");
    const first = reference();
    if (tokens[cursor]?.value !== ":") return first;
    cursor++;
    return { kind: "range", first, last: reference() };
  }
  function expression(minimum: number, depth: number): Expression {
    if (depth > 32) throw new FormulaIssue("#LIMIT!");
    let left = primary(depth);
    for (;;) {
      const operator = tokens[cursor]?.value ?? "";
      const precedence = formulaPriority.get(operator) ?? 0;
      if (precedence < minimum) return left;
      cursor++;
      left = operator === "%"
        ? { kind: "unary", operator, inner: left }
        : { kind: "binary", operator, left, right: expression(precedence + 1, depth + 1) };
    }
  }
  const result = expression(1, 0);
  if (cursor !== tokens.length) throw new FormulaIssue("#FORMULA!");
  return result;
}

export function isOfficeExportableFormula(formula: string): boolean {
  // Excel may treat a quoted bracketed sheet name as an external workbook path.
  // Project sheets prohibit these characters, and file output must do the same.
  try { return safeReferences(parse(formula, true)); }
  catch { return false; }
}

/** Excel saves newer functions with storage names distinct from the formula bar. */
export function officeXlsxFormula(source: string): string | undefined {
  if (!isOfficeExportableFormula(source)) return undefined;
  const tokens = lex(source);
  const calls = tokens.filter((token, index) => token.kind === "word" && token.value.toUpperCase() === "CONCAT"
    && tokens[index + 1]?.value === "(");
  return calls.reduceRight((formula, token) => formula.slice(0, token.start) + "_xlfn.CONCAT" + formula.slice(token.end), source);
}

export function officeFormulaFunction(formula: string): string | undefined {
  try {
    const expression = parse(formula, true);
    return expression.kind === "call" && safeReferences(expression) ? expression.name : undefined;
  } catch { return undefined; }
}

export function officeFormulaKey(formula: string): string | undefined {
  const source = formula.trim().replace(/^=/u, "");
  if (!isOfficeExportableFormula(source)) return undefined;
  return JSON.stringify(lex(source).map(({ kind, value }) => [kind, kind === "string" ? value : value.toUpperCase()]));
}

export interface OfficeFormulaDependency { readonly range: OfficeRange; readonly sheet?: string }

function rangeReference(expression: Expression): OfficeFormulaDependency | undefined {
  if (expression.kind === "ref") return { range: officeRangeBetween(expression), sheet: expression.sheet };
  if (expression.kind === "range") return { range: officeRangeBetween(expression.first, expression.last), sheet: expression.first.sheet };
  return undefined;
}

function anchoredConditionalRange(criteria: Expression, target: Expression): OfficeFormulaDependency | undefined {
  const source = rangeReference(criteria);
  const destination = rangeReference(target);
  if (!source || !destination) return undefined;
  const { top, left } = destination.range;
  return { sheet: destination.sheet, range: {
    top, left, bottom: top + source.range.bottom - source.range.top, right: left + source.range.right - source.range.left,
  } };
}

function describeFormula(expression: Expression) {
  const dependencies: OfficeFormulaDependency[] = [];
  let volatile = false;
  let supported = true;
  function visit(expression: Expression) {
    if (expression.kind === "call") {
      const { args, name } = expression;
      supported &&= allowedNames.has(name);
      volatile ||= name === "TODAY";
      args.forEach((arg, index) => {
        if ((name === "SUMIF" || name === "AVERAGEIF") && index === 2) {
          const target = anchoredConditionalRange(args[0], arg);
          if (target) dependencies.push(target);
          if (arg.kind === "ref" && !isAddressValid(arg)) supported = false;
          if (arg.kind === "range" && (!isAddressValid(arg.first) || !isAddressValid(arg.last))) supported = false;
        } else visit(arg);
      });
    } else if (expression.kind === "binary") {
      visit(expression.left);
      visit(expression.right);
    } else if (expression.kind === "unary") visit(expression.inner);
    else {
      if (expression.kind === "ref" && !isAddressValid(expression)) supported = false;
      if (expression.kind === "range" && (!isAddressValid(expression.first) || !isAddressValid(expression.last))) supported = false;
      const reference = rangeReference(expression);
      if (reference) dependencies.push(reference);
    }
  }
  visit(expression);
  return { dependencies: supported ? dependencies : [], volatile };
}

export function officeFormulaDependencies(formula: string): readonly OfficeFormulaDependency[] {
  try {
    const expression = parse(formula, true);
    return safeReferences(expression) ? describeFormula(expression).dependencies : [];
  } catch { /* The evaluator reports any unsupported or invalid formula. */ }
  return [];
}

export interface OfficeFormulaScope {
  readonly read: (address: OfficeAddress, sheet?: string) => OfficeCellValue;
  readonly consume: (steps: number) => boolean;
  /** A deterministic Excel 1900 date serial supplied by the workbook. */
  readonly today?: () => number;
}

export interface OfficeCompiledFormula {
  readonly dependencies: readonly OfficeFormulaDependency[];
  readonly volatile: boolean;
  readonly evaluate: (scope: OfficeFormulaScope) => OfficeCellValue;
}

function asNumber(value: OfficeCellValue): number | { readonly error: OfficeFormulaError } {
  if (isOfficeFormulaError(value)) return value;
  if (typeof value === "number") return value;
  if (typeof value === "boolean" || value === null) return Number(value);
  const text = value.trim();
  const parsed = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/u.test(text) ? Number(text) : NaN;
  return Number.isFinite(parsed) ? parsed : error("#VALUE!");
}

function asCellValue(arg: Argument): OfficeCellValue {
  return arg !== null && typeof arg === "object" && "values" in arg ? error("#VALUE!") : arg;
}

function asValues(arg: Argument): readonly OfficeCellValue[] {
  return arg !== null && typeof arg === "object" && "values" in arg ? arg.values : [arg];
}

function orderOfTypes(val: OfficeCellValue): number {
  if (typeof val === "boolean") return 2;
  return typeof val === "string" ? 1 : 0;
}

function comparableText(value: string) { return value.normalize("NFC").toLowerCase(); }

function compare(a: OfficeCellValue, b: OfficeCellValue): number {
  if (a === null) a = typeof b === "string" ? "" : typeof b === "boolean" ? false : 0;
  if (b === null) b = typeof a === "string" ? "" : typeof a === "boolean" ? false : 0;
  if (typeof a !== typeof b) return Math.sign(orderOfTypes(a) - orderOfTypes(b));
  if (typeof a === "string") a = comparableText(a);
  if (typeof b === "string") b = comparableText(b);
  if (typeof a === "object" || typeof b === "object") return 0;
  return a === b ? 0 : a < b ? -1 : 1;
}

function comparison(operator: string, order: number): boolean {
  if (operator === "<") return order < 0;
  if (operator === "<=") return order <= 0;
  if (operator === ">") return order > 0;
  if (operator === ">=") return order >= 0;
  return operator === "<>" ? order !== 0 : order === 0;
}

function bool(value: OfficeCellValue): boolean | { readonly error: OfficeFormulaError } {
  if (isOfficeFormulaError(value)) return value;
  if (value === null || typeof value !== "string") return Boolean(value);
  if (/^(true|false)$/i.test(value)) return value.toUpperCase() === "TRUE";
  return error("#VALUE!");
}

function wordFor(value: OfficeCellValue): string {
  if (value === null) return "";
  if (isOfficeFormulaError(value)) return value.error;
  return typeof value === "boolean" ? String(value).toUpperCase() : String(value);
}

function globMatch(value: string, pattern: readonly string[]) {
  const chars = [...value];
  let patternIndex = 0;
  let valueIndex = 0;
  let wildcard = -1;
  let wildcardEnd = 0;
  while (valueIndex < chars.length) {
    if (pattern[patternIndex] === `=${chars[valueIndex]}` || pattern[patternIndex] === "?") {
      patternIndex++;
      valueIndex++;
    } else if (pattern[patternIndex] === "*") {
      wildcard = patternIndex++;
      wildcardEnd = valueIndex;
    } else if (wildcard >= 0) {
      patternIndex = wildcard + 1;
      valueIndex = ++wildcardEnd;
    } else {
      return false;
    }
  }
  return pattern.slice(patternIndex).every(char => char === "*");
}

function wildcardPattern(text: string) {
  if (text.length > 128) throw new FormulaIssue("#LIMIT!");
  return [...text.matchAll(/~[?*~]|[?*]|./gsu)].map(([part]) => {
    if (part === "?" || part === "*") return part;
    return "=" + (part.length === 2 && part.startsWith("~") && "?*~".includes(part[1]) ? part.slice(1) : part);
  });
}

function matchesPattern(value: string, pattern: readonly string[], consume: OfficeFormulaScope["consume"]) {
  const text = comparableText(value);
  if (!consume(Math.max(1, Math.ceil(text.length * pattern.length / 256)))) throw new FormulaIssue("#LIMIT!");
  return globMatch(text, pattern);
}

const excelErrorCriterion = /^#(?:REF!|DIV\/0!|VALUE!|NAME\?|NUM!|N\/A|NULL!)$/iu;

function numberCriterion(expected: number, operator: string): (value: OfficeCellValue) => boolean {
  if (operator === "=") {
    return actual => (typeof actual === "number" || typeof actual === "string") && asNumber(actual) === expected;
  }
  return actual => typeof actual === "number" ? comparison(operator, compare(actual, expected)) : operator === "<>";
}

function criterion(expected: OfficeCellValue, consume: OfficeFormulaScope["consume"]): (value: OfficeCellValue) => boolean {
  if (expected === null || typeof expected === "number") return numberCriterion(expected ?? 0, "=");
  if (typeof expected === "boolean") return actual => actual === expected;
  if (isOfficeFormulaError(expected)) {
    if (!excelErrorCriterion.test(expected.error)) throw new FormulaIssue(expected.error);
    return actual => isOfficeFormulaError(actual) && actual.error === expected.error;
  }
  const [, operator = "=", raw] = /^(<>|<=|>=|<|>|=)?(.*)$/s.exec(comparableText(expected))!;
  if (raw.length > 128) throw new FormulaIssue("#LIMIT!");
  if (raw === "" && operator === "=") return actual => actual === null || actual === "";
  if (raw === "" && operator === "<>") return actual => actual !== null;
  const numeric = asNumber(raw);
  if (typeof numeric === "number") return numberCriterion(numeric, operator);
  if (operator !== "=" && operator !== "<>") return actual => typeof actual === "string" && comparison(operator, compare(actual, raw));
  const equal = operator === "=";
  if (raw === "true" || raw === "false") return actual => (actual === (raw === "true")) === equal;
  if (excelErrorCriterion.test(raw)) {
    const code = raw.toUpperCase();
    return actual => (isOfficeFormulaError(actual) && actual.error === code) === equal;
  }
  const wildcards = wildcardPattern(raw);
  return actual => (typeof actual === "string" && matchesPattern(actual, wildcards, consume)) === equal;
}

function directNumbers(arg: Argument, expression: Expression): readonly number[] {
  if (expression.kind === "ref" || expression.kind === "range") return asValues(arg).filter((value): value is number => typeof value === "number");
  const scalar = asCellValue(arg);
  if (scalar === null) return [];
  const number = asNumber(scalar);
  return typeof number === "number" ? [number] : [];
}

function stableRound(value: number, places: number, round: (n: number) => number) {
  // Decimal shifting avoids adding an epsilon on the wrong scale for 1.005 and -1.005.
  const shift = (number: number, exponent: number) => {
    const [mantissa, power] = number.toString().split("e");
    return Number(`${mantissa}e${Number(power ?? 0) + exponent}`);
  };
  if (value === 0) return 0;
  if (places > 308) return value;
  if (places < -308) return round === Math.ceil ? NaN : 0;
  const scaled = shift(Math.abs(value), places);
  if (!Number.isFinite(scaled)) return value;
  const rounded = round(scaled);
  return rounded === 0 ? 0 : Math.sign(value) * shift(rounded, -places);
}

type FunctionCall = Extract<Expression, { kind: "call" }>;
const numericFunctions = new Set(["ROUND", "ROUNDUP", "ROUNDDOWN", "INT", "MOD", "ABS"]);
const textFunctions = new Set(["LEN", "LEFT", "RIGHT", "MID", "TRIM", "CONCAT", "UPPER", "LOWER"]);
const dateFunctions = new Set(["DATE", "DAY", "MONTH", "YEAR", "TODAY"]);

const scalar = (expression: Expression, scope: OfficeFormulaScope) => asCellValue(evaluate(expression, scope));

function calculateNumeric({ name, args }: FunctionCall, scope: OfficeFormulaScope): OfficeCellValue {
  const expected = name === "INT" || name === "ABS" ? 1 : 2;
  if (args.length !== expected) return error("#VALUE!");
  const value = asNumber(scalar(args[0], scope));
  if (typeof value !== "number") return value;
  if (name === "INT") return Math.floor(value);
  if (name === "ABS") return Math.abs(value);
  const other = asNumber(scalar(args[1], scope));
  if (typeof other !== "number") return other;
  if (name === "MOD") {
    if (other === 0) return error("#DIV/0!");
    const remainder = value % other;
    return remainder === 0 ? 0 : finite(Math.sign(remainder) === Math.sign(other) ? remainder : remainder + other);
  }
  const round = name === "ROUNDUP" ? Math.ceil : name === "ROUNDDOWN" ? Math.floor : Math.round;
  return finite(stableRound(value, Math.trunc(other), round));
}

function concatenate(args: readonly Expression[], scope: OfficeFormulaScope): OfficeCellValue {
  const parts: string[] = [];
  let length = 0;
  for (const arg of args) {
    for (const entry of asValues(evaluate(arg, scope))) {
      if (isOfficeFormulaError(entry)) return entry;
      const part = wordFor(entry);
      length += part.length;
      if (length > FORMULA_TEXT_LIMIT || !scope.consume(Math.max(1, Math.ceil(part.length / 32)))) return error("#LIMIT!");
      parts.push(part);
    }
  }
  return parts.join("");
}

function calculateText({ name, args }: FunctionCall, scope: OfficeFormulaScope): OfficeCellValue {
  if (name === "CONCAT") return args.length ? concatenate(args, scope) : error("#VALUE!");
  const indexed = name === "LEFT" || name === "RIGHT";
  if (name === "MID" ? args.length !== 3 : indexed ? args.length < 1 || args.length > 2 : args.length !== 1) return error("#VALUE!");
  const value = scalar(args[0], scope);
  if (isOfficeFormulaError(value)) return value;
  const input = wordFor(value);
  if (!scope.consume(Math.ceil(input.length / 32))) return error("#LIMIT!");
  if (name === "LEN") return input.length;
  if (name === "TRIM") return input.replace(/^ +| +$/gu, "").replace(/ {2,}/gu, " ");
  if (name === "UPPER" || name === "LOWER") {
    const text = name === "UPPER" ? input.toUpperCase() : input.toLowerCase();
    return text.length <= FORMULA_TEXT_LIMIT ? text : error("#LIMIT!");
  }
  const position = args.length === 1 ? 1 : asNumber(scalar(args[1], scope));
  if (typeof position !== "number") return position;
  const index = Math.trunc(position);
  if (name === "MID") {
    const length = asNumber(scalar(args[2], scope));
    if (typeof length !== "number") return length;
    if (index < 1 || length < 0) return error("#VALUE!");
    return input.slice(index - 1, index - 1 + Math.trunc(length));
  }
  if (position < 0) return error("#VALUE!");
  return name === "LEFT" ? input.slice(0, index) : input.slice(Math.max(0, input.length - index));
}

const DAY_MS = 86_400_000;
const SERIAL_EPOCH = Date.UTC(1899, 11, 31);
const EXCEL_LEAP_BOUNDARY = Date.UTC(1900, 2, 1);
const MAX_DATE_SERIAL = 2_958_465;

function toDateSerial(utcTimestamp: number) {
  return (utcTimestamp - SERIAL_EPOCH) / DAY_MS + (utcTimestamp >= EXCEL_LEAP_BOUNDARY ? 1 : 0);
}

function formatDateValue(value: OfficeCellValue) {
  if (typeof value !== "string") return asNumber(value);
  const iso = /^([1-9][0-9]{3})-([0-9]{2})-([0-9]{2})$/u.exec(value.trim());
  if (!iso) return asNumber(value);
  const year = Number(iso[1]);
  const month = Number(iso[2]);
  const day = Number(iso[3]);
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? toDateSerial(time) : error("#VALUE!");
}

function calculateDate({ name, args }: FunctionCall, scope: OfficeFormulaScope): OfficeCellValue {
  if (name === "TODAY") {
    if (args.length) return error("#VALUE!");
    const day = scope.today?.();
    if (day === undefined) return error("#VALUE!");
    return Number.isInteger(day) && day >= 0 && day <= MAX_DATE_SERIAL ? day : error("#NUM!");
  }
  if (name === "DATE") {
    if (args.length !== 3) return error("#VALUE!");
    const year = asNumber(scalar(args[0], scope));
    const month = asNumber(scalar(args[1], scope));
    const day = asNumber(scalar(args[2], scope));
    if (typeof year !== "number") return year;
    if (typeof month !== "number") return month;
    if (typeof day !== "number") return day;
    const wholeYear = Math.trunc(year);
    if (year < 0 || wholeYear > 9999 || Math.abs(month) > 120_000 || Math.abs(day) > MAX_DATE_SERIAL) return error("#NUM!");
    const actualYear = wholeYear < 1900 ? wholeYear + 1900 : wholeYear;
    const firstOfMonth = Date.UTC(actualYear, Math.trunc(month) - 1, 1);
    if (firstOfMonth < Date.UTC(1900, 0, 1) || firstOfMonth > Date.UTC(9999, 11, 31)) return error("#NUM!");
    const serial = toDateSerial(firstOfMonth) + Math.trunc(day) - 1;
    return Number.isInteger(serial) && serial >= 0 && serial <= MAX_DATE_SERIAL ? serial : error("#NUM!");
  }
  if (args.length !== 1) return error("#VALUE!");
  const input = formatDateValue(scalar(args[0], scope));
  if (typeof input !== "number") return input;
  if (input < 0 || input >= MAX_DATE_SERIAL + 1) return error("#NUM!");
  const serial = Math.floor(input);
  if (serial === 0) return name === "DAY" ? 0 : name === "MONTH" ? 1 : 1900;
  if (serial === 60) return name === "DAY" ? 29 : name === "MONTH" ? 2 : 1900;
  const date = new Date(SERIAL_EPOCH + (serial >= 61 ? serial - 1 : serial) * DAY_MS);
  return name === "DAY" ? date.getUTCDate() : name === "MONTH" ? date.getUTCMonth() + 1 : date.getUTCFullYear();
}

function rangeHeight(range: OfficeRange) { return range.bottom - range.top + 1; }
function rangeWidth(range: OfficeRange) { return range.right - range.left + 1; }
function sameDimensions(a: OfficeRange, b: OfficeRange) {
  return rangeHeight(a) === rangeHeight(b) && rangeWidth(a) === rangeWidth(b);
}

function calculateConditional({ name, args }: FunctionCall, scope: OfficeFormulaScope): OfficeCellValue {
  const multi = name === "COUNTIFS" || name === "SUMIFS";
  const count = name === "COUNTIF" || name === "COUNTIFS";
  const firstPair = name === "SUMIFS" ? 1 : 0;
  if (multi ? args.length - firstPair < 2 || (args.length - firstPair) % 2 !== 0 : args.length < 2 || args.length > (count ? 2 : 3)) {
    return error("#VALUE!");
  }

  const shape = rangeReference(args[firstPair]);
  if (!shape) return error("#VALUE!");
  const countArgs = multi ? args.length : 2;
  const checks: { values: readonly OfficeCellValue[]; matches: ReturnType<typeof criterion> }[] = [];
  for (let index = firstPair; index < countArgs; index += 2) {
    const ref = rangeReference(args[index]);
    if (!ref || !sameDimensions(ref.range, shape.range)) return error("#VALUE!");
    const values = evaluate(args[index], scope);
    if (isOfficeFormulaError(values) && args[index].kind === "range") return values;
    checks.push({ values: asValues(values), matches: criterion(scalar(args[index + 1], scope), scope.consume) });
  }

  const needsTarget = name === "SUMIFS" || (!multi && args.length === 3);
  const target = name === "SUMIFS" ? rangeReference(args[0]) : needsTarget ? anchoredConditionalRange(args[0], args[2]) : undefined;
  if (needsTarget && (!target || !sameDimensions(shape.range, target.range))) return error("#VALUE!");
  if (target && (!isAddressValid({ row: target.range.top, column: target.range.left }) || !isAddressValid({ row: target.range.bottom, column: target.range.right }))) {
    return error("#REF!");
  }
  const length = checks[0].values.length;
  const width = rangeWidth(shape.range);
  if (!scope.consume(length * (checks.length + Number(Boolean(target))))) return error("#LIMIT!");
  let total = 0;
  let quantity = 0;
  for (let index = 0; index < length; index++) {
    if (!checks.every(({ values, matches }) => matches(values[index]))) continue;
    if (count) {
      quantity++;
      continue;
    }
    const value = target
      ? scope.read({ row: target.range.top + Math.floor(index / width), column: target.range.left + index % width }, target.sheet)
      : checks[0].values[index];
    if (isOfficeFormulaError(value)) return value;
    if (typeof value === "number" || (name === "SUMIFS" && typeof value === "boolean")) {
      total += Number(value);
      quantity++;
    }
  }
  if (name === "AVERAGEIF") return quantity ? finite(total / quantity) : error("#DIV/0!");
  return count ? quantity : finite(total);
}

type MatchMode = -1 | 0 | 1;
const lookupFunctions = new Set(["VLOOKUP", "HLOOKUP", "INDEX", "MATCH"]);

function findMatch(
  target: string | number | boolean,
  count: number,
  mode: MatchMode,
  read: (offset: number) => OfficeCellValue,
  consume: OfficeFormulaScope["consume"],
): number {
  if (!consume(count)) throw new FormulaIssue("#LIMIT!");
  const pattern = mode === 0 && typeof target === "string" ? wildcardPattern(comparableText(target)) : null;
  let best = -1;
  let previous: string | number | boolean | undefined;
  for (let index = 0; index < count; index++) {
    const actual = read(index);
    if (actual === null || isOfficeFormulaError(actual)) continue;
    if (mode !== 0 && previous !== undefined && mode * compare(previous, actual) > 0) return -1;
    previous = actual;
    if (typeof actual !== typeof target) continue;
    if (mode === 0) {
      if (pattern ? matchesPattern(String(actual), pattern, consume) : compare(actual, target) === 0) return index;
    } else {
      const order = compare(actual, target);
      if (mode < 0 && order === 0) return index;
      if (mode * order <= 0) best = index;
    }
  }
  return best;
}

function calculateLookup({ name, args }: FunctionCall, scope: OfficeFormulaScope): OfficeCellValue {
  const at = name === "INDEX" ? 0 : 1;
  const table = args[at] && rangeReference(args[at]);
  if (!table) return error("#VALUE!");
  const { range, sheet } = table;
  const height = rangeHeight(range);
  const width = rangeWidth(range);
  if (!isAddressValid({ row: range.top, column: range.left }) || !isAddressValid({ row: range.bottom, column: range.right })) return error("#REF!");
  if (height * width > RANGE_LIMIT) return error("#LIMIT!");
  const read = (row: number, column: number) => scope.read({ row: range.top + row, column: range.left + column }, sheet);

  if (name === "INDEX") {
    if (args.length < 2 || args.length > 3) return error("#VALUE!");
    const index = asNumber(scalar(args[1], scope));
    const column = args.length === 3 ? asNumber(scalar(args[2], scope)) : height === 1 ? index : 1;
    if (typeof index !== "number") return index;
    if (typeof column !== "number") return column;
    const rowIndex = args.length === 2 && height === 1 ? 0 : Math.trunc(index) - 1;
    const columnIndex = Math.trunc(column) - 1;
    if (rowIndex < 0 || columnIndex < 0 || (args.length === 2 && height > 1 && width > 1)) return error("#VALUE!");
    if (rowIndex >= height || columnIndex >= width) return error("#REF!");
    return read(rowIndex, columnIndex) ?? 0;
  }

  const needle = scalar(args[0], scope);
  if (isOfficeFormulaError(needle)) return needle;
  if (name === "MATCH") {
    if (args.length < 2 || args.length > 3) return error("#VALUE!");
    if (height > 1 && width > 1) return error("#N/A");
    const requested = args.length === 3 ? asNumber(scalar(args[2], scope)) : 1;
    if (typeof requested !== "number") return requested;
    const column = width === 1;
    const found = findMatch(needle ?? 0, column ? height : width, Math.sign(requested) as MatchMode, offset => column ? read(offset, 0) : read(0, offset), scope.consume);
    return found < 0 ? error("#N/A") : found + 1;
  }

  if (args.length < 3 || args.length > 4) return error("#VALUE!");
  const requested = asNumber(scalar(args[2], scope));
  const approximate = args.length === 4 ? bool(scalar(args[3], scope)) : true;
  if (typeof requested !== "number") return requested;
  if (typeof approximate !== "boolean") return approximate;
  const vertical = name === "VLOOKUP";
  const resultIndex = Math.trunc(requested) - 1;
  if (resultIndex < 0) return error("#VALUE!");
  if (resultIndex >= (vertical ? width : height)) return error("#REF!");
  const found = findMatch(needle ?? 0, vertical ? height : width, approximate ? 1 : 0, offset => vertical ? read(offset, 0) : read(0, offset), scope.consume);
  if (found < 0) return error("#N/A");
  return (vertical ? read(found, resultIndex) : read(resultIndex, found)) ?? 0;
}

function computeCall(expression: FunctionCall, scope: OfficeFormulaScope): OfficeCellValue {
  const { args, name } = expression;
  if (!allowedNames.has(name)) return error("#NAME?");
  const size = args.length;
  if (dateFunctions.has(name)) return calculateDate(expression, scope);
  if (numericFunctions.has(name)) return calculateNumeric(expression, scope);
  if (textFunctions.has(name)) return calculateText(expression, scope);
  if (lookupFunctions.has(name)) return calculateLookup(expression, scope);
  if (name === "COUNTIF" || name === "COUNTIFS" || name === "SUMIF" || name === "SUMIFS" || name === "AVERAGEIF") {
    return calculateConditional(expression, scope);
  }
  if (name === "IF") {
    if (size < 2 || size > 3) return error("#VALUE!");
    const condition = bool(asCellValue(evaluate(args[0], scope)));
    if (typeof condition !== "boolean") return condition;
    return condition || size === 3 ? asCellValue(evaluate(args[condition ? 1 : 2], scope)) : false;
  }
  if (name === "IFERROR") {
    if (size !== 2) return error("#VALUE!");
    const result = scalar(args[0], scope);
    if (!isOfficeFormulaError(result) || result.error === "#LIMIT!" || result.error === "#CYCLE!" || result.error === "#FORMULA!") return result;
    return scalar(args[1], scope);
  }
  if (name === "NOT") {
    if (size !== 1) return error("#VALUE!");
    const result = bool(scalar(args[0], scope));
    return typeof result === "boolean" ? !result : result;
  }
  if (size === 0) return error("#VALUE!");
  if (name === "COUNTBLANK") {
    if (size !== 1 || !rangeReference(args[0])) return error("#VALUE!");
    const blanks = evaluate(args[0], scope);
    if (isOfficeFormulaError(blanks) && args[0].kind === "range") return blanks;
    return asValues(blanks).filter(value => value === null || value === "").length;
  }
  const values = args.map(arg => evaluate(arg, scope));
  const flattened = values.flatMap(asValues);
  if (name === "COUNTA") return flattened.filter(value => value !== null).length;
  if (name === "COUNT") return values.reduce<number>((count, value, index) => count + directNumbers(value, args[index]).length, 0);
  const bad = flattened.find(isOfficeFormulaError);
  if (bad) return bad;
  if (name === "AND" || name === "OR") {
    const logical = values.flatMap((value, index) => {
      const entries = asValues(value);
      return (args[index].kind === "ref" || args[index].kind === "range" ? entries.filter(entry => typeof entry === "boolean" || typeof entry === "number") : entries).map(bool);
    });
    const invalid = logical.find(value => typeof value !== "boolean");
    if (invalid) return invalid;
    if (logical.length === 0) return error("#VALUE!");
    return name === "AND" ? logical.every(Boolean) : logical.some(Boolean);
  }
  const numerical = values.flatMap((value, index) => directNumbers(value, args[index]));
  const invalid = values.find((value, index) => args[index].kind !== "ref" && args[index].kind !== "range" && typeof asNumber(asCellValue(value)) !== "number");
  if (invalid !== undefined) return error("#VALUE!");
  if (name === "AVERAGE" && numerical.length === 0) return error("#DIV/0!");
  if (numerical.length === 0) return 0;
  if (name === "MIN") return numerical.reduce((a, b) => Math.min(a, b));
  if (name === "MAX") return numerical.reduce((a, b) => Math.max(a, b));
  const sum = numerical.reduce((a, b) => a + b, 0);
  return finite(name === "AVERAGE" ? sum / numerical.length : sum);
}

const finite = (value: number): OfficeCellValue => Number.isFinite(value) ? value : error("#NUM!");

function evaluate(expression: Expression, scope: OfficeFormulaScope): Argument {
  if (!scope.consume(1)) return error("#LIMIT!");
  if (expression.kind === "literal") return expression.value;
  if (expression.kind === "ref") return isAddressValid(expression) ? scope.read(expression, expression.sheet) : error("#REF!");
  if (expression.kind === "range") {
    const { first, last } = expression;
    if (!isAddressValid(first) || !isAddressValid(last) || (last.sheet && comparableText(first.sheet ?? "") !== comparableText(last.sheet))) return error("#REF!");
    const range = officeRangeBetween(first, last);
    const size = (range.bottom - range.top + 1) * (range.right - range.left + 1);
    if (size > RANGE_LIMIT || !scope.consume(size)) return error("#LIMIT!");
    const values: OfficeCellValue[] = [];
    for (let row = range.top; row <= range.bottom; row++) {
      for (let column = range.left; column <= range.right; column++) values.push(scope.read({ row, column }, first.sheet));
    }
    return { values };
  }
  if (expression.kind === "call") return computeCall(expression, scope);
  if (expression.kind === "unary") {
    const scalar = asNumber(asCellValue(evaluate(expression.inner, scope)));
    if (typeof scalar !== "number") return scalar;
    return expression.operator === "%" ? scalar / 100 : expression.operator === "-" ? -scalar : scalar;
  }
  const { operator } = expression;
  const left = asCellValue(evaluate(expression.left, scope));
  if (isOfficeFormulaError(left)) return left;
  const right = asCellValue(evaluate(expression.right, scope));
  if (isOfficeFormulaError(right)) return right;
  if (operator === "&") {
    const text = wordFor(left) + wordFor(right);
    return text.length <= FORMULA_TEXT_LIMIT && scope.consume(Math.ceil(text.length / 32)) ? text : error("#LIMIT!");
  }
  if ((formulaPriority.get(operator) ?? 0) === 1) return comparison(operator, compare(left, right));
  const a = asNumber(left);
  const b = asNumber(right);
  if (typeof a !== "number") return a;
  if (typeof b !== "number") return b;
  if (operator === "+") return finite(a + b);
  if (operator === "-") return finite(a - b);
  if (operator === "*") return finite(a * b);
  if (operator === "/") return b === 0 ? error("#DIV/0!") : finite(a / b);
  if (a === 0 && b < 0) return error("#DIV/0!");
  return finite(a ** b);
}

function safeReferences(expression: Expression): boolean {
  if (expression.kind === "ref") return expression.sheet === undefined || /^[^\[\]:*?/\\\u0000-\u001f]{1,31}$/u.test(expression.sheet);
  if (expression.kind === "range") {
    const { first, last } = expression;
    return safeReferences(first) && safeReferences(last)
      && (last.sheet === undefined || comparableText(first.sheet ?? "") === comparableText(last.sheet));
  }
  if (expression.kind === "unary") return safeReferences(expression.inner);
  if (expression.kind === "binary") return safeReferences(expression.left) && safeReferences(expression.right);
  if (expression.kind === "call") return expression.args.every(safeReferences);
  return true;
}

export function evaluateOfficeFormula(formula: string, scope: OfficeFormulaScope): OfficeCellValue {
  try {
    const expression = parse(formula);
    return safeReferences(expression) ? asCellValue(evaluate(expression, scope)) ?? 0 : error("#REF!");
  } catch (issue) {
    if (issue instanceof FormulaIssue) return error(issue.code);
    throw issue;
  }
}

/** The source excludes the leading '='. Parsing and dependency collection do not capture workbook state. */
export function compileOfficeFormula(source: string): OfficeCompiledFormula {
  const invalid = (code: OfficeFormulaError): OfficeCompiledFormula => ({
    dependencies: [], volatile: false, evaluate: () => error(code),
  });
  try {
    const expression = parse(source);
    if (!safeReferences(expression)) return invalid("#REF!");
    return {
      ...describeFormula(expression),
      evaluate(scope) {
        try { return asCellValue(evaluate(expression, scope)) ?? 0; }
        catch (issue) {
          if (issue instanceof FormulaIssue) return error(issue.code);
          throw issue;
        }
      },
    };
  } catch (issue) {
    if (issue instanceof FormulaIssue) return invalid(issue.code);
    throw issue;
  }
}

type EditableReference = Pick<Reference, "row" | "column" | "sheet" | "absoluteRow" | "absoluteColumn">;
type ReferenceMapper = (ref: EditableReference, owner?: string) => EditableReference | null;

function referenceSource(ref: EditableReference) {
  if (!isAddressValid(ref)) return "#REF!";
  const qualifier = ref.sheet === undefined ? "" : `'${ref.sheet.replaceAll("'", "''")}'!`;
  return `${qualifier}${ref.absoluteColumn ? "$" : ""}${officeColumnLabel(ref.column)}${ref.absoluteRow ? "$" : ""}${ref.row + 1}`;
}

export function rewriteOfficeFormulaReferences(source: string, map: ReferenceMapper, mapRange?: (first: EditableReference, last: EditableReference) => readonly [EditableReference, EditableReference] | null): string {
  const patches: { start: number; end: number; text: string }[] = [];
  try {
    function collect(node: Expression) {
      if (node.kind === "ref") {
        const ref = map(node, node.sheet);
        patches.push({ start: node.start, end: node.end, text: ref ? referenceSource(ref) : "#REF!" });
      } else if (node.kind === "range") {
        const { first, last } = node;
        const range = mapRange ? mapRange(first, last) : [map(first, first.sheet), map(last, last.sheet ?? first.sheet)];
        const valid = range && range[0] && range[1] && isAddressValid(range[0]) && isAddressValid(range[1]);
        patches.push({ start: first.start, end: last.end, text: valid ? `${referenceSource(range[0]!)}:${referenceSource(range[1]!)}` : "#REF!" });
      } else if (node.kind === "call") {
        node.args.forEach(collect);
      } else if (node.kind === "binary") {
        collect(node.left);
        collect(node.right);
      } else if (node.kind === "unary") {
        collect(node.inner);
      }
    }
    const parsed = parse(source);
    if (!safeReferences(parsed)) return source;
    collect(parsed);
  } catch (issue) {
    if (issue instanceof FormulaIssue) return source;
    throw issue;
  }
  return patches.sort((a, b) => b.start - a.start).reduce((formula, patch) => formula.slice(0, patch.start) + patch.text + formula.slice(patch.end), source);
}

export function offsetOfficeFormula(source: string, rows: number, columns: number) {
  if (rows === 0 && columns === 0) return source;
  return rewriteOfficeFormulaReferences(source, ref => ({
    ...ref,
    row: ref.row + (ref.absoluteRow ? 0 : rows),
    column: ref.column + (ref.absoluteColumn ? 0 : columns),
  }));
}
