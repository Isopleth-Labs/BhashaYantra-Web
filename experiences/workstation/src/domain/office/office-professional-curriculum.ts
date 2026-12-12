import {
  OFFICE_DATA_ENTRY_LESSONS, OFFICE_EXCEL_LESSONS, OFFICE_WORD_LESSONS,
  type DataEntryColumn, type DataEntryLesson, type ExcelAcademyCriterion, type ExcelAcademyLesson,
  type OfficeAcademyLesson, type WordAcademyCriterion, type WordAcademyLesson,
} from "./office-academy";

export const OFFICE_LEARNING_PHASES = [
  { id: "foundations", label: "Foundations" },
  { id: "office-work", label: "Office assignments" },
  { id: "timed", label: "Timed assessment" },
] as const;
export type OfficeLearningPhase = typeof OFFICE_LEARNING_PHASES[number]["id"];

interface LessonGuide {
  readonly phase: OfficeLearningPhase;
  readonly difficulty: "beginner" | "practical" | "timed";
  readonly objective: string;
  readonly explanation: string;
  readonly steps: readonly string[];
  readonly prerequisites: readonly string[];
  readonly provenance: "Original BhashaYantra training";
  readonly revision: 1;
  readonly reviewStatus: "authored";
}

type Authored<Lesson> = Lesson & { readonly guide: LessonGuide };
type GuideDraft = Omit<LessonGuide, "provenance" | "revision" | "reviewStatus" | "difficulty">;

function guide(phase: OfficeLearningPhase, objective: string, explanation: string, steps: readonly string[], prerequisites: readonly string[] = []): GuideDraft {
  return { phase, objective, explanation, steps, prerequisites };
}

function finishGuide(draft: GuideDraft): LessonGuide {
  return {
    ...draft,
    difficulty: draft.phase === "foundations" ? "beginner" : draft.phase === "office-work" ? "practical" : "timed",
    provenance: "Original BhashaYantra training",
    revision: 1,
    reviewStatus: "authored",
  };
}

const titleText = (id: string, label: string, text: string, points = 1): WordAcademyCriterion => ({ id, label, kind: "text", text, match: "exact", points });
const wordTitle = (text: string): WordAcademyCriterion => ({
  id: "heading", kind: "heading", label: "Apply Heading 1 to “" + text + "”.", text, level: 1, points: 2,
});
const aligned = (id: string, text: string, value: "left" | "center" | "right"): WordAcademyCriterion => ({
  id, text, value, property: "align", kind: "paragraph", label: "Align “" + text + "” " + (value === "center" ? "to the center" : "to the " + value) + ".", points: 1,
});

function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

function word(
  id: string, title: string, level: number, starting: readonly string[], criteria: readonly WordAcademyCriterion[],
  meta: GuideDraft, options?: { language?: "hi"; durationSeconds?: number },
): Authored<WordAcademyLesson> {
  return {
    id, title, level, track: "word", language: options?.language ?? "en", starter: starting, criteria,
    instructions: criteria.map(item => item.label), category: options?.durationSeconds ? "exam-pattern" : "training",
    policyVersion: "office-professional-word/1", durationSeconds: options?.durationSeconds,
    guide: finishGuide(meta),
  };
}

