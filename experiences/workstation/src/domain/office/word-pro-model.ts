export type WordAlignment = "left" | "center" | "right" | "justify";
export type WordScript = "superscript" | "subscript";
export type WordDocumentLanguage = "en" | "hi";

export interface WordRun {
  readonly text: string;
  readonly bold?: boolean;
  readonly italic?: boolean;
  readonly underline?: boolean;
  readonly strike?: boolean;
  readonly script?: WordScript;
  readonly fontFamily?: string;
  readonly fontSizePt?: number;
  readonly color?: string;
  readonly highlight?: string;
}

export interface WordParagraph {
  readonly kind: "paragraph" | "heading";
  readonly level?: 1 | 2 | 3;
  readonly runs: readonly WordRun[];
  readonly align?: WordAlignment;
  readonly indentPt?: number;
  readonly rightIndentPt?: number;
  readonly lineSpacing?: number;
  readonly spaceBeforePt?: number;
  readonly spaceAfterPt?: number;
  readonly background?: string;
}

export interface WordList {
  readonly kind: "list";
  readonly ordered: boolean;
  readonly start: number;
  readonly items: readonly (readonly WordBlock[])[];
}

export interface WordTableCell {
  readonly header: boolean;
  readonly colspan: number;
  readonly rowspan: number;
  readonly background?: string;
  readonly align?: WordAlignment;
  readonly blocks: readonly WordBlock[];
}

export interface WordTable {
  readonly kind: "table";
  readonly border: "grid" | "none";
  readonly rows: readonly (readonly WordTableCell[])[];
}

export type WordBlock = WordParagraph | WordList | WordTable | { readonly kind: "pageBreak" };

export interface WordPageSettings {
  readonly paper: "A4";
  readonly orientation: "portrait" | "landscape";
  readonly marginsMm: { readonly top: number; readonly right: number; readonly bottom: number; readonly left: number };
  readonly header: string;
  readonly footer: string;
}

export interface WordDocumentSnapshot {
  readonly language?: WordDocumentLanguage;
  readonly blocks: readonly WordBlock[];
  readonly page: WordPageSettings;
}

export const WORD_DEFAULT_PAGE: WordPageSettings = Object.freeze({
  paper: "A4",
  orientation: "portrait",
  marginsMm: Object.freeze({ top: 22, right: 22, bottom: 22, left: 22 }),
  header: "",
  footer: "",
});

export const WORD_FONT_FAMILIES = ["Segoe UI", "Source Sans 3", "Source Serif 4", "Noto Serif Devanagari", "Mangal", "Nirmala UI", "Courier New"] as const;
export const WORD_TEXT_LIMIT = 150_000;
export const WORD_NODE_LIMIT = 25_000;
export const WORD_PAGE_FURNITURE_LIMIT = 200;

export function createWordDocument(text = ""): WordDocumentSnapshot {
  const value = text.slice(0, WORD_TEXT_LIMIT).replace(/[\uD800-\uDBFF]$/u, "").replace(/\r\n?/gu, "\n");
  return {
    blocks: value.split("\n", WORD_NODE_LIMIT - 1).map((text) => ({ kind: "paragraph", runs: text ? [{ text }] : [] })),
    page: WORD_DEFAULT_PAGE,
  };
}

export function wordDocumentText(snapshot: WordDocumentSnapshot): string {
  function blocksText(blocks: readonly WordBlock[]): string {
    return blocks.map((block) => {
      if (block.kind === "list") return block.items.map(blocksText).join("\n");
      if (block.kind === "table") return block.rows.map((row) => row.map((cell) => blocksText(cell.blocks)).join("\t")).join("\n");
      if (block.kind === "pageBreak") return "";
      return block.runs.map((run) => run.text).join("");
    }).join("\n");
  }
  return blocksText(snapshot.blocks);
}
