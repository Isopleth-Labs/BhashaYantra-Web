import JSZip from "jszip";
import { history, redo, undo } from "prosemirror-history";
import { sinkListItem, wrapInList } from "prosemirror-schema-list";
import { EditorState, TextSelection, type Command } from "prosemirror-state";
import { describe, expect, it } from "vitest";

import { createOfficeDocx } from "@/application/office-word-export";
import {
  WORD_MIXED_SELECTION, activeWordList, findWordText, formatWordParagraphs, replaceWordText, setWordListStart, setWordParagraphStyle,
  toggleWordMark, wordDocumentNode, wordDocumentSnapshot, wordSchema, wordSelectionMarks,
} from "./word-pro-engine";
import { createWordDocument, wordDocumentText, type WordDocumentSnapshot } from "./word-pro-model";

function stateFor(snapshot: WordDocumentSnapshot) {
  return EditorState.create({ doc: wordDocumentNode(snapshot), plugins: [history()] });
}

function select(state: EditorState, from: number, to = from) {
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, from, to)));
}

function command(state: EditorState, action: Command) {
  let next = state;
  expect(action(state, tr => { next = state.apply(tr); })).toBe(true);
  return next;
}

describe("Office Professional Word selection", () => {
  it("applies a mixed Bold selection, retains the native document range, and supports undo and redo", () => {
    const document = createWordDocument();
    const original = stateFor({ ...document, blocks: [{
      kind: "paragraph", runs: [{ text: "Alpha", bold: true }, { text: " beta other" }],
    }] });
    const selected = select(original, 1, 11);
    expect(wordSelectionMarks(selected).get("bold")).toBe(WORD_MIXED_SELECTION);
    const bold = command(selected, toggleWordMark(wordSchema.marks.bold));
    expect(bold.selection.from).toBe(1);
    expect(bold.selection.to).toBe(11);
    expect(wordDocumentSnapshot(bold.doc).blocks[0]).toMatchObject({
      runs: [{ text: "Alpha beta", bold: true }, { text: " other" }],
    });
    expect(wordSelectionMarks(bold).get("bold")).not.toBe(WORD_MIXED_SELECTION);
    const undone = command(bold, undo);
    expect(wordDocumentSnapshot(undone.doc).blocks[0]).toMatchObject({
      runs: [{ text: "Alpha", bold: true }, { text: " beta other" }],
    });
    expect(command(undone, redo).doc.eq(bold.doc)).toBe(true);
    const plain = command(select(bold, 1, 11), toggleWordMark(wordSchema.marks.bold));
    expect(wordDocumentSnapshot(plain.doc).blocks[0]).toMatchObject({ runs: [{ text: "Alpha beta other" }] });
  });

  it("uses the selected paragraph only at an adjacent paragraph boundary and preserves its layout", () => {
    const start = stateFor(createWordDocument("Heading here\nKeep this paragraph"));
    const nextParagraphStart = start.doc.firstChild!.nodeSize + 1;
    const selected = select(start, 1, nextParagraphStart);
    const styled = command(selected, formatWordParagraphs({ align: "right", spaceBeforePt: 8, spaceAfterPt: 12, lineSpacing: 1.5, indentPt: 24, rightIndentPt: 12 }));
    const heading = command(styled, setWordParagraphStyle(2));
    expect(wordDocumentSnapshot(heading.doc).blocks).toMatchObject([
      { kind: "heading", level: 2, align: "right", spaceBeforePt: 8, spaceAfterPt: 12, lineSpacing: 1.5, indentPt: 24, rightIndentPt: 12 },
      { kind: "paragraph", align: undefined },
    ]);
    expect(heading.selection.from).toBe(1);
    expect(heading.selection.to).toBe(nextParagraphStart);
  });

  it("matches case and Unicode word boundaries with literal replacement and preserved uniform marks", () => {
    const base = stateFor(createWordDocument("Register REGISTERED register a+b aab रजिस्टर रजिस्टरों"));
    const matches = findWordText(base.doc, "REGISTER", { matchCase: false, wholeWord: true });
    expect(matches.map(({from,to}) => base.doc.textBetween(from,to))).toEqual(["Register", "register"]);
    const literal = findWordText(base.doc, "a+b", { wholeWord: true });
    expect(literal.map(({from,to}) => base.doc.textBetween(from,to))).toEqual(["a+b"]);
    const hindi = findWordText(base.doc, "रजिस्टर", { wholeWord: true });
    expect(hindi.map(({from,to}) => base.doc.textBetween(from,to))).toEqual(["रजिस्टर"]);
    const conjunct = stateFor(createWordDocument("क्\u200dष क्"));
    expect(findWordText(conjunct.doc, "क्", { wholeWord: true })).toHaveLength(1);
    const styled = command(select(base, hindi[0].from, hindi[0].to), toggleWordMark(wordSchema.marks.bold));
    const corrected = styled.apply(replaceWordText(styled, hindi, "अभिलेख"));
    expect(wordDocumentText(wordDocumentSnapshot(corrected.doc))).toBe("Register REGISTERED register a+b aab अभिलेख रजिस्टरों");
    expect(wordDocumentSnapshot(corrected.doc).blocks[0]).toMatchObject({
      runs: [{ text: "Register REGISTERED register a+b aab " }, { text: "अभिलेख", bold: true }, { text: " रजिस्टरों" }],
    });
  });

  it("keeps list levels, explicit starting numbers and the Word language in the checked DOCX", async () => {
    const start = stateFor({ ...createWordDocument("Parent\nChild\nSibling"), language: "hi" });
    const list = command(select(start, 1, start.doc.content.size - 1), wrapInList(wordSchema.nodes.ordered_list));
    const child = findWordText(list.doc, "Child")[0];
    const nested = command(select(list, child.from), sinkListItem(wordSchema.nodes.list_item));
    const numbered = command(nested, setWordListStart(4));
    expect(activeWordList(numbered)?.node.attrs.order).toBe(4);
    const snapshot = wordDocumentSnapshot(numbered.doc);
    expect(snapshot.language).toBe("hi");
    expect(snapshot.blocks[0]).toMatchObject({
      kind: "list", start: 1,
      items: [
        [{ kind: "paragraph", runs: [{ text: "Parent" }] }, { kind: "list", start: 4, items: [[{ runs: [{ text: "Child" }] }]] }],
        [{ runs: [{ text: "Sibling" }] }],
      ],
    });
    const packageZip = await JSZip.loadAsync(await (await createOfficeDocx(snapshot)).arrayBuffer());
    const numbering = await packageZip.file("word/numbering.xml")!.async("string");
    const styles = await packageZip.file("word/styles.xml")!.async("string");
    const document = await packageZip.file("word/document.xml")!.async("string");
    expect(numbering).toMatch(/<w:lvl w:ilvl="1"[^>]*>(?:(?!<\/w:lvl>).)*?<w:start w:val="4"\/>(?:(?!<\/w:lvl>).)*?<w:lvlText w:val="%2\."\/>/u);
    expect(document).toMatch(/<w:ilvl w:val="1"\/>[^]*?>Child<\/w:t>/u);
    expect(styles).toContain('<w:lang w:val="hi-IN"/>');
  });
});