const wordLessons = [
  word("word-pro-01-navigation", "Navigate a dispatch note", 8, ["Dispatch desk", "Collections close at 09:15."], [
    { ...titleText("existing-line", "Keep “Collections close at 09:15.” as the second paragraph.", "Collections close at 09:15."), kind: "text", text: "Collections close at 09:15.", match: "exact", paragraphIndex: 1 },
    titleText("added-line", "Add a new line with “Counter opens at 08:45.”", "Counter opens at 08:45.", 2),
  ], guide("foundations", "Move the caret and add a paragraph.", "The caret is the blinking line where your next character will appear.", [
    "Click inside the document and move to the end of its second line with End.", "Press Enter for a new paragraph, then type the new sentence.",
  ])),
  word("word-pro-02-fix-address", "Correct a delivery address", 9, ["Envelope label", "Receiving desk, Room 14", "North records building"], [
    titleText("correct-room", "Replace Room 14 with Room 41 on the address line.", "Receiving desk, Room 41", 2),
    { id: "old-room", kind: "text", match: "absent", text: "Room 14", label: "Remove the old room number from the document.", points: 1 },
    titleText("building", "Keep the building name on its own line.", "North records building"),
  ], guide("foundations", "Find a detail and replace it safely.", "Find highlights the matching text. Replace changes the selected match.", [
    "Open Find, enter Room 14, then choose Find next.", "Enter Room 41 in Replace with. Review the selected match before choosing Replace.",
  ], ["word-pro-01-navigation"])),
  word("word-pro-03-letter", "Prepare a records request letter", 10, ["Request for inspection copies", "To the Records Officer", "Please provide the July inventory sheets for review.", "Registry desk"], [
    wordTitle("Request for inspection copies"),
    titleText("reference", "Add “Reference: REG-07” as a separate paragraph.", "Reference: REG-07", 2),
    titleText("body", "Keep the request sentence exactly as supplied.", "Please provide the July inventory sheets for review."),
    aligned("signature", "Registry desk", "right"),
  ], guide("office-work", "Format a formal office letter with a reference and signature.", "A short subject, a clear request and an identifiable sender make the letter easy to file.", [
    "Place the caret in the subject and choose Heading 1.", "Use a new paragraph for the reference. Format the signature from Paragraph.",
  ], ["word-03-paragraphs"])),
  word("word-pro-04-application", "Draft a leave application", 11, ["Leave application", "I am requesting leave on 18 September.", "Duty cover: Desk B"], [
    wordTitle("Leave application"),
    titleText("date", "Update the first sentence to “I am requesting leave on 21 September.”", "I am requesting leave on 21 September.", 2),
    { id: "cover", kind: "inline", property: "bold", exclusive: true, value: true, text: "Desk B", points: 2, label: "Bold only “Desk B” in the duty-cover line." },
  ], guide("office-work", "Edit a practical application without changing unrelated wording.", "The cover assignment should stand out while the rest of the sentence remains easy to read.", [
    "Select only the date before replacing it.", "Drag over Desk B. The Bold command will apply to that selection.",
  ], ["word-02-selective-emphasis"])),
  word("word-pro-05-circular", "Format a dispatch circular", 12, ["Circular for receiving staff", "The arrival desk will open at 09:00.", "Call the duty supervisor for urgent receipts."], [
    wordTitle("Circular for receiving staff"),
    aligned("title-center", "Circular for receiving staff", "center"),
    { id: "body-spacing", kind: "paragraph", property: "lineSpacing", value: 1.5, text: "The arrival desk will open at 09:00.", points: 2, label: "Give the opening-time paragraph 1.5 line spacing." },
    { id: "page-footer", kind: "page", property: "footer", value: "Dispatch office", points: 1, label: "Set the footer to “Dispatch office”." },
  ], guide("office-work", "Use hierarchy, paragraph spacing and running page text.", "Document styles establish roles. Paragraph spacing keeps information readable.", [
    "Apply the title style first. Open Paragraph for alignment and line spacing.", "Open Page to enter the footer and preview the print layout.",
  ], ["word-03-paragraphs", "word-05-page-setup"])),
  word("word-pro-06-hindi-report", "Prepare a Hindi stock note", 13, ["भंडार सत्यापन", "प्राप्त सामग्री की जाँच पूरी हुई।", "दिनांक: 12 अगस्त"], [
    wordTitle("भंडार सत्यापन"),
    { id: "phrase", kind: "inline", property: "underline", exclusive: true, value: true, text: "जाँच पूरी हुई", points: 2, label: "Underline only “जाँच पूरी हुई”. केवल इसी अंश को रेखांकित करें।" },
    { id: "stock-table", kind: "table", rows: 2, columns: 2, cells: [["वस्तु", "मात्रा"], ["फाइल", "12"]], points: 3, label: "Add a two-row table. Row 1 वस्तु | मात्रा. Row 2 फाइल | 12." },
  ], guide("office-work", "Create a Hindi note with a mixed-script inventory table.", "दस्तावेज़ में हिंदी Unicode लिखें। मात्रा वाले खाने में 12 लिखें।", [
    "Switch to your system Hindi keyboard before typing the table labels.", "Open Insert for the table. Use Tab to move to the next editable cell.",
  ], ["word-04-list-table", "word-06-hindi-report"]), { language: "hi" }),
  word("word-pro-07-timed-dispatch", "Timed dispatch handover", 14, ["Dispatch handover", "Dispatch to Room 14 ends at 17:20.", "Checklist"], [
    wordTitle("Dispatch handover"),
    titleText("amendment", "Change the closing time to 17:45 and retain the rest of the sentence.", "Dispatch to Room 14 ends at 17:45.", 2),
    { id: "checklist", kind: "list", ordered: true, items: ["Check the seal", "Log the receipt"], label: "Add a numbered list with “Check the seal” and “Log the receipt”.", points: 3 },
    { id: "page", kind: "page", property: "orientation", value: "landscape", label: "Set landscape orientation.", points: 1 },
  ], guide("timed", "Complete a handover document under an eight-minute deadline.", "This original assignment checks the finished structure and the accuracy of the amendment.", [], ["word-pro-05-circular"]), { durationSeconds: 480 }),
];

