import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Download, Play } from "lucide-react";
import { downloadBrowserBlob } from "@/application/browser-files";
import { Button } from "@/components/ui/button";
import { AHC_CLERICAL_2024, type AhcComponentLanguage } from "@/domain/training/ahc-clerical-policy";
import {
  createAhcRehearsal, createAhcRehearsalReport, getAhcNextPart, getAhcPartAttemptId, recordAhcPart,
  type AhcRehearsal, type AhcRehearsalPart, type AhcRehearsalPassage,
} from "@/domain/training/ahc-clerical-rehearsal";
import type { ExamResultSnapshot } from "@/domain/training/exam-result";
import "./ahc-paired-rehearsal.css";

export interface AhcPartRun {
  readonly language: AhcComponentLanguage;
  readonly passage: AhcRehearsalPassage;
  readonly attemptId: string;
  readonly rehearsalId: string;
  readonly onFinish: (result: ExamResultSnapshot) => void;
  readonly onBack: () => void;
}

function PartReport({ part }: { readonly part: AhcRehearsalPart }) {
  const spec = AHC_CLERICAL_2024.modules[part.language];
  return <section aria-label={spec.label + " rehearsal result"} className="ahc-result-card">
    <h2>{spec.label} result</h2>
    <dl className="ahc-report-values">
      <div><dt>Net correct words</dt><dd>{part.netCorrectWords}</dd></div>
      <div><dt>Aligned net WPM</dt><dd>{part.alignedNetWpm === null ? "Under one second" : part.alignedNetWpm.toFixed(2)}</dd></div>
      <div><dt>Elapsed to {part.endReason === "expired" ? "deadline" : "submission"}</dt><dd>{part.elapsedSeconds.toFixed(2)} s</dd></div>
      <div><dt>Published mark deduction</dt><dd>{part.markDeduction.publishedPerMistake} per mistake</dd></div>
    </dl>
    <p>Original practice · {part.language === "hi" ? "InScript · Mangal requested" : "English QWERTY · Segoe UI requested"}</p>
    <p>Passage version {part.passageVersion} · Diagnostic evaluation</p>
    <details className="exam-rule-disclosure">
      <summary>Word review and transcript</summary>
      <dl className="ahc-report-values">
        <div><dt>Punctuation-only word mismatches</dt><dd>{part.errors.punctuationOnlyWordMismatch}</dd></div>
        <div><dt>Other word mismatches</dt><dd>{part.errors.otherWordMismatch}</dd></div>
        <div><dt>Omissions within the typed portion</dt><dd>{part.errors.omissionWithinAttempt}</dd></div>
        <div><dt>Unattempted suffix words</dt><dd>{part.errors.unattemptedSuffix}</dd></div>
        <div><dt>Unaligned words within the answer</dt><dd>{part.errors.inlineUnalignedWords}</dd></div>
        <div><dt>Unaligned words after the final match</dt><dd>{part.errors.trailingUnalignedWords}</dd></div>
      </dl>
      <p>These are local alignment observations. The authority must resolve which insertions receive a penalty.</p>
      <div className="ahc-transcript">
        <h3>Original reference</h3><p lang={part.language}>{part.reference}</p>
        <h3>Committed transcript</h3><p lang={part.language}>{part.transcript || "No text entered."}</p>
      </div>
    </details>
  </section>;
}

