const ACADEMY_POLICY_VERSION = "office-academy/1";
const DATA_ENTRY_POLICY_VERSION = "office-data-entry/1";

interface AcademyLesson {
  readonly id: string;
  readonly title: string;
  readonly level: number;
  readonly category: "training" | "exam-pattern";
  readonly policyVersion: string;
  readonly durationSeconds?: number;
  readonly instructions: readonly string[];
}

interface Criterion {
  readonly id: string;
  readonly label: string;
  readonly points: number;
}

export type WordAcademyCriterion = Criterion & (
  | { readonly kind: "text"; readonly text: string; readonly match: "exact" | "includes" | "absent"; readonly paragraphIndex?: number }
  | { readonly kind: "inline"; readonly text: string; readonly property: "bold" | "italic" | "underline" | "fontSize" | "fontFamily" | "color" | "highlight" | "superscript" | "subscript"; readonly value: boolean | number | string; readonly exclusive?: true }
  | { readonly kind: "paragraph"; readonly text: string; readonly property: "align" | "indentPt" | "lineSpacing" | "spaceAfterPt"; readonly value: string | number }
  | { readonly kind: "heading"; readonly text: string; readonly level: 1 | 2 | 3 }
  | { readonly kind: "list"; readonly ordered: boolean; readonly items: readonly string[] }
  | { readonly kind: "table"; readonly rows: number; readonly columns: number; readonly cells?: readonly (readonly string[])[] }
  | { readonly kind: "page"; readonly property: "paper" | "orientation" | "header" | "footer"; readonly value: string }
);

type CellValue = string | number | boolean;

export type ExcelAcademyCriterion = Criterion & (
  | { readonly kind: "cell"; readonly address: string; readonly value: CellValue; readonly cellType?: "text" | "date" | "number" | "boolean" }
  | {
    readonly kind: "formula"; readonly address: string; readonly value: CellValue; readonly formula?: string; readonly requiredFunction?: string;
    readonly probes?: readonly { readonly cells: Readonly<Record<string, number>>; readonly value: number }[];
  }
  | { readonly kind: "format"; readonly address: string; readonly property: "bold" | "italic" | "underline" | "fontSize" | "color" | "fill" | "border" | "align" | "wrap" | "numberFormat" | "decimals"; readonly value: CellValue }
  | { readonly kind: "sheet"; readonly name: string }
  | { readonly kind: "row-order"; readonly range: string; readonly values: readonly CellValue[] }
  | { readonly kind: "filter"; readonly range: string; readonly visibleRows: readonly number[] }
);

export interface WordAcademyLesson extends AcademyLesson {
  readonly track: "word";
  readonly language: "en" | "hi";
  readonly starter: readonly string[];
  readonly criteria: readonly WordAcademyCriterion[];
}

export interface ExcelAcademyLesson extends AcademyLesson {
  readonly track: "excel";
  readonly starter: { readonly sheetName: string; readonly cells: Readonly<Record<string, string>> };
  readonly criteria: readonly ExcelAcademyCriterion[];
}

export interface DataEntryColumn {
  readonly id: string;
  readonly label: string;
  readonly kind: "text" | "identifier" | "date" | "number" | "choice";
  readonly precision?: number;
  readonly choices?: readonly string[];
  readonly min?: number;
  readonly max?: number;
}

export interface DataEntryLesson extends AcademyLesson {
  readonly track: "data";
  readonly columns: readonly DataEntryColumn[];
  readonly rows: readonly (readonly string[])[];
  readonly sourceRows?: readonly (readonly string[])[];
  readonly sourceDocument?: { readonly title: string; readonly text: string };
  readonly worksheet?: ExcelAcademyLesson;
}

export type OfficeAcademyLesson = WordAcademyLesson | ExcelAcademyLesson | DataEntryLesson;

function freezeDefinitions<T>(definition: T): T {
  if (definition !== null && typeof definition === "object" && !Object.isFrozen(definition)) {
    for (const value of Object.values(definition)) freezeDefinitions(value);
    Object.freeze(definition);
  }
  return definition;
}

