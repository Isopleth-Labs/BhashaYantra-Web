import {
  AlignmentType, BorderStyle, Document, Footer, Header, HeadingLevel, LevelFormat, LineRuleType,
  Packer, PageBreak, PageOrientation, Paragraph, ShadingType, Tab, Table, TableCell, TableRow, TextRun, WidthType,
  type ILevelsOptions, type IParagraphOptions,
} from "docx";

import type { WordAlignment, WordBlock, WordDocumentSnapshot, WordParagraph, WordRun } from "@/domain/office/word-pro-model";

const headingLevels = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3] as const;
const byAlign = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT, justify: AlignmentType.JUSTIFIED } as const;
const pointsToTwips = (point: number) => Math.round(point * 20);
const mmToTwips = (mm: number) => Math.round(mm / 25.4 * 1440);
const cleanText = (value: string) => value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/gu, "");
const hex = (value?: string) => value && /^#[a-f0-9]{6}$/iu.test(value) ? value.slice(1).toUpperCase() : undefined;
const shade = (value?: string) => {
  const fill = hex(value);
  return fill ? { type: ShadingType.CLEAR, fill } : undefined;
};

function textRuns(run: WordRun, defaultFont: string) {
  const font = run.fontFamily || defaultFont;
  return cleanText(run.text).replace(/\r\n?/gu, "\n").split("\n").map((line, index) =>
    new TextRun({
      children: line.split("\t").flatMap((segment, field) => field ? [new Tab(), segment] : [segment]),
      break: index === 0 ? undefined : 1,
      font: { ascii: font, hAnsi: font, cs: font, eastAsia: font },
      size: run.fontSizePt !== undefined ? Math.round(run.fontSizePt * 2) : undefined,
      sizeComplexScript: run.fontSizePt !== undefined ? Math.round(run.fontSizePt * 2) : undefined,
      bold: run.bold,
      boldComplexScript: run.bold,
      italics: run.italic,
      italicsComplexScript: run.italic,
      underline: run.underline ? {} : undefined,
      strike: run.strike,
      superScript: run.script === "superscript",
      subScript: run.script === "subscript",
      color: hex(run.color),
      shading: shade(run.highlight),
    }));
}

export function createOfficeDocx(doc: WordDocumentSnapshot, defaultFont = "Nirmala UI") {
  const numbering: { reference: string; levels: ILevelsOptions[] }[] = [];
  function paragraph(
    block: WordParagraph,
    options: Pick<IParagraphOptions, "numbering"> = {},
    cellAlignment?: WordAlignment,
    cellHeader = false,
  ): Paragraph {
    const alignment = block.align ?? cellAlignment;
    return new Paragraph({
      ...options,
      children: block.runs.flatMap(run => textRuns(cellHeader && run.bold === undefined ? { ...run, bold: true } : run, defaultFont)),
      heading: block.kind === "heading" ? headingLevels[(block.level ?? 1) - 1] : undefined,
      alignment: alignment ? byAlign[alignment] : undefined,
      indent: block.indentPt !== undefined || block.rightIndentPt !== undefined
        ? { left: pointsToTwips(block.indentPt ?? 0), right: pointsToTwips(block.rightIndentPt ?? 0) } : undefined,
      spacing: {
        before: block.spaceBeforePt !== undefined ? pointsToTwips(block.spaceBeforePt) : undefined,
        after: block.spaceAfterPt !== undefined ? pointsToTwips(block.spaceAfterPt) : 0,
        line: block.lineSpacing !== undefined ? Math.round(block.lineSpacing * 240) : 276,
        lineRule: LineRuleType.AUTO,
      },
      shading: shade(block.background),
    });
  }

  function render(block: WordBlock, depth = 0): (Paragraph | Table)[] {
    if (block.kind === "paragraph" || block.kind === "heading") return [paragraph(block)];
    if (block.kind === "pageBreak") return [new Paragraph({ children: [new PageBreak()] })];
    if (block.kind === "list") {
      const reference = "office-list-" + (numbering.length + 1);
      const level = Math.min(depth, 8);
      numbering.push({ reference, levels: [{
        level, start: block.start, format: block.ordered ? LevelFormat.DECIMAL : LevelFormat.BULLET,
        text: block.ordered ? "%" + (level + 1) + "." : "•",
        style: { paragraph: { indent: { left: 360 + level * 360, hanging: 250 } } },
      }] });
      return block.items.flatMap(item => item.flatMap((entry, index) => {
        if (entry.kind === "paragraph" || entry.kind === "heading") {
          return [paragraph(entry, index === 0 ? { numbering: { reference, level } } : {})];
        }
        return render(entry, depth + 1);
      }));
    }
    if (block.kind !== "table") return [];
    const border = block.border === "grid" ? { style: BorderStyle.SINGLE, size: 5, color: "8893A4" } : { style: BorderStyle.NONE };
    return [new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border },
      rows: block.rows.map(row => new TableRow({
        tableHeader: row.every(cell => cell.header),
        children: row.map(cell => new TableCell({
          columnSpan: cell.colspan,
          rowSpan: cell.rowspan,
          shading: shade(cell.background ?? (cell.header ? "#EFF2F6" : undefined)),
          children: cell.blocks.length ? cell.blocks.flatMap(child => child.kind === "paragraph" || child.kind === "heading"
            ? [paragraph(child, {}, cell.align, cell.header)] : render(child)) : [new Paragraph("")],
        })),
      })),
    })];
  }

  const children = doc.blocks.flatMap(block => render(block));
  const { page } = doc;
  const margin = {
    top: mmToTwips(page.marginsMm.top), right: mmToTwips(page.marginsMm.right),
    bottom: mmToTwips(page.marginsMm.bottom), left: mmToTwips(page.marginsMm.left),
  };
  const furniture = (text: string) => new Paragraph({ children: textRuns({ text, fontSizePt: 10 }, defaultFont) });
  const defaultLanguage = doc.language === "hi" ? "hi-IN" : doc.language === "en" ? "en-IN" : undefined;
  return Packer.toBlob(new Document({
    creator: "BhashaYantra",
    title: "Office Skills document",
    styles: { default: { document: { run: { font: defaultFont, size: 24, sizeComplexScript: 24, language: defaultLanguage ? { value: defaultLanguage } : undefined } } } },
    numbering: { config: numbering },
    sections: [{
      properties: { page: {
        size: { width: mmToTwips(210), height: mmToTwips(297), orientation: page.orientation === "landscape" ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT },
        margin,
      } },
      headers: page.header ? { default: new Header({ children: [furniture(page.header)] }) } : undefined,
      footers: page.footer ? { default: new Footer({ children: [furniture(page.footer)] }) } : undefined,
      children: children.length ? children : [new Paragraph("")],
    }],
  }));
}
