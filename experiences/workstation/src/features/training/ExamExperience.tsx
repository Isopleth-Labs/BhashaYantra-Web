import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { EyeOff, FileText, Pause, Play, Printer, Volume2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { armTypingFeedback, cancelTypingFeedback, playTypingFeedback } from "@/application/typing-feedback";
import { evaluateExamInputFeedback } from "@/application/exam-input-feedback";
import { isCurrentExamInput } from "@/application/exam-edit-policy";
import { pauseSessionClock, readSessionClock, resumeSessionClock, startSessionClock, type SessionClock } from "@/application/session-clock";
import { classifyTypingInput, initialTypingInputCycle, isCurrentTypingEditor } from "@/application/typing-input-cycle";
import { boundWorkspaceText, CUSTOM_PASSAGE_LIMIT, WORKSPACE_TEXT_LIMIT } from "@/application/workspace-input";
import { AHC_CLERICAL_2024 } from "@/domain/training/ahc-clerical-policy";
import { getExamBehavior, getExamStageAtElapsed, isExamBehaviorEditAllowed, isExamInputRangeAllowed, type ExamBehavior, type ExamEditingPolicy, type ExamExperienceMode } from "@/domain/training/exam-behavior";
import { getExamPaperSource, listExamPapers, type ExamPaper } from "@/domain/training/exam-paper-catalog";
import { getExamPaperFormat, getRehearsalMatterReadiness, hasExamReferenceWordCount, prepareExamReferenceMatter } from "@/domain/training/exam-paper-format";
import { getDdaWordFeedback } from "@/domain/training/dda-word-feedback";
import { getExamProfilesForLanguage, isExamProfileCompatibleWithLayout, type ExamProfile } from "@/domain/training/exam-profiles";
import { getExamPolicyProvenance } from "@/domain/training/exam-policy-provenance";
import { createExamResultSnapshot, type ExamResultSnapshot } from "@/domain/training/exam-result";
import { expandExamReferenceSource, getEvaluationSeconds } from "@/domain/training/exam-session-runtime";
import { createExamAttemptReceipt, EXAM_SPEED_LABELS } from "@/domain/training/exam-attempt-receipt";
import { createMistakePractice, createPracticeExcerpt, practiceReferenceError, type PracticeLengthUnit } from "@/domain/training/practice-tools";
import { countWords, formatExamText, getCompactHighlightSegments, getLivePracticeFeedback, type MockExamStatus, type PassageHighlightMode } from "@/domain/training/mock-exam-engine";
import { analyzeWeakKeys, type KeyMistake } from "@/domain/training/training-engine";
import type { TrainingAttempt } from "@/domain/training/training-attempt";
import { typingSourceToUnicode, unicodeToTypingSource } from "@/domain/typing/typing-engine";
import { getDisplayFont, TYPING_LAYOUT_PROFILES, type ReadyTypingLayoutId, type UnicodeDisplayFontId } from "@/domain/typing/typing-profiles";
import { LocalTrainingAttemptsRepository, TRAINING_ATTEMPTS_UPDATED_EVENT } from "@/data/repositories/local-training-attempts-repository";
import { EXAM_AUTO_SCROLL_KEY, EXAM_CONFIRM_SUBMIT_KEY, readStoredBoolean } from "@/data/browser-storage";
import { ExamResultReport } from "./ExamResultReport";
import { ExamPaperLibrary } from "./ExamPaperLibrary";
import { ExamBriefing } from "./ExamBriefing";
import { ExamPaperSources } from "./ExamPaperSources";
import { ExamCoverageDirectory } from "./ExamCoverageDirectory";
import { ExamFullscreenButton } from "./ExamFullscreenButton";
import { PrivatePassageLibrary } from "./PrivatePassageLibrary";
import { ExamPaperPrintPreview } from "./ExamPaperPrintPreview";
import { AhcPairedRehearsal, type AhcPartRun } from "./AhcPairedRehearsal";
import type { PaperPrintItem } from "./exam-paper-print";
import { clusterInteriors, practiceSpans } from "./practice-clusters";
import "./exam-experience.css";
import "./practice-feedback.css";

export interface ExamExperienceProps {
  readonly layout: ReadyTypingLayoutId; readonly displayFont: UnicodeDisplayFontId;
  readonly onExit: () => void; readonly onLayoutChange: (layout: ReadyTypingLayoutId) => void;
}
type Status = MockExamStatus | "armed";
type NativeExamKey = { readonly kind: "key"; readonly text: string } | { readonly kind: "backspace" };
interface Run {
  readonly profile: ExamProfile; readonly behavior: ExamBehavior; readonly paper: ExamPaper;
  readonly baseSource: string; readonly baseReference: string; readonly duration: number;
  readonly mode: ExamExperienceMode; readonly id: string; readonly paperNumber: number;
  readonly displayFont: UnicodeDisplayFontId; readonly modified: boolean; readonly custom: boolean;
  readonly referenceTitle: string;
  readonly confirmBeforeSubmit: boolean;
}
function time(seconds: number) { const n = Math.max(0, Math.ceil(seconds)); return `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`; }
function id() { return globalThis.crypto?.randomUUID?.() ?? `exam-${Date.now()}-${Math.random().toString(16).slice(2)}`; }

// Typing updates the answer and feedback. Keep the clock and controls on their own cadence.
const ExamStageHeader = memo(function ExamStageHeader({ title, material, layout, session, clockLabel, clock, onStatus, onLeave }: {
  readonly title: string; readonly material?: string; readonly layout: string; readonly session?: string;
  readonly clockLabel: string; readonly clock: string;
  readonly onStatus: (message: string) => void; readonly onLeave: () => void;
}) {
  return <header className="exam-stage-header">
    <div><h1>{title}</h1><p>{material} · {layout} · Session {session}</p></div>
    <div className="exam-stage-clock">
      <div><small>{clockLabel}</small><strong role="timer" aria-live="off">{clock}</strong></div>
      <ExamFullscreenButton onStatus={onStatus} />
      <Button size="sm" variant="outline" onClick={onLeave}>Leave run</Button>
    </div>
  </header>;
});

const ExamTextSize = memo(function ExamTextSize({ value, onChange }: {
  readonly value: number; readonly onChange: (size: number) => void;
}) {
  return <label>Text size<select aria-label="Exam text size" value={value} onChange={event => onChange(Number(event.target.value))}>
    {[18, 20, 22, 24, 26, 30].map(n => <option key={n} value={n}>{n}px</option>)}
  </select></label>;
});

const ExamStageReference = memo(function ExamStageReference({ text, repeat, segments, font, fontSize, panel }: {
  readonly text: string; readonly repeat: boolean; readonly segments: ReturnType<typeof getCompactHighlightSegments>;
  readonly font: string; readonly fontSize: number; readonly panel: RefObject<HTMLDivElement | null>;
}) {
  return <section aria-label="Reference above answer" className="exam-stage-panel">
    <header><span><FileText size={14} /> Reference passage</span><span>{repeat ? "Repeat allowed until deadline" : `${countWords(text)} words`}</span></header>
    <div ref={panel} className="exam-stage-reference" style={{ fontFamily: font, "--exam-font-size": `${fontSize}px` } as React.CSSProperties}>
      {segments.map((segment, index) => <span key={index} className={`highlight-${segment.state}`} data-current={segment.current ? "true" : undefined}>{segment.text}</span>)}
    </div>
  </section>;
});

export function ExamExperience(props: ExamExperienceProps) {
  const [preferredProfile, setPreferredProfile] = useState<string>();
  const [showPairedRehearsal, setShowPairedRehearsal] = useState(false);
  if (showPairedRehearsal) return <AhcPairedRehearsal onBack={() => setShowPairedRehearsal(false)} renderPart={part => {
    const spec = AHC_CLERICAL_2024.modules[part.language];
    return <ExamExperienceSession key={part.attemptId} {...props}
      layout={spec.layoutId} displayFont={spec.fontId} onExit={part.onBack}
      pairedPart={part} onProfileChange={setPreferredProfile} />;
  }} />;
  return <ExamExperienceSession key={props.layout} {...props} preferredProfile={preferredProfile} onProfileChange={setPreferredProfile}
    onOpenPairedRehearsal={() => setShowPairedRehearsal(true)} />;
}

function ExamExperienceSession({ layout, displayFont, onExit, onLayoutChange, preferredProfile, onProfileChange, pairedPart, onOpenPairedRehearsal }: ExamExperienceProps & {
  readonly preferredProfile?: string; readonly onProfileChange: (id: string) => void;
  readonly pairedPart?: AhcPartRun; readonly onOpenPairedRehearsal?: () => void;
}) {
  const profiles = useMemo(() => getExamProfilesForLanguage(layout === "english-qwerty" ? "en" : "hi"), [layout]);
  const first = pairedPart?.passage.profile ?? profiles.find(p => p.id === preferredProfile) ?? profiles.find(p => p.id === (layout === "english-qwerty" ? "general-english" : "general-hindi")) ?? profiles[0];
  const [profileId, setProfileId] = useState(first.id);
  const profile = pairedPart?.passage.profile ?? profiles.find(p => p.id === profileId) ?? first;
  const provenance = getExamPolicyProvenance(profile);
  const papers = useMemo(() => listExamPapers(profile.id), [profile.id]);
  const [paperId, setPaperId] = useState<string>();
  const paper = pairedPart?.passage.paper ?? papers.find(p => p.id === paperId) ?? papers[0];
  const [mode, setMode] = useState<ExamExperienceMode>(pairedPart ? "exam" : "practice");
  const [duration, setDuration] = useState(first.durationSeconds);
  const [editing, setEditing] = useState<ExamEditingPolicy>("full");
  const [highlight, setHighlight] = useState<PassageHighlightMode>(layout === "english-qwerty" ? "letter" : "error-word");
  const [sound, setSound] = useState(() => readStoredBoolean("bhashayantra:exam:sound-v2", true));
  const [volume, setVolume] = useState(.65);
  const [audioState, setAudioState] = useState("Test sound to enable audio");
  const [stopOnError, setStopOnError] = useState(false);
  const [fontSize, setFontSize] = useState(layout === "english-qwerty" ? 20 : 22);
  const [custom, setCustom] = useState(false);
  const [customText, setCustomText] = useState("");
  const [customTitle, setCustomTitle] = useState("Private custom passage");
  const customError = useMemo(() => custom && mode === "practice" ? practiceReferenceError(customText) : null, [custom, mode, customText]);
  const [library, setLibrary] = useState<"original" | "private">("original");
  const [lengthUnit, setLengthUnit] = useState<PracticeLengthUnit>("words");
  const [lengthLimit, setLengthLimit] = useState(0);
  const [paperPractice, setPaperPractice] = useState(false);
  const [printItems, setPrintItems] = useState<readonly PaperPrintItem[] | null>(null);
  const [briefing, setBriefing] = useState(Boolean(pairedPart));
  const [status, setStatus] = useState<Status>("ready");
  const statusRef = useRef<Status>("ready");
  const [source, setSource] = useState(""); const sourceRef = useRef("");
  const [draft, setDraft] = useState<string | null>(null); const inputCycle = useRef(initialTypingInputCycle);
  const [revision, setRevision] = useState(0); const revisionRef = useRef(0);
  const [elapsed, setElapsed] = useState(0); const displayedElapsed = useRef(0); const clock = useRef<SessionClock | null>(null);
  const run = useRef<Run | null>(null); const phaseRef = useRef<string | undefined>(undefined);
  const [runSnapshot, setRunSnapshot] = useState<Run | null>(null);
  const backspaces = useRef(0); const physicalKeys = useRef(0); const pendingKey = useRef<NativeExamKey | null>(null);
  const [counts, setCounts] = useState({ backspaces: 0, physicalKeys: 0 });
  const environmentChanged = useRef(false); const lastTick = useRef(-1);
  const [result, setResult] = useState<ExamResultSnapshot | null>(null); const resultRef = useRef<ExamResultSnapshot | null>(null);
  const [weakKeys, setWeakKeys] = useState<readonly KeyMistake[]>([]);
  const [saved, setSaved] = useState(false); const savedRef = useRef(false);
  const [history, setHistory] = useState<readonly TrainingAttempt[]>([]);
  const [message, setMessage] = useState(""); const [confirm, setConfirm] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null); const reference = useRef<HTMLDivElement>(null); const cancelButton = useRef<HTMLButtonElement>(null);
  const launchButton = useRef<HTMLButtonElement>(null);
  const repository = useMemo(() => new LocalTrainingAttemptsRepository(), []);
  const behavior = useMemo(() => {
    const value = getExamBehavior(profile, mode, { editingPolicy: editing, highlightMode: highlight });
    return mode === "practice" ? Object.freeze({ ...value, presentation: paperPractice ? "printed" as const : value.presentation,
      stages: Object.freeze(value.stages.map(stage => Object.freeze({ ...stage, durationSeconds: duration }))) }) : value;
  }, [profile, mode, editing, highlight, duration, paperPractice]);
  const pairedPassage = pairedPart?.passage;
  const prepared = useMemo(() => {
    if (pairedPassage) return { keys: pairedPassage.sourceKeys, target: pairedPassage.reference,
      roundTripExact: true, shortened: false, punctuationAdjusted: false };
    if (!paper || !paper.compatibleLayoutIds.includes(layout) || customError) return null;
    const original = getExamPaperSource(paper, layout);
    if (custom && mode === "practice" && !customText.trim()) return { ...original, keys: "", target: "", shortened: false };
    const privateTarget = custom && mode === "practice" && customText.trim()
      ? formatExamText(customText.trim(), { allowParagraphs: false, allowTabs: false }) : null;
    const excerpt = createPracticeExcerpt(privateTarget ?? original.target, lengthUnit, mode === "practice" ? lengthLimit : 0);
    const encoded = privateTarget || excerpt.shortened ? unicodeToTypingSource(excerpt.text, layout) : null;
    const selected = encoded?.output ?? original.keys;
    const keys = mode === "exam" ? prepareExamReferenceMatter(profile, selected)
      : formatExamText(selected, { allowParagraphs: false, allowTabs: false });
    const decoded = typingSourceToUnicode(keys, layout);
    const exact = encoded ? decoded.output === excerpt.text : original.roundTripExact;
    return { ...original, keys, target: decoded.output, roundTripExact: exact, shortened: excerpt.shortened,
      conversionWarnings: encoded ? encoded.warnings.length + decoded.warnings.length + (exact ? 0 : 1) : original.conversionWarnings,
      punctuationAdjusted: privateTarget ? false : original.punctuationAdjusted };
  }, [pairedPassage, paper, layout, custom, customText, mode, profile, lengthUnit, lengthLimit, customError]);
  const active = status === "armed" || status === "running" || status === "paused";
  const plan = runSnapshot?.behavior ?? behavior;
  const position = getExamStageAtElapsed(plan, elapsed);
  const baseKeys = runSnapshot?.baseSource ?? prepared?.keys ?? "";
  const repeatsReference = plan.passageCompletion === "repeat-until-deadline";
  const expectedKeys = expandExamReferenceSource(baseKeys, source, repeatsReference);
  const expected = useMemo(() => typingSourceToUnicode(expectedKeys, layout).output, [expectedKeys, layout]);
  const paperFormat = getExamPaperFormat(runSnapshot?.profile ?? profile);
  const requiresCompletedPassage = mode === "exam" && paperFormat.completion === "complete-or-deadline";
  const ddaFeedback = mode === "exam" && profile.id.startsWith("dda-direct-");
  const showReference = active && plan.presentation !== "printed" && position.stage.id !== "break";
  const hasReferenceFeedback = showReference && (ddaFeedback || plan.highlightMode !== "none");
  const needsProjection = active && (layout !== "english-qwerty" || plan.showLiveStats || requiresCompletedPassage || hasReferenceFeedback);
  const actual = useMemo(() => needsProjection ? typingSourceToUnicode(source, layout).output : "", [needsProjection, source, layout]);
  const matterReadiness = useMemo(() => prepared ? getRehearsalMatterReadiness(profile, prepared.keys, prepared.target) : null, [prepared, profile]);
  const completionReady = !requiresCompletedPassage || hasExamReferenceWordCount(runSnapshot?.baseReference ?? expected, actual);
  const live = useMemo(() => plan.showLiveStats
    ? getLivePracticeFeedback(expected, actual, showReference ? plan.highlightMode : "none")
    : null, [plan.showLiveStats, plan.highlightMode, showReference, expected, actual]);
  const stats = live?.stats;
  const feedbackText = hasReferenceFeedback ? actual : "";
  const segments = useMemo(() => {
    if (!showReference) return [];
    if (ddaFeedback) return getDdaWordFeedback(expected, feedbackText).segments;
    return live?.segments ?? getCompactHighlightSegments(expected, feedbackText, plan.highlightMode);
  }, [showReference, ddaFeedback, live, expected, feedbackText, plan.highlightMode]);
  const clusterMap = useMemo(() => showReference && mode === "practice" && plan.highlightMode === "letter"
    ? clusterInteriors(expected) : null, [showReference, mode, plan.highlightMode, expected]);
  const visibleSegments = useMemo(() => practiceSpans(expected, segments, clusterMap), [expected, segments, clusterMap]);
  const compatible = isExamProfileCompatibleWithLayout(profile, layout) && Boolean(prepared)
    && (!profile.requiredDisplayFontId || profile.requiredDisplayFontId === displayFont)
    && !(mode === "exam" && profile.rehearsalUnavailableReason);
  const layoutName = TYPING_LAYOUT_PROFILES.find(p => p.id === layout)?.name ?? layout;
  const displayStack = getDisplayFont(displayFont).cssStack;
  const selectedTitle = custom ? customTitle : paper.title;
  const completedIds = useMemo(() => new Set(history.filter(attempt => attempt.kind === "test" && attempt.layoutId === layout).map(attempt => attempt.exerciseId)), [history, layout]);
  const mistakePractice = useMemo(() => result ? createMistakePractice(result.wordReview) : null, [result]);
  const referenceFont = mode === "exam" && profile.id.startsWith("dda-direct-") && profile.language === "en"
    ? '"Times New Roman", serif' : displayStack;

  useEffect(() => {
    if (run.current && active && run.current.displayFont !== displayFont) environmentChanged.current = true;
  }, [active, displayFont]);
  useEffect(() => {
    if (pairedPart) return;
    try { localStorage.setItem("bhashayantra:exam:sound-v2", String(sound)); } catch { /* Storage facade handles unavailable persistence. */ }
  }, [pairedPart, sound]);
  useEffect(() => { if (confirm) cancelButton.current?.focus(); }, [confirm]);
  useEffect(() => {
    if (pairedPart) return;
    const load = () => { void repository.list().then(setHistory); };
    load(); window.addEventListener(TRAINING_ATTEMPTS_UPDATED_EVENT, load);
    return () => window.removeEventListener(TRAINING_ATTEMPTS_UPDATED_EVENT, load);
  }, [pairedPart, repository]);
  useEffect(() => () => { cancelTypingFeedback(); }, []);

  const reset = useCallback(() => {
    revisionRef.current++; setRevision(revisionRef.current); statusRef.current = "ready"; setStatus("ready"); setBriefing(false);
    sourceRef.current = ""; setSource(""); inputCycle.current = initialTypingInputCycle; setDraft(null); clock.current = null; run.current = null; setRunSnapshot(null);
    phaseRef.current = undefined; resultRef.current = null; setResult(null); setWeakKeys([]); savedRef.current = false; setSaved(false);
    backspaces.current = 0; physicalKeys.current = 0; pendingKey.current = null; setCounts({ backspaces: 0, physicalKeys: 0 }); environmentChanged.current = false;
    displayedElapsed.current = 0; setElapsed(0); setConfirm(false); setMessage(""); cancelTypingFeedback();
    setPrintItems(null);
  }, [setPrintItems]);

  const finish = useCallback((now: number, reason: "submitted" | "expired", generation?: number) => {
    const context = run.current;
    if (generation !== undefined && generation !== revisionRef.current) return;
    if (!context || resultRef.current || (statusRef.current !== "running" && statusRef.current !== "paused")) return;
    const sample = clock.current ? readSessionClock(clock.current, now) : null;
    const total = sample ? sample.elapsedMs / 1000 : 0;
    const phase = getExamStageAtElapsed(context.behavior, total);
    if (!phase.stage.scored) return;
    if (sample?.expired) reason = "expired";
    if (reason === "submitted" && context.mode === "exam" && context.profile.category === "cpct"
      && !hasExamReferenceWordCount(context.baseReference, typingSourceToUnicode(sourceRef.current, layout).output)) {
      setMessage("Complete the reference before a manual CPCT-style submission."); setConfirm(false); input.current?.focus(); return;
    }
    const keys = expandExamReferenceSource(context.baseSource, sourceRef.current, context.behavior.passageCompletion === "repeat-until-deadline");
    const committedUnicode = typingSourceToUnicode(sourceRef.current, layout).output;
    const snapshot = createExamResultSnapshot({ profile: context.profile, layoutId: layout, expectedText: typingSourceToUnicode(keys, layout).output,
      actualText: committedUnicode, sourceText: sourceRef.current,
      elapsedSeconds: getEvaluationSeconds(context.behavior, total), configuredDurationSeconds: context.duration, corrections: backspaces.current,
      endReason: reason,
      experienceMode: context.mode, passageCompleted: hasExamReferenceWordCount(context.baseReference, committedUnicode),
      configurationModified: context.modified || environmentChanged.current || context.displayFont !== displayFont,
      attemptId: context.id, completedAt: new Date(), paperNumber: context.paperNumber,
      policyVersion: pairedPart ? AHC_CLERICAL_2024.version : `${getExamPolicyProvenance(context.profile).policyVersion}:${context.mode}:experience-v1` });
    resultRef.current = snapshot; statusRef.current = reason; setStatus(reason); setResult(snapshot); setElapsed(total);
    if (clock.current) clock.current = pauseSessionClock(clock.current, now);
    inputCycle.current = initialTypingInputCycle; pendingKey.current = null; setDraft(null); setConfirm(false); cancelTypingFeedback();
    if (pairedPart) { pairedPart.onFinish(snapshot); return; }
    setWeakKeys(context.custom ? [] : Object.freeze(analyzeWeakKeys(keys, sourceRef.current).map(item => Object.freeze({ ...item }))));
    if (context.behavior.soundMode === "optional" && sound) void playTypingFeedback("finish", { volume });
  }, [layout, displayFont, pairedPart, sound, volume]);

  const synchronize = useCallback((now: number) => {
    if (!run.current || !clock.current || statusRef.current !== "running") return false;
    const sample = readSessionClock(clock.current, now); clock.current = sample.clock;
    const total = sample.elapsedMs / 1000; const phase = getExamStageAtElapsed(run.current.behavior, total);
    if (phaseRef.current !== phase.stage.id) {
      phaseRef.current = phase.stage.id; revisionRef.current++; setRevision(revisionRef.current);
      sourceRef.current = ""; setSource(""); inputCycle.current = initialTypingInputCycle; setDraft(null); backspaces.current = 0; physicalKeys.current = 0; pendingKey.current = null; setCounts({ backspaces: 0, physicalKeys: 0 });
      setConfirm(false); setMessage(phase.stage.scored ? "Evaluation started. Warm-up text is not scored." : "Warm-up complete. Wait for evaluation.");
      window.requestAnimationFrame(() => { if (phase.stage.inputEnabled) input.current?.focus(); });
    }
    const elapsedSecond = Math.floor(total);
    if (displayedElapsed.current !== elapsedSecond) {
      displayedElapsed.current = elapsedSecond;
      setElapsed(elapsedSecond);
    }
    const second = Math.ceil(phase.remainingSeconds);
    if (second <= 10 && second > 0 && second !== lastTick.current && run.current.behavior.soundMode === "optional" && sound) void playTypingFeedback("tick", { volume });
    lastTick.current = second;
    if (sample.expired) { finish(now, "expired"); return false; }
    return phase.stage.inputEnabled;
  }, [finish, sound, volume]);
  useEffect(() => {
    if (status !== "running") return;
    const refresh = () => synchronize(performance.now());
    const handle = window.setInterval(refresh, 100);
    window.addEventListener("focus", refresh); document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(handle); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [status, synchronize]);
  useEffect(() => {
    if (pairedPart || !result || savedRef.current) return;
    savedRef.current = true; const version = revisionRef.current;
    void repository.save(createExamAttemptReceipt(result, run.current?.custom ? "private-custom-practice" : run.current?.paper.id ?? paper.id, weakKeys, { privateReference: Boolean(run.current?.custom) })).then(({ persisted }) => {
      if (version !== revisionRef.current) return;
      if (persisted) setSaved(true);
      else setMessage("Attempt is available only in this tab. Keep or print the open report before closing.");
    }).catch(() => { if (version === revisionRef.current) setMessage("Could not save this result locally. Keep or print the open report."); });
  }, [pairedPart, result, repository, weakKeys, paper.id]);
  useEffect(() => {
    if (!active || !plan.autoScroll) return;
    const frame = window.requestAnimationFrame(() => {
      const panel = reference.current;
      const mark = panel?.querySelector<HTMLElement>("[data-current=true]")?.getClientRects()[0];
      if (!panel || !mark) return;
      const inset = mode === "practice" && panel.clientHeight >= mark.height + 16 ? 8 : 0;
      const top = panel.getBoundingClientRect().top + panel.clientTop + inset;
      const bottom = top + panel.clientHeight - 2 * inset;
      if (mark.top < top) panel.scrollTop -= top - mark.top;
      else if (mark.bottom > bottom) panel.scrollTop += mark.bottom - bottom;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [active, mode, source, plan.autoScroll, visibleSegments, fontSize]);

  function start(now: number) {
    if (statusRef.current !== "ready" || !compatible || !prepared?.target || (mode === "exam" && !prepared.roundTripExact)) return;
    if (mode === "exam" && !matterReadiness?.ready) return;
    setBriefing(false);
    revisionRef.current++; setRevision(revisionRef.current); sourceRef.current = ""; setSource(""); setDraft(null); inputCycle.current = initialTypingInputCycle;
    resultRef.current = null; setResult(null); savedRef.current = false; setSaved(false); setMessage(""); backspaces.current = 0; physicalKeys.current = 0;
    environmentChanged.current = false; lastTick.current = -1; displayedElapsed.current = 0; setElapsed(0);
    const runBehavior = mode === "practice"
      ? Object.freeze({ ...behavior, autoScroll: readStoredBoolean(EXAM_AUTO_SCROLL_KEY, true) })
      : behavior;
    run.current = Object.freeze({ profile, behavior: runBehavior, paper, mode, baseSource: prepared.keys, baseReference: prepared.target,
      duration: mode === "exam" ? profile.durationSeconds : duration, id: pairedPart?.attemptId ?? id(),
      paperNumber: papers.findIndex(item => item.id === paper.id) + 1,
      displayFont, modified: custom || prepared.shortened || !prepared.roundTripExact, custom, referenceTitle: selectedTitle,
      confirmBeforeSubmit: mode === "exam" || readStoredBoolean(EXAM_CONFIRM_SUBMIT_KEY, true) });
    setRunSnapshot(run.current); setCounts({ backspaces: 0, physicalKeys: 0 }); pendingKey.current = null;
    phaseRef.current = behavior.stages[0].id;
    statusRef.current = mode === "practice" ? "armed" : "running"; setStatus(statusRef.current);
    clock.current = mode === "exam" ? startSessionClock(behavior.stages.reduce((n, s) => n + s.durationSeconds, 0), now) : null;
    if (behavior.soundMode === "optional" && sound) void armTypingFeedback().then(ok => setAudioState(ok ? "Sound ready" : "Audio unavailable or blocked"));
    window.requestAnimationFrame(() => input.current?.focus());
  }

  function requestSubmit() {
    const context = run.current;
    const now = performance.now();
    if (statusRef.current === "running") synchronize(now);
    if (!context || revision !== revisionRef.current || (statusRef.current !== "running" && statusRef.current !== "paused")) return;
    if (context.confirmBeforeSubmit) setConfirm(true);
    else finish(now, "submitted", revision);
  }

  function accepts(target: HTMLTextAreaElement, now: number) {
    if (!isCurrentTypingEditor(revision, revisionRef.current, target === input.current)) return false;
    if (statusRef.current === "armed") return true;
    if (!isCurrentExamInput(statusRef.current, revision, revisionRef.current, true)) return false;
    return synchronize(now) && revision === revisionRef.current && statusRef.current === "running";
  }
  function commitAccepted(value: string, now: number, observedKey?: NativeExamKey["kind"]) {
    const context = run.current; if (!context) return false;
    const next = boundWorkspaceText(value); const previous = sourceRef.current;
    if (!isExamBehaviorEditAllowed(previous, next, context.behavior.editingPolicy)) { pendingKey.current = null; setMessage("Earlier words are locked by this editing policy."); return false; }
    const feedback = evaluateExamInputFeedback({ previous, next, reference: expandExamReferenceSource(context.baseSource, next, context.behavior.passageCompletion === "repeat-until-deadline"), behavior: context.behavior, soundEnabled: sound, acceptedPhysicalKeyEvents: observedKey === "key" ? 1 : 0 });
    if (stopOnError && context.mode === "practice" && feedback.mismatchUnits > 0) { setMessage("Incorrect input was stopped. Try the highlighted key."); if (sound) void playTypingFeedback("error", { volume }); pendingKey.current = null; return false; }
    if (!feedback.changed) { pendingKey.current = null; return false; }
    if (statusRef.current === "armed") {
      clock.current = startSessionClock(context.duration, now); statusRef.current = "running"; setStatus("running");
    }
    if (observedKey === "backspace" && feedback.deletedUnits) backspaces.current++;
    physicalKeys.current += feedback.acceptedPhysicalKeyEvents;
    if (context.behavior.showLiveStats) setCounts({ backspaces: backspaces.current, physicalKeys: physicalKeys.current });
    if (context.behavior.soundMode === "optional" && sound) void playTypingFeedback(observedKey === "backspace" ? "backspace" : feedback.correctness === "error" ? "error" : "key", { volume });
    pendingKey.current = null; sourceRef.current = next; setSource(next); setMessage("");
    return true;
  }
  function updateNativeInput(target: HTMLTextAreaElement, event: Parameters<typeof classifyTypingInput>[1], native?: InputEvent) {
    const now = performance.now();
    if (!accepts(target, now)) return;
    const key = pendingKey.current;
    pendingKey.current = null;
    const decision = classifyTypingInput(inputCycle.current, event, run.current?.mode === "exam");
    inputCycle.current = decision.cycle;
    if (decision.action === "preview" && "text" in event) setDraft(boundWorkspaceText(event.text));
    if (decision.action === "commit" && "text" in event) {
      const observedKey = native?.isTrusted && !native.isComposing && key &&
        (key.kind === "backspace" ? native.inputType === "deleteContentBackward" : native.inputType === "insertText" && native.data === key.text)
        ? key.kind : undefined;
      setDraft(null);
      commitAccepted(event.text, now, observedKey);
    }
  }
  function clearPendingKey(target: HTMLTextAreaElement) {
    if (target === input.current && revision === revisionRef.current) pendingKey.current = null;
  }
  function keydown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (!accepts(event.currentTarget, performance.now())) { event.preventDefault(); return; }
    pendingKey.current = null;
    if (inputCycle.current.composing || event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.repeat && event.key !== "Backspace") { event.preventDefault(); return; }
    const capturedProfile = run.current!.profile;
    const restrictedWordEditor = mode === "exam" && (capturedProfile.id.startsWith("rssb-2024-") || capturedProfile.id.startsWith("rhc-2022-"));
    if (restrictedWordEditor && (event.ctrlKey || event.metaKey || event.altKey || ["Delete", "Home", "End", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "PageUp", "PageDown"].includes(event.key))) { event.preventDefault(); return; }
    if (event.key === "Tab") {
      if (mode === "exam" && capturedProfile.category === "ssc" && !event.shiftKey) {
        event.preventDefault();
        const target = event.currentTarget; const selection = target.selectionStart; const end = target.selectionEnd;
        if (!isExamInputRangeAllowed(sourceRef.current, selection, end, plan.editingPolicy)) return;
        const next = `${sourceRef.current.slice(0, selection)}\t${sourceRef.current.slice(end)}`;
        const now = performance.now();
        if (next.length <= WORKSPACE_TEXT_LIMIT && accepts(target, now) && commitAccepted(next, now)) target.setRangeText("\t", selection, end, "end");
      }
      return;
    }
    const editingPolicy = run.current!.behavior.editingPolicy;
    if ((event.key === "Backspace" || event.key === "Delete" || event.key.length === 1) && !isExamInputRangeAllowed(sourceRef.current, event.currentTarget.selectionStart, event.currentTarget.selectionEnd, editingPolicy)) { event.preventDefault(); return; }
    if (event.key === "Backspace") {
      if (editingPolicy === "disabled") { event.preventDefault(); return; }
      if (event.nativeEvent.isTrusted) pendingKey.current = { kind: "backspace" };
    } else if (event.nativeEvent.isTrusted && !event.ctrlKey && !event.metaKey && !event.altKey && event.key.length === 1) {
      pendingKey.current = { kind: "key", text: event.key };
    }
  }
  // Pausing replaces the input to discard stale composition events. Carry only
  // a committed range across that remount, never a draft or an earlier stage.
  const pausedSelection = useRef<{
    revision: number; start: number; end: number; direction: HTMLTextAreaElement["selectionDirection"];
  } | null>(null);
  useLayoutEffect(() => {
    const saved = pausedSelection.current;
    if (!saved || status === "paused") return;
    pausedSelection.current = null;
    const editor = input.current;
    if (!editor || status !== "running" || revision !== saved.revision) return;
    editor.setSelectionRange(saved.start, saved.end, saved.direction);
    editor.focus();
  }, [status, revision]);

  function pause(now: number) {
    if (!plan.allowPause || !clock.current || statusRef.current !== "running") return;
    synchronize(now);
    if (statusRef.current !== "running") return;
    const editor = input.current;
    const committed = sourceRef.current;
    const capture = editor && editor.value === committed;
    pausedSelection.current = {
      revision: revisionRef.current + 1,
      start: capture ? editor.selectionStart : committed.length,
      end: capture ? editor.selectionEnd : committed.length,
      direction: capture ? editor.selectionDirection : "none",
    };
    clock.current = pauseSessionClock(clock.current, now);
    statusRef.current = "paused"; setStatus("paused");
    revisionRef.current++; setRevision(revisionRef.current);
    pendingKey.current = null; inputCycle.current = initialTypingInputCycle;
    setDraft(null); cancelTypingFeedback();
  }
  function resume(now: number) {
    if (!clock.current || statusRef.current !== "paused") return;
    clock.current = resumeSessionClock(clock.current, now);
    statusRef.current = "running"; setStatus("running");
  }
  const groups = [...new Set(profiles.map(p => p.authority))];
  const changeProfile = (value: string) => { const next = profiles.find(p => p.id === value); if (!next) return; reset(); setProfileId(next.id); onProfileChange(next.id); setPaperId(undefined); setDuration(next.durationSeconds); };
  function previewPapers(selected: readonly ExamPaper[]) {
    try {
      const items = selected.map(item => {
        if (!item.compatibleLayoutIds.includes(layout)) throw new Error("Select a compatible keyboard before printing this set.");
        const reference = getExamPaperSource(item, layout);
        const keys = mode === "exam" ? prepareExamReferenceMatter(profile, reference.keys) : reference.keys;
        return { title: item.title, text: typingSourceToUnicode(keys, layout).output, language: profile.language,
          kind: "original-practice" as const, referenceLabel: item.referenceCycle };
      });
      setPrintItems(items); setMessage("");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to prepare these sheets."); }
  }
  function previewSelected() {
    const text = runSnapshot?.baseReference ?? prepared?.target;
    if (!text) return;
    setPrintItems([{ title: runSnapshot?.referenceTitle ?? selectedTitle, text, language: profile.language,
      kind: (runSnapshot?.custom ?? custom) ? "private-custom-practice" : "original-practice", referenceLabel: custom ? "Private local practice" : paper.referenceCycle }]);
  }
  function practiseMistakes() {
    if (!mistakePractice?.text) return;
    const drill = mistakePractice.text;
    reset(); setMode("practice"); setLibrary("private"); setCustom(true); setCustomTitle("Mistake review drill");
    setCustomText(drill); setLengthLimit(0); setPaperPractice(false); setDuration(60);
    setMessage("Mistake drill selected. Only expected incorrect or omitted words are included. It stays in this session unless you explicitly save it.");
    window.requestAnimationFrame(() => launchButton.current?.focus());
  }
  const soundControls = useMemo(() => <><label><input type="checkbox" checked={sound} onChange={event => { setSound(event.target.checked); if (!event.target.checked) cancelTypingFeedback(); }} /> Typing sounds</label><label>Volume<input aria-label="Sound volume" type="range" min="0" max="100" value={Math.round(volume * 100)} onChange={event => setVolume(Number(event.target.value) / 100)} /></label><Button variant="outline" size="sm" onClick={() => { void playTypingFeedback("preview", { volume }).then(ok => setAudioState(ok ? "Sound ready" : "Audio unavailable or muted")); }}><Volume2 /> Test sound</Button><small role="status">{audioState}</small></>, [sound, volume, audioState]);

  function restoreSetupFocus() {
    window.requestAnimationFrame(() => launchButton.current?.focus());
  }

  if (briefing && prepared) return <section className="exam-experience"><ExamBriefing key={`${profile.id}:${paper.id}:${layout}`} profile={profile} behavior={behavior} paperTitle={paper.title} referenceWords={countWords(prepared.target)} sourceUnits={Array.from(prepared.keys).length} layoutName={layoutName}
    onBack={pairedPart?.onBack ?? (() => { setBriefing(false); restoreSetupFocus(); })} onStart={() => start(performance.now())} /></section>;

  if (result) return <section className="exam-experience exam-result-view"><ExamResultReport result={result} layoutName={layoutName} weakKeys={weakKeys} paperTitle={runSnapshot?.referenceTitle} keyReviewNotice={runSnapshot?.custom ? "Source-key diagnostics are unavailable for private custom references. Unicode and word results above still apply." : undefined} onNewTest={() => { reset(); restoreSetupFocus(); }} onClose={onExit} onPracticeMistakes={mistakePractice?.text ? practiseMistakes : undefined} mistakeWordCount={mistakePractice?.uniqueWords} />{!mistakePractice?.text && <p className="paper-library-note">No remaining incorrect or omitted words to practise. Corrected mistakes and the unattempted tail are excluded.</p>}{saved && <p role="status">Attempt saved locally with the selected score unit and paper ID.</p>}{message && <p role="alert">{message}</p>}<section className="attempt-history"><h2>Recent tests</h2>{history.filter(a => a.kind === "test" && a.layoutId === layout).slice(0, 6).map(a => <p key={a.id}><strong>{profiles.find(p => p.id === a.examProfileId)?.shortName ?? a.examProfileId}</strong> · {a.examResult?.speedUnit === "rssb-speed-marks" ? a.examResult.measuredSpeedRaw.toFixed(3) : a.examResult?.measuredSpeed ?? a.wpm} {a.examResult ? EXAM_SPEED_LABELS[a.examResult.speedUnit] : "legacy diagnostic WPM"} · {a.examResult?.experienceMode ?? "legacy"} · {a.examResult?.timeBasis ?? "legacy time basis"}</p>)}</section></section>;

  return <section data-exam-profile={runSnapshot?.profile.id ?? profile.id} className={`exam-experience mock-exam-page ${active ? "session-active" : "configuration-active"} exam-mode-${mode} presentation-${plan.presentation}`}>
    {!active ? <>
      <header className="exam-studio-head"><div><span className="studio-label">BhashaYantra exam studio</span><h1>Your next focused session.</h1><p>Choose a paper and exam pattern. Practise with feedback, or rehearse with the source-specific rules.</p></div><div className="exam-mode-switch" aria-label="Exam experience mode"><button type="button" aria-pressed={mode === "practice"} onClick={() => { reset(); setMode("practice"); }}>Practice studio</button><button type="button" aria-pressed={mode === "exam"} onClick={() => { reset(); setMode("exam"); setCustom(false); }}>Exam rehearsal</button></div></header>
      <div className="exam-setup-grid"><div className="exam-setup-main">
        <div className="exam-profile-control"><label>Exam pattern<select value={profile.id} onChange={event => changeProfile(event.target.value)}>{groups.map(group => <optgroup key={group} label={group}>{profiles.filter(p => p.authority === group).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>)}</select></label><div className="exam-profile-summary"><div><span>Language</span><strong>{profile.language === "en" ? "English" : "Hindi"}</strong></div><div><span>Training target</span><strong>{profile.scoringModel === "rssb-speed-marks" ? `${profile.targetMarks}/25 marks` : profile.scoringModel === "kdph" ? `${profile.targetKdph} units/hour` : `${profile.targetWpm} WPM`}</strong></div></div></div>
        {onOpenPairedRehearsal && <div className="ahc-rehearsal-entry">
          <Button variant="outline" onClick={onOpenPairedRehearsal}>Allahabad High Court Group C rehearsal</Button>
          <p>Hindi and English · 2024–25 clerical cadre</p>
        </div>}
        <ExamCoverageDirectory language={profile.language} onSelect={changeProfile} />
        {mode === "practice" && <nav className="practice-library-tabs" aria-label="Passage library"><button type="button" aria-pressed={library === "original"} onClick={() => setLibrary("original")}>Original sets <span>{papers.length}</span></button><button type="button" aria-pressed={library === "private"} onClick={() => setLibrary("private")}>My passages <span>Private</span></button></nav>}
        {(mode === "exam" || library === "original") ? <ExamPaperLibrary key={profile.id} papers={papers} selectedId={custom ? "" : paper.id} completedIds={completedIds} onPrint={previewPapers} onSelect={selected => { reset(); setCustom(false); setPaperId(selected.id); }} />
          : <PrivatePassageLibrary currentLayout={layout} sessionReference={custom ? { title: customTitle, text: customText } : undefined} onUse={selected => { reset(); setCustom(true); setCustomTitle(selected.title); setCustomText(selected.text); setLengthLimit(0); setMessage("Private passage selected. Open practice when ready; the first accepted input starts time."); window.requestAnimationFrame(() => launchButton.current?.focus()); }} />}
        <ExamPaperSources profileId={profile.id} />
        <section className="exam-selected-preview"><div className="paper-library-title"><h3>{selectedTitle}</h3><Button variant="outline" size="sm" disabled={!prepared?.target} onClick={previewSelected}><Printer /> Preview selected sheet</Button></div><p><strong>Rule reference:</strong> {paper.referenceCycle}</p><p>{custom ? "Private reference is used in this session. Only an explicit Save in My passages persists it. Full text and source-key diagnostics never enter result history." : `Content: original BhashaYantra practice, authored ${paper.provenance.authoredOn}. ${mode === "exam" ? `Rehearsal uses a profile-sized extract (${countWords(prepared?.target ?? "")} words), not the original official paper.` : `${paper.wordCount} words in this ${paper.length === "full" ? "extended paper" : "short drill"}.`}`}</p><p className="practice-effective-length"><strong>{countWords(prepared?.target ?? "")} words</strong> · {Array.from(prepared?.target ?? "").length} Unicode code points{prepared?.shortened ? " · Practice excerpt" : " · Full selected reference"}</p><blockquote style={{ fontFamily: displayStack }}>{prepared?.target.slice(0, 520)}{(prepared?.target.length ?? 0) > 520 ? "…" : ""}</blockquote></section>
      </div><aside className="exam-setup-aside"><h2>{mode === "practice" ? "Your practice setup" : "Rehearsal rules"}</h2><p>{mode === "practice" ? "Timer begins on your first accepted input. Learning aids are optional." : "Timer starts when you press Start. Rules stay locked for this run."}</p>
        <div className="exam-start-actions"><Button ref={launchButton} className="exam-launch-button" disabled={!compatible || !prepared?.target || (mode === "exam" && (!prepared?.roundTripExact || !matterReadiness?.ready)) || (custom && !customText.trim())} onClick={() => mode === "exam" ? setBriefing(true) : start(performance.now())}><Play /> {mode === "practice" ? "Open practice" : "Read instructions"}</Button></div>
        {message && <p className="practice-selection-message" role="status">{message}</p>}
        {mode === "exam" && matterReadiness && !matterReadiness.ready && <p className="exam-alert">{matterReadiness.reason}</p>}
        <label>Duration<select disabled={mode === "exam"} value={mode === "exam" ? profile.durationSeconds : duration} onChange={event => setDuration(Number(event.target.value))}>{[60, 120, 180, 300, 600, 900, 1200, 1800, 3600].map(n => <option key={n} value={n}>{n / 60} {n === 60 ? "minute" : "minutes"}</option>)}</select></label>
        {mode === "practice" && <><fieldset className="practice-reference-controls"><legend>Reference length</legend><label>Length unit<select value={lengthUnit} onChange={event => { setLengthUnit(event.target.value as PracticeLengthUnit); setLengthLimit(0); }}><option value="words">Words</option><option value="unicode-codepoints">Unicode code points</option></select></label><label>Practice length<select value={lengthLimit} onChange={event => setLengthLimit(Number(event.target.value))}><option value={0}>Full selected reference</option>{(lengthUnit === "words" ? [25, 50, 100, 200, 300] : [100, 250, 500, 1000, 2000]).map(value => <option key={value} value={value}>{value} {lengthUnit === "words" ? "words" : "code points"}</option>)}</select></label><small>Text length is separate from physical key depressions.</small></fieldset><label><input type="checkbox" checked={paperPractice} onChange={event => setPaperPractice(event.target.checked)} /> Read from a printed sheet</label>{paperPractice && <p>Preview or print the selected sheet before opening practice. The on-screen reference will be hidden during the run.</p>}</>}
        {mode === "practice" ? <><label>Correction window<select value={editing} onChange={event => setEditing(event.target.value as ExamEditingPolicy)}><option value="full">Free editing</option><option value="current-word">Current word only</option><option value="current-and-previous-word">Current and previous word</option><option value="disabled">No corrections</option></select></label><label>Passage feedback<select value={highlight} onChange={event => setHighlight(event.target.value as PassageHighlightMode)}><option value="letter">Unicode unit highlight</option><option value="word">Current word</option><option value="error-word">Word and errors</option><option value="none">No highlights</option></select></label><label><input type="checkbox" checked={stopOnError} onChange={event => setStopOnError(event.target.checked)} /> Stop incorrect input</label><h3>Sound feedback</h3>{soundControls}<label><input type="checkbox" checked={custom} onChange={event => { setCustom(event.target.checked); setCustomTitle("Private custom passage"); }} /> Use a private custom passage</label>{custom && <label>Session reference<textarea aria-label="Custom practice passage" value={customText} maxLength={CUSTOM_PASSAGE_LIMIT} onChange={event => setCustomText(boundWorkspaceText(event.target.value, CUSTOM_PASSAGE_LIMIT))} /></label>}</> : <><p><strong>Editing:</strong> {behavior.editingPolicy}</p><p>{behavior.highlightMode === "none" ? "Live error hints are off." : "Source-specific current-word colour feedback is enabled."} Performance counters, sound and pause are off. Independent rehearsal, not certified official software.</p>{behavior.stages.map(stage => <p key={stage.id}><strong>{stage.label}:</strong> {time(stage.durationSeconds)}</p>)}<p>{paperFormat.sizeExplanation}</p>{behavior.presentation === "printed" && <p>Prepare the selected reference sheet before starting. The reference will be hidden on screen during rehearsal. This is original practice material, not an authenticated paper or native Microsoft Office.</p>}</>}
        {!compatible && <div className="exam-alert"><strong>Rehearsal environment requirement</strong><span>{mode === "exam" && profile.rehearsalUnavailableReason ? profile.rehearsalUnavailableReason : profile.requiredDisplayFontId ? `This source requires ${profile.requiredDisplayFontId}. Select the matching layout and font in the top bar.` : "The selected layout cannot encode this paper."}</span>{profile.allowedLayoutIds?.map(value => <Button key={value} size="sm" variant="outline" onClick={() => onLayoutChange(value)}>{TYPING_LAYOUT_PROFILES.find(p => p.id === value)?.name ?? value}</Button>)}</div>}
        {prepared && !prepared.roundTripExact && <p className="exam-alert">The selected mapping cannot reproduce this paper exactly. Rehearsal is disabled; practice conversion is approximate.</p>}
        {prepared?.punctuationAdjusted && <p>Comma punctuation is adapted for this legacy key map.</p>}
        {customError && <p className="exam-alert" role="alert">{customError}</p>}
        <div className="exam-start-actions"><Button variant="outline" onClick={onExit}><X /> Back to workstation</Button></div>
        <details className="exam-rule-disclosure"><summary>Rule sources and limits</summary><p>{provenance.evidenceStatus} · {provenance.recruitmentCycle}</p><p>{provenance.reviewNote}</p><ul>{profile.rules.map(rule => <li key={rule}>{rule}</li>)}{provenance.unverifiedScopes.map(note => <li key={note}>{note}</li>)}</ul>{provenance.sources.map(s => <p key={s.id}><a href={s.url} target="_blank" rel="noreferrer">{s.label}</a></p>)}</details>
      </aside></div>
    </> : <div className="exam-stage-shell">
      <ExamStageHeader
        title={`${runSnapshot?.profile.shortName ?? ""} · ${mode === "practice" ? "Practice" : "Independent rehearsal"}`}
        material={runSnapshot?.referenceTitle}
        layout={pairedPart ? `${layoutName} · ${getDisplayFont(displayFont).name} requested` : layoutName}
        session={(pairedPart?.rehearsalId ?? runSnapshot?.id)?.slice(0, 8)}
        clockLabel={status === "armed" ? "Start typing when ready" : status === "paused" ? "Paused" : position.stage.label}
        clock={time(status === "armed" ? duration : position.remainingSeconds)}
        onStatus={setMessage} onLeave={pairedPart?.onBack ?? reset} />
      <div className="exam-material-strip">{runSnapshot?.custom ? "Private session reference · Full text excluded from result history" : "Original practice material · No authenticated examination paper loaded"} · Independent browser environment</div>
      {plan.stages.length > 1 && <ol className="exam-stage-route" aria-label="Rehearsal stages">{plan.stages.map(stage => <li key={stage.id} aria-current={position.stage.id === stage.id ? "step" : undefined}>{stage.label} ({time(stage.durationSeconds)})</li>)}</ol>}
      {position.stage.id === "break" ? <section className="exam-break-card"><h2>Hands off the keyboard.</h2><p>The evaluated section begins automatically after this break. Warm-up text has been cleared and will not enter your score.</p><strong>{time(position.remainingSeconds)}</strong></section> : <div className={`exam-stage-panels ${plan.presentation === "printed" ? "paper-reference-only" : ""}`}>
        {plan.presentation === "printed" ? <section className="exam-paper-only-notice" aria-label="Printed reference mode"><EyeOff aria-hidden="true" /><div><h2>Read from your printed sheet.</h2><p>The reference is hidden on screen. Type from the sheet you prepared before starting.</p></div></section>
          : <ExamStageReference text={expected} repeat={repeatsReference} segments={visibleSegments} font={referenceFont} fontSize={fontSize} panel={reference} />}
        <section className="exam-stage-panel"><header><span>{layout === "english-qwerty" ? "Your typing" : "Layout-key input with Unicode preview"}</span><span>Corrections: {plan.editingPolicy.replaceAll("-", " ")}</span></header><div className={`exam-stage-editor ${layout === "english-qwerty" ? "" : "converted"}`} style={{ "--exam-font-size": `${fontSize}px` } as React.CSSProperties}><textarea ref={input} key={revision} aria-label="Exam typing input" style={layout === "english-qwerty" ? { fontFamily: referenceFont } : undefined} value={draft ?? source} maxLength={WORKSPACE_TEXT_LIMIT} disabled={status === "paused" || !position.stage.inputEnabled} spellCheck={false} autoComplete="off" autoCapitalize="off"
          onKeyDown={keydown} onKeyUp={event => clearPendingKey(event.currentTarget)} onBlur={event => clearPendingKey(event.currentTarget)}
          onChange={event => { const native = event.nativeEvent as InputEvent; updateNativeInput(event.currentTarget, { type: "input", text: event.currentTarget.value, inputType: native.inputType, isComposing: native.isComposing }, native); }}
          onCompositionStart={event => updateNativeInput(event.currentTarget, { type: "composition-start" })} onCompositionEnd={event => updateNativeInput(event.currentTarget, { type: "composition-end", text: event.currentTarget.value })}
          onPaste={event => { if (!accepts(event.currentTarget, performance.now()) || mode === "exam") event.preventDefault(); }} onDrop={event => { if (!accepts(event.currentTarget, performance.now()) || mode === "exam") event.preventDefault(); }} placeholder={status === "armed" ? "Type here. Your first accepted input starts the timer." : position.stage.scored ? "Keep typing until the deadline." : "Warm-up only. This text will not be scored."} />{layout !== "english-qwerty" && source && <div className="exam-unicode-live" aria-hidden="true" style={{ fontFamily: displayStack }}>{actual}</div>}</div>{stats && <div className="exam-stage-stats"><span>{countWords(actual)} words</span><span>{stats.correctCharacters} matched Unicode units</span><span>{stats.substitutedCharacters + stats.extraCharacters} changed/extra units</span><span>{counts.backspaces} Backspace actions</span><span>{counts.physicalKeys} accepted physical character events</span></div>}</section>
      </div>}
      {confirm && <section className="exam-confirm" role="group" aria-label="Submit confirmation" onKeyDown={event => { if (event.key === "Escape") { setConfirm(false); input.current?.focus(); } }}><span>Freeze and submit this evaluated attempt?</span><button type="button" ref={cancelButton} onClick={() => { setConfirm(false); input.current?.focus(); }}>Continue typing</button><Button variant="danger" onClick={() => finish(performance.now(), "submitted", revision)}>Confirm submit</Button></section>}
      <footer className="exam-stage-footer">
        <div>
          {plan.soundMode === "optional" ? (
            <details className="practice-sound">
              <summary>Sound</summary>
              <div>{soundControls}</div>
            </details>
          ) : <small>{plan.highlightMode === "none" ? "Rehearsal: sound and live assistance are off." : "Source-specific word colour feedback; no sound or performance counters."} Leaving the tab does not stop time.</small>}
          <ExamTextSize value={fontSize} onChange={setFontSize} />
        </div>
        <div>
          {mode === "practice" && plan.presentation === "printed" && <Button variant="outline" size="sm" onClick={previewSelected}><Printer /> Reference preview</Button>}
          {plan.allowPause && status === "running" && <Button variant="outline" size="sm" onClick={() => pause(performance.now())}><Pause /> Pause</Button>}
          {status === "paused" && <Button variant="outline" size="sm" onClick={() => resume(performance.now())}><Play /> Resume</Button>}
          <Button variant="danger" size="sm" disabled={status === "armed" || !position.stage.scored || !completionReady} onClick={requestSubmit}>{requiresCompletedPassage ? "Submit completed passage" : "Submit"}</Button>
        </div>
        {mode === "practice" && <span className="sr-only" role="status" aria-atomic="true">
          {status === "paused" ? "Practice paused" : status === "running" ? "Practice running" : ""}
        </span>}
        {message && <small role="status">{message}</small>}
      </footer>
    </div>}
    {printItems && <ExamPaperPrintPreview papers={printItems} title={printItems.length > 1 ? "Original practice pack" : "Selected reference sheet"} onClose={() => setPrintItems(null)} />}
  </section>;
}
