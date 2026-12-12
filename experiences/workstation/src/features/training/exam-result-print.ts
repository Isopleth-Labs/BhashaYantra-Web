import { EXAM_SPEED_LABELS, EXAM_SPEED_UNITS } from "@/domain/training/exam-attempt-receipt";
import { getExamPolicyProvenance } from "@/domain/training/exam-policy-provenance";
import type { ExamResultSnapshot } from "@/domain/training/exam-result";

export const PRINT_WORD_ROW_LIMIT = 60;
const PRINT_WORD_UNIT_LIMIT = 90;

export interface ExamReportPrintOptions {
  readonly result: ExamResultSnapshot;
  readonly candidateName: string;
  readonly candidateId?: string;
  readonly layoutName: string;
  readonly paperTitle?: string;
  readonly includeWordReview?: boolean;
  /** Bundled font URLs only. The renderer rejects remote or non-HTTP assets. */
  readonly fonts?: { readonly regular: string; readonly semibold: string; readonly devanagari: string; readonly origin: string };
}

export function escapePrintText(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function fontUrl(value: string, origin: string) {
  let base: URL;
  let parsed: URL;
  try { base = new URL(origin); parsed = new URL(value, base); }
  catch { throw new Error("Only bundled same-origin report fonts are allowed."); }
  if (!/^https?:$/u.test(base.protocol) || parsed.origin !== base.origin || parsed.username || parsed.password || !parsed.pathname.endsWith(".woff2")) {
    throw new Error("Only bundled same-origin report fonts are allowed.");
  }
  // JSON string quoting prevents a URL from escaping its CSS string context.
  return JSON.stringify(parsed.href).replaceAll("<", "\\3c ");
}

function sourceLink(url: string, label: string) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return escapePrintText(label);
    return `<a href="${escapePrintText(parsed.href)}" rel="noreferrer">${escapePrintText(label)}</a><span class="source-url">${escapePrintText(parsed.href)}</span>`;
  } catch { return escapePrintText(label); }
}

function excerpt(value: string | undefined) {
  if (value === undefined) return "-";
  const units = Array.from(value);
  return escapePrintText(units.length > PRINT_WORD_UNIT_LIMIT ? `${units.slice(0, PRINT_WORD_UNIT_LIMIT).join("")}…` : value);
}