function wordLesson(lesson: Omit<WordAcademyLesson, "track" | "policyVersion" | "instructions">): WordAcademyLesson {
  return { ...lesson, track: "word", policyVersion: ACADEMY_POLICY_VERSION, instructions: lesson.criteria.map(({ label }) => label) };
}

function excelLesson(lesson: Omit<ExcelAcademyLesson, "track" | "policyVersion" | "instructions">): ExcelAcademyLesson {
  return { ...lesson, track: "excel", policyVersion: ACADEMY_POLICY_VERSION, instructions: lesson.criteria.map(({ label }) => label) };
}

const hindiHeading = "पुस्तकालय निरीक्षण प्रतिवेदन";
const hindiReport = "शाखा ने पंजी और पुस्तकों की सूची का मिलान किया। अगले सप्ताह लंबित अभिलेखों का सत्यापन किया जाएगा।";
const noticeSubject = "Revised dispatch window";
const noticeCopy = "The dispatch desk will receive outgoing files between 10:00 and 12:30.";

export const OFFICE_WORD_LESSONS: readonly WordAcademyLesson[] = freezeDefinitions([
  wordLesson({
    id: "word-01-office-notice", title: "Edit a desk notice", level: 1, language: "en", category: "training",
    starter: [noticeSubject, "The dispatch desk will receive outgoing files between 10:00 and 12:00."],
    criteria: [
      { id: "subject", kind: "text", label: "Keep “Revised dispatch window” on its own line.", points: 1, text: noticeSubject, match: "exact" },
      { id: "window", kind: "text", label: "Change the closing time from 12:00 to 12:30 without changing the rest of the sentence.", points: 2, text: noticeCopy, match: "exact" },
      { id: "signature", kind: "text", label: "On a new line, type “Registry desk”.", points: 1, text: "Registry desk", match: "exact" },
    ],
  }),
  wordLesson({
    id: "word-02-selective-emphasis", title: "Emphasize selected text", level: 2, language: "en", category: "training",
    starter: ["Send the verified register to the reviewing officer by Friday."],
    criteria: [
      { id: "bold-register", kind: "inline", label: "Make only “verified register” bold.", points: 2, text: "verified register", property: "bold", value: true, exclusive: true },
      { id: "italic-officer", kind: "inline", label: "Italicize “reviewing officer”.", points: 1, text: "reviewing officer", property: "italic", value: true },
      { id: "underline-day", kind: "inline", label: "Underline “Friday”.", points: 1, text: "Friday", property: "underline", value: true },
    ],
  }),
  wordLesson({
    id: "word-03-paragraphs", title: "Format a circular", level: 3, language: "en", category: "training",
    starter: ["Quarterly file review", "Each section should verify the pending register and bring one signed copy.", "Reply by Monday"],
    criteria: [
      { id: "title-alignment", kind: "paragraph", label: "Center “Quarterly file review”.", points: 1, text: "Quarterly file review", property: "align", value: "center" },
      { id: "body-spacing", kind: "paragraph", label: "Set the second paragraph to 1.5 line spacing.", points: 2, text: "Each section should verify the pending register and bring one signed copy.", property: "lineSpacing", value: 1.5 },
      { id: "closing-alignment", kind: "paragraph", label: "Right-align “Reply by Monday”.", points: 1, text: "Reply by Monday", property: "align", value: "right" },
    ],
  }),
  wordLesson({
    id: "word-04-list-table", title: "Build an inventory handover", level: 4, language: "en", category: "training",
    starter: ["Handover checklist", "Count cartons", "Check seals"],
    criteria: [
      { id: "sequence", kind: "list", label: "Make “Count cartons” and “Check seals” a numbered list in that order.", points: 2, ordered: true, items: ["Count cartons", "Check seals"] },
      { id: "table-size", kind: "table", label: "Insert a table with three rows and two columns.", points: 2, rows: 3, columns: 2 },
      { id: "table-records", kind: "table", label: "Fill the table in row order: Item | Count, Cartons | 12, Seals | 8.", points: 3, rows: 3, columns: 2, cells: [["Item", "Count"], ["Cartons", "12"], ["Seals", "8"]] },
    ],
  }),
  wordLesson({
    id: "word-05-page-setup", title: "Set up an A4 handout", level: 5, language: "en", category: "training",
    starter: ["Weekly desk allocation", "Prepare a wide handout for the shared workroom."],
    criteria: [
      { id: "paper", kind: "page", label: "Set the paper to A4.", points: 1, property: "paper", value: "A4" },
      { id: "landscape", kind: "page", label: "Use landscape orientation.", points: 2, property: "orientation", value: "landscape" },
      { id: "header", kind: "page", label: "Set the page header to “Admin office”.", points: 1, property: "header", value: "Admin office" },
      { id: "footer", kind: "page", label: "Set the page footer to “Internal handout”.", points: 1, property: "footer", value: "Internal handout" },
    ],
  }),
  wordLesson({
    id: "word-06-hindi-report", title: "Write a Hindi inspection report", level: 6, language: "hi", category: "training",
    starter: [hindiHeading],
    criteria: [
      { id: "report-heading", kind: "heading", label: "Make “पुस्तकालय निरीक्षण प्रतिवेदन” a level 1 heading.", points: 2, text: hindiHeading, level: 1 },
      { id: "report-body", kind: "text", label: "Enter this as one paragraph. " + hindiReport, points: 3, text: hindiReport, match: "exact" },
      { id: "report-emphasis", kind: "inline", label: "Bold only “लंबित अभिलेखों” in the body.", points: 2, text: "लंबित अभिलेखों", property: "bold", value: true, exclusive: true },
    ],
  }),
  wordLesson({
    id: "word-07-timed-office-note", title: "Timed registry note", level: 7, language: "en", category: "exam-pattern", durationSeconds: 360,
    starter: ["File verification note", "The originals must be matched to the preliminary register.", "Pending action"],
    criteria: [
      { id: "note-heading", kind: "heading", label: "Set “File verification note” to Heading 1.", points: 2, text: "File verification note", level: 1 },
      { id: "replace-register", kind: "text", label: "Replace “preliminary” with “signed”, keeping the rest of the body sentence.", points: 3, text: "The originals must be matched to the signed register.", match: "exact" },
      { id: "body-emphasis", kind: "inline", label: "Bold only “signed register” in the sentence.", points: 2, text: "signed register", property: "bold", value: true, exclusive: true },
      { id: "pending-label", kind: "paragraph", label: "Center “Pending action”.", points: 1, text: "Pending action", property: "align", value: "center" },
      { id: "pending-table", kind: "table", label: "Insert a two-row, two-column table with rows Ref | Status and REG-08 | Filed.", points: 2, rows: 2, columns: 2, cells: [["Ref", "Status"], ["REG-08", "Filed"]] },
    ],
  }),
]);

