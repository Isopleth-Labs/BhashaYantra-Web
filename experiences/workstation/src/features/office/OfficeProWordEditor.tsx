import { useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type Ref } from "react";
import { Bold, Italic, Underline, Strikethrough, Undo2, Redo2, List, ListOrdered, Printer, Search, Table2, X } from "lucide-react";
import { baseKeymap, chainCommands } from "prosemirror-commands";
import { history, redo, undo } from "prosemirror-history";
import { keymap } from "prosemirror-keymap";
import { DOMSerializer, Mark, type Node as ProseMirrorNode } from "prosemirror-model";
import { EditorState, Plugin, TextSelection, type Command } from "prosemirror-state";
import { liftListItem, sinkListItem, splitListItem, wrapInList } from "prosemirror-schema-list";
import {
  addColumnAfter, addRowAfter, deleteColumn, deleteRow, deleteTable, goToNextCell, mergeCells, setCellAttr,
  splitCell, tableEditing, toggleHeaderRow,
} from "prosemirror-tables";
import { EditorView } from "prosemirror-view";

import {
  WORD_MIXED_SELECTION, activeWordList, activeWordTable, findWordText, formatWordParagraphs, insertWordPageBreak, insertWordTable, normalizeWordPage,
  replaceWordText, selectedWordTextblocks, setWordListStart, setWordParagraphStyle, setWordTableBorder, toggleWordMark,
  wordDocumentNode, wordDocumentSnapshot, wordDocumentWithinLimits, wordSchema, wordSelectionMarks, wordTableWithin,
} from "@/domain/office/word-pro-engine";
import {
  createWordDocument, WORD_FONT_FAMILIES, WORD_PAGE_FURNITURE_LIMIT, WORD_TEXT_LIMIT,
  type WordDocumentLanguage, type WordDocumentSnapshot, type WordPageSettings,
} from "@/domain/office/word-pro-model";
import { getDisplayFont, type UnicodeDisplayFontId } from "@/domain/typing/typing-profiles";

import "./office-pro-word.css";

// The view owns the live selection. React only needs a new toolbar snapshot
// when the insertion marks or block change. Always publish structural edits,
// range selections and nested list/table navigation.
function sameToolbarAtCaret(previous: EditorState, next: EditorState) {
  const a = previous.selection;
  const b = next.selection;
  return previous.doc === next.doc && a instanceof TextSelection && b instanceof TextSelection
    && a.empty && b.empty && a.$from.depth === 1 && a.$from.sameParent(b.$from)
    && Mark.sameSet(previous.storedMarks ?? a.$from.marks(), next.storedMarks ?? b.$from.marks());
}

const EMPTY_DOCUMENT = createWordDocument();
const EDITOR_TABS = ["Text", "Paragraph", "Insert", "Page"] as const;
type Ribbon = typeof EDITOR_TABS[number];
const COLORS = [["#16181c", "Ink"], ["#174380", "Blue"], ["#a32530", "Red"], ["#185f45", "Green"], ["#60328a", "Violet"]] as const;
const HIGHLIGHTS = [["#fff29b", "Yellow"], ["#c0ebd5", "Green"], ["#bde4ff", "Blue"], ["#ffe0cb", "Peach"]] as const;
const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 28, 32, 36, 48, 60, 72] as const;
const PARAGRAPH_SPACING = [0, 6, 8, 12, 18, 24] as const;
const INDENTS = [0, 12, 24, 36, 48, 72, 90] as const;
const LINE_SPACINGS = [1, 1.15, 1.5, 2, 2.5, 3] as const;
const defaultFontStack = "'Segoe UI', 'Nirmala UI', Mangal, system-ui, sans-serif";
const keepSelection = (event: React.MouseEvent) => event.preventDefault();

function mixedOption(value: string | number) {
  return value === WORD_MIXED_SELECTION && <option value={value} disabled>Mixed</option>;
}

