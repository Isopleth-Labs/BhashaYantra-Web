import { WORD_OFFICE_PAPERS, EXCEL_OFFICE_PAPERS } from "./office-exam";
import type { ExcelAcademyCriterion, ExcelAcademyLesson, WordAcademyCriterion, WordAcademyLesson } from "./office-academy";

const POLICY = "office-original-papers/1";

export const OFFICE_WORD_TIMED_PAPERS: readonly WordAcademyLesson[] = WORD_OFFICE_PAPERS.map(paper => {
  const action = paper.language === "hi" ? "कार्रवाई" : "Next action";
  const reference = paper.language === "hi" ? "संदर्भ" : "Reference";
  const status = paper.language === "hi" ? "स्थिति" : "Status";
  const completed = paper.language === "hi" ? "पूर्ण" : "Filed";
  const followUp = paper.language === "hi" ? "सत्यापन" : "Verification";
  const code = "BY-" + String(paper.number).padStart(2, "0");
  const criteria: WordAcademyCriterion[] = [
    { id: "heading", kind: "heading", label: "Apply Heading 1 to “" + paper.heading + "”.", points: 2, text: paper.heading, level: 1 },
    { id: "align", kind: "paragraph", label: "Center the heading.", points: 1, text: paper.heading, property: "align", value: "center" },
    { id: "body", kind: "text", label: "Keep the supplied body paragraph intact.", points: 2, text: paper.sourceCopy, match: "exact" },
    { id: "spacing", kind: "paragraph", label: "Set the body paragraph to 1.5 line spacing.", points: 2, text: paper.sourceCopy, property: "lineSpacing", value: 1.5 },
    { id: "replacement", kind: "text", label: "Replace “" + action + "” with “" + paper.requiredReplacement + "” on its own line.", points: 2, text: paper.requiredReplacement, match: "exact" },
    { id: "removal", kind: "text", label: "Remove the original “" + action + "” placeholder.", points: 1, text: action, match: "absent" },
    { id: "table", kind: "table", label: "Insert a 2 × 2 table. First row " + reference + " | " + status + ". Second row " + code + " | " + completed + ".", points: 4, rows: 2, columns: 2, cells: [[reference, status], [code, completed]] },
    { id: "list", kind: "list", label: "Add a numbered list with “" + followUp + "” and “" + completed + "”.", points: 2, ordered: true, items: [followUp, completed] },
    { id: "layout", kind: "page", label: "Set the A4 document to landscape.", points: 1, property: "orientation", value: "landscape" },
  ];
  return {
    id: paper.id, title: paper.title, level: 7, category: "exam-pattern", track: "word", language: paper.language,
    policyVersion: POLICY, durationSeconds: 600, starter: [paper.heading, paper.sourceCopy, action],
    criteria, instructions: criteria.map(item => item.label),
  };
});

export const OFFICE_EXCEL_TIMED_PAPERS: readonly ExcelAcademyLesson[] = EXCEL_OFFICE_PAPERS.map(paper => {
  const cells: Record<string, string> = { A1: "Date", B1: "Section", C1: "Budget", D1: "Spent", E1: "Balance", B6: "Total", B7: "Average" };
  const criteria: ExcelAcademyCriterion[] = [];
  const budget: number[] = [];
  const spent: number[] = [];
  paper.grid.slice(1, 5).forEach(([date, name, planned, used], index) => {
    const row = index + 2;
    const [day, month, year] = date.split("-");
    cells["A" + row] = year + "-" + month + "-" + day;
    cells["B" + row] = name;
    cells["C" + row] = planned;
    cells["D" + row] = used;
    budget.push(Number(planned));
    spent.push(Number(used));
    criteria.push({
      id: "balance-" + row, kind: "formula", address: "E" + row, value: Number(planned) - Number(used), formula: "=C" + row + "-D" + row, points: 2,
      label: "Enter =C" + row + "-D" + row + " in E" + row + ".",
    });
  });
  const total = budget.reduce((sum, value, row) => sum + value - spent[row], 0);
  criteria.push(
    { id: "total", kind: "formula", address: "E6", value: total, requiredFunction: "SUM", formula: "=SUM(E2:E5)", points: 3, label: "Use SUM over E2:E5 in E6." },
    { id: "average", kind: "formula", address: "E7", value: total / 4, requiredFunction: "AVERAGE", formula: "=AVERAGE(E2:E5)", points: 3, label: "Use AVERAGE over E2:E5 in E7." },
    { id: "currency", kind: "format", address: "E6", property: "numberFormat", value: "currency", points: 2, label: "Apply currency format to E6." },
    { id: "date", kind: "cell", address: "A2", value: cells.A2, cellType: "date", points: 1, label: "Keep A2 as its original date value." },
    { id: "heading", kind: "format", address: "E1", property: "bold", value: true, points: 1, label: "Make the Balance heading bold." },
    { id: "sheet", kind: "sheet", name: "Budget review", points: 1, label: "Rename the worksheet “Budget review”." },
  );
  return {
    id: paper.id, title: paper.title, level: 8, category: "exam-pattern", track: "excel",
    policyVersion: POLICY, durationSeconds: 600, starter: { sheetName: "Budget register", cells },
    criteria, instructions: criteria.map(item => item.label),
  };
});