const inventoryStarter = {
  sheetName: "Inventory",
  cells: {
    A1: "Item", B1: "Units", C1: "Location",
    A2: "Box", B2: "14", C2: "North",
    A3: "Tray", B3: "8", C3: "South",
    A4: "Folder", B4: "32", C4: "North",
    A5: "Label", B5: "19", C5: "South",
  },
};

export const OFFICE_EXCEL_LESSONS: readonly ExcelAcademyLesson[] = freezeDefinitions([
  excelLesson({
    id: "excel-01-cell-addresses", title: "Find the right cells", level: 1, category: "training", starter: { sheetName: "Dispatch", cells: { A1: "Code", C1: "Quantity" } },
    criteria: [
      { id: "code", kind: "cell", label: "Enter DSP-016 in A2.", points: 1, address: "A2", value: "DSP-016", cellType: "text" },
      { id: "quantity", kind: "cell", label: "Enter the number 16 in C2.", points: 1, address: "C2", value: 16, cellType: "number" },
      { id: "second-row", kind: "cell", label: "Enter DSP-017 in A3.", points: 1, address: "A3", value: "DSP-017", cellType: "text" },
    ],
  }),
  excelLesson({
    id: "excel-02-typed-records", title: "Enter a dated record", level: 2, category: "training",
    starter: { sheetName: "Register", cells: { A1: "Reference", B1: "Received", C1: "Units" } },
    criteria: [
      { id: "text", kind: "cell", label: "Enter REG-004 as text in A2.", points: 1, address: "A2", value: "REG-004", cellType: "text" },
      { id: "date", kind: "cell", label: "Enter 2026-08-04 as a date in B2.", points: 2, address: "B2", value: "2026-08-04", cellType: "date" },
      { id: "number", kind: "cell", label: "Enter 16.5 as a number in C2.", points: 1, address: "C2", value: 16.5, cellType: "number" },
    ],
  }),
  excelLesson({
    id: "excel-03-financial-format", title: "Format an expenses sheet", level: 3, category: "training",
    starter: { sheetName: "Expenses", cells: { A1: "Charge", B1: "Amount", A2: "Paper", B2: "285.5", A3: "Folders", B3: "143.25" } },
    criteria: [
      { id: "charge-heading", kind: "format", label: "Bold the heading in A1.", points: 1, address: "A1", property: "bold", value: true },
      { id: "amount-heading", kind: "format", label: "Center the heading in B1.", points: 1, address: "B1", property: "align", value: "center" },
      { id: "currency", kind: "format", label: "Apply currency format to B2.", points: 2, address: "B2", property: "numberFormat", value: "currency" },
      { id: "preserve-value", kind: "cell", label: "Keep the original numeric value of B2 after changing its format.", points: 1, address: "B2", value: 285.5, cellType: "number" },
    ],
  }),
  excelLesson({
    id: "excel-04-absolute-reference", title: "Apply a shared rate", level: 4, category: "training",
    starter: { sheetName: "Rates", cells: { A1: "Units", B1: "Amount", D1: "12.5", A2: "7", A3: "3" } },
    criteria: [
      { id: "formula-first", kind: "formula", label: "In B2 enter =A2*$D$1 so the rate reference stays fixed.", points: 2, address: "B2", value: 87.5, formula: "=A2*$D$1" },
      { id: "formula-second", kind: "formula", label: "Fill down or enter =A3*$D$1 in B3.", points: 2, address: "B3", value: 37.5, formula: "=A3*$D$1" },
      { id: "result", kind: "cell", label: "Put the difference between the two amounts in B4. Any correct numeric method earns this mark.", points: 1, address: "B4", value: 50 },
    ],
  }),
  excelLesson({
    id: "excel-05-aggregates", title: "Summarize weekly volumes", level: 5, category: "training",
    starter: { sheetName: "Volumes", cells: { A1: "Units", A2: "12", A3: "20", A4: "16", A5: "8", C1: "Total", D1: "Average", E1: "High count" } },
    criteria: [
      { id: "sum", kind: "formula", label: "Use SUM over A2:A5 in C2.", points: 2, address: "C2", value: 56, requiredFunction: "SUM", formula: "=SUM(A2:A5)" },
      { id: "average", kind: "formula", label: "Use AVERAGE over A2:A5 in D2.", points: 2, address: "D2", value: 14, requiredFunction: "AVERAGE", formula: "=AVERAGE(A2:A5)" },
      { id: "countif", kind: "formula", label: "Use COUNTIF over A2:A5 in E2 to count values greater than 12.", points: 2, address: "E2", value: 2, requiredFunction: "COUNTIF", formula: '=COUNTIF(A2:A5,">12")' },
    ],
  }),
  excelLesson({
    id: "excel-06-sort-filter", title: "Organize a stock register", level: 6, category: "training", starter: inventoryStarter,
    criteria: [
      { id: "sort-units", kind: "row-order", label: "Sort complete rows 2–5 by Units from smallest to largest.", points: 2, range: "B2:B5", values: [8, 14, 19, 32] },
      { id: "sort-whole-records", kind: "row-order", label: "Keep each item with its units when sorting.", points: 2, range: "A2:A5", values: ["Tray", "Box", "Label", "Folder"] },
      { id: "filter-location", kind: "filter", label: "After sorting, filter C2:C5 to show only North records.", points: 2, range: "C2:C5", visibleRows: [3, 5] },
    ],
  }),
  excelLesson({
    id: "excel-07-invoice", title: "Prepare an office invoice", level: 7, category: "training",
    starter: { sheetName: "Draft", cells: { A1: "Item", B1: "Quantity", C1: "Unit price", D1: "Amount", A2: "Card envelopes", B2: "5", C2: "12.5", A3: "Record folders", B3: "3", C3: "24" } },
    criteria: [
      { id: "sheet-name", kind: "sheet", label: "Rename the worksheet “Invoice”.", points: 1, name: "Invoice" },
      { id: "line-first", kind: "formula", label: "Calculate the first line in D2 using the quantity and unit price in that row.", points: 2, address: "D2", value: 62.5, formula: "=B2*C2" },
      { id: "line-second", kind: "formula", label: "Calculate the second line in D3 using the quantity and unit price in that row.", points: 2, address: "D3", value: 72, formula: "=B3*C3" },
      { id: "total", kind: "formula", label: "In D4 use SUM for both invoice lines.", points: 2, address: "D4", value: 134.5, requiredFunction: "SUM", formula: "=SUM(D2:D3)" },
      { id: "currency", kind: "format", label: "Apply currency format to the total in D4.", points: 1, address: "D4", property: "numberFormat", value: "currency" },
    ],
  }),
  excelLesson({
    id: "excel-08-timed-attendance", title: "Timed attendance summary", level: 8, category: "exam-pattern", durationSeconds: 420,
    starter: { sheetName: "Attendance", cells: { A1: "Staff code", B1: "Hours", C1: "Status", A2: "EMP-104", A3: "EMP-218", A4: "EMP-601", B2: "7.5", B3: "8", B4: "6.25" } },
    criteria: [
      { id: "worked-time", kind: "formula", label: "Use SUM over B2:B4 in B5.", points: 2, address: "B5", value: 21.75, requiredFunction: "SUM", formula: "=SUM(B2:B4)" },
      { id: "average", kind: "formula", label: "Use =ROUND(AVERAGE(B2:B4),1) in B6.", points: 2, address: "B6", value: 7.3, requiredFunction: "ROUND", formula: "=ROUND(AVERAGE(B2:B4),1)" },
      { id: "status", kind: "formula", label: 'Use =IF(B4<7,"Review","OK") in C4.', points: 2, address: "C4", value: "Review", requiredFunction: "IF", formula: '=IF(B4<7,"Review","OK")' },
      { id: "heading", kind: "format", label: "Bold the Status column heading in C1.", points: 1, address: "C1", property: "bold", value: true },
    ],
  }),
]);

