import { Printer, RotateCcw, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type SyntheticEvent } from "react";
import regular from "@fontsource/source-sans-3/files/source-sans-3-latin-400-normal.woff2?url";
import semibold from "@fontsource/source-sans-3/files/source-sans-3-latin-600-normal.woff2?url";
import devanagari from "@fontsource/noto-serif-devanagari/files/noto-serif-devanagari-devanagari-400-normal.woff2?url";
import { Button } from "@/components/ui/button";
import { buildExamPaperPrintDocument, printExamPaperDocument, waitForExamPaperFonts, type PaperPrintItem } from "./exam-paper-print";
import "./exam-paper-print-preview.css";

export interface ExamPaperPrintPreviewProps {
  readonly papers: readonly PaperPrintItem[];
  readonly title?: string;
  readonly onClose: () => void;
}

export function ExamPaperPrintPreview({ papers, title, onClose }: ExamPaperPrintPreviewProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const fontsTask = useRef<AbortController | null>(null);
  const printTask = useRef<AbortController | null>(null);
  const [readyHtml, setReadyHtml] = useState<string | null>(null);
  const [fontState, setFontState] = useState<"loading" | "ready" | "failed">("loading");
  const [printing, setPrinting] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [reload, setReload] = useState(0);
  const html = useMemo(() => buildExamPaperPrintDocument({ papers, title,
    fonts: typeof window === "undefined" ? undefined : { regular, semibold, devanagari, origin: window.location.origin },
  }), [papers, title]);

  useEffect(() => {
    const node = dialog.current;
    const previousFocus = document.activeElement;
    if (node && !node.open) node.showModal();
    return () => {
      fontsTask.current?.abort();
      printTask.current?.abort();
      const active = document.activeElement;
      const shouldRestore = active === document.body || (active !== null && node?.contains(active));
      node?.close();
      if (shouldRestore && previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, []);

  function close() {
    fontsTask.current?.abort(); printTask.current?.abort(); onClose();
  }

  async function onPreviewLoad(event: SyntheticEvent<HTMLIFrameElement>) {
    fontsTask.current?.abort();
    const controller = new AbortController(); fontsTask.current = controller;
    setReadyHtml(null);
    setFontState("loading");
    setFeedback("Preparing bundled Hindi and English fonts…");
    try {
      const target = event.currentTarget.contentDocument;
      if (!target) throw new Error("This browser could not open the local practice-sheet preview.");
      await waitForExamPaperFonts(target, controller.signal);
      if (!controller.signal.aborted) { setReadyHtml(html); setFontState("ready"); setFeedback("Preview ready. Each practice sheet starts on a new A4 page."); }
    } catch (error) {
      if (!controller.signal.aborted) { setFontState("failed"); setFeedback(error instanceof Error ? error.message : "The local preview could not load."); }
    }
  }

  async function print() {
    if (printing || fontState !== "ready" || readyHtml !== html) return;
    const controller = new AbortController(); printTask.current = controller;
    setPrinting(true); setFeedback("Preparing the separate printable document…");
    try {
      await printExamPaperDocument(html, controller.signal);
      if (!controller.signal.aborted) setFeedback("Print dialog requested. Choose Save as PDF or your printer; no reference is uploaded.");
    } catch (error) {
      if (!controller.signal.aborted) setFeedback(error instanceof Error ? error.message : "Could not request printing. Reopen the preview and retry.");
    } finally {
      if (printTask.current === controller && !controller.signal.aborted) { printTask.current = null; setPrinting(false); }
    }
  }

  return <dialog ref={dialog} className="exam-paper-preview-dialog" aria-labelledby={heading} aria-describedby={`${heading}-description`} onCancel={event => { event.preventDefault(); close(); }}>
    <header><div><h2 id={heading} title={title ?? "Practice sheet preview"}>{title ?? "Practice sheet preview"}</h2><p id={`${heading}-description`}>{papers.length} {papers.length === 1 ? "sheet" : "sheets"} · Local A4 document · Independent practice reference</p></div><div className="paper-preview-actions"><Button disabled={fontState !== "ready" || readyHtml !== html || printing} onClick={() => { void print(); }}><Printer aria-hidden="true" />{printing ? "Preparing…" : "Print / save PDF"}</Button><Button variant="outline" aria-label="Close practice sheet preview" onClick={close}><X aria-hidden="true" /></Button></div></header>
    <div className="paper-preview-feedback"><p role={fontState === "failed" ? "alert" : "status"}>{feedback || "Loading local practice sheets…"}</p>{fontState === "failed" && <Button size="sm" variant="outline" onClick={() => { setFontState("loading"); setReload(value => value + 1); }}><RotateCcw aria-hidden="true" />Reload preview</Button>}</div>
    <iframe key={`${html.length}-${reload}`} title="A4 practice sheet preview" srcDoc={html} sandbox="allow-same-origin allow-modals" referrerPolicy="no-referrer" onLoad={event => { void onPreviewLoad(event); }} onError={() => { fontsTask.current?.abort(); setReadyHtml(null); setFontState("failed"); setFeedback("The local practice-sheet preview could not load. Reopen it and retry."); }} />
  </dialog>;
}