/** Presentation only: rates, decisions and review rows all come from the frozen result. */
export function createExamReportPrintDocument(options: ExamReportPrintOptions): string {
  const { result, candidateName, candidateId, layoutName, paperTitle, fonts } = options;
  const provenance = getExamPolicyProvenance(result.profile);
  const speedLabel = EXAM_SPEED_LABELS[EXAM_SPEED_UNITS[result.profile.scoringModel]];
  const text = escapePrintText;
  const status = result.passed ? "Local practice target achieved" : !result.qualificationEligible ? "Diagnostic attempt - not eligible for the local target" : "Local practice target not achieved";
  const ending = result.endReason === "expired" ? "Time expired" : result.elapsedSeconds < result.configuredDurationSeconds ? "Submitted before configured deadline" : "Submitted by candidate";
  const fontStyles = fonts ? `
    @font-face{font-family:ReportSans;src:url(${fontUrl(fonts.regular, fonts.origin)}) format('woff2');font-weight:400;font-display:block}
    @font-face{font-family:ReportSans;src:url(${fontUrl(fonts.semibold, fonts.origin)}) format('woff2');font-weight:600 800;font-display:block}
    @font-face{font-family:ReportDevanagari;src:url(${fontUrl(fonts.devanagari, fonts.origin)}) format('woff2');font-weight:400 800;font-display:block}
  ` : "";
  const row = (label: string, value: string | number, note = "") => `<tr><th scope="row">${text(label)}${note ? `<small>${text(note)}</small>` : ""}</th><td>${text(String(value))}</td></tr>`;
  const metricRows = [
    row("Correct equivalent WPM", `${result.rawMetrics.wpm.toFixed(3)} (${result.wpm} rounded)`, "Matched Unicode code points / 5 / scoring minutes"),
    row("Gross equivalent WPM", `${result.rawMetrics.grossWpm.toFixed(3)} (${result.grossWpm} rounded)`, "Retained Unicode code points / 5 / scoring minutes"),
    row("Correct actual-word WPM", `${result.rawMetrics.netWpm.toFixed(3)} (${result.netWpm} rounded)`, result.wordAlignmentStrategy),
    ...(result.rrbWpm !== undefined ? [row("RRB practice WPM", `${result.rawMetrics.rrbWpm.toFixed(3)} (${result.rrbWpm} rounded)`, "Provisional local full/half classifier")] : []),
    row("Unicode units per hour", `${result.rawMetrics.kdph.toFixed(3)} (${result.kdph} rounded)`, "KDPH proxy, not physical key depressions"),
    row("Retained source code points", result.sourceCodePoints, "Layout input, not physical key presses"),
    row("Typed / correct Unicode units", `${result.typedCharacters} / ${result.correctCharacters}`),
    row("Attempted missing / pending tail units", `${result.attemptedMissingCharacters} / ${result.pendingCharacters}`),
    row("Extra / substituted Unicode units", `${result.extraCharacters} / ${result.substitutedCharacters}`),
    row("Typed graphemes / backspace actions", `${result.typedGraphemes} / ${result.corrections}`, result.graphemeCountMethod),
  ].join("");
  const wordScore = result.wordScore;
  const attemptedRows = result.wordReview.map((review, index) => ({ review, index })).filter(({ review }) => review.kind !== "pending");
  const appendix = options.includeWordReview ? `<section class="appendix page-start"><div class="eyebrow">Optional diagnostic appendix</div><h2>Attempted-word review</h2><p>Showing ${Math.min(PRINT_WORD_ROW_LIMIT, attemptedRows.length)} of ${attemptedRows.length} non-pending comparison rows in their original order. The ${wordScore.pendingWords} unattempted tail words are excluded. Totals above include every row. Cells longer than ${PRINT_WORD_UNIT_LIMIT} Unicode code points are excerpts, marked ….</p><table class="word-table"><thead><tr><th scope="col">Row</th><th scope="col">Reference</th><th scope="col">Typed</th><th scope="col">State</th></tr></thead><tbody>${attemptedRows.slice(0, PRINT_WORD_ROW_LIMIT).map(({ review, index }) => `<tr><td>${index + 1}</td><td lang="${result.profile.language === "hi" ? "hi" : "en"}">${excerpt(review.expected)}</td><td lang="${result.profile.language === "hi" ? "hi" : "en"}">${excerpt(review.actual)}</td><td>${text(review.kind)}</td></tr>`).join("")}</tbody></table>${!attemptedRows.length ? "<p>No attempted-word rows were recorded.</p>" : ""}</section>` : "";
  const methods = [
    result.ddaEvaluation ? `<article><h3>DDA Direct 2025 local penalty proxy</h3><p>(${result.ddaEvaluation.grossKeyStrokes} retained source units / 5 - ${result.ddaEvaluation.incorrectWords} positional wrong words x 10) / ${(result.scoringSeconds / 60).toFixed(3)} scoring minutes. No mistake allowance; the displayed primary measure is bounded at zero. Source-key counting and the positional matcher are local proxies, not official assessment.</p></article>` : "",
    result.rssbEvaluation ? `<article><h3>RSSB 2024 - this speed paper only</h3><p>${result.rssbEvaluation.correctWords} positional correct words x ${result.rssbEvaluation.marksPerCorrectWord} = ${result.rssbEvaluation.marks.toFixed(3)} / 25 marks. Minimum: ${result.rssbEvaluation.minimumMarks}. This does not certify the other language, Word/Excel efficiency, relaxation eligibility or all-four-paper qualification.</p></article>` : "",
    result.sscErrors ? `<article><h3>SSC local full / half error review</h3><p>Full ${result.sscErrors.fullMistakes}; half ${result.sscErrors.halfMistakes}; weighted ${result.sscErrors.weightedMistakes}. Tail policy: ${text(result.sscErrors.tailPolicy)}. Alignment: ${text(result.sscErrors.alignmentStrategy)}.</p><ul>${result.sscErrors.notes.map(note => `<li>${text(note)}</li>`).join("")}</ul></article>` : "",
  ].join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; base-uri 'none'; form-action 'none'"><title>BhashaYantra result - ${text(result.attemptId)}</title><style>${fontStyles}
    @page{size:A4;margin:14mm 15mm 17mm;@bottom-left{content:'BhashaYantra - Local practice report';font-family:Arial,sans-serif;font-size:8pt;color:#647075}@bottom-right{content:'Page ' counter(page);font-family:Arial,sans-serif;font-size:8pt;color:#647075}}
    *{box-sizing:border-box}html{background:#eef0f1}body{margin:0;color:#20292b;background:#fff;font:10pt/1.5 ReportSans,ReportDevanagari,Arial,sans-serif;font-synthesis:none;-webkit-print-color-adjust:exact;print-color-adjust:exact}main{max-width:182mm;margin:auto;padding:14mm 0}h1,h2,h3,p{margin:0}h1{font-size:25pt;font-weight:600;letter-spacing:-.025em;line-height:1.16;margin:5px 0 8px}h2{font-size:18pt;font-weight:600;letter-spacing:-.015em;margin:5px 0 12px}h3{font-size:11pt;font-weight:600;margin:14px 0 5px}.eyebrow{font-size:8pt;font-weight:600;letter-spacing:.12em;text-transform:uppercase;color:#856839}.head{display:flex;align-items:start;justify-content:space-between;border-bottom:2px solid #b49861;padding-bottom:16px;margin-bottom:16px;gap:20px}.brand{font-size:15pt;font-weight:600;white-space:nowrap}.brand small{display:block;color:#6b7477;font-size:8pt;font-weight:400}.identity{display:grid;grid-template-columns:1fr 1fr;gap:12px 24px;margin:15px 0}.identity div{min-width:0}.identity dt{color:#687376;font-size:8pt}.identity dd{margin:2px 0 0;font-weight:600;overflow-wrap:anywhere}.identity .wide{grid-column:1/-1}.score{display:grid;grid-template-columns:1.4fr 1fr 1fr;gap:14px;border:1px solid #d9dddd;border-radius:8px;padding:18px;margin:18px 0;background:#f6f7f5;break-inside:avoid}.score small{display:block;color:#536063;font-size:8.5pt}.score strong{display:block;font-size:30pt;line-height:1.1;font-weight:600;letter-spacing:-.025em;font-variant-numeric:tabular-nums}.score b{display:block;font-weight:400;font-size:9pt;margin-top:4px}.notice{padding:10px 13px;border-left:3px solid #b49861;background:#fbf8f0;margin:12px 0;font-size:9pt}.notice strong{display:block;font-weight:600}.notice p{margin-top:4px}.timing{font-size:9pt;color:#516064;margin:8px 0 16px}.metrics{width:100%;border-collapse:collapse;font-size:9pt;table-layout:fixed}.metrics th,.metrics td{padding:7px 9px;border-bottom:1px solid #dfe3e2;text-align:left;vertical-align:top}.metrics th{width:68%;font-weight:600}.metrics th small{display:block;font-weight:400;color:#657174;font-size:8pt}.metrics td{font-variant-numeric:tabular-nums;font-weight:600}.word-summary{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:14px;padding:13px 0;border-block:1px solid #dfe3e2;break-inside:avoid}.word-summary span{font-size:8.5pt;color:#5b676a}.word-summary b{display:block;font-size:15pt;color:#20292b;font-weight:600}.page-start{break-before:page;padding-top:2px}.method article{break-inside:avoid}.method p,.method li{font-size:9pt;line-height:1.5}.method ul{padding-left:18px;margin:6px 0}.method .source{border-bottom:1px solid #dfe3e2;padding:9px 0;break-inside:avoid}.method .source p{color:#5d696c;font-size:8.5pt;margin-top:3px}a{color:#2c434a;text-decoration:none;font-weight:600}.source-url{display:block;font-size:7.5pt;color:#657174;overflow-wrap:anywhere;font-weight:400}.appendix p{font-size:9pt;color:#59676b;margin-bottom:13px}.word-table{border-collapse:collapse;width:100%;table-layout:fixed;font-size:9pt}.word-table th,.word-table td{padding:6px 8px;border-bottom:1px solid #dfe3e2;text-align:left;vertical-align:top;overflow-wrap:anywhere;white-space:pre-wrap}.word-table th{background:#f1f4f3;font-weight:600}.word-table th:first-child{width:10%}.word-table th:last-child{width:16%}.word-table tr{break-inside:avoid}thead{display:table-header-group}section{overflow:visible}p,li{orphans:3;widows:3}tr{break-inside:avoid}
    @media print{
      html,body{background:#fff}body{font-size:9.5pt;line-height:1.4}main{max-width:none;margin:0;padding:0}
      h1{font-size:22pt}h2{font-size:17pt;margin-bottom:9px}h3{margin:10px 0 4px}
      .head{padding-bottom:12px;margin-bottom:12px}.identity{gap:8px 20px;margin:10px 0}
      .score{padding:13px;margin:12px 0}.score strong{font-size:27pt}
      .notice{padding:8px 11px;margin:9px 0}.timing{margin:8px 0 10px}
      .metrics th,.metrics td{padding:4px 8px}.metrics th small{line-height:1.3}
      .word-summary{grid-template-columns:repeat(6,1fr);gap:8px;margin-top:12px;padding:10px 0}
      .word-summary span{font-size:8pt}.word-summary b{font-size:14pt}
      .method p,.method li{line-height:1.4}.method .source{padding:6px 0}
      .word-table{line-height:1.35}.word-table th,.word-table td{padding:4px 8px}
    }
    @media screen and (max-width:740px){main{padding:24px 18px}.head{display:block}.brand{margin-top:12px}.score{gap:10px;padding:13px}.score strong{font-size:23pt}}
  </style></head><body><main><section><header class="head"><div><div class="eyebrow">${result.experienceMode === "exam" ? "Exam rehearsal" : "Practice studio"} / frozen result</div><h1>Typing performance report</h1><p>${text(result.profile.name)} - ${text(paperTitle ?? `Paper ${result.paperNumber}`)}</p></div><div class="brand">BhashaYantra<small>Browser typing workstation</small></div></header>
    <dl class="identity"><div><dt>Candidate</dt><dd>${text(candidateName.trim() || "Local candidate")}</dd>${candidateId ? `<dd>${text(candidateId)}</dd>` : ""}</div><div><dt>Completed at (UTC)</dt><dd>${text(result.completedAt)}</dd></div><div><dt>Layout / language</dt><dd>${text(layoutName)} / ${result.profile.language === "hi" ? "Hindi" : "English"}</dd></div><div><dt>Attempt ending</dt><dd>${text(ending)}${result.configurationModified ? " - modified settings" : ""}</dd></div><div class="wide"><dt>Full attempt ID</dt><dd>${text(result.attemptId)}</dd></div></dl>
    <div class="score"><div><small>Primary local measure</small><strong>${result.measuredSpeedRaw.toFixed(3)}</strong><b>${text(speedLabel)} / target ${result.requiredSpeed}</b></div><div><small>Unicode unit accuracy</small><strong>${result.rawMetrics.accuracy.toFixed(2)}%</strong><b>${result.accuracy}% rounded display</b></div><div><small>Actual time used</small><strong>${Math.floor(result.elapsedSeconds / 60)}:${String(Math.floor(result.elapsedSeconds) % 60).padStart(2, "0")}</strong><b>${result.elapsedSeconds.toFixed(3)} seconds</b></div></div>
    <div class="notice"><strong>${text(status)}</strong><p>Local practice approximation, not an official result or certificate. Unrounded values determine the local target decision.</p>${result.qualificationReasons.length ? `<ul>${result.qualificationReasons.map(reason => `<li>${text(reason)}</li>`).join("")}</ul>` : ""}</div>
    <p class="timing">Time basis: ${text(result.timeBasis)}. Rates use ${result.scoringSeconds.toFixed(3)} seconds; configured duration ${result.configuredDurationSeconds} seconds. ${result.endReason === "submitted" && result.elapsedSeconds < result.configuredDurationSeconds ? "Early submission is recorded explicitly; this report is not evidence of a full-duration run." : ""}</p>
    <h3>Frozen performance breakdown</h3><table class="metrics"><tbody>${metricRows}</tbody></table><div class="word-summary"><span>Reference words<b>${wordScore.expectedWords}</b></span><span>Correct words<b>${wordScore.correctWords}</b></span><span>Wrong words<b>${wordScore.incorrectWords}</b></span><span>Attempted omissions<b>${wordScore.omittedWords}</b></span><span>Unattempted tail words<b>${wordScore.pendingWords}</b></span><span>Extra words<b>${wordScore.extraWords}</b></span></div>
  </section><section class="method page-start"><div class="eyebrow">Methods / evidence / scope</div><h2>How to read this result</h2><p>${text(result.measurementNote)}</p><h3>Recorded policy</h3><dl class="identity"><div><dt>Scoring version</dt><dd>${text(result.scoringVersion)}</dd></div><div><dt>Attempt policy version</dt><dd>${text(result.policyVersion)}</dd></div><div><dt>Source registry review</dt><dd>${text(provenance.checkedOn)} / ${text(provenance.policyVersion)}</dd></div><div><dt>Profile evidence</dt><dd>${text(provenance.evidenceStatus)}</dd></div><div class="wide"><dt>Recruitment / rule-reference cycle</dt><dd>${text(provenance.recruitmentCycle)}</dd></div></dl><p>${text(provenance.reviewNote)}</p>${methods}<h3>Important limits</h3><p>${text(result.profile.disclaimer)}</p><ul>${provenance.unverifiedScopes.map(scope => `<li>${text(scope)}</li>`).join("")}</ul><h3>Fact-scoped source references</h3>${provenance.sources.length ? provenance.sources.map(source => `<div class="source">${sourceLink(source.url, source.label)}<p>${text(source.locator)} / ${text(source.availability)}${source.documentDate ? ` / dated ${text(source.documentDate)}` : ""}</p></div>`).join("") : "<p>This is a local baseline profile; no official exam-policy source is claimed.</p>"}<div class="notice"><strong>Private, local report</strong><p>Generated in this browser from the frozen attempt. No upload, official assessment, signature or certificate is produced. Character counts, actual words and graphemes are deliberately separate measures.</p></div></section>${appendix}</main></body></html>`;
}

async function within<T>(promise: Promise<T>, milliseconds: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(message)), milliseconds); })]);
  } finally { if (timer !== undefined) clearTimeout(timer); }
}

/** Dedicated same-origin document: no application shell, storage, scripts or remote assets. */
export async function printExamReportDocument(html: string, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new DOMException("Print preparation was cancelled.", "AbortError");
  const previousFocus = document.activeElement as HTMLElement | null;
  const frame = document.createElement("iframe");
  frame.title = "Printable local exam result";
  frame.setAttribute("aria-hidden", "true");
  frame.setAttribute("sandbox", "allow-same-origin allow-modals");
  frame.referrerPolicy = "no-referrer";
  frame.tabIndex = -1;
  frame.style.cssText = "position:fixed;left:-10000px;top:0;width:794px;height:1123px;border:0;pointer-events:none";
  let cleaned = false;
  let cleanupTimer: ReturnType<typeof setTimeout> | undefined;
  let rejectCancellation!: (reason: Error) => void;
  const cancellation = new Promise<never>((_, reject) => { rejectCancellation = reject; });
  function cleanup() {
    if (cleaned) return;
    cleaned = true;
    if (cleanupTimer !== undefined) clearTimeout(cleanupTimer);
    signal?.removeEventListener("abort", onAbort);
    const activeElement = document.activeElement;
    const restoreFocus = activeElement === frame || activeElement === previousFocus || activeElement === document.body;
    frame.remove();
    if (restoreFocus && previousFocus?.isConnected && typeof previousFocus.focus === "function") {
      try { previousFocus.focus({ preventScroll: true }); } catch { /* The containing document may be closing. */ }
    }
  }
  function onAbort() { cleanup(); rejectCancellation(new DOMException("Print preparation was cancelled.", "AbortError")); }
  signal?.addEventListener("abort", onAbort, { once: true });
  const ready = new Promise<void>((resolve, reject) => {
    frame.addEventListener("load", () => resolve(), { once: true });
    frame.addEventListener("error", () => reject(new Error("The printable report could not load.")), { once: true });
  });
  frame.srcdoc = html;
  document.body.append(frame);
  try {
    await within(Promise.race([ready, cancellation]), 10_000, "The printable report did not open. Try the A4 preview.");
    const printWindow = frame.contentWindow;
    const printDocument = frame.contentDocument;
    if (!printWindow || !printDocument) throw new Error("This browser could not access the local printable report.");
    const fonts = printDocument.fonts;
    if (fonts) {
      await within(Promise.race([Promise.all([fonts.load('400 12px ReportSans', "Typing report"), fonts.load('600 12px ReportSans', "Typing report"), fonts.load('400 12px ReportDevanagari', "हिन्दी भारत"), fonts.ready]), cancellation]), 12_000, "Report fonts did not finish loading. Retry after the page has loaded.");
    }
    // Two frames let print layout settle after font substitution, without a fixed sleep.
    await within(Promise.race([new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))), cancellation]), 5_000, "The report layout did not finish preparing. Reopen the preview and retry.");
    if (signal?.aborted) throw new DOMException("Print preparation was cancelled.", "AbortError");
    printWindow.addEventListener("afterprint", cleanup, { once: true });
    printWindow.focus();
    printWindow.print();
    // Some browsers never emit afterprint on cancellation. Keep it alive long enough
    // for the native dialog, but never retain a hidden result indefinitely.
    if (!cleaned) cleanupTimer = setTimeout(cleanup, 300_000);
  } catch (error) { cleanup(); throw error; }
}