function dataLesson(lesson: Omit<DataEntryLesson, "track" | "policyVersion" | "category">): DataEntryLesson {
  return { ...lesson, track: "data", policyVersion: DATA_ENTRY_POLICY_VERSION, category: "training" };
}

const employeeCode = { id: "employee", label: "Employee code", kind: "identifier" } as const;
const date = { id: "date", label: "Date (YYYY-MM-DD)", kind: "date" } as const;
const quantity = { id: "quantity", label: "Quantity", kind: "number", precision: 0, min: 0 } as const;
const unitPrice = { id: "price", label: "Unit price", kind: "number", precision: 2, min: 0 } as const;

export const OFFICE_DATA_ENTRY_LESSONS: readonly DataEntryLesson[] = freezeDefinitions([
  dataLesson({
    id: "data-01-employees", title: "Employee intake records", level: 1,
    instructions: ["Enter each employee record in the order shown.", "Preserve reference codes and enter dates as YYYY-MM-DD."],
    columns: [employeeCode, { id: "name", label: "Name", kind: "text" }, { id: "team", label: "Team", kind: "text" }, date],
    rows: [
      ["EMP-014", "Nila Vardhan", "Registry", "2026-08-04"],
      ["EMP-025", "Tejal Aroora", "Stores", "2026-08-09"],
      ["EMP-108", "Pratham Niral", "Dispatch", "2026-09-11"],
    ],
  }),
  dataLesson({
    id: "data-02-attendance", title: "Record staff attendance", level: 2,
    instructions: ["Copy the attendance rows and record hours to exactly one decimal place.", "Select the status that appears in each source row."],
    columns: [employeeCode, date, { id: "status", label: "Status", kind: "choice", choices: ["Present", "Leave", "Absent"] }, { id: "hours", label: "Hours", kind: "number", precision: 1, min: 0, max: 24 }],
    rows: [
      ["EMP-014", "2026-10-01", "Present", "7.5"],
      ["EMP-025", "2026-10-01", "Leave", "0.0"],
      ["EMP-108", "2026-10-01", "Present", "8.0"],
    ],
  }),
  dataLesson({
    id: "data-03-inventory", title: "Enter a stock delivery", level: 3,
    instructions: ["Enter the delivery lines, with whole quantities and prices to two decimal places.", "Use the linked worksheet to practise sorting and filtering stock."],
    columns: [{ id: "sku", label: "Stock code", kind: "identifier" }, { id: "item", label: "Item", kind: "text" }, quantity, unitPrice],
    rows: [["ST-007", "Labels", "19", "3.25"], ["ST-011", "Boxes", "14", "12.50"], ["ST-018", "Trays", "8", "26.95"], ["ST-029", "Folders", "32", "9.00"]],
    worksheet: OFFICE_EXCEL_LESSONS[5],
  }),
  dataLesson({
    id: "data-04-salary", title: "Check a salary ledger", level: 4,
    instructions: ["Enter each amount to exactly two decimal places with no currency sign or grouping separators.", "Compare each line against the source before submitting."],
    columns: [
      employeeCode,
      { id: "base", label: "Base pay", kind: "number", precision: 2, min: 0 },
      { id: "adjustment", label: "Adjustment", kind: "number", precision: 2 },
      { id: "deduction", label: "Deduction", kind: "number", precision: 2, min: 0 },
    ],
    rows: [["EMP-014", "28450.00", "375.50", "1520.00"], ["EMP-025", "32680.50", "-125.25", "1675.25"], ["EMP-108", "31895.25", "190.00", "1720.00"]],
    worksheet: OFFICE_EXCEL_LESSONS[3],
  }),
  dataLesson({
    id: "data-05-addresses", title: "Enter address labels", level: 5,
    instructions: ["Preserve the leading zeros in desk and postal reference codes.", "The places, reference codes and organisations in this exercise are fictional."],
    columns: [{ id: "desk", label: "Desk code", kind: "identifier" }, { id: "street", label: "Street", kind: "text" }, { id: "locality", label: "Locality", kind: "text" }, { id: "postcode", label: "Postal reference", kind: "identifier" }],
    rows: [["0041", "11 Gulmor Lane", "Navira Ward", "001704"], ["0066", "20 Erava Court", "Meyron Ward", "006802"], ["0104", "8 Indora Walk", "Chalmin Ward", "009115"]],
  }),
  dataLesson({
    id: "data-06-invoices", title: "Prepare invoice lines", level: 6,
    instructions: ["Enter both invoice lines exactly.", "Open the linked invoice worksheet to compute amounts and format the total."],
    columns: [{ id: "invoiceline", label: "Line reference", kind: "identifier" }, { id: "description", label: "Description", kind: "text" }, quantity, unitPrice],
    rows: [["INV-006-01", "Card envelopes", "5", "12.50"], ["INV-006-02", "Record folders", "3", "24.00"]],
    worksheet: OFFICE_EXCEL_LESSONS[6],
  }),
  dataLesson({
    id: "data-07-customers", title: "Verify customer records", level: 7, durationSeconds: 300,
    instructions: ["Match each fictional customer reference, name, opening date and validation status.", "Review the entries against the source before the five-minute timer ends."],
    columns: [{ id: "customer", label: "Customer reference", kind: "identifier" }, { id: "company", label: "Customer", kind: "text" }, date, { id: "check", label: "Validation status", kind: "choice", choices: ["New", "Verified", "Needs review"] }],
    rows: [
      ["C-0021", "Meruva Paper Desk", "2026-02-19", "Verified"],
      ["C-0057", "Fennor Archive Works", "2024-02-29", "Needs review"],
      ["C-0119", "Talira Forms Studio", "2026-09-23", "New"],
      ["C-0150", "Vedrin Supply Room", "2026-10-07", "Verified"],
    ],
  }),
]);

