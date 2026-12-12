import { WORKSPACE_TEXT_LIMIT } from "@/application/workspace-input";
import { escapePrintText, printExamReportDocument } from "./exam-result-print";

export const PAPER_PRINT_LIMITS = Object.freeze({ papers: 16, text: WORKSPACE_TEXT_LIMIT, title: 180, referenceLabel: 280 });

export interface PaperPrintItem {
  readonly title: string;
  readonly text: string;
  readonly language: "en" | "hi";
  readonly kind?: "original-practice" | "private-custom-practice" | "mistake-drill";
  readonly referenceLabel?: string;
}

export interface PaperPrintOptions {
  readonly papers: readonly PaperPrintItem[];
  readonly title?: string;
  readonly fonts?: {
    readonly regular: string;
    readonly semibold: string;
    readonly devanagari: string;
    readonly origin: string;
  };
}

function boundedText(value: unknown, maximum: number, field: string, required = true): asserts value is string {
  if (typeof value !== "string" || value.length > maximum * 2 || Array.from(value).length > maximum || (required && !value.trim())
    || /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(value)
    || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(value)) {
    throw new Error(`Invalid printable ${field}.`);
  }
}

function fontUrl(value: string, origin: string) {
  let base: URL;
  let parsed: URL;
  try { base = new URL(origin); parsed = new URL(value, base); }
  catch { throw new Error("Only bundled same-origin paper fonts are allowed."); }
  if (!/^https?:$/u.test(base.protocol) || base.username || base.password || parsed.origin !== base.origin
    || parsed.username || parsed.password || parsed.search || parsed.hash || !parsed.pathname.endsWith(".woff2")) {
    throw new Error("Only bundled same-origin paper fonts are allowed.");
  }
  return JSON.stringify(parsed.href).replaceAll("<", "\\3c ");
}