function numericOptions(values: readonly number[], current: string | number, suffix = "") {
  const options = typeof current === "number" && !values.includes(current) ? [...values, current].sort((a, b) => a - b) : values;
  return options.map(value => <option key={value} value={value}>{value}{suffix}</option>);
}

function paletteOptions(palette: ReadonlyArray<readonly [string, string]>, current: string) {
  return <>
    {palette.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    {current && current !== WORD_MIXED_SELECTION && !palette.some(([value]) => value === current) && <option value={current}>Custom</option>}
  </>;
}

export interface OfficeProWordHandle {
  getSnapshot(): WordDocumentSnapshot;
  focus(): void;
}

function setTextStyle(name: string, value: string | number | undefined): Command {
  const style = wordSchema.marks[name];
  return (state, dispatch) => {
    if (!dispatch) return true;
    const tr = state.tr;
    if (state.selection.empty) {
      tr.removeStoredMark(style);
      if (value !== undefined) tr.addStoredMark(style.create({ value }));
    } else {
      for (const { $from, $to } of state.selection.ranges) {
        tr.removeMark($from.pos, $to.pos, style);
        if (value !== undefined) tr.addMark($from.pos, $to.pos, style.create({ value }));
      }
    }
    dispatch(tr.scrollIntoView());
    return true;
  };
}

function printableDocument(view: EditorView, language: "en" | "hi", fontStack: string) {
  const page = normalizeWordPage(view.state.doc.attrs.page);
  const wrapper = document.createElement("div");
  const header = document.createElement("header");
  header.textContent = page.header;
  if (page.header) wrapper.append(header);
  wrapper.append(DOMSerializer.fromSchema(wordSchema).serializeFragment(view.state.doc.content));
  const footer = document.createElement("footer");
  footer.textContent = page.footer;
  if (page.footer) wrapper.append(footer);
  const { top, right, bottom, left } = page.marginsMm;
  const margin = [top, right, bottom, left].map(value => value + "mm").join(" ");
  return '<!DOCTYPE html><html lang="' + language + '"><head><meta charset="UTF-8"><title>Office document print preview</title>'
    + '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">'
    + "<style>@page{size:A4 " + page.orientation + ";margin:" + margin + "}"
    + "html{background:#fff;color:#16181c}body{margin:" + margin + ";font:12pt/1.15 " + fontStack + ";overflow-wrap:anywhere}"
    + "h1,h2,h3{line-height:1.25;break-after:avoid}p{margin:0}header,footer{font-size:10pt;color:#454a53;white-space:pre-wrap}header{margin-bottom:18px}footer{margin-top:18px}"
    + "table{border-collapse:collapse;width:100%;table-layout:fixed}td,th{padding:6px;border:1px solid #747982;break-inside:avoid}"
    + "table[data-word-border=none] :is(td,th){border-color:transparent}[data-word-page-break]{display:block;height:0;break-before:page;border-top:1px dashed #999;margin-block:24px}"
    + "@media print{body{margin:0}[data-word-page-break]{border:0;margin:0}html{print-color-adjust:exact;-webkit-print-color-adjust:exact}}</style></head><body>"
    + wrapper.innerHTML + "</body></html>";
}

export function OfficeProWordEditor({
  initial = EMPTY_DOCUMENT, onChange, readOnly = false, language = "en", displayFont, ref,
}: {
  readonly initial?: WordDocumentSnapshot;
  readonly onChange?: (readSnapshot: () => WordDocumentSnapshot) => void;
  readonly readOnly?: boolean;
  readonly language?: WordDocumentLanguage;
  readonly displayFont?: UnicodeDisplayFontId;
  readonly ref?: Ref<OfficeProWordHandle>;
}) {
  const mount = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  const initialDocument = useRef({ ...initial, language: initial.language ?? language });
  const live = useRef({ onChange, readOnly });
  useLayoutEffect(() => { live.current = { onChange, readOnly }; }, [onChange, readOnly]);
  const [state, setState] = useState<EditorState>();
  const [tab, setTab] = useState<Ribbon>("Text");
  const [zoom, setZoom] = useState(100);
  const [pageView, setPageView] = useState<"compact" | "a4">("compact");
  const [rows, setRows] = useState("2");
  const [columns, setColumns] = useState("2");
  const [headerRow, setHeaderRow] = useState(true);
  const [search, setSearch] = useState(false);
  const [query, setQuery] = useState("");
  const [replace, setReplace] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [notice, setNotice] = useState("");
  const [printHtml, setPrintHtml] = useState("");
  const [printReady, setPrintReady] = useState(false);
  const printFrame = useRef<HTMLIFrameElement>(null);
  const previewDialog = useRef<HTMLDialogElement>(null);
  const findInput = useRef<HTMLInputElement>(null);
  const listStart = useRef<HTMLInputElement>(null);
  const documentLanguage = state?.doc.attrs.language === "hi" ? "hi" : state?.doc.attrs.language === "en" ? "en" : language;

  useImperativeHandle(ref, () => ({
    getSnapshot: () => editor.current ? wordDocumentSnapshot(editor.current.state.doc) : initialDocument.current,
    focus: () => editor.current?.focus(),
  }), []);

  useLayoutEffect(() => {
    const node = mount.current;
    if (!node) return;
    const initialState = EditorState.create({
      doc: wordDocumentNode(initialDocument.current),
      plugins: [
        new Plugin({ filterTransaction: tr => !tr.docChanged || (!live.current.readOnly && wordDocumentWithinLimits(tr.doc)) }),
        history(),
        keymap({
          "Mod-z": undo, "Mod-y": redo, "Mod-Shift-z": redo,
          "Mod-b": toggleWordMark(wordSchema.marks.bold), "Mod-i": toggleWordMark(wordSchema.marks.italic),
          "Mod-u": toggleWordMark(wordSchema.marks.underline),
          "Mod-f": () => { setSearch(true); findInput.current?.focus(); return true; },
          Enter: splitListItem(wordSchema.nodes.list_item),
          Tab: chainCommands(goToNextCell(1), sinkListItem(wordSchema.nodes.list_item)),
          "Shift-Tab": chainCommands(goToNextCell(-1), liftListItem(wordSchema.nodes.list_item)),
        }),
        keymap(baseKeymap),
        tableEditing(),
      ],
    });
    const view = new EditorView(node, {
      state: initialState,
      attributes: { class: "office-pro-word-document", role: "textbox", "aria-label": "Word document", "aria-multiline": "true", "data-word-document": "", lang: initialDocument.current.language },
      editable: () => !live.current.readOnly,
      handlePaste(_view, event) {
        const clipboard = event.clipboardData;
        if (!clipboard) return false;
        if (clipboard.getData("text/plain").length <= WORD_TEXT_LIMIT && clipboard.getData("text/html").length <= WORD_TEXT_LIMIT * 4) return false;
        event.preventDefault();
        setNotice("The pasted content exceeds the document limit.");
        return true;
      },
      dispatchTransaction(tr) {
        const previous = view.state;
        const next = previous.apply(tr);
        view.updateState(next);
        if (!sameToolbarAtCaret(previous, next)) setState(next);
        if (next.doc !== previous.doc) {
          // ProseMirror nodes are immutable. Capture this accepted revision so
          // export or assessment can serialize it without reading the live view.
          const document = next.doc;
          live.current.onChange?.(() => wordDocumentSnapshot(document));
        }
      },
    });
    editor.current = view;
    setState(initialState);
    return () => { editor.current = null; view.destroy(); };
  }, []);

  useLayoutEffect(() => {
    editor.current?.setProps({ attributes: {
      class: "office-pro-word-document", role: "textbox", "aria-label": "Word document", "aria-multiline": "true",
      "aria-readonly": String(readOnly), "data-word-document": "", lang: documentLanguage,
    } });
  }, [documentLanguage, readOnly]);

  useLayoutEffect(() => {
    if (printHtml) previewDialog.current?.showModal();
  }, [printHtml]);

  useLayoutEffect(() => { if (search) findInput.current?.focus(); }, [search]);

  const command = (action: Command) => {
    const view = editor.current;
    if (!view || readOnly || view.composing) return;
    const succeeded = action(view.state, view.dispatch, view);
    if (succeeded) {
      setNotice("");
      view.focus();
    }
    else setNotice("Place the caret or select content before using this command.");
  };
  const page = state ? normalizeWordPage(state.doc.attrs.page) : initial.page;
  const setPage = (patch: Partial<WordPageSettings>) => {
    const view = editor.current;
    if (!view || readOnly) return;
    view.dispatch(view.state.tr.setDocAttribute("page", normalizeWordPage({ ...page, ...patch })));
  };
  const marks = state && wordSelectionMarks(state);
  const markValue = (name: string): string | number => {
    const mark = marks?.get(name);
    return mark === WORD_MIXED_SELECTION ? mark : mark?.attrs.value ?? "";
  };
  const markButton = (name: string, title: string, icon: React.ReactNode) => {
    const status = marks?.get(name);
    return <button type="button" aria-label={title} title={title} aria-pressed={status === WORD_MIXED_SELECTION ? status : Boolean(status)}
      onMouseDown={keepSelection} onClick={() => command(toggleWordMark(wordSchema.marks[name]))}>{icon}</button>;
  };
  const table = state && activeWordTable(state);
  const list = state && activeWordList(state);
  const blocks = state ? [...selectedWordTextblocks(state).values()] : [];
  const blockValue = (read: (node: ProseMirrorNode) => number | string, fallback: number | string) => {
    if (!blocks.length) return fallback;
    const first = read(blocks[0]);
    return blocks.every(block => read(block) === first) ? first : WORD_MIXED_SELECTION;
  };
  const paragraphValue = (name: string, fallback: number | string) => blockValue(block => block.attrs[name] ?? fallback, fallback);
  const closeFind = () => { setSearch(false); setNotice(""); editor.current?.focus(); };
  const updateFind = (action: "previous" | "next" | "replace" | "all") => {
    const view = editor.current;
    if (!view || !query || view.composing || (readOnly && (action === "replace" || action === "all"))) return;
    const matches = findWordText(view.state.doc, query, { matchCase, wholeWord });
    if (!matches.length) { setNotice("No matches found."); return; }
    const selected = view.state.selection;
    const current = matches.find(match => selected.from === match.from && selected.to === match.to);
    const next = matches.find(match => match.from >= selected.to) ?? matches[0];
    if (action === "next" || action === "previous") {
      const match = action === "previous"
        ? matches.reduce((previous, item) => item.to <= selected.from ? item : previous, matches[matches.length - 1])
        : next;
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, match.from, match.to)).scrollIntoView());
      setNotice((matches.indexOf(match) + 1) + " of " + matches.length + " matches");
    } else {
      const targets = action === "all" ? matches : [current ?? next];
      const growth = targets.reduce((sum, match) => sum + replace.length - (match.to - match.from), 0);
      if (view.state.doc.textContent.length + growth > WORD_TEXT_LIMIT) {
        setNotice("This replacement would exceed the document size limit.");
        return;
      }
      const transaction = replaceWordText(view.state, targets, replace);
      if (!wordDocumentWithinLimits(transaction.doc)) {
        setNotice("This replacement would exceed the document size limit.");
        return;
      }
      view.dispatch(transaction.scrollIntoView());
      setNotice(targets.length + (targets.length === 1 ? " match replaced" : " matches replaced"));
    }
    view.focus();
  };
  const fontStack = displayFont ? getDisplayFont(displayFont).cssStack : defaultFontStack;
  const pageStyle = {
    "--office-paper-width": (page.orientation === "landscape" ? "297mm" : "210mm"),
    "--office-paper-height": (page.orientation === "landscape" ? "210mm" : "297mm"),
    "--office-paper-top": page.marginsMm.top + "mm",
    "--office-paper-right": page.marginsMm.right + "mm",
    "--office-paper-bottom": page.marginsMm.bottom + "mm",
    "--office-paper-left": page.marginsMm.left + "mm",
    "--office-paper-zoom": zoom / 100,
    "--office-paper-font": fontStack,
  } as CSSProperties;
  const paragraphStyle = blockValue(block => block.type.name === "heading" ? Number(block.attrs.level) : 0, 0);
  const fontFamily = markValue("font_family");
  const fontSize = markValue("font_size");
  const textColour = String(markValue("color"));
  const highlight = String(markValue("highlight"));
  const align = paragraphValue("align", "left");
  const leftIndent = paragraphValue("indentPt", 0);
  const rightIndent = paragraphValue("rightIndentPt", 0);
  const lineSpacing = paragraphValue("lineSpacing", 1.15);
  const spaceBefore = paragraphValue("spaceBeforePt", 0);
  const spaceAfter = paragraphValue("spaceAfterPt", 0);
  const shading = String(paragraphValue("background", ""));

  return <section className="office-pro-editor office-pro-word" aria-label="Word editor">
    <div className="office-editor-top">
      <div className="office-editor-tabs" aria-label="Word commands">
        {EDITOR_TABS.map(item => <button type="button" key={item} aria-pressed={tab === item} onMouseDown={keepSelection} onClick={() => setTab(item)}>{item}</button>)}
      </div>
      <div className="office-editor-actions">
        <button type="button" onMouseDown={keepSelection} disabled={readOnly || !state || !undo(state)} onClick={() => command(undo)} aria-label="Undo" title="Undo"><Undo2 /></button>
        <button type="button" onMouseDown={keepSelection} disabled={readOnly || !state || !redo(state)} onClick={() => command(redo)} aria-label="Redo" title="Redo"><Redo2 /></button>
        <button type="button" onClick={() => search ? closeFind() : setSearch(true)} aria-expanded={search}><Search /> Find</button>
        <button type="button" onClick={() => { const view = editor.current; if (view) { setPrintReady(false); setPrintHtml(printableDocument(view, documentLanguage, fontStack)); } }}><Printer /> Print preview</button>
      </div>
    </div>
    <fieldset className="office-editor-tools" data-ribbon={tab.toLowerCase()} aria-label={tab + " formatting"} disabled={readOnly}>
      {tab === "Text" && <>
        <div className="office-word-tool-group office-word-type-controls" role="group" aria-label="Type">
          <label>Style<select aria-label="Paragraph style" value={paragraphStyle} onChange={event => command(setWordParagraphStyle(Number(event.target.value) as 0 | 1 | 2 | 3))}>
            {mixedOption(paragraphStyle)}<option value="0">Paragraph</option><option value="1">Heading 1</option><option value="2">Heading 2</option><option value="3">Heading 3</option>
          </select></label>
          <label>Font<select aria-label="Font family" value={fontFamily} onChange={event => command(setTextStyle("font_family", event.target.value || undefined))}>
            {mixedOption(fontFamily)}<option value="">Default</option>{WORD_FONT_FAMILIES.map(font => <option key={font}>{font}</option>)}
          </select></label>
          <label>Size<select aria-label="Font size" value={fontSize} onChange={event => command(setTextStyle("font_size", event.target.value ? Number(event.target.value) : undefined))}>
            {mixedOption(fontSize)}<option value="">Default</option>{numericOptions(FONT_SIZES, fontSize, " pt")}
          </select></label>
        </div>
        <div className="office-format-buttons office-word-mark-controls" role="group" aria-label="Character formatting">
          {markButton("bold", "Bold", <Bold />)}{markButton("italic", "Italic", <Italic />)}
          {markButton("underline", "Underline", <Underline />)}{markButton("strike", "Strikethrough", <Strikethrough />)}
          {markButton("superscript", "Superscript", <>x<sup>2</sup></>)}{markButton("subscript", "Subscript", <>x<sub>2</sub></>)}
        </div>
        <div className="office-word-tool-group office-word-colour-controls" role="group" aria-label="Colour and highlighting">
          <label>Colour<select aria-label="Text colour" value={textColour} onChange={event => command(setTextStyle("color", event.target.value || undefined))}>
            {mixedOption(textColour)}<option value="">Default</option>{paletteOptions(COLORS, textColour)}
          </select></label>
          <label>Highlight<select aria-label="Highlight" value={highlight} onChange={event => command(setTextStyle("highlight", event.target.value || undefined))}>
            {mixedOption(highlight)}<option value="">None</option>{paletteOptions(HIGHLIGHTS, highlight)}
          </select></label>
        </div>
      </>}
      {tab === "Paragraph" && <>
        <div className="office-word-tool-group" role="group" aria-label="Paragraph layout">
          <label>Alignment<select aria-label="Alignment" value={align} onChange={event => command(formatWordParagraphs({ align: event.target.value as "left" | "center" | "right" | "justify" }))}>
            {mixedOption(align)}<option value="left">Left</option><option value="center">Center</option><option value="right">Right</option><option value="justify">Justify</option>
          </select></label>
          <label>Left indent<select aria-label="Indent" value={leftIndent} onChange={event => command(formatWordParagraphs({ indentPt: Number(event.target.value) }))}>
            {mixedOption(leftIndent)}{numericOptions(INDENTS, leftIndent, " pt")}
          </select></label>
          <label>Right indent<select aria-label="Right indent" value={rightIndent} onChange={event => command(formatWordParagraphs({ rightIndentPt: Number(event.target.value) }))}>
            {mixedOption(rightIndent)}{numericOptions(INDENTS, rightIndent, " pt")}
          </select></label>
          <label>Shading<select aria-label="Shading" value={shading} onChange={event => command(formatWordParagraphs({ background: event.target.value || undefined }))}>
            {mixedOption(shading)}<option value="">None</option>{paletteOptions(HIGHLIGHTS, shading)}
          </select></label>
        </div>
        <div className="office-word-tool-group" role="group" aria-label="Spacing">
          <label>Line spacing<select aria-label="Line spacing" value={lineSpacing} onChange={event => command(formatWordParagraphs({ lineSpacing: Number(event.target.value) }))}>
            {mixedOption(lineSpacing)}{numericOptions(LINE_SPACINGS, lineSpacing)}
          </select></label>
          <label>Space before<select aria-label="Space before" value={spaceBefore} onChange={event => command(formatWordParagraphs({ spaceBeforePt: Number(event.target.value) }))}>
            {mixedOption(spaceBefore)}{numericOptions(PARAGRAPH_SPACING, spaceBefore, " pt")}
          </select></label>
          <label>Space after<select aria-label="Space after" value={spaceAfter} onChange={event => command(formatWordParagraphs({ spaceAfterPt: Number(event.target.value) }))}>
            {mixedOption(spaceAfter)}{numericOptions(PARAGRAPH_SPACING, spaceAfter, " pt")}
          </select></label>
        </div>
        <div className="office-format-buttons" role="group" aria-label="Lists">
          <button type="button" onMouseDown={keepSelection} onClick={() => command(wrapInList(wordSchema.nodes.bullet_list))}><List /> Bullets</button>
          <button type="button" onMouseDown={keepSelection} onClick={() => command(wrapInList(wordSchema.nodes.ordered_list))}><ListOrdered /> Numbering</button>
          {list && <>
            <button type="button" onMouseDown={keepSelection} disabled={!state || !sinkListItem(wordSchema.nodes.list_item)(state)} onClick={() => command(sinkListItem(wordSchema.nodes.list_item))}>Increase level</button>
            <button type="button" onMouseDown={keepSelection} disabled={!state || !liftListItem(wordSchema.nodes.list_item)(state)} onClick={() => command(liftListItem(wordSchema.nodes.list_item))}>Decrease level</button>
          </>}
        </div>
        {list?.node.type === wordSchema.nodes.ordered_list && <div className="office-word-tool-group" role="group" aria-label="List numbering">
          <label>Start at<input key={list.pos + ":" + list.node.attrs.order} ref={listStart} type="number" min={1} max={9999} defaultValue={list.node.attrs.order}
            onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); command(setWordListStart(event.currentTarget.valueAsNumber)); } }} /></label>
          <button type="button" onMouseDown={keepSelection} onClick={() => command(setWordListStart(listStart.current?.valueAsNumber ?? 0))}>Set start</button>
        </div>}
      </>}
      {tab === "Insert" && <>
        <label>Rows<input type="number" min={1} max={12} value={rows} onChange={event => setRows(event.target.value)} /></label>
        <label>Columns<input type="number" min={1} max={12} value={columns} onChange={event => setColumns(event.target.value)} /></label>
        <label className="office-editor-check"><input type="checkbox" checked={headerRow} onChange={event => setHeaderRow(event.target.checked)} /> Header row</label>
        <button type="button" onMouseDown={keepSelection} disabled={Boolean(table)} onClick={() => command(insertWordTable(Number(rows), Number(columns), headerRow))}><Table2 /> Insert table</button>
        <button type="button" onMouseDown={keepSelection} onClick={() => command(insertWordPageBreak)}>Page break</button>
        {table && <div className="office-table-commands" aria-label="Table operations">
          {([
            ["Add row", addRowAfter, state && wordTableWithin(state, { rows: 100 })],
            ["Delete row", deleteRow, true],
            ["Add column", addColumnAfter, state && wordTableWithin(state, { columns: 30 })],
            ["Delete column", deleteColumn, true],
            ["Toggle header", toggleHeaderRow, true],
            ["Merge cells", mergeCells, state && mergeCells(state)],
            ["Split cell", splitCell, state && splitCell(state)],
            ["Delete table", deleteTable, true],
          ] as const).map(([label, action, permitted]) => <button type="button" key={label} onMouseDown={keepSelection} disabled={!permitted} onClick={() => command(action)}>{label}</button>)}
          <label>Borders<select aria-label="Table borders" value={table.node.attrs.border} onChange={event => command(setWordTableBorder(event.target.value === "none" ? "none" : "grid"))}><option value="grid">Grid</option><option value="none">None</option></select></label>
          <label>Cell alignment<select aria-label="Cell alignment" defaultValue="" onChange={event => { command(setCellAttr("align", event.target.value)); event.target.value = ""; }}><option value="" disabled>Choose</option><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></label>
          <label>Cell fill<select aria-label="Cell fill" defaultValue="" onChange={event => { command(setCellAttr("background", event.target.value === "reset" ? null : event.target.value)); event.target.value = ""; }}>
            <option value="" disabled>Choose</option><option value="reset">None</option>{HIGHLIGHTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
        </div>}
      </>}
      {tab === "Page" && <>
        <span className="office-paper-a4">A4</span>
        <label>Document language<select aria-label="Document language" value={documentLanguage} onChange={event => {
          const nextLanguage = event.target.value === "hi" ? "hi" : "en";
          command((current, dispatch) => {
            dispatch?.(current.tr.setDocAttribute("language", nextLanguage));
            return true;
          });
        }}><option value="en">English</option><option value="hi">Hindi</option></select></label>
        <label>Orientation<select aria-label="Orientation" value={page.orientation} onChange={event => setPage({ orientation: event.target.value === "landscape" ? "landscape" : "portrait" })}>
          <option value="portrait">Portrait</option><option value="landscape">Landscape</option>
        </select></label>
        {(["top", "right", "bottom", "left"] as const).map(edge => <label key={edge}>{edge[0].toUpperCase() + edge.slice(1) + " margin"}
          <select aria-label={edge[0].toUpperCase() + edge.slice(1) + " margin"} value={page.marginsMm[edge]} onChange={event => setPage({ marginsMm: { ...page.marginsMm, [edge]: Number(event.target.value) } })}>
            {Array.from(new Set([10, 15, 20, 22, 25, 30, 35, 40, 45, 50, page.marginsMm[edge]])).sort((a, b) => a - b).map(value => <option key={value} value={value}>{value} mm</option>)}
          </select></label>)}
        <label>Page header<input type="text" value={page.header} maxLength={WORD_PAGE_FURNITURE_LIMIT} onChange={event => setPage({ header: event.target.value })} /></label>
        <label>Page footer<input type="text" value={page.footer} maxLength={WORD_PAGE_FURNITURE_LIMIT} onChange={event => setPage({ footer: event.target.value })} /></label>
      </>}
    </fieldset>
    {search && <form className="office-find" aria-label="Find and replace" onSubmit={event => { event.preventDefault(); updateFind("next"); }}
      onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); closeFind(); } }}>
      <div className="office-word-tool-group">
        <label>Find text<input ref={findInput} value={query} maxLength={200} onChange={event => { setQuery(event.target.value); setNotice(""); }} /></label>
        <button type="button" disabled={!query} onClick={() => updateFind("previous")}>Find previous</button>
        <button type="submit" disabled={!query}>Find next</button>
      </div>
      {!readOnly && <div className="office-word-tool-group">
        <label>Replace with<input value={replace} maxLength={1000} onChange={event => setReplace(event.target.value)} /></label>
        <button type="button" disabled={!query} onClick={() => updateFind("replace")}>Replace</button>
        <button type="button" disabled={!query} onClick={() => updateFind("all")}>Replace all</button>
      </div>}
      <div className="office-word-tool-group">
        <label className="office-editor-check"><input type="checkbox" checked={matchCase} onChange={event => { setMatchCase(event.target.checked); setNotice(""); }} /> Match case</label>
        <label className="office-editor-check"><input type="checkbox" checked={wholeWord} onChange={event => { setWholeWord(event.target.checked); setNotice(""); }} /> Whole words</label>
        <button type="button" aria-label="Close Find" onClick={closeFind}><X /></button>
      </div>
    </form>}
    <div className="office-paper-scroll" data-view={pageView} style={pageStyle}>
      <div className="office-paper-sheet" data-orientation={page.orientation}>
        {page.header && <div className="office-page-furniture office-page-header">{page.header}</div>}
        <div ref={mount} />
        {page.footer && <div className="office-page-furniture office-page-footer">{page.footer}</div>}
      </div>
    </div>
    <div className="office-editor-status">
      <span role="status">{notice || ("Document: " + (documentLanguage === "hi" ? "Hindi" : "English") + " · A4 " + page.orientation)}</span>
      <div className="office-word-view-options">
        <label>View<select aria-label="Document view" value={pageView} onChange={event => setPageView(event.target.value === "a4" ? "a4" : "compact")}>
          <option value="compact">Compact editing</option><option value="a4">A4 sheet</option>
        </select></label>
        <label>Zoom<select aria-label="Zoom" value={zoom} onChange={event => setZoom(Number(event.target.value))}>{[50, 60, 75, 90, 100, 115, 125, 150].map(value => <option value={value} key={value}>{value}%</option>)}</select></label>
      </div>
    </div>
    {printHtml && <dialog className="office-print-dialog" aria-label="Print preview" ref={previewDialog} onClose={() => setPrintHtml("")}>
      <header><div><strong>Print preview</strong><p>Printer settings determine the final page count.</p></div>
        <div><button type="button" disabled={!printReady} onClick={() => { printFrame.current?.contentWindow?.focus(); printFrame.current?.contentWindow?.print(); }}><Printer /> Print</button>
          <form method="dialog"><button type="submit">Close preview</button></form></div>
      </header>
      <iframe ref={printFrame} title="Printable document" sandbox="allow-same-origin allow-modals" srcDoc={printHtml} onLoad={() => setPrintReady(true)} />
    </dialog>}
  </section>;
}
