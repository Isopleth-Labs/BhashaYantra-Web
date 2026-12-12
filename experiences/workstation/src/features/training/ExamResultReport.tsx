import { Award, CheckCircle2, ExternalLink, Eye, FileCheck2, Printer, RotateCcw, Share2, ShieldAlert, Target, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import reportSansRegular from "@fontsource/source-sans-3/files/source-sans-3-latin-400-normal.woff2?url";
import reportSansSemibold from "@fontsource/source-sans-3/files/source-sans-3-latin-600-normal.woff2?url";
import reportDevanagari from "@fontsource/noto-serif-devanagari/files/noto-serif-devanagari-devanagari-400-normal.woff2?url";

import { Button } from "@/components/ui/button";
import { readStudentWorkspace } from "@/domain/accounts/account-workspaces";
import { EXAM_SPEED_LABELS, EXAM_SPEED_UNITS } from "@/domain/training/exam-attempt-receipt";
import { getExamPolicyProvenance } from "@/domain/training/exam-policy-provenance";
import type { ExamResultSnapshot } from "@/domain/training/exam-result";
import type { KeyMistake } from "@/domain/training/training-engine";
import { alignText } from "@/domain/training/text-alignment";
import { createExamReportPrintDocument, printExamReportDocument } from "./exam-result-print";
import "./exam-result-report.css";

interface ExamResultReportProps {
  readonly result: ExamResultSnapshot;
  readonly layoutName: string;
  readonly weakKeys: readonly KeyMistake[];
  readonly paperTitle?: string;
  readonly keyReviewNotice?: string;
  readonly onNewTest: () => void;
  readonly onClose: () => void;
  readonly onPracticeMistakes?: () => void;
  readonly mistakeWordCount?: number;
}
type ResultDetailTab = "characters" | "words" | "errors";
const resultTabs = [["characters", "Unicode unit result"], ["words", "Aligned word result"], ["errors", "Error analysis"]] as const;

function ReportPreview({ html, onClose, onPrint, printing }: { readonly html: string; readonly onClose: () => void; readonly onPrint: () => void; readonly printing: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    const previousFocus = document.activeElement;
    node?.showModal();
    return () => {
      node?.close();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, []);
  return <dialog ref={dialog} className="exam-report-preview-dialog" aria-labelledby="report-preview-heading" onCancel={event => { event.preventDefault(); onClose(); }}>
    <header><div><h2 id="report-preview-heading">A4 report preview</h2><p>Local document only. Save as PDF from the browser print dialog.</p></div><div><Button onClick={onPrint} disabled={printing}><Printer />{printing ? "Preparing…" : "Print / save PDF"}</Button><Button variant="outline" aria-label="Close A4 preview" onClick={onClose}><X /></Button></div></header>
    <iframe title="A4 result report preview" data-report-print-preview="true" srcDoc={html} sandbox="allow-same-origin allow-modals" referrerPolicy="no-referrer" />
  </dialog>;
}

function WordReview({ result }: { readonly result: ExamResultSnapshot }) {
  const [page, setPage] = useState(0);
  const score = result.wordScore;
  const pageSize = 40;
  const total = result.wordReview.length;
  const first = page * pageSize;
  const last = Math.min(first + pageSize, total);
  return <div className="result-detail-body">
    <div className="result-word-summary">
      <span><small>Reference words</small><strong>{score.expectedWords}</strong></span>
      <span className="good"><small>{result.wordAlignmentStrategy === "position-locked-word-comparison" ? "Correct positional words" : "Correct aligned words"}</small><strong>{score.correctWords}</strong></span>
      <span className="bad"><small>Wrong words</small><strong>{score.incorrectWords}</strong></span>
      <span className="bad"><small>Attempted omissions</small><strong>{score.omittedWords}</strong></span>
      <span><small>Unattempted tail</small><strong>{score.pendingWords}</strong></span>
      <span><small>Extra words</small><strong>{score.extraWords}</strong></span>
    </div>
    <p className="result-method-note">{result.wordAlignmentStrategy}. The same frozen comparison feeds these rows and the word score; unattempted tail is separate from omissions. {result.wordAlignmentStrategy === "position-locked-word-comparison" && "Words must match their displayed positions; an omitted word is not realigned to forgive subsequent out-of-order typing."}</p>
    <div className="result-word-table"><div><b>#</b><b>Reference</b><b>Typed</b><b>Status</b></div>
      {result.wordReview.slice(first, last).map((row, index) => <div key={first + index}><span>{first + index + 1}</span><code>{row.expected ?? "—"}</code><code>{row.actual ?? "—"}</code><strong className={row.kind === "correct" ? "correct" : "error"}>{row.kind}</strong></div>)}
    </div>
    {total > pageSize && <div className="exam-review-pagination" role="group" aria-label="Aligned word pages">
      <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(value => value - 1)}>Previous</Button>
      <span role="status">Rows {first + 1}–{last} of {total}</span>
      <Button size="sm" variant="outline" disabled={last === total} onClick={() => setPage(value => value + 1)}>Next</Button>
    </div>}
  </div>;
}

function CharacterReview({ result }: { readonly result: ExamResultSnapshot }) {
  const operations = useMemo(() => alignText(result.expectedText, result.actualText), [result]);
  return <div className="result-detail-body"><p className="result-method-note">Diagnostic Unicode-code-point comparison. The summary distinguishes attempted omissions from the unattempted tail; this character view is not an official error classifier.</p><div className="result-comparison-copy" aria-label="Unicode-code-point comparison">{operations.slice(0, 2_400).map((operation, index) => {
    const text = operation.kind === "extra" ? operation.actual : operation.expected;
    return <span className={operation.kind} title={operation.kind === "substitution" ? `Typed ${JSON.stringify(operation.actual)} instead of ${JSON.stringify(operation.expected)}` : operation.kind} key={index}>{text === " " ? "·" : text === "\n" ? "↵" : text}</span>;
  })}</div>{operations.length > 2_400 && <p className="result-method-note">Showing the first 2,400 of {operations.length.toLocaleString()} comparison units; the frozen totals include the full attempt.</p>}<div className="result-error-legend"><span><i className="correct" />Matched unit</span><span><i className="substitution" />Substituted unit</span><span><i className="missing" />Missing/pending unit</span><span><i className="extra" />Extra unit</span></div></div>;
}

function formatDuration(seconds: number) {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}m ${String(whole % 60).padStart(2, "0")}s`;
}
function ResultMetric({ label, value, note }: { readonly label: string; readonly value: string; readonly note?: string }) {
  return <div className="exam-report-metric"><span>{label}</span><strong>{value}</strong>{note && <small>{note}</small>}</div>;
}

export function ExamResultReport({ result, layoutName, weakKeys, paperTitle, keyReviewNotice, onNewTest, onClose, onPracticeMistakes, mistakeWordCount = 0 }: ExamResultReportProps) {
  const [detailTab, setDetailTab] = useState<ResultDetailTab>("words");
  const [includeWordReview, setIncludeWordReview] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [printFeedback, setPrintFeedback] = useState<{ message: string; error: boolean } | null>(null);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const printController = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => () => { printController.current?.abort(); }, [result.attemptId]);
  useEffect(() => { heading.current?.focus(); }, [result.attemptId]);
  const student = readStudentWorkspace();
  const provenance = getExamPolicyProvenance(result.profile);
  const scoreLabel = EXAM_SPEED_LABELS[EXAM_SPEED_UNITS[result.profile.scoringModel]];
  const resultName = student.displayName.trim() || "Local candidate";
  const candidateId = student.candidateId.trim();
  function buildPrintDocument() { return createExamReportPrintDocument({
    result, candidateName: resultName, candidateId, layoutName, paperTitle, includeWordReview,
    fonts: { regular: reportSansRegular, semibold: reportSansSemibold, devanagari: reportDevanagari, origin: window.location.origin },
  }); }
  // Generate only when previewing/printing, not for every result-tab render.
  const printDocument = previewOpen ? buildPrintDocument() : "";
  async function printReport() {
    if (printing) return;
    const controller = new AbortController();
    printController.current?.abort();
    printController.current = controller;
    setPrinting(true);
    setPrintFeedback({ message: "Preparing the A4 report and bundled Hindi/English fonts…", error: false });
    try {
      await printExamReportDocument(buildPrintDocument(), controller.signal);
      if (!controller.signal.aborted) setPrintFeedback({ message: "Print dialog requested. Choose Save as PDF or your printer; no file is uploaded.", error: false });
    } catch (error) {
      if (!controller.signal.aborted) setPrintFeedback({ message: error instanceof Error ? error.message : "Could not print. Open the A4 preview and retry.", error: true });
    } finally {
      if (printController.current === controller) {
        printController.current = null;
        if (!controller.signal.aborted) setPrinting(false);
      }
    }
  }
  function closePreview() {
    if (printing) {
      printController.current?.abort(); printController.current = null; setPrinting(false);
      setPrintFeedback({ message: "Print preparation cancelled.", error: false });
    }
    setPreviewOpen(false);
  }
  async function shareResult() {
    setShareFeedback(null);
    const summary = [
      `BhashaYantra ${result.experienceMode === "exam" ? "exam rehearsal" : "typing practice"}`,
      `${scoreLabel}: ${result.measuredSpeedRaw.toFixed(2)}`,
      `Accuracy: ${result.accuracy}%`,
      `Time: ${formatDuration(result.elapsedSeconds)}`,
      "Local practice summary — not an official score or certificate.",
    ].join("\n");
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: "BhashaYantra typing result", text: summary });
        setShareFeedback("Score summary shared. Passage text and candidate details were not included.");
        return;
      }
      if (!navigator.clipboard?.writeText) throw new Error("Sharing and clipboard are unavailable in this browser.");
      await navigator.clipboard.writeText(summary);
      setShareFeedback("Private score summary copied. Passage text and candidate details were not included.");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setShareFeedback(error instanceof Error ? error.message : "Could not share this summary.");
    }
  }
  const attemptEnding = result.endReason === "expired" ? "Time expired" : result.elapsedSeconds < result.configuredDurationSeconds ? "Submitted early" : "Submitted by candidate";
  return (
    <section className={`exam-result-report ${result.passed ? "passed" : "needs-work"}`} aria-live="polite" aria-labelledby="exam-result-heading">
      <header className="exam-report-header">
        <div className="exam-report-outcome-icon">{result.passed ? <Award /> : <Target />}</div>
        <div><span>LOCAL {result.experienceMode === "exam" ? "REHEARSAL" : "PRACTICE"} RESULT</span><h2 id="exam-result-heading" ref={heading} tabIndex={-1}>{result.passed ? "Practice target achieved" : !result.qualificationEligible ? "Your diagnostic result" : "Keep building your accuracy"}</h2><p>{result.profile.name} · {paperTitle ?? `Paper ${result.paperNumber}`}</p></div>
        <div className="exam-report-actions">{onPracticeMistakes && <Button variant="outline" onClick={onPracticeMistakes}><Target /> Practice mistakes · {mistakeWordCount} {mistakeWordCount === 1 ? "word" : "words"}</Button>}<Button variant="outline" onClick={() => { void shareResult(); }}><Share2 /> Share score</Button><Button variant="outline" onClick={() => setPreviewOpen(true)}><Eye /> A4 preview</Button><Button variant="outline" disabled={printing} onClick={() => { void printReport(); }}><Printer />{printing ? "Preparing…" : "Print / save PDF"}</Button><Button variant="outline" onClick={onClose}>Close result</Button><Button onClick={onNewTest}><RotateCcw /> New test</Button></div>
      </header>
      {shareFeedback && <p className="exam-report-print-feedback" role="status">{shareFeedback}</p>}
      <div className="exam-report-print-options"><label><input type="checkbox" checked={includeWordReview} onChange={event => setIncludeWordReview(event.target.checked)} /> Include attempted-word appendix</label><span>Clean A4 summary + methods. Pending tail is not printed as pages of mistakes.</span></div>
      {printFeedback && <p className={`exam-report-print-feedback ${printFeedback.error ? "error" : ""}`} role={printFeedback.error ? "alert" : "status"}>{printFeedback.message}</p>}
      <div className="exam-report-disclaimer"><ShieldAlert /><span><strong>Practice approximation, not an official certificate or exam result.</strong><small>{result.measurementNote}</small></span></div>
      <div className="exam-report-identity">
        <span><small>Candidate</small><strong>{resultName}</strong><em>{student.candidateId || "No candidate ID saved"}</em></span>
        <span><small>Profile evidence</small><strong>{provenance.evidenceStatus}</strong><em>{result.policyVersion}</em></span>
        <span><small>Full attempt ID</small><strong className="exam-report-attempt-id">{result.attemptId}</strong><em>{new Date(result.completedAt).toLocaleString()}</em></span>
        <span><small>Environment</small><strong>{layoutName}</strong><em>{attemptEnding}{result.configurationModified ? " · Modified practice settings" : ""}</em></span>
      </div>
      <div className="exam-report-scoreboard">
        <div className="exam-report-primary-score"><span>PRIMARY LOCAL MEASURE</span><strong>{result.rssbEvaluation ? result.measuredSpeedRaw.toFixed(3) : result.measuredSpeed}</strong><b>{scoreLabel}</b><small>Target {result.requiredSpeed} · Raw {result.measuredSpeedRaw.toFixed(3)}</small><i className={result.passed ? "met" : "short"}>{result.passed ? <CheckCircle2 /> : <Target />}{result.passed ? "Local target met" : !result.qualificationEligible ? "Diagnostic / incomplete or modified" : "Local target not met"}</i></div>
        <div className="exam-report-summary-score"><span>UNICODE UNIT ACCURACY</span><strong>{result.accuracy}<small>%</small></strong><p>{result.rawMetrics.accuracy.toFixed(3)}% · 3-decimal display</p><small>Target {result.profile.minimumAccuracy ? `${result.profile.minimumAccuracy}%` : "not specified"}</small></div>
        <div className="exam-report-summary-score"><span>ACTUAL TIME USED</span><strong>{formatDuration(result.elapsedSeconds)}</strong><p>{attemptEnding}</p><small>Configured {formatDuration(result.configuredDurationSeconds)}</small></div>
      </div>
      <div className="exam-report-disclaimer"><ShieldAlert /><span><strong>{result.timeBasis === "configured-duration" ? "Fixed configured-duration scoring" : "Elapsed-time diagnostic scoring"}</strong><small>All rates use {result.scoringSeconds.toFixed(3)} seconds. Elapsed {result.elapsedSeconds.toFixed(3)} seconds / configured {result.configuredDurationSeconds} seconds. {result.profile.id.startsWith("allahabad-hc-")
        ? "Official marks and qualification depend on both language components and the recruitment rules."
        : "Qualification compares unrounded rates and accuracy."}</small>{result.qualificationReasons.map(reason => <small key={reason}>{reason}</small>)}</span></div>
      {(result.ddaEvaluation || result.rssbEvaluation || result.sscErrors) && <details className="exam-report-method-disclosure"><summary>Profile-specific calculation &amp; scope</summary>
        {result.ddaEvaluation && <section className="exam-method-detail"><h3>DDA Direct 2025 penalty calculation</h3><p>({result.ddaEvaluation.grossKeyStrokes} retained source units ÷ 5 − {result.ddaEvaluation.incorrectWords} positionally incorrect words × 10) ÷ {result.scoringSeconds / 60} scoring minutes = <strong>{((result.ddaEvaluation.equivalentWords - result.ddaEvaluation.penaltyEquivalentWords) / (result.scoringSeconds / 60)).toFixed(3)} WPM</strong>. No mistake allowance. The primary training metric is bounded at zero. {result.timeBasis === "elapsed-time" && "Assisted practice uses elapsed time; the ordinary official-cycle formula divides by ten minutes."} Source-key counts and the local word matcher are proxies, not an official assessment.</p></section>}
        {result.rssbEvaluation && <section className="exam-method-detail"><h3>RSSB 2024 — one speed paper only</h3><p>{result.rssbEvaluation.correctWords} positionally correct words × {result.rssbEvaluation.marksPerCorrectWord} = <strong>{result.rssbEvaluation.marks.toFixed(3)} /25 marks</strong>. Standard minimum: {result.rssbEvaluation.minimumMarks}. This does not certify the other language, native Word/Excel efficiency, relaxation eligibility or all-four-paper qualification.</p></section>}
        {result.sscErrors && <section className="exam-method-detail"><h3>SSC full / half error review</h3><p>Full: <strong>{result.sscErrors.fullMistakes}</strong> · Half: <strong>{result.sscErrors.halfMistakes}</strong> · Weighted: <strong>{result.sscErrors.weightedMistakes}</strong> · Tail policy: {result.sscErrors.tailPolicy}. {result.sscErrors.alignmentStrategy}. Spelling errors are full mistakes, not automatically half. Category/post-specific cutoffs and authority master-paper counting are not inferred.</p><ul>{result.sscErrors.notes.map(note => <li key={note}>{note}</li>)}</ul></section>}
      </details>}
      <div className="exam-report-section-title"><span><FileCheck2 /> Frozen performance breakdown</span><small>{result.scoringVersion}</small></div>
      <div className="exam-report-metrics">
        <ResultMetric label="Correct equivalent WPM" value={String(result.wpm)} note="Matched Unicode code points ÷5÷minutes" />
        <ResultMetric label="Gross equivalent WPM" value={String(result.grossWpm)} note="Retained Unicode code points ÷5÷minutes" />
        <ResultMetric label={result.wordAlignmentStrategy === "position-locked-word-comparison" ? "Positional correct-word WPM" : "Aligned correct-word WPM"} value={String(result.netWpm)} note="Actual correct words ÷minutes" />
        {result.rrbWpm !== undefined && <ResultMetric label="RRB practice WPM" value={String(result.rrbWpm)} note="Provisional full/half classifier" />}
        <ResultMetric label="Unicode units/hour" value={String(result.kdph)} note="KDPH proxy, not physical key depressions" />
        <ResultMetric label="Time used" value={formatDuration(result.elapsedSeconds)} />
        <ResultMetric label="Source code points" value={String(result.sourceCodePoints)} note="Retained layout input, not hardware presses" />
        <ResultMetric label="Typed Unicode units" value={String(result.typedCharacters)} />
        <ResultMetric label="Typed graphemes" value={String(result.typedGraphemes)} note={result.graphemeCountMethod} />
        <ResultMetric label="Correct Unicode units" value={String(result.correctCharacters)} />
        <ResultMetric label="Attempted missing units" value={String(result.attemptedMissingCharacters)} />
        <ResultMetric label="Pending tail units" value={String(result.pendingCharacters)} />
        <ResultMetric label="Extra / substituted units" value={`${result.extraCharacters} / ${result.substitutedCharacters}`} />
        <ResultMetric label="Backspace actions" value={String(result.corrections)} />
      </div>
      <section className="exam-result-detail" aria-label="Detailed result analysis">
        <div className="exam-result-tabs" role="tablist" aria-label="Result detail">
          {resultTabs.map(([tab, label], index) => <button key={tab} id={`exam-result-tab-${tab}`} type="button" role="tab" aria-controls="exam-result-panel"
            aria-selected={detailTab === tab} tabIndex={detailTab === tab ? 0 : -1} className={detailTab === tab ? "active" : ""} onClick={() => setDetailTab(tab)}
            onKeyDown={event => {
              const steps: Record<string, number> = { ArrowRight: (index + 1) % resultTabs.length,
                ArrowLeft: (index + resultTabs.length - 1) % resultTabs.length, Home: 0, End: resultTabs.length - 1 };
              const next = steps[event.key];
              if (typeof next !== "number") return;
              event.preventDefault();
              const [nextTab] = resultTabs[next];
              setDetailTab(nextTab);
              event.currentTarget.parentElement?.querySelector<HTMLElement>(`#exam-result-tab-${nextTab}`)?.focus();
            }}>{label}</button>)}
        </div>
        <div role="tabpanel" id="exam-result-panel" aria-labelledby={`exam-result-tab-${detailTab}`}>
          {detailTab === "characters" && <CharacterReview result={result} />}
          {detailTab === "words" && <WordReview key={result.attemptId} result={result} />}
          {detailTab === "errors" && <div className="result-detail-body result-error-analysis"><article><strong>Substituted Unicode units</strong><b>{result.substitutedCharacters}</b><p>Retained text replaced expected units.</p></article><article><strong>Attempted omissions</strong><b>{result.attemptedMissingCharacters}</b><p>Missing units before the attempted tail boundary.</p></article><article><strong>Additions</strong><b>{result.extraCharacters}</b><p>Extra retained Unicode units.</p></article><article><strong>Unattempted tail</strong><b>{result.pendingCharacters}</b><p>Pending reference is separate from attempted errors.</p></article><p className="result-method-note">Historical corrected errors are not final-text errors. Backspace actions are recorded separately. Character and actual-word measures are deliberately distinct.</p></div>}
        </div>
      </section>
      <details className="exam-method-detail exam-transcript"><summary>Passage comparison</summary>
        <div><section><h3>Reference</h3><pre lang={result.profile.language}>{result.expectedText}</pre></section>
          <section><h3>Your committed text</h3><pre lang={result.profile.language}>{result.actualText || "—"}</pre></section></div>
      </details>
      <div className="exam-report-footer-grid">
        <div><span className="exam-report-section-title"><span><Target /> Source-key review</span></span>{keyReviewNotice ? <p className="exam-report-empty">{keyReviewNotice}</p> : weakKeys.length ? <div className="exam-report-weak-keys">{weakKeys.slice(0, 10).map(item => <span key={item.key}><kbd>{item.key}</kbd><b>{item.errors}</b><small>errors / {item.attempts} source comparisons</small></span>)}</div> : <p className="exam-report-empty">No repeated source-key error was detected.</p>}</div>
        <div className="exam-report-reference"><ShieldAlert /><span><strong>Fact-scoped source reference</strong><small>{provenance.reviewNote}</small><small>{result.profile.disclaimer}</small>{provenance.sources.map(source => <a key={source.id} href={source.url} target="_blank" rel="noreferrer">{source.label} · {source.locator}<ExternalLink /></a>)}</span></div>
      </div>
      {previewOpen && <ReportPreview html={printDocument} onClose={closePreview} onPrint={() => { void printReport(); }} printing={printing} />}
    </section>
  );
}
