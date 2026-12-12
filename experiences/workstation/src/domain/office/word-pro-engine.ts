import { toggleMark } from "prosemirror-commands";
import { Schema, type Attrs, type DOMOutputSpec, type Mark, type MarkSpec, type MarkType, type Node as ProseMirrorNode, type NodeSpec } from "prosemirror-model";
import { TextSelection, type Command, type EditorState } from "prosemirror-state";
import { CellSelection, TableMap, findTable, isInTable, tableNodes } from "prosemirror-tables";
import {
  WORD_DEFAULT_PAGE, WORD_FONT_FAMILIES, WORD_NODE_LIMIT, WORD_PAGE_FURNITURE_LIMIT, WORD_TEXT_LIMIT,
  type WordAlignment, type WordBlock, type WordDocumentSnapshot, type WordPageSettings,
  type WordParagraph, type WordRun, type WordTableCell,
} from "./word-pro-model";

const alignments = new Set<string>(["left", "center", "right", "justify"]);
const fontFamilies = new Set<string>(WORD_FONT_FAMILIES);
const paragraphDefaults = {
  align: { default: null }, indentPt: { default: null }, rightIndentPt: { default: null },
  lineSpacing: { default: null }, spaceBeforePt: { default: null }, spaceAfterPt: { default: null },
  background: { default: null },
};

function alignment(value: unknown): WordAlignment | undefined {
  return typeof value === "string" && alignments.has(value) ? value as WordAlignment : undefined;
}

function boundedNumber(value: unknown, minimum: number, maximum: number): number | undefined {
  const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) && number >= minimum && number <= maximum ? number : undefined;
}

function cssPoints(value: string, minimum: number, maximum: number): number | undefined {
  const match = /^([\d.]+)(pt|px)$/u.exec(value);
  if (!match) return undefined;
  return boundedNumber(Number(match[1]) * (match[2] === "px" ? 0.75 : 1), minimum, maximum);
}