export const OFFICE_ACADEMY_LESSONS: readonly OfficeAcademyLesson[] = Object.freeze([
  ...OFFICE_WORD_LESSONS, ...OFFICE_EXCEL_LESSONS, ...OFFICE_DATA_ENTRY_LESSONS,
]);

export type DataEntryFieldStatus = "correct" | "incorrect" | "omitted" | "precision";

export function dataEntryFieldId(rowIndex: number, columnIndex: number): string {
  return rowIndex + ":" + columnIndex;
}

function decimal(input: string) {
  const match = /^([+-]?)([0-9]{1,20})(?:\.([0-9]{1,10}))?$/.exec(input);
  if (!match) return null;
  const integer = match[2].replace(/^0+(?=[0-9])/, "");
  const fraction = match[3]?.replace(/0+$/, "") ?? "";
  const sign = match[1] === "-" && (integer !== "0" || fraction) ? "-" : "";
  return {
    normalized: sign + integer + (fraction ? "." + fraction : ""),
    precision: match[3]?.length ?? 0,
  };
}

export function classifyDataEntryField(column: DataEntryColumn, expected: string, value: string): DataEntryFieldStatus {
  const normalized = value.normalize("NFC").trim();
  if (!normalized) return expected ? "omitted" : "correct";
  if (column.kind !== "number") return normalized === expected.normalize("NFC") ? "correct" : "incorrect";

  const parsed = decimal(normalized);
  if (!parsed || parsed.normalized !== decimal(expected)?.normalized) return "incorrect";
  return column.precision === undefined || parsed.precision === column.precision ? "correct" : "precision";
}

