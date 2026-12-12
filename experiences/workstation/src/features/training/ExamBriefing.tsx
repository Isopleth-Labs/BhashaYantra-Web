import { useEffect, useRef, useState } from "react";
import { Play, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ExamBehavior } from "@/domain/training/exam-behavior";
import { getExamPaperFormat } from "@/domain/training/exam-paper-format";
import { getExamPolicyProvenance } from "@/domain/training/exam-policy-provenance";
import type { ExamProfile } from "@/domain/training/exam-profiles";
import { ExamPaperSources } from "./ExamPaperSources";

interface ExamBriefingProps {
  readonly profile: ExamProfile;
  readonly behavior: ExamBehavior;
  readonly paperTitle: string;
  readonly referenceWords: number;
  readonly sourceUnits: number;
  readonly layoutName: string;
  readonly onStart: () => void;
  readonly onBack: () => void;
}

export function ExamBriefing({ profile, behavior, paperTitle, referenceWords, sourceUnits, layoutName, onStart, onBack }: ExamBriefingProps) {
  const [understood, setUnderstood] = useState(false);
  const [environmentReady, setEnvironmentReady] = useState(false);
  const [sheetReady, setSheetReady] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const evidence = getExamPolicyProvenance(profile);
  const format = getExamPaperFormat(profile);
  return <section className="exam-briefing" aria-labelledby="exam-instructions-title">
    <header className="exam-briefing-header">
      <span>BhashaYantra · Independent exam rehearsal</span>
      <Button variant="outline" size="sm" onClick={onBack}><X /> Back to setup</Button>
    </header>
    <div className="exam-briefing-body">
      <span className="studio-label">Read before starting · timer is not running</span>
      <h1 id="exam-instructions-title" ref={heading} tabIndex={-1}>{profile.name}</h1>
      <p className="exam-evidence-notice"><strong>Original practice material — not an official exam paper.</strong> No authenticated past paper is loaded. The independent browser interface and local mistake classification are not authority-certified.</p>
      <dl className="exam-briefing-facts">
        <div><dt>Reference cycle</dt><dd>{evidence.recruitmentCycle}</dd></div>
        <div><dt>Language / keyboard</dt><dd>{profile.language === "en" ? "English" : "Hindi"} · {layoutName}</dd></div>
        <div><dt>Selected material</dt><dd>{paperTitle} · {referenceWords} words / {sourceUnits} retained source units</dd></div>
        <div><dt>Evidence</dt><dd>{evidence.evidenceStatus} · reviewed {evidence.checkedOn}</dd></div>
      </dl>
      <h2>Session instructions</h2>
      <ol>
        <li>{behavior.presentation === "printed" ? "Read from the reference sheet you prepared in setup. The on-screen reference is hidden during this rehearsal; use the native editor to type your answer." : "The reference stays above the answer area. Read it and type into the native editor below."}</li>
        <li>{behavior.stages.map(stage => `${stage.label}: ${stage.durationSeconds / 60} minute(s)`).join(" → ")}. The clock starts only after you confirm this page; delays or changing tabs do not extend it.</li>
        <li>Editing policy: {behavior.editingPolicy.replaceAll("-", " ")}. Paste/drop, spell-check, pause and sound assistance are disabled. {behavior.highlightMode === "none" ? "Live error hints are off." : "This source-specific template uses current-word colour feedback; the word matcher is still independently implemented."}</li>
        <li>{behavior.passageCompletion === "repeat-until-deadline" ? "Continue from the beginning after finishing the reference, without clearing your answer. Only the evaluated stage enters the score." : "Do not restart or duplicate the matter merely to increase the typed count. Continue until the deadline or the permitted completion control."}</li>
        <li>{format.sizeExplanation}</li>
        <li>Use your intended physical keyboard. Mangal/other system font rendering depends on the fonts installed on this device. This browser cannot enforce exam-centre hardware or native Microsoft Office behaviour.</li>
      </ol>
      {format.completion === "complete-or-deadline" && <p>CPCT-style submission unlocks after the local reference word-count boundary; early completed submissions use elapsed typing time. This completion tracker is an independent approximation, not official CPCT software.</p>}
      <details open className="exam-rule-disclosure"><summary>Source-supported rules and remaining limits</summary>
        <ul>{evidence.verifiedFacts.map(fact => <li key={`${fact.sourceId}-${fact.field}`}>{fact.statement}</li>)}</ul>
        <p>{evidence.reviewNote}</p>
        <ul>{evidence.unverifiedScopes.map(note => <li key={note}>{note}</li>)}</ul>
        {evidence.sources.map(source => <p key={source.id}><a href={source.url} target="_blank" rel="noreferrer">{source.label}</a> · {source.availability}</p>)}
      </details>
      <ExamPaperSources profileId={profile.id} />
      <div className="exam-briefing-confirm">
        <label><input type="checkbox" checked={understood} onChange={event => setUnderstood(event.target.checked)} /> I understand the rules, source cycle and original-practice limitation.</label>
        <label><input type="checkbox" checked={environmentReady} onChange={event => setEnvironmentReady(event.target.checked)} /> My keyboard/layout is ready, and I understand the timer continues if I leave the tab.</label>
        {behavior.presentation === "printed" && <label><input type="checkbox" checked={sheetReady} onChange={event => setSheetReady(event.target.checked)} /> My selected reference sheet is ready to read. The passage will be hidden on screen.</label>}
        <Button disabled={!understood || !environmentReady || (behavior.presentation === "printed" && !sheetReady)} onClick={onStart}><Play /> Begin timed rehearsal</Button>
      </div>
    </div>
  </section>;
}
