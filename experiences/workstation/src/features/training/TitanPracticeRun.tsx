import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { boundWorkspaceText, WORKSPACE_TEXT_LIMIT } from "@/application/workspace-input";
import { cancelPracticeSession, commitPracticeInput, createPracticeSession, finishPracticeSession, samplePracticeSession, type PracticeSession } from "@/application/practice-session";
import { readSessionClock, readTypingEventTime } from "@/application/session-clock";
import { classifyTypingInput, initialTypingInputCycle, isCurrentTypingEditor } from "@/application/typing-input-cycle";
import { analyzePracticeResult, practiceTime, practiceTokens, splitPracticeGraphemes, type PracticeArea, type PracticeLevel, type PracticePaperSection } from "@/domain/training/titan-practice";
import { emptyPracticeFeedback, updatePracticeFeedbackText } from "@/domain/training/practice-feedback-text";
import { keyboardForLayout, typingSourceToUnicode } from "@/domain/typing/typing-engine";
import type { ReadyTypingLayoutId, TypingLanguageCode } from "@/domain/typing/typing-profiles";
import { preparePracticePrompt, TitanPrompt } from "./TitanPrompt";
import { TitanPracticeResult } from "./TitanPracticeResult";

export interface PracticeRunConfig {
  readonly area: PracticeArea;
  readonly title: string;
  readonly reference: string;
  readonly duration: number | null;
  readonly wordCountTarget?: number;
  readonly privateReference: boolean;
  readonly papers: readonly PracticePaperSection[];
  readonly retryWords: readonly string[];
  readonly level?: PracticeLevel;
}

type PracticeAnalysis = ReturnType<typeof analyzePracticeResult>;
type FrozenResult = NonNullable<PracticeSession["result"]>;

// Touch browsers can defer :active until after release. Mirror contact only.
// Insertion remains on click so cancelled gestures cannot type.
function showKeyContact(event: React.PointerEvent<HTMLButtonElement>) {
  if (event.pointerType === "touch") {
    event.currentTarget.toggleAttribute("data-touching", event.type === "pointerdown");
  }
}

const PracticeKeyboard = memo(function PracticeKeyboard({ layout, shift, onShift, onKey }: {
  readonly layout: ReadyTypingLayoutId; readonly shift: boolean; readonly onShift: () => void; readonly onKey: (key: string) => void;
}) {
  return <div className="titan-keyboard" aria-label="Layout keys">
    <button type="button" aria-pressed={shift} onClick={onShift}>Shift</button>
    {keyboardForLayout(layout).map((row, index) => <div key={index}>{row.map(key => <button type="button" key={key.key}
      onPointerDown={showKeyContact} onPointerUp={showKeyContact}
      onPointerCancel={showKeyContact} onPointerLeave={showKeyContact}
      onMouseDown={event => event.preventDefault()} onClick={() => onKey(shift ? key.shiftKey ?? key.key : key.key)}>{shift ? key.shiftLabel ?? key.label : key.label}</button>)}</div>)}
  </div>;
});

const FullReference = memo(function FullReference({ text }: { readonly text: string }) {
  return text.length > 560 ? <details><summary>Read full reference</summary><p>{text}</p></details> : null;
});

const PracticeControls = memo(function PracticeControls({ running, canUseKeyboard, showKeyboard, onFinish, onRestart, onToggleKeyboard, onBack }: {
  readonly running: boolean; readonly canUseKeyboard: boolean; readonly showKeyboard: boolean;
  readonly onFinish: () => void; readonly onRestart: () => void; readonly onToggleKeyboard: () => void; readonly onBack: () => void;
}) {
  return <div className="titan-actions">
    <button type="button" className="titan-primary" disabled={!running} onClick={onFinish}>Finish practice</button>
    <button type="button" onClick={onRestart}>Restart practice</button>
    {canUseKeyboard && <button type="button" aria-pressed={showKeyboard} onClick={onToggleKeyboard}>Virtual keyboard</button>}
    <button type="button" onClick={onBack}>Back to setup</button>
  </div>;
});