function safeFont(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const family = value.split(",", 1)[0].trim().replace(/^['"]|['"]$/gu, "");
  return fontFamilies.has(family) ? family : undefined;
}

export function wordColor(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (/^#[0-9a-f]{6}$/iu.test(value)) return value.toLowerCase();
  const shortHex = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/iu.exec(value);
  if (shortHex) return `#${shortHex.slice(1).map((part) => part.repeat(2)).join("")}`.toLowerCase();
  const components = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/iu.exec(value)?.slice(1).map(Number);
  if (components?.every((channel) => channel <= 255)) return `#${components.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
  return undefined;
}

function paragraphAttrs(attrs: Attrs) {
  return {
    align: alignment(attrs.align),
    indentPt: boundedNumber(attrs.indentPt, 0, 120),
    rightIndentPt: boundedNumber(attrs.rightIndentPt, 0, 120),
    lineSpacing: boundedNumber(attrs.lineSpacing, 1, 3),
    spaceBeforePt: boundedNumber(attrs.spaceBeforePt, 0, 48),
    spaceAfterPt: boundedNumber(attrs.spaceAfterPt, 0, 48),
    background: wordColor(attrs.background),
  };
}

function parseParagraph(element: HTMLElement) {
  return {
    align: alignment(element.style.textAlign || element.getAttribute("align")),
    indentPt: cssPoints(element.style.paddingLeft || element.style.marginLeft, 0, 120),
    rightIndentPt: cssPoints(element.style.paddingRight || element.style.marginRight, 0, 120),
    lineSpacing: boundedNumber(element.style.lineHeight, 1, 3),
    spaceBeforePt: cssPoints(element.style.marginTop, 0, 48),
    spaceAfterPt: cssPoints(element.style.marginBottom, 0, 48),
    background: wordColor(element.style.backgroundColor),
  };
}

function paragraphStyle(attrs: Attrs): string {
  const value = paragraphAttrs(attrs);
  return [
    value.align && `text-align:${value.align}`,
    value.indentPt !== undefined && `padding-left:${value.indentPt}pt`,
    value.rightIndentPt !== undefined && `padding-right:${value.rightIndentPt}pt`,
    value.lineSpacing && `line-height:${value.lineSpacing}`,
    value.spaceBeforePt !== undefined && `margin-top:${value.spaceBeforePt}pt`,
    value.spaceAfterPt !== undefined && `margin-bottom:${value.spaceAfterPt}pt`,
    value.background && `background-color:${value.background}`,
  ].filter(Boolean).join(";");
}

function headingLevel(value: unknown): 1 | 2 | 3 {
  return value === 2 || value === 3 ? value : 1;
}

function appendStyle(attrs: Record<string, unknown>, style: string) {
  attrs.style = `${attrs.style ?? ""}${style};`;
}

const table = tableNodes({
  tableGroup: "block",
  cellContent: "textblock+",
  cellAttributes: {
    background: {
      default: null,
      getFromDOM: (element) => wordColor(element.style.backgroundColor) ?? null,
      setDOMAttr(value, attrs) {
        const color = wordColor(value);
        if (color) appendStyle(attrs, `background-color:${color}`);
      },
    },
    align: {
      default: null,
      getFromDOM: (element) => alignment(element.style.textAlign) ?? null,
      setDOMAttr(value, attrs) {
        const align = alignment(value);
        if (align) appendStyle(attrs, `text-align:${align}`);
      },
    },
  },
});

const nodes: Record<string, NodeSpec> = {
  doc: { content: "block+", attrs: { page: { default: WORD_DEFAULT_PAGE }, language: { default: null } } },
  paragraph: {
    content: "inline*", group: "block textblock", attrs: paragraphDefaults,
    parseDOM: [{ tag: "p", getAttrs: parseParagraph }],
    toDOM: (node) => ["p", { style: paragraphStyle(node.attrs) }, 0],
  },
  heading: {
    content: "inline*", group: "block textblock", defining: true,
    attrs: { ...paragraphDefaults, level: { default: 1 } },
    parseDOM: [1, 2, 3].map((level) => ({ tag: `h${level}`, getAttrs: (element: HTMLElement) => ({ ...parseParagraph(element), level }) })),
    toDOM: (node) => [`h${headingLevel(node.attrs.level)}`, { style: paragraphStyle(node.attrs) }, 0],
  },
  text: { group: "inline" },
  hard_break: { inline: true, group: "inline", selectable: false, parseDOM: [{ tag: "br" }], toDOM: () => ["br"] },
  page_break: {
    group: "block", atom: true, parseDOM: [{ tag: "div[data-word-page-break]" }],
    toDOM: () => ["div", { "data-word-page-break": "", role: "separator", "aria-label": "Page break" }],
  },
  ordered_list: {
    group: "block", content: "list_item+", attrs: { order: { default: 1 } },
    parseDOM: [{ tag: "ol", getAttrs: (element) => ({ order: boundedNumber(element.getAttribute("start"), 1, 9999) ?? 1 }) }],
    toDOM: (node) => ["ol", { start: boundedNumber(node.attrs.order, 1, 9999) ?? 1 }, 0],
  },
  bullet_list: { group: "block", content: "list_item+", parseDOM: [{ tag: "ul" }], toDOM: () => ["ul", 0] },
  list_item: {
    content: "paragraph (paragraph | heading | ordered_list | bullet_list)*", defining: true,
    parseDOM: [{ tag: "li" }], toDOM: () => ["li", 0],
  },
  ...table,
  table: {
    ...table.table,
    attrs: { border: { default: "grid" } },
    parseDOM: [{ tag: "table", getAttrs: (element) => ({ border: element.getAttribute("data-word-border") === "none" ? "none" : "grid" }) }],
    toDOM: (node) => ["table", { "data-word-border": node.attrs.border === "none" ? "none" : "grid" }, ["tbody", 0]],
  },
};

function styleMark(property: string, parse: (value: string) => string | number | undefined, unit = ""): MarkSpec {
  return {
    attrs: { value: {} },
    parseDOM: [{ style: property, getAttrs(value) {
      const result = parse(value);
      return result === undefined ? false : { value: result };
    } }],
    toDOM(mark): DOMOutputSpec {
      const result = parse(`${String(mark.attrs.value)}${unit}`);
      const cssValue = result === undefined ? "" : `${result}${unit}`;
      return ["span", { style: `${property}:${cssValue}` }, 0];
    },
  };
}

const marks: Record<string, MarkSpec> = {
  bold: { parseDOM: [{ tag: "strong" }, { tag: "b", getAttrs: (node) => node.style.fontWeight !== "normal" && null }, { style: "font-weight", getAttrs: (value) => /^(bold(er)?|[6-9]00)$/iu.test(value) ? null : false }], toDOM: () => ["strong", 0] },
  italic: { parseDOM: [{ tag: "em" }, { tag: "i" }, { style: "font-style=italic" }], toDOM: () => ["em", 0] },
  underline: { parseDOM: [{ tag: "u" }, { style: "text-decoration", getAttrs: (value) => value.split(/\s+/u).includes("underline") ? null : false }], toDOM: () => ["u", 0] },
  strike: { parseDOM: [{ tag: "s" }, { tag: "del" }, { tag: "strike" }, { style: "text-decoration", getAttrs: (value) => value.split(/\s+/u).includes("line-through") ? null : false }], toDOM: () => ["s", 0] },
  superscript: { excludes: "subscript", parseDOM: [{ tag: "sup" }], toDOM: () => ["sup", 0] },
  subscript: { excludes: "superscript", parseDOM: [{ tag: "sub" }], toDOM: () => ["sub", 0] },
  font_family: styleMark("font-family", safeFont),
  font_size: styleMark("font-size", (value) => cssPoints(value, 8, 72), "pt"),
  color: styleMark("color", wordColor),
  highlight: styleMark("background-color", wordColor),
};

export const wordSchema = new Schema({ nodes, marks });

export function normalizeWordPage(page: WordPageSettings): WordPageSettings {
  const marginsMm = Object.fromEntries(Object.entries(WORD_DEFAULT_PAGE.marginsMm).map(([edge, fallback]) => [
    edge, boundedNumber(page.marginsMm?.[edge as keyof WordPageSettings["marginsMm"]], 10, 50) ?? fallback,
  ])) as unknown as WordPageSettings["marginsMm"];
  const furniture = (text: string) => typeof text === "string" ? text.slice(0, WORD_PAGE_FURNITURE_LIMIT).replace(/[\uD800-\uDBFF]$/u, "") : "";
  return {
    paper: "A4", orientation: page.orientation === "landscape" ? "landscape" : "portrait", marginsMm,
    header: furniture(page.header), footer: furniture(page.footer),
  };
}

function buildRuns(runs: readonly WordRun[]): ProseMirrorNode[] {
  return runs.flatMap((run) => {
    const marks: Mark[] = [];
    for (const name of ["bold", "italic", "underline", "strike"] as const) {
      if (run[name]) marks.push(wordSchema.marks[name].create());
    }
    if (run.script === "superscript" || run.script === "subscript") marks.push(wordSchema.marks[run.script].create());
    const values = {
      font_family: safeFont(run.fontFamily), font_size: boundedNumber(run.fontSizePt, 8, 72),
      color: wordColor(run.color), highlight: wordColor(run.highlight),
    };
    for (const [name, value] of Object.entries(values)) {
      if (value !== undefined) marks.push(wordSchema.marks[name].create({ value }));
    }
    const text = run.text.split("\n");
    return text.flatMap((part, index) => [
      ...(index ? [wordSchema.nodes.hard_break.create()] : []),
      ...(part ? [wordSchema.text(part, marks)] : []),
    ]);
  });
}

const paragraph = () => wordSchema.nodes.paragraph.create();

function buildBlock(block: WordBlock): ProseMirrorNode {
  if (block.kind === "pageBreak") return wordSchema.nodes.page_break.create();
  if (block.kind === "list") {
    const listType = wordSchema.nodes[block.ordered ? "ordered_list" : "bullet_list"];
    const childList = block.items.map((item) => {
      const children = item.filter((entry) => entry.kind !== "table" && entry.kind !== "pageBreak").map(buildBlock);
      if (children[0]?.type !== wordSchema.nodes.paragraph) children.unshift(paragraph());
      return wordSchema.nodes.list_item.createChecked(null, children);
    });
    return listType.createAndFill({ order: boundedNumber(block.start, 1, 9999) ?? 1 }, childList) ?? paragraph();
  }
  if (block.kind === "table") {
    const rows = block.rows.map((row) => wordSchema.nodes.table_row.createChecked(null, row.map((cell) => {
      const type = wordSchema.nodes[cell.header ? "table_header" : "table_cell"];
      const blocks = cell.blocks.filter((entry) => entry.kind === "paragraph" || entry.kind === "heading").map(buildBlock);
      const attrs = {
        colspan: boundedNumber(cell.colspan, 1, 30) ?? 1,
        rowspan: boundedNumber(cell.rowspan, 1, 100) ?? 1,
        background: wordColor(cell.background), align: alignment(cell.align),
      };
      return type.createChecked(attrs, blocks.length ? blocks : [paragraph()]);
    })));
    return rows.length ? wordSchema.nodes.table.createChecked({ border: block.border === "none" ? "none" : "grid" }, rows) : paragraph();
  }
  return wordSchema.nodes[block.kind].createChecked({ ...paragraphAttrs(block), level: headingLevel(block.level) }, buildRuns(block.runs));
}

export function wordDocumentNode(snapshot: WordDocumentSnapshot): ProseMirrorNode {
  return wordSchema.nodes.doc.createChecked({
    page: normalizeWordPage(snapshot.page), language: snapshot.language ?? null,
  }, snapshot.blocks.length ? snapshot.blocks.map(buildBlock) : [paragraph()]);
}

function runFromText(node: ProseMirrorNode): WordRun {
  const style = Object.fromEntries(node.marks.map((mark) => [mark.type.name, mark.attrs.value ?? true]));
  return {
    text: node.text ?? "\n", bold: style.bold || undefined, italic: style.italic || undefined,
    underline: style.underline || undefined, strike: style.strike || undefined,
    script: style.superscript ? "superscript" : style.subscript ? "subscript" : undefined,
    fontFamily: safeFont(style.font_family), fontSizePt: boundedNumber(style.font_size, 8, 72),
    color: wordColor(style.color), highlight: wordColor(style.highlight),
  };
}

function children<T>(node: ProseMirrorNode, convert: (child: ProseMirrorNode) => T): T[] {
  const result: T[] = [];
  node.forEach((child) => result.push(convert(child)));
  return result;
}

function serializeBlock(node: ProseMirrorNode): WordBlock {
  switch (node.type.name) {
    case "page_break": return { kind: "pageBreak" };
    case "bullet_list":
    case "ordered_list": return {
      kind: "list", ordered: node.type.name === "ordered_list", start: boundedNumber(node.attrs.order, 1, 9999) ?? 1,
      items: children(node, (item) => children(item, serializeBlock)),
    };
    case "table": return {
      kind: "table", border: node.attrs.border === "none" ? "none" : "grid",
      rows: children(node, (row) => children<WordTableCell>(row, (cell) => ({
        header: cell.type.name === "table_header", colspan: cell.attrs.colspan, rowspan: cell.attrs.rowspan,
        background: wordColor(cell.attrs.background), align: alignment(cell.attrs.align), blocks: children(cell, serializeBlock),
      }))),
    };
    case "heading": return { kind: "heading", level: headingLevel(node.attrs.level), ...paragraphAttrs(node.attrs), runs: children(node, runFromText) };
    default: return { kind: "paragraph", ...paragraphAttrs(node.attrs), runs: children(node, runFromText) };
  }
}

export function wordDocumentSnapshot(doc: ProseMirrorNode): WordDocumentSnapshot {
  const { language } = doc.attrs;
  return {
    ...(language === "en" || language === "hi" ? { language } : {}),
    blocks: children(doc, serializeBlock), page: normalizeWordPage(doc.attrs.page),
  };
}

export function wordDocumentWithinLimits(doc: ProseMirrorNode): boolean {
  // ProseMirror counts UTF-16 text plus node boundaries in constant time.
  if (doc.content.size > WORD_TEXT_LIMIT + WORD_NODE_LIMIT * 2) return false;
  if (doc.content.size < WORD_NODE_LIMIT) return true;
  let count = 0;
  let characters = 0;
  doc.descendants((node) => {
    count += 1;
    characters += node.text?.length ?? 0;
    return count <= WORD_NODE_LIMIT && characters <= WORD_TEXT_LIMIT;
  });
  return count <= WORD_NODE_LIMIT && characters <= WORD_TEXT_LIMIT;
}

export type WordParagraphFormat = Partial<Omit<WordParagraph, "kind" | "level" | "runs">>;
export const WORD_MIXED_SELECTION = "mixed" as const;

export function wordSelectionMarks(state: EditorState): ReadonlyMap<string, Mark | typeof WORD_MIXED_SELECTION> {
  const styles = new Map<string, Mark | typeof WORD_MIXED_SELECTION>();
  if (state.selection.empty) {
    for (const mark of state.storedMarks ?? state.selection.$from.marks()) styles.set(mark.type.name, mark);
    return styles;
  }
  let sawText = false;
  for (const { $from, $to } of state.selection.ranges) {
    state.doc.nodesBetween($from.pos, $to.pos, node => {
      if (!node.isText) return;
      for (const [name, mark] of styles) {
        if (mark !== WORD_MIXED_SELECTION && !mark.isInSet(node.marks)) styles.set(name, WORD_MIXED_SELECTION);
      }
      for (const mark of node.marks) {
        if (!styles.has(mark.type.name)) styles.set(mark.type.name, sawText ? WORD_MIXED_SELECTION : mark);
      }
      sawText = true;
    });
  }
  return styles;
}

export function toggleWordMark(type: MarkType): Command {
  // A partly formatted selection should become uniform on the first click.
  return toggleMark(type, null, { removeWhenPresent: false, includeWhitespace: true });
}

export function selectedWordTextblocks(state: EditorState): ReadonlyMap<number, ProseMirrorNode> {
  const selected = new Map<number, ProseMirrorNode>();
  for (const { $from, $to } of state.selection.ranges) {
    if ($from.pos === $to.pos && $from.parent.isTextblock) selected.set($from.before(), $from.parent);
    state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
      if (!node.isTextblock) return true;
      if (node.content.size) {
        if ($from.pos < pos + node.nodeSize - 1 && $to.pos > pos + 1) selected.set(pos, node);
      } else if ($from.pos <= pos && $to.pos >= pos + node.nodeSize) {
        selected.set(pos, node);
      }
      return false;
    });
  }
  return selected;
}

export function formatWordParagraphs(format: WordParagraphFormat): Command {
  return (state, dispatch) => {
    const tr = state.tr;
    const selected = selectedWordTextblocks(state);
    for (const [pos, node] of selected) {
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...paragraphAttrs({ ...node.attrs, ...format }) });
    }
    if (tr.docChanged) dispatch?.(tr.scrollIntoView());
    return selected.size > 0;
  };
}

export function setWordParagraphStyle(level: 0 | 1 | 2 | 3): Command {
  const type = level === 0 ? wordSchema.nodes.paragraph : wordSchema.nodes.heading;
  return (state, dispatch) => {
    const tr = state.tr;
    for (const [pos, node] of selectedWordTextblocks(state)) {
      if (node.type === type && (!level || node.attrs.level === level)) continue;
      const $pos = state.doc.resolve(pos);
      if (!$pos.parent.canReplaceWith($pos.index(), $pos.index() + 1, type)) continue;
      tr.setNodeMarkup(pos, type, { ...paragraphAttrs(node.attrs), level });
    }
    if (!tr.docChanged) return false;
    dispatch?.(tr.scrollIntoView());
    return true;
  };
}

export function activeWordList(state: EditorState) {
  const { $from, $to } = state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth);
    if ((node.type === wordSchema.nodes.ordered_list || node.type === wordSchema.nodes.bullet_list)
      && $to.depth >= depth && node === $to.node(depth)) return { node, pos: $from.before(depth) };
  }
  return undefined;
}

export function setWordListStart(start: number): Command {
  return (state, dispatch) => {
    const list = activeWordList(state);
    if (!list || list.node.type !== wordSchema.nodes.ordered_list
      || !Number.isInteger(start) || start < 1 || start > 9999) return false;
    const tr = state.tr.setNodeMarkup(list.pos, undefined, { ...list.node.attrs, order: start });
    dispatch?.(tr.scrollIntoView());
    return true;
  };
}

export function activeWordTable(state: EditorState) {
  return findTable(state.selection.$from) ?? (state.selection instanceof CellSelection ? findTable(state.selection.$anchorCell) : null);
}

export function insertWordTable(rows: number, columns: number, header: boolean): Command {
  return (state, dispatch) => {
    if (isInTable(state) || state.selection.$from.depth !== 1) return false;
    const rowCount = boundedNumber(rows, 1, 12);
    const columnCount = boundedNumber(columns, 1, 12);
    if (!rowCount || !columnCount || !Number.isInteger(rowCount) || !Number.isInteger(columnCount)) return false;
    const tableNode = buildBlock({
      kind: "table", border: "grid", rows: Array.from({ length: rowCount }, (_, row) => Array.from({ length: columnCount }, () => ({
        header: header && row === 0, colspan: 1, rowspan: 1, blocks: [],
      }))),
    });
    if (dispatch) {
      const insertAt = state.selection.$from.after(1);
      const tr = state.tr.insert(insertAt, tableNode);
      if (insertAt === state.doc.content.size) tr.insert(tr.doc.content.size, paragraph());
      tr.setSelection(TextSelection.near(tr.doc.resolve(insertAt + 3), 1));
      dispatch(tr.scrollIntoView());
    }
    return true;
  };
}

export function wordTableWithin(state: EditorState, { rows, columns }: { rows?: number; columns?: number }) {
  const active = activeWordTable(state);
  if (!active) return false;
  const map = TableMap.get(active.node);
  return (!rows || map.height < rows) && (!columns || map.width < columns);
}

export function setWordTableBorder(border: "grid" | "none"): Command {
  return (state, dispatch) => {
    const active = activeWordTable(state);
    if (!active) return false;
    dispatch?.(state.tr.setNodeMarkup(active.pos, undefined, { ...active.node.attrs, border }).scrollIntoView());
    return true;
  };
}

export function insertWordPageBreak(state: EditorState, dispatch?: Parameters<Command>[1]): boolean {
  if (state.selection.$from.depth !== 1) return false;
  const tr = state.tr.deleteSelection();
  const breakAt = tr.selection.from;
  const parent = tr.selection.$from.parent;
  if (!parent.isTextblock) return false;
  // Splitting the real textblock keeps text and marks on both sides of a mid-paragraph break.
  tr.split(breakAt);
  tr.insert(breakAt + 1, wordSchema.nodes.page_break.create());
  tr.setSelection(TextSelection.near(tr.doc.resolve(breakAt + 2), 1));
  dispatch?.(tr.scrollIntoView());
  return true;
}

export function findWordText(doc: ProseMirrorNode, query: string, { matchCase = true, wholeWord = false } = {}) {
  const matches: { from: number; to: number }[] = [];
  if (!query || query.length > 200) return matches;
  let pattern = query.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  if (wholeWord) pattern = "(?<![\\p{L}\\p{N}\\p{M}\\p{Pc}\\u200c\\u200d])" + pattern + "(?![\\p{L}\\p{N}\\p{M}\\p{Pc}\\u200c\\u200d])";
  const search = new RegExp(pattern, matchCase ? "gu" : "giu");
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const text = node.textBetween(0, node.content.size, "", "\n");
    for (const match of text.matchAll(search)) {
      const from = pos + 1 + match.index;
      matches.push({ from, to: from + match[0].length });
    }
    return false;
  });
  return matches;
}

export function replaceWordText(state: EditorState, matches: readonly { from: number; to: number }[], replacement: string) {
  const tr = state.tr;
  for (const { from, to } of [...matches].reverse()) {
    if (!replacement) tr.delete(from, to);
    else tr.replaceWith(from, to, wordSchema.text(replacement, state.doc.resolve(from).marksAcross(state.doc.resolve(to)) ?? []));
  }
  return tr;
}