function formula(id: string, cell: string, label: string, expected: string | number | boolean,
  expression?: string | Extract<ExcelAcademyCriterion, { kind: "formula" }>["probes"],
): ExcelAcademyCriterion {
  return { id, address: cell, label, kind: "formula", value: expected, points: 2,
    formula: typeof expression === "string" ? expression : undefined, probes: Array.isArray(expression) ? expression : undefined };
}

function excel(
  id: string, title: string, level: number, name: string, cells: Readonly<Record<string, string>>,
  criteria: readonly ExcelAcademyCriterion[], meta: GuideDraft, durationSeconds?: number,
): Authored<ExcelAcademyLesson> {
  return {
    id, title, level, track: "excel", starter: { sheetName: name, cells }, criteria, instructions: criteria.map(item => item.label),
    category: durationSeconds ? "exam-pattern" : "training", policyVersion: "office-professional-excel/1", durationSeconds,
    guide: finishGuide(meta),
  };
}

const enterFormula = ["Enter the cell address in the name box and press Enter.", "Type the formula in the formula bar and press Enter. Formulas begin with an equals sign."];
const textGuide = ["Select the destination using the name box.", "Keep the source column intact. Use the formula bar to produce the cleaned result."];
const lookup = { A1: "Code", B1: "Stock item", C1: "Price", A2: "ST-04", B2: "Files", C2: "12.5", A3: "ST-07", B3: "Labels", C3: "7.25", A4: "ST-09", B4: "Trays", C4: "84", E2: "ST-07" };
const excelLessons = [
  excel("excel-pro-01-identifiers", "Keep leading zeros in register IDs", 9, "Records", { A1: "Identifier", B1: "Quantity", C1: "Length" }, [
    { id: "identifier", kind: "cell", label: "Enter 00418 as text in A2. Preserve the leading zeros.", address: "A2", value: "00418", cellType: "text", points: 2 },
    { id: "quantity", kind: "cell", label: "Enter the number 418 in B2.", address: "B2", value: 418, cellType: "number", points: 1 },
    formula("length", "C2", "Use LEN in C2 to count the characters in A2.", 5, "=LEN(A2)"),
  ], guide("foundations", "Distinguish an identifier from a numerical quantity.", "A leading zero is part of an identifier. A text cell preserves it.", [
    "Start the identifier with an apostrophe. The grid displays the code without the apostrophe.", ...enterFormula,
  ], ["excel-02-typed-records"])),
  excel("excel-pro-02-returns", "Format a returns register", 10, "Returns", { A1: "Return date", B1: "Credit", A2: "2026-08-04", B2: "345.5" }, [
    { id: "date", kind: "cell", address: "A2", value: "2026-08-04", cellType: "date", points: 2, label: "Keep A2 as its original typed date." },
    { id: "format", kind: "format", address: "B2", property: "numberFormat", value: "currency", points: 2, label: "Display B2 in currency format." },
    { id: "heading", kind: "format", address: "B1", property: "bold", value: true, points: 1, label: "Make the Credit heading bold." },
  ], guide("foundations", "Format dates and amounts while keeping their underlying types.", "Number formatting changes the display of a value. Bold identifies a heading.", [
    "Select B2 and choose Currency under Cell.", "Select B1 before choosing Bold, so the adjacent field remains a regular value.",
  ], ["excel-03-financial-format"])),
  excel("excel-pro-03-stock-amount", "Calculate stock issue amounts", 11, "Issues", { A1: "Item", B1: "Quantity", C1: "Rate", D1: "Amount", A2: "File", B2: "18", C2: "6.25", A3: "Seal", B3: "4", C3: "22" }, [
    formula("first", "D2", "Calculate the first amount in D2 from B2 and C2. An equivalent formula is accepted.", 112.5, [
      { cells: { B2: 24 }, value: 150 }, { cells: { C2: 2 }, value: 36 },
    ]),
    formula("second", "D3", "Calculate the second amount in D3 from B3 and C3.", 88, [
      { cells: { B3: 10 }, value: 220 }, { cells: { C3: 2.5 }, value: 10 },
    ]),
    { id: "total", kind: "cell", address: "D4", value: 200.5, points: 1, label: "Enter or calculate the combined amount in D4." },
  ], guide("foundations", "Compute a monetary amount from two cells.", "Multiply quantity by rate. A formula updates automatically when a referenced value changes.", enterFormula, ["excel-01-cell-addresses"])),
  excel("excel-pro-04-allowances", "Fill allowances using a fixed rate", 12, "Allowances", { A2: "934.7", A3: "1467.1", D1: "0.05" }, [
    formula("start", "B2", "In B2 multiply A2 by $D$1 and round to two decimals.", 46.74, "=ROUND(A2*$D$1,2)"),
    formula("fill", "B3", "Fill down to B3 or enter the same formula with A3 and $D$1.", 73.36, "=ROUND(A3*$D$1,2)"),
  ], guide("foundations", "Use an absolute cell reference while filling a formula.", "Dollar signs hold the rate cell in place as the item row changes.", [
    ...enterFormula, "Select B2:B3 in the name box, then choose Data → Fill down.",
  ], ["excel-04-absolute-reference"])),
  excel("excel-pro-05-late-returns", "Flag late returns and empty rates", 13, "Returns", { A1: "Days late", B1: "Stock value", C1: "Units", A2: "4", B2: "80", C2: "0" }, [
    formula("condition", "D2", "Use IF to return “Follow up” for more than three days late, otherwise “OK”.", "Follow up", '=IF(A2>3,"Follow up","OK")'),
    formula("error", "E2", "Use IFERROR to show “Check units” if B2 divided by C2 fails.", "Check units", '=IFERROR(B2/C2,"Check units")'),
  ], guide("office-work", "Create a status message and handle invalid division.", "IF chooses an outcome. IFERROR provides text the next operator can act on.", enterFormula, ["excel-pro-03-stock-amount"])),
  excel("excel-pro-06-open-records", "Count blank and open records", 14, "Service", { A2: "North", B2: "Open", A3: "North", A4: "East", B4: "Open", A5: "North", B5: "Closed", A6: "North", B6: "Open" }, [
    formula("blank", "D2", "Use COUNTBLANK to count blanks in B2:B6.", 1, "=COUNTBLANK(B2:B6)"),
    formula("open", "D3", "Use COUNTIFS to count records with North in A2:A6 and Open in B2:B6.", 2, '=COUNTIFS(A2:A6,"North",B2:B6,"Open")'),
  ], guide("office-work", "Count omissions and records with two conditions.", "A blank cell and a closed record mean different things. COUNTIFS counts rows where both conditions match.", enterFormula, ["excel-05-aggregates"])),
  excel("excel-pro-07-purchases", "Summarize purchasing costs", 15, "Purchases", { A2: "Paper", B2: "Approved", C2: "140", A3: "Paper", B3: "Review", C3: "85", A4: "Ink", B4: "Approved", C4: "455", A5: "Paper", B5: "Approved", C5: "220" }, [
    formula("sumifs", "E2", "Use SUMIFS to total costs in C2:C5 for Paper and Approved.", 360, '=SUMIFS(C2:C5,A2:A5,"Paper",B2:B5,"Approved")'),
    formula("average", "E3", "Use AVERAGEIF to find the average cost of Paper before approval filtering.", 445 / 3, '=AVERAGEIF(A2:A5,"Paper",C2:C5)'),
  ], guide("office-work", "Aggregate spend by category and approval status.", "Each criteria range must cover the same rows as the amount range.", enterFormula, ["excel-pro-06-open-records"])),
  excel("excel-pro-08-clean-codes", "Clean a customer reference", 16, "Customer references", { A1: "Raw label", A2: "  nr  704  " }, [
    formula("clean", "B2", "Use TRIM inside UPPER to produce NR 704 from A2.", "NR 704", "=UPPER(TRIM(A2))"),
    formula("length", "C2", "Count the characters in B2 with LEN.", 6, "=LEN(B2)"),
  ], guide("office-work", "Normalize inconsistent spaces and casing in imported text.", "Clean in a new column so the original reference remains available for review.", textGuide, ["excel-pro-01-identifiers"])),
  excel("excel-pro-09-invoice-parts", "Extract and rebuild an invoice code", 17, "Invoices", { A2: "INV-2026-0041" }, [
    formula("prefix", "B2", "Use LEFT to return the first three characters of A2.", "INV", "=LEFT(A2,3)"),
    formula("serial", "C2", "Use RIGHT to return the last four characters of A2.", "0041", "=RIGHT(A2,4)"),
    formula("join", "D2", "Use CONCAT to join B2, a hyphen and C2.", "INV-0041", '=CONCAT(B2,"-",C2)'),
  ], guide("office-work", "Extract identifiers as text and combine them without losing zeros.", "Text functions return character strings, including any leading zeros.", textGuide, ["excel-pro-08-clean-codes"])),
  excel("excel-pro-10-price", "Find the correct stock unit price", 18, "Price list", lookup, [
    formula("lookup", "F2", "Use an exact VLOOKUP for E2, in A2:C4, returning the third column.", 7.25, "=VLOOKUP(E2,A2:C4,3,FALSE)"),
    { id: "currency", kind: "format", address: "F2", property: "numberFormat", value: "currency", points: 1, label: "Set F2 to currency format." },
  ], guide("office-work", "Look up a price by a stock code.", "An exact lookup expects the full code in the first column of the lookup table.", enterFormula, ["excel-pro-03-stock-amount"])),
  excel("excel-pro-11-position", "Find a record position and item", 19, "Stock", lookup, [
    formula("match", "E3", "Use exact MATCH to find E2 in A2:A4.", 2, "=MATCH(E2,A2:A4,0)"),
    formula("index", "F3", "Use INDEX to return the item name in B2:B4 at the position in E3.", "Labels", "=INDEX(B2:B4,E3)"),
  ], guide("office-work", "Separate the search for a position from the returned value.", "MATCH gives the position in a range. INDEX reads the item occupying that position.", enterFormula, ["excel-pro-10-price"])),
  excel("excel-pro-12-calendar", "Prepare a dated delivery report", 20, "Calendar", { A2: "2026", B2: "8", C2: "4" }, [
    formula("date", "D2", "Join the year, month and day cells with DATE in D2.", 46238, "=DATE(A2,B2,C2)"),
    { id: "display", kind: "format", address: "D2", property: "numberFormat", value: "date", points: 1, label: "Set D2 to date format." },
    formula("month", "E2", "Use MONTH on D2 in E2.", 8, "=MONTH(D2)"),
    formula("year", "F2", "Use YEAR on D2 in F2.", 2026, "=YEAR(D2)"),
  ], guide("office-work", "Build a native date and extract fields for reporting.", "Spreadsheet dates are stored as serial numbers. The date display format shows a calendar date.", enterFormula, ["excel-02-typed-records"])),
  excel("excel-pro-13-sales", "Sort and filter a sales report", 21, "Sales", { A1: "Ticket", B1: "Channel", C1: "Value", A2: "S-21", B2: "Desk", C2: "80", A3: "S-17", B3: "Online", C3: "105", A4: "S-20", B4: "Desk", C4: "169", A5: "S-09", B5: "Online", C5: "95" }, [
    { id: "sort", kind: "row-order", range: "A2:A5", values: ["S-20", "S-17", "S-09", "S-21"], points: 3, label: "Sort complete records by Value, largest to smallest." },
    { id: "filter", kind: "filter", range: "B2:B5", visibleRows: [3, 4], points: 2, label: "Show only Online tickets after sorting." },
  ], guide("office-work", "Reorder full rows and display a channel subset.", "Sort moves each complete record. Filter hides rows that do not match.", [
    "Select A1:C5 and choose Data. Select Value, then Sort descending.",
    "Select Channel as the filter column and apply the text Online.",
  ], ["excel-06-sort-filter"])),
  excel("excel-pro-14-salary", "Reconcile a salary adjustment", 22, "Salary review", { A2: "16500.50", B2: "-42.25", C2: "16458.20" }, [
    formula("adjusted", "D2", "Compute A2 plus B2 and round to two decimal places.", 16458.25, "=ROUND(A2+B2,2)"),
    formula("gap", "E2", "Use ABS to compare the difference between D2 and C2.", 0.05, "=ABS(D2-C2)"),
    { id: "money", kind: "format", address: "E2", property: "numberFormat", value: "currency", points: 1, label: "Format the difference in E2 as currency." },
  ], guide("office-work", "Check that an adjustment agrees with a reported amount.", "The absolute amount is useful when the difference could be positive or negative.", enterFormula, ["excel-pro-04-allowances"])),
  excel("excel-pro-15-timed-stock", "Timed branch stock return", 23, "Branch stock", { A1: "Item", B1: "Expected", C1: "Count", A2: "Seals", B2: "120", C2: "111", A3: "Folders", B3: "64", C3: "80", A4: "Labels", B4: "40", C4: "40" }, [
    formula("status", "D2", "Use IF to show “Review” when C2 is less than B2 and “OK” otherwise.", "Review", '=IF(C2<B2,"Review","OK")'),
    formula("count", "C5", "Use SUM over C2:C4 in C5.", 231, "=SUM(C2:C4)"),
    formula("diff", "E3", "Calculate the excess in C3 compared with B3 using a formula in E3.", 16, [
      { cells: { C3: 100 }, value: 36 }, { cells: { B3: 55 }, value: 25 },
    ]),
  ], guide("timed", "Complete a branch return under an eight-minute timer.", "The result grades actual formulas, values and record structure.", [], ["excel-pro-05-late-returns", "excel-pro-07-purchases"]), 480),
];