export function TitanPracticeRun({ config, layout, language, nativeHindi, font, onBack, onDrill, onUnseen, onAdvance, onScore }: {
  readonly config: PracticeRunConfig; readonly layout: ReadyTypingLayoutId; readonly language: TypingLanguageCode;
  readonly nativeHindi: boolean; readonly font: string; readonly onBack: () => void;
  readonly onDrill: (words: readonly string[]) => void; readonly onUnseen?: () => void; readonly onAdvance?: () => void;
  readonly onScore: (run: PracticeRunConfig, result: FrozenResult, score: PracticeAnalysis) => void;
}) {
  const [generation, setGeneration] = useState(0);
  const [{ source, projected, feedback }, setBuffer] = useState({ source: "", projected: "", feedback: emptyPracticeFeedback });
  const [draft, setDraft] = useState<string | null>(null);
  const [selection, setSelection] = useState(0);
  const [running, setRunning] = useState(false);
  const [time, setTime] = useState(config.duration ?? 0);
  const [result, setResult] = useState<FrozenResult | null>(null);
  const [score, setScore] = useState<{ analysis: PracticeAnalysis; transcript: string; revisions: number } | null>(null);
  const [showKeyboard, setShowKeyboard] = useState(false);
  const [shift, setShift] = useState(false);
  const editor = useRef<HTMLTextAreaElement>(null);
  const session = useRef(createPracticeSession(0));
  const inputCycle = useRef(initialTypingInputCycle);
  const selectedOffset = useRef(0);
  const displayedSecond = useRef(config.duration ?? 0);
  const feedbackText = useRef(emptyPracticeFeedback);
  const revisions = useRef(0);
  const recordedResult = useRef<FrozenResult | null>(null);
  const mapped = layout !== "english-qwerty" && !nativeHindi;
  const project = useCallback((raw: string) => mapped ? typingSourceToUnicode(raw, layout).output : raw, [layout, mapped]);
  const comparison = useMemo(() => config.reference.replace(/\r\n?/gu, "\n").normalize("NFC"), [config.reference]);
  const sections = useMemo(() => preparePracticePrompt(comparison), [comparison]);
  const typed = feedback.units;
  const caret = useMemo(() => mapped || selection >= source.length ? typed.length : splitPracticeGraphemes(source.slice(0, selection).normalize("NFC")).length,
    [mapped, selection, source, typed.length]);

  const publish = useCallback((next: PracticeSession) => {
    const previous = session.current;
    session.current = next;
    if (next.result && !previous.result) {
      inputCycle.current = initialTypingInputCycle;
      setDraft(null);
      setRunning(false);
      setResult(next.result);
      return;
    }
    if (!next.clock || next.result) return;
    if (!previous.clock) setRunning(true);
    const sample = readSessionClock(next.clock, next.clock.observedAtMs);
    const second = sample.remainingSeconds ?? sample.elapsedSeconds;
    if (displayedSecond.current !== second) {
      displayedSecond.current = second;
      setTime(second);
    }
  }, []);

  const updateSelection = useCallback((offset: number) => {
    if (selectedOffset.current === offset) return;
    selectedOffset.current = offset;
    setSelection(offset);
  }, []);

  useEffect(() => {
    if (!running) return;
    const poll = () => publish(samplePracticeSession(session.current, generation, readTypingEventTime()));
    const id = window.setInterval(poll, 160);
    window.addEventListener("focus", poll);
    document.addEventListener("visibilitychange", poll);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", poll);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [generation, publish, running]);

  useEffect(() => {
    if (!result || recordedResult.current === result) return;
    const timer = window.setTimeout(() => {
      const text = project(result.source);
      const included = result.reason === "complete" && config.wordCountTarget && /\s$/u.test(text) ? text.replace(/\s$/u, "") : text;
      const outcome = analyzePracticeResult(comparison, included, result.elapsedMs);
      recordedResult.current = result;
      setScore({ analysis: outcome, transcript: text, revisions: revisions.current });
      onScore(config, result, outcome);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [comparison, config, onScore, project, result]);

  useEffect(() => { editor.current?.focus({ preventScroll: true }); }, [generation]);

  const current = useCallback((target: HTMLTextAreaElement, now: number) => {
    if (!isCurrentTypingEditor(generation, session.current.generation, target === editor.current)) return false;
    const sampled = samplePracticeSession(session.current, generation, now);
    if (sampled.result) publish(sampled);
    else session.current = sampled;
    return !sampled.result && !sampled.canceled;
  }, [generation, publish]);

  const commit = useCallback((raw: string, cursor: number, now: number, observedRevision = false) => {
    const value = boundWorkspaceText(raw);
    const next = commitPracticeInput(session.current, generation, now, value, config.duration);
    if (next.source === session.current.source || next.result) { publish(next); return; }
    const nextProjection = project(next.source);
    const nextFeedback = updatePracticeFeedbackText(feedbackText.current, nextProjection);
    feedbackText.current = nextFeedback;
    if (observedRevision) revisions.current += 1;
    setBuffer({ source: next.source, projected: nextProjection, feedback: nextFeedback });
    updateSelection(Math.min(cursor, next.source.length));
    publish(next);
    if (!next.clock || !next.source) return;
    const normalized = nextFeedback.normalized;
    if (normalized === comparison || (config.wordCountTarget && /\s$/u.test(normalized) && practiceTokens(normalized).length >= config.wordCountTarget)) {
      publish(finishPracticeSession(session.current, generation, now, "complete"));
    }
  }, [comparison, config.duration, config.wordCountTarget, generation, project, publish, updateSelection]);

  function updateNative(target: HTMLTextAreaElement, event: Parameters<typeof classifyTypingInput>[1]) {
    const now = readTypingEventTime();
    if (!current(target, now)) return;
    const decision = classifyTypingInput(inputCycle.current, event, true);
    inputCycle.current = decision.cycle;
    if (!("text" in event)) return;
    if (decision.action === "preview") setDraft(boundWorkspaceText(event.text));
    if (decision.action === "commit") {
      const observedRevision = event.type === "input" && /^(?:delete|historyUndo|historyRedo)/u.test(event.inputType ?? "");
      setDraft(null);
      commit(event.text, target.selectionStart, now, observedRevision);
    }
  }

  const restart = useCallback(() => {
    if (generation !== session.current.generation) return;
    session.current = createPracticeSession(generation + 1);
    inputCycle.current = initialTypingInputCycle;
    feedbackText.current = emptyPracticeFeedback;
    revisions.current = 0;
    setRunning(false);
    setBuffer({ source: "", projected: "", feedback: emptyPracticeFeedback });
    setDraft(null);
    updateSelection(0);
    displayedSecond.current = config.duration ?? 0;
    setTime(displayedSecond.current);
    setResult(null);
    setScore(null);
    setGeneration(generation + 1);
  }, [config.duration, generation, updateSelection]);

  const cancel = useCallback(() => {
    session.current = cancelPracticeSession(session.current);
    onBack();
  }, [onBack]);

  const finish = useCallback(() => {
    publish(finishPracticeSession(session.current, generation, readTypingEventTime(), "finished"));
  }, [generation, publish]);
  const toggleKeyboard = useCallback(() => setShowKeyboard(visible => !visible), []);

  const virtualKey = useCallback((key: string) => {
    const target = editor.current;
    const now = readTypingEventTime();
    if (!target || inputCycle.current.composing || !current(target, now)) return;
    const start = target.selectionStart;
    const end = target.selectionEnd;
    if (target.value !== session.current.source || target.value.length + key.length - (end - start) > WORKSPACE_TEXT_LIMIT) return;
    target.setRangeText(key, start, end, "end");
    target.focus({ preventScroll: true });
    commit(target.value, target.selectionStart, now, start !== end);
    if (shift) setShift(false);
  }, [current, commit, shift]);
  const toggleShift = useCallback(() => setShift(active => !active), []);

  if (result) return score ? <TitanPracticeResult config={config} language={language} score={score.analysis} transcript={score.transcript} revisions={score.revisions} elapsedMs={result.elapsedMs}
    reason={result.reason} onBack={onBack} onRetry={restart} onDrill={onDrill} onUnseen={onUnseen} onAdvance={onAdvance} />
    : <p className="titan-panel" role="status">Preparing your result…</p>;

  return <div className="titan-desk">
    <header className="titan-desk-header">
      <div><h2>{config.title}</h2><p>{running ? "Session in progress" : "Your first committed input starts the clock."}</p></div>
      <output className="titan-clock" aria-label={config.duration === null ? "Elapsed time" : "Time remaining"} aria-live="off">{practiceTime(time)}</output>
    </header>
    <section className="titan-panel titan-reference" style={{ fontFamily: font }} lang={language}>
      <TitanPrompt sections={sections} typed={typed} caret={caret} active={running} />
      <FullReference text={comparison} />
    </section>
    <section className="titan-panel titan-answer">
      <label htmlFor="titan-answer">{mapped ? "Layout-key input" : "Your typing"}</label>
      <textarea id="titan-answer" key={generation} ref={editor} className="titan-editor" aria-label="Practice typing input" lang={mapped ? "en" : language}
        style={mapped ? undefined : { fontFamily: font }} value={draft ?? source} maxLength={WORKSPACE_TEXT_LIMIT} spellCheck={false}
        autoCapitalize="off" autoComplete="off" autoCorrect="off" onSelect={event => updateSelection(event.currentTarget.selectionStart)}
        onChange={event => { const native = event.nativeEvent as InputEvent; updateNative(event.currentTarget, { type: "input", text: event.currentTarget.value, isComposing: native.isComposing, inputType: native.inputType }); }}
        onCompositionStart={event => updateNative(event.currentTarget, { type: "composition-start" })}
        onCompositionEnd={event => updateNative(event.currentTarget, { type: "composition-end", text: event.currentTarget.value })}
        onPaste={event => { event.preventDefault(); current(event.currentTarget, readTypingEventTime()); }}
        onDrop={event => { event.preventDefault(); current(event.currentTarget, readTypingEventTime()); }} />
      {mapped && <div className="titan-projection" lang="hi" style={{ fontFamily: font }} aria-label="Unicode preview">{projected || "यूनिकोड पूर्वावलोकन"}</div>}
      <PracticeControls running={running} canUseKeyboard={!nativeHindi} showKeyboard={showKeyboard}
        onFinish={finish} onRestart={restart} onToggleKeyboard={toggleKeyboard} onBack={cancel} />
      {showKeyboard && !nativeHindi && <PracticeKeyboard layout={layout} shift={shift} onShift={toggleShift} onKey={virtualKey} />}
    </section>
  </div>;
}