export interface DataEntryScore {
  readonly policyVersion: string;
  readonly points: number;
  readonly maximumPoints: number;
  readonly fieldAccuracy: number;
  readonly correctFields: number;
  readonly incorrectFields: number;
  readonly omittedFields: number;
  readonly totalRecords: number;
  readonly correctRecords: number;
  readonly correctRecordsPerMinute: number;
  readonly numericFields: number;
  readonly numericPrecisionCorrect: number;
  readonly numericPrecisionErrors: number;
  readonly correctedFields: number;
  readonly elapsedMs: number;
  readonly fields: readonly {
    readonly id: string;
    readonly rowIndex: number;
    readonly columnIndex: number;
    readonly status: DataEntryFieldStatus;
  }[];
}

export function scoreDataEntry(
  lesson: DataEntryLesson,
  inputRows: readonly (readonly string[])[],
  observations: { readonly elapsedMs?: number; readonly correctedFieldIds?: ReadonlySet<string> } = {},
): DataEntryScore {
  const fields = lesson.rows.flatMap((row, rowIndex) => lesson.columns.map((column, columnIndex) => ({
    id: dataEntryFieldId(rowIndex, columnIndex),
    rowIndex,
    columnIndex,
    status: classifyDataEntryField(column, row[columnIndex], inputRows[rowIndex]?.[columnIndex] ?? ""),
  })));
  const correctFields = fields.filter(({ status }) => status === "correct").length;
  const omittedFields = fields.filter(({ status }) => status === "omitted").length;
  const numericFields = fields.filter(({ columnIndex }) => lesson.columns[columnIndex].kind === "number");
  const incompleteRecords = new Set(fields.filter(({ status }) => status !== "correct").map(({ rowIndex }) => rowIndex));
  const elapsedMs = observations.elapsedMs ?? 0;
  const duration = Number.isFinite(elapsedMs) ? Math.max(0, Math.round(elapsedMs)) : 0;
  const correctRecords = lesson.rows.length - incompleteRecords.size;
  return freezeDefinitions({
    policyVersion: lesson.policyVersion,
    points: correctFields,
    maximumPoints: fields.length,
    fieldAccuracy: fields.length ? Math.round((correctFields / fields.length) * 10000) / 100 : 0,
    correctFields,
    incorrectFields: fields.length - correctFields - omittedFields,
    omittedFields,
    totalRecords: lesson.rows.length,
    correctRecords,
    correctRecordsPerMinute: duration ? Math.round(correctRecords * 60_000 / duration * 100) / 100 : 0,
    numericFields: numericFields.length,
    numericPrecisionCorrect: numericFields.filter(({ status }) => status === "correct").length,
    numericPrecisionErrors: numericFields.filter(({ status }) => status === "precision").length,
    correctedFields: fields.filter(({ id, status }) => status === "correct" && observations.correctedFieldIds?.has(id)).length,
    elapsedMs: duration,
    fields,
  });
}