const idColumn = (label: string): DataEntryColumn => ({ id: "identifier", label, kind: "identifier" });
const textColumn = (id: string, label: string): DataEntryColumn => ({ id, label, kind: "text" });
const dateColumn: DataEntryColumn = { id: "date", label: "Date (YYYY-MM-DD)", kind: "date" };
const quantityColumn: DataEntryColumn = { id: "quantity", label: "Quantity", kind: "number", precision: 0, min: 0 };
const priceColumn: DataEntryColumn = { id: "price", label: "Rate", kind: "number", precision: 2, min: 0 };
const statuses = (choices: readonly string[]): DataEntryColumn => ({ id: "status", label: "Review status", kind: "choice", choices });

function data(
  id: string, title: string, level: number, columns: readonly DataEntryColumn[], rows: readonly (readonly string[])[],
  instructions: readonly string[], meta: GuideDraft, options?: Pick<DataEntryLesson, "sourceRows" | "sourceDocument" | "durationSeconds">,
): Authored<DataEntryLesson> {
  return {
    id, title, level, track: "data", columns, rows, instructions, category: options?.durationSeconds ? "exam-pattern" : "training", ...options,
    policyVersion: "office-professional-data/1", guide: finishGuide(meta),
  };
}

const dataLessons = [
  data("data-pro-01-purchase", "Enter purchase order lines", 8, [idColumn("Purchase ID"), dateColumn, quantityColumn, priceColumn],
    [["PO-0036", "2026-08-04", "12", "14.20"], ["PO-0081", "2026-08-06", "45", "9.00"], ["PO-0130", "2026-08-08", "4", "104.57"]],
    ["Copy the records in the displayed order. Enter each rate to two decimal places."],
    guide("office-work", "Transcribe a purchase order with dates and numeric rates.", "Keep the order number intact and use the specified decimal scale.", ["Check the zeros in the order ID before tabbing to Date."])),
  data("data-pro-02-sales", "Reconcile sales tickets", 9, [idColumn("Ticket"), textColumn("channel", "Channel"), dateColumn, quantityColumn],
    [["S-091", "Counter", "2026-11-10", "2"], ["S-092", "Phone", "2026-11-10", "7"], ["S-093", "Online", "2026-11-11", "15"]],
    ["Enter each ticket with its original channel and sale date."],
    guide("office-work", "Keep each ticket attached to the correct sales channel.", "A complete record includes every matching field in the row.", ["Read across the entire row before entering the ticket."])),
  data("data-pro-03-keypad", "Enter counts with a numeric keypad", 10, [idColumn("Bin"), quantityColumn, priceColumn],
    [["BIN-1", "7960", "0.25"], ["BIN-2", "2058", "183.04"], ["BIN-3", "4017", "809.10"], ["BIN-4", "5638", "40.00"]],
    ["Enter quantities as whole numbers and rates to two decimal places."],
    guide("foundations", "Practise numeric entry without dropping decimal places.", "Leading item codes and decimal field types are scored separately.", ["On a physical keypad, confirm Num Lock is on. Tab moves to the next field."])),
  data("data-pro-04-telephone", "Format office telephone extensions", 11, [idColumn("Desk reference"), idColumnWithName("extension", "Extension"), textColumn("name", "Desk name")],
    [["D-014", "0004", "Receiving"], ["D-022", "0120", "Dispatch"], ["D-109", "0708", "Records"]],
    ["Copy each fictional four-digit telephone extension, including the leading zeros."],
    guide("foundations", "Treat telephone extensions as identifiers.", "Formatting an extension as a quantity would lose its leading zeros.", ["Count all four characters before leaving the extension field."])),
  data("data-pro-05-missing", "Find missing office fields", 12, [idColumn("Ticket"), textColumn("section", "Section"), statuses(["Missing", "Complete"])],
    [["T-018", "Registry", "Complete"], ["T-020", "Pending", "Missing"], ["T-022", "Stores", "Complete"]],
    ["Copy the ticket and department. Use Pending for a blank section and choose Missing for that row."],
    guide("office-work", "Identify and label a missing required field.", "A blank source field needs a documented disposition before filing.", ["Compare each section with the source. Leave the complete rows as Complete."]),
    { sourceRows: [["T-018", "Registry", ""], ["T-020", "", ""], ["T-022", "Stores", ""]] }),
  data("data-pro-06-duplicates", "Flag a duplicate receipt", 13, [idColumn("Receipt"), dateColumn, statuses(["First copy", "Duplicate", "Unique"])],
    [["RC-0042", "2026-10-02", "First copy"], ["RC-0049", "2026-10-03", "Unique"], ["RC-0042", "2026-10-02", "Duplicate"]],
    ["Copy the receipt IDs and dates. Mark a repeated receipt’s first appearance First copy and its later appearance Duplicate. Mark a receipt that appears once Unique."],
    guide("office-work", "Detect repeated records without deleting a source entry.", "Use the receipt identifier to compare the rows, then record a flag alongside each row.", ["Compare the full receipt codes, including their leading zeros."]),
    { sourceRows: [["RC-0042", "2026-10-02", ""], ["RC-0049", "2026-10-03", ""], ["RC-0042", "2026-10-02", ""]] }),
  data("data-pro-07-corrections", "Apply a correction notice", 14, [idColumn("Ticket"), textColumn("section", "Section"), quantityColumn],
    [["TK-0001", "Records", "14"], ["TK-0002", "Stores", "7"], ["TK-0003", "Dispatch", "21"]],
    ["Enter the final values from the notice. Copy the ticket identifiers exactly."],
    guide("office-work", "Reconcile handwritten corrections with the original register.", "Use the written correction only when it identifies the matching row.", ["Read the correction lines first so you enter the final authorized values."]),
    { sourceDocument: { title: "Registry correction notice", text: "TK-0001 was recorded as Records with 41 items. The corrected count is 14.\nTK-0002 remains Stores, 7 items.\nTK-0003 belongs to Dispatch. The count remains 21." } }),
  data("data-pro-08-timed-source", "Transcribe a timed delivery memo", 15, [idColumn("Delivery"), dateColumn, quantityColumn],
    [["DEL-031", "2026-08-04", "17"], ["DEL-044", "2026-08-07", "5"], ["DEL-047", "2026-08-09", "24"]],
    ["Enter the three deliveries in memo order using YYYY-MM-DD dates."],
    guide("timed", "Convert a short source memo into a structured register.", "The timer and record accuracy are measured separately.", [], ["data-pro-07-corrections"]),
    { durationSeconds: 240, sourceDocument: { title: "Incoming material memo", text: "4 August 2026: delivery DEL-031 brought 17 cartons.\n7 August 2026: delivery DEL-044 brought 5 cartons.\n9 August 2026: delivery DEL-047 brought 24 cartons." } }),
];