export function AhcPairedRehearsal({ onBack, renderPart }: {
  readonly onBack: () => void;
  readonly renderPart: (run: AhcPartRun) => ReactNode;
}) {
  const [first, setFirst] = useState<AhcComponentLanguage>();
  const [rehearsal, setRehearsal] = useState<AhcRehearsal | null>(null);
  const [partOpen, setPartOpen] = useState(false);
  const [message, setMessage] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const nextPart = rehearsal ? getAhcNextPart(rehearsal) : undefined;
  const results = rehearsal?.results;
  const complete = Boolean(rehearsal && !nextPart);
  useEffect(() => { if (!partOpen) heading.current?.focus(); }, [partOpen, complete]);

  function launch() {
    if (!first) return;
    try {
      const id = globalThis.crypto?.randomUUID?.() ?? "ahc-" + Date.now() + "-" + Math.random().toString(16).slice(2);
      setRehearsal(createAhcRehearsal(id, first));
      setPartOpen(true);
      setMessage("");
    } catch {
      setMessage("The rehearsal passages could not be prepared. Return to Exam Practice and try again.");
    }
  }

  if (rehearsal && nextPart && partOpen) {
    return renderPart({
      language: nextPart, passage: rehearsal.passages[nextPart], attemptId: getAhcPartAttemptId(rehearsal, nextPart),
      rehearsalId: rehearsal.id,
      onFinish: result => {
        const next = recordAhcPart(rehearsal, nextPart, result);
        if (next === rehearsal) {
          setMessage("The component could not be matched to this rehearsal. Open the same component again.");
        } else {
          setRehearsal(current => current === rehearsal ? next : current);
          setMessage("");
        }
        setPartOpen(false);
      },
      onBack: () => setPartOpen(false),
    });
  }

  return <section className="exam-experience ahc-paired-rehearsal" aria-labelledby="ahc-rehearsal-title">
    <header className="exam-studio-head">
      <div>
        <span className="studio-label">Exam Practice · Clerical cadre 2024–25</span>
        <h1 id="ahc-rehearsal-title" tabIndex={-1} ref={heading}>{complete ? "Both language components complete" : rehearsal ? "Group C rehearsal progress" : "Allahabad High Court Group C"}</h1>
        <p>Junior Assistant and Paid Apprentices · Stage II typing rehearsal</p>
      </div>
      <Button variant="outline" onClick={onBack}><ArrowLeft aria-hidden="true" /> Back to Exam Practice</Button>
    </header>
    {!rehearsal && <div className="ahc-rehearsal-card">
      <p>Type an original on-screen passage in each language. Each part has its own 10-minute clock. Published thresholds apply separately to both parts.</p>
      <table className="ahc-thresholds">
        <caption>Published Stage II thresholds</caption>
        <thead><tr><th scope="col">Language</th><th scope="col">Passage</th><th scope="col">Net speed</th><th scope="col">Minimum marks</th></tr></thead>
        <tbody>{(["hi", "en"] as const).map(language => {
          const spec = AHC_CLERICAL_2024.modules[language];
          return <tr key={language}><th scope="row">{spec.label}</th><td>About {spec.words} words</td><td>{spec.minimumNetWpm} WPM</td><td>{AHC_CLERICAL_2024.minimumMarks}/{AHC_CLERICAL_2024.maxMarks}</td></tr>;
        })}</tbody>
      </table>
      <p>Hindi uses the built-in InScript key mapping and requests Mangal from your device. The workstation uses its Hindi font fallback if Mangal is unavailable.</p>
      <fieldset className="ahc-order-choice">
        <legend>Choose your first practice component</legend>
        <label><input type="radio" name="ahc-practice-order" checked={first === "hi"} onChange={() => setFirst("hi")} /> Hindi first</label>
        <label><input type="radio" name="ahc-practice-order" checked={first === "en"} onChange={() => setFirst("en")} /> English first</label>
      </fieldset>
      <p>The reviewed notices leave the official order unspecified. This choice applies only to your rehearsal.</p>
      <Button disabled={!first} onClick={launch}><Play aria-hidden="true" /> {first ? "Prepare " + AHC_CLERICAL_2024.modules[first].label + " component" : "Prepare first component"}</Button>
    </div>}
    {rehearsal && <div className="ahc-rehearsal-card">
      <ol className="ahc-stage-list" aria-label="Language component progress">{rehearsal.order.map(language => <li key={language} aria-current={nextPart === language ? "step" : undefined}>
        {AHC_CLERICAL_2024.modules[language].label} · {results?.[language] ? "Completed" : nextPart === language ? "Ready" : "Waiting"}
      </li>)}</ol>
      <p className="ahc-session-reference">Session {rehearsal.id} · Policy {rehearsal.policyVersion}</p>
      {nextPart && <Button onClick={() => setPartOpen(true)}><Play aria-hidden="true" /> Prepare {AHC_CLERICAL_2024.modules[nextPart].label} component</Button>}
      {complete && <>
        <p>Both components are recorded. Authority marks and combined qualification remain unavailable until the marking rules can be reproduced against verified examples.</p>
        <div className="ahc-complete-actions">
          <Button variant="outline" onClick={() => {
            const report = createAhcRehearsalReport(rehearsal);
            downloadBrowserBlob(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }), "ahc-group-c-2024-25-rehearsal.json");
          }}><Download aria-hidden="true" /> Download rehearsal report</Button>
          <Button variant="outline" onClick={() => { setRehearsal(null); setFirst(undefined); }}>
            New rehearsal
          </Button>
        </div>
      </>}
    </div>}
    {message && <p role="alert">{message}</p>}
    {rehearsal?.order.map(language => {
      const part = results?.[language];
      return part ? <PartReport key={language} part={part} /> : null;
    })}
    <nav className="ahc-rule-links" aria-label="Allahabad High Court rule sources">
      <a href={AHC_CLERICAL_2024.sources.selection} target="_blank" rel="noreferrer">Official selection procedure</a>
      <a href={AHC_CLERICAL_2024.sources.marking} target="_blank" rel="noreferrer">Official marking scheme</a>
    </nav>
  </section>;
}