/** Presentation only: independent sheets, never an official paper or copied shell. */
export function buildExamPaperPrintDocument(options: PaperPrintOptions): string {
  if (!Array.isArray(options.papers) || options.papers.length < 1 || options.papers.length > PAPER_PRINT_LIMITS.papers) {
    throw new Error(`Choose between 1 and ${PAPER_PRINT_LIMITS.papers} practice sheets.`);
  }
  const title = options.title ?? "Typing practice sheets";
  boundedText(title, PAPER_PRINT_LIMITS.title, "pack title");
  const text = escapePrintText;
  const sections = options.papers.map((paper, index) => {
    if (!paper || (paper.language !== "en" && paper.language !== "hi")) throw new Error("Invalid printable paper language.");
    if (paper.kind !== undefined && !["original-practice", "private-custom-practice", "mistake-drill"].includes(paper.kind)) throw new Error("Invalid printable paper kind.");
    boundedText(paper.title, PAPER_PRINT_LIMITS.title, "paper title");
    boundedText(paper.text, PAPER_PRINT_LIMITS.text, "reference text");
    if (paper.referenceLabel !== undefined) boundedText(paper.referenceLabel, PAPER_PRINT_LIMITS.referenceLabel, "reference label", false);
    const words = paper.text.trim().split(/\s+/u).filter(Boolean).length;
    const characters = Array.from(paper.text).length;
    const kind = paper.kind === "private-custom-practice" ? "Private custom practice" : paper.kind === "mistake-drill" ? "Focused mistake drill" : "Independent practice reference";
    return `<article class="paper" lang="${paper.language}" aria-labelledby="paper-${index + 1}"><header><div><span class="eyebrow">Practice sheet ${index + 1} / ${options.papers.length}</span><h1 id="paper-${index + 1}">${text(paper.title)}</h1><p class="metadata">${paper.language === "hi" ? "Hindi" : "English"} · ${words} words · ${characters} Unicode code points</p></div><div class="brand">BhashaYantra<small>Browser typing workstation</small></div></header><p class="scope">${kind}. Not an authentic past examination paper.</p>${paper.referenceLabel?.trim() ? `<p class="reference-label">Rule reference: ${text(paper.referenceLabel)}</p>` : ""}<div class="reference-copy">${text(paper.text)}</div><footer>Read from this sheet and type into your selected practice session. A word count is not a count of physical key depressions.</footer></article>`;
  }).join("");
  const fonts = options.fonts;
  const fontStyles = fonts ? `@font-face{font-family:ReportSans;src:url(${fontUrl(fonts.regular, fonts.origin)}) format('woff2');font-weight:400;font-display:block}@font-face{font-family:ReportSans;src:url(${fontUrl(fonts.semibold, fonts.origin)}) format('woff2');font-weight:600;font-display:block}@font-face{font-family:ReportDevanagari;src:url(${fontUrl(fonts.devanagari, fonts.origin)}) format('woff2');font-weight:400;font-display:block}` : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; base-uri 'none'; form-action 'none'"><title>${text(title)} - BhashaYantra</title><style>${fontStyles}
@page{size:A4;margin:17mm 17mm 18mm;@bottom-left{content:'BhashaYantra · Independent practice sheet';font:8pt Arial,sans-serif;color:#5d686c}@bottom-right{content:counter(page);font:8pt Arial,sans-serif;color:#5d686c}}
*{box-sizing:border-box}html{background:#eceeec}body{margin:0;color:#202927;background:#fff;font:11pt/1.55 ReportSans,ReportDevanagari,Arial,sans-serif;font-synthesis:none;-webkit-print-color-adjust:exact;print-color-adjust:exact}main{max-width:176mm;margin:auto}.paper{padding:16mm 0;overflow-wrap:anywhere}.paper+.paper{break-before:page;border-top:1px solid #d9dfda}header{display:flex;justify-content:space-between;gap:20px;align-items:start;border-bottom:2px solid #a58a52;padding-bottom:14px;break-inside:avoid}h1,p{margin:0}h1{font:600 23pt/1.2 ReportSans,ReportDevanagari,Arial,sans-serif;letter-spacing:-.025em;margin:6px 0 10px}.eyebrow{font:600 8pt ReportSans,Arial,sans-serif;letter-spacing:.12em;text-transform:uppercase;color:#80683b}.metadata{font-size:9pt;color:#59665f}.brand{font:600 13pt ReportSans,Arial,sans-serif;white-space:nowrap}.brand small{display:block;font:400 7.5pt ReportSans,Arial,sans-serif;color:#647066;margin-top:3px}.scope{font-size:9pt;color:#58635c;margin:12px 0 4px}.reference-label{font-size:8.5pt;color:#657168;margin-bottom:8px}.reference-copy{font:400 13.5pt/1.75 ReportSans,ReportDevanagari,Arial,sans-serif;white-space:pre-wrap;margin-top:19px;orphans:3;widows:3}.paper[lang=hi] .reference-copy{font:400 16pt/1.95 ReportDevanagari,ReportSans,serif}.paper[lang=hi] h1{font-family:ReportDevanagari,ReportSans,serif}footer{border-top:1px solid #d9dfda;margin-top:20px;padding-top:9px;color:#67726a;font-size:8pt;break-inside:avoid}
@media print{html,body{background:#fff}main{max-width:none;margin:0}.paper{padding:0}.paper+.paper{border:0}header{padding-bottom:11px}.reference-copy{margin-top:16px}}
@media screen and (max-width:760px){.paper{padding:25px 20px}header{display:block}.brand{margin-top:12px}}
</style></head><body><main>${sections}</main></body></html>`;
}

/** Uses the existing bounded, cancellable isolated-frame lifecycle, including fonts. */
export function printExamPaperDocument(html: string, signal?: AbortSignal): Promise<void> {
  return printExamReportDocument(html, signal);
}

/** Preview readiness is separate from the explicit print request. No dialog opens here. */
export async function waitForExamPaperFonts(target: Pick<Document, "fonts">, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new DOMException("Paper preparation was cancelled.", "AbortError");
  if (!target.fonts) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let rejectAbort!: (reason: Error) => void;
  const onAbort = () => rejectAbort(new DOMException("Paper preparation was cancelled.", "AbortError"));
  const cancellation = new Promise<never>((_, reject) => { rejectAbort = reject; });
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const ready = Promise.all([target.fonts.load('400 12px ReportSans', "Typing practice"), target.fonts.load('600 12px ReportSans', "Typing practice"), target.fonts.load('400 12px ReportDevanagari', "हिन्दी भारत"), target.fonts.ready]);
    await Promise.race([ready, cancellation, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Practice-sheet fonts did not finish loading. Reopen the preview and retry.")), 12_000); })]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}