function idColumnWithName(id: string, label: string): DataEntryColumn { return { id, label, kind: "identifier" }; }

export const OFFICE_PROFESSIONAL_ACADEMY = freeze({
  word: [...OFFICE_WORD_LESSONS, ...wordLessons],
  excel: [...OFFICE_EXCEL_LESSONS, ...excelLessons],
  data: [...OFFICE_DATA_ENTRY_LESSONS, ...dataLessons],
});

export function officeLessonGuide(lesson: OfficeAcademyLesson): LessonGuide {
  if ("guide" in lesson) return (lesson as Authored<OfficeAcademyLesson>).guide;
  const phase = lesson.category === "exam-pattern" || lesson.durationSeconds !== undefined ? "timed"
    : lesson.level <= 4 ? "foundations" : "office-work";
  const guidance = lesson.track === "word"
    ? ["Click inside the page to place the caret. Drag across a phrase to select it.", "Use Text, Paragraph or Insert for the matching operation."]
    : lesson.track === "excel"
      ? [...enterFormula, "Use Cell to format the current address or selection."]
      : ["Read one source row at a time. Press Tab to reach its next field.", "Review identifiers, dates and decimal places before submitting."];
  return finishGuide({
    phase,
    objective: lesson.instructions[0] ?? lesson.title,
    explanation: lesson.track === "word" ? "Your result reflects the saved document content and formatting."
      : lesson.track === "excel" ? "Your result checks the cell values, formulas and workbook settings."
      : "Your result checks each field and the completeness of each record.",
    steps: phase === "timed" ? [] : guidance,
    prerequisites: [],
  });
}
