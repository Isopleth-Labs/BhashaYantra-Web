import {
  AlertTriangle,
  BookOpenCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Gauge,
  History,
  Layers3,
  RotateCcw,
  Settings2,
  Target,
  Trash2,
  Volume2,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";

import { SlidingNumber } from "@/components/animate-ui/primitives/texts/sliding-number";
import { Button } from "@/components/ui/button";
import { playTypingFeedback } from "@/application/typing-feedback";
import { pauseSessionClock, readSessionClock, startSessionClock, type SessionClock } from "@/application/session-clock";
import { boundWorkspaceText, codePointCaret, WORKSPACE_TEXT_LIMIT } from "@/application/workspace-input";
import {
  getCurriculumCourse,
  type CurriculumStageId,
} from "@/domain/training/curriculum-catalog";
import {
  getExamPassage,
  getExamProfilesForLayout,
  type BackspacePolicy,
} from "@/domain/training/exam-profiles";
import type { TrainingAttempt } from "@/domain/training/training-attempt";
import {
  analyzeWeakKeys,
  calculateKdph,
  calculateTrainingScore,
  calculateWpm,
  getNextExpectedKey,
} from "@/domain/training/training-engine";
import { keyboardForLayout, typingSourceToUnicode } from "@/domain/typing/typing-engine";
import {
  getDisplayFont,
  TYPING_LAYOUT_PROFILES,
  type ReadyTypingLayoutId,
  type UnicodeDisplayFontId,
} from "@/domain/typing/typing-profiles";
import {
  LocalTrainingAttemptsRepository,
  TRAINING_ATTEMPTS_UPDATED_EVENT,
} from "@/data/repositories/local-training-attempts-repository";
import { useI18n } from "@/i18n/I18nProvider";

interface TypingTrainingProps {
  readonly kind: "practice" | "test";
  readonly layout: ReadyTypingLayoutId;
  readonly displayFont: UnicodeDisplayFontId;
}

const attemptsRepository = new LocalTrainingAttemptsRepository();

function loadBoolean(key: string, fallback: boolean) {
  const value = localStorage.getItem(key);
  return value === null ? fallback : value === "true";
}

function createAttemptId() {
  return globalThis.crypto?.randomUUID?.() ?? `attempt-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function practicePositionKey(courseId: string) {
  return `bhashayantra:training:position-v1:${courseId}`;
}

function loadPracticePosition(course: ReturnType<typeof getCurriculumCourse>, kind: TypingTrainingProps["kind"]) {
  const fallback = { stageId: "learn-keys" as CurriculumStageId, exerciseIndex: 0 };
  if (kind !== "practice") return fallback;
  try {
    const saved = JSON.parse(localStorage.getItem(practicePositionKey(course.id)) ?? "null") as { stageId?: CurriculumStageId; exerciseIndex?: unknown } | null;
    const stage = course.stages.find((item) => item.id === saved?.stageId);
    const index = typeof saved?.exerciseIndex === "number" && Number.isFinite(saved.exerciseIndex)
      ? Math.floor(saved.exerciseIndex) : 0;
    return stage
      ? { stageId: stage.id, exerciseIndex: Math.min(stage.exercises.length - 1, Math.max(0, index)) }
      : fallback;
  } catch {
    localStorage.removeItem(practicePositionKey(course.id));
    return fallback;
  }
}

export function TypingTraining(props: TypingTrainingProps) {
  return <TypingTrainingSession key={`${props.kind}:${props.layout}`} {...props} />;
}

function TypingTrainingSession({ kind, layout, displayFont }: TypingTrainingProps) {
  const { language, t } = useI18n();
  const course = useMemo(() => getCurriculumCourse(layout), [layout]);
  const examProfiles = useMemo(() => getExamProfilesForLayout(layout), [layout]);
  const [initialPosition] = useState(() => loadPracticePosition(course, kind));
  const [stageId, setStageId] = useState<CurriculumStageId>(initialPosition.stageId);
  const [exerciseIndex, setExerciseIndex] = useState(initialPosition.exerciseIndex);
  const testDuration = examProfiles[0]?.durationSeconds ?? 300;
  const [source, setSource] = useState("");
  const [compositionDraft, setCompositionDraft] = useState<string | null>(null);
  const [inputRevision, setInputRevision] = useState(0);
  const [startedAt, setStartedAt] = useState<number>();
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [attemptSaveStatus, setAttemptSaveStatus] = useState<"persisted" | "tab-only" | "failed" | null>(null);
  const [attempts, setAttempts] = useState<readonly TrainingAttempt[]>([]);
  const [showInstructions, setShowInstructions] = useState(false);
  const [showKeyboard, setShowKeyboard] = useState(() => loadBoolean("bhashayantra:training:keyboard-v2", false));
  const [soundOnError, setSoundOnError] = useState(() => loadBoolean("bhashayantra:training:sound-v3", false));
  const [errorPulse, setErrorPulse] = useState(false);
  const [fontSize, setFontSize] = useState(() => Number(localStorage.getItem("bhashayantra:training:font-size")) || 24);
  const [backspacePolicy, setBackspacePolicy] = useState<BackspacePolicy>(kind === "practice" ? "full" : examProfiles[0]?.backspacePolicy ?? "full");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const errorPulseTimerRef = useRef<number | undefined>(undefined);
  const clockRef = useRef<SessionClock | null>(null);
  const sessionRevision = useRef(0);
  const composingRef = useRef(false);
  const attemptSavingRef = useRef(false);

  function showErrorFeedback() {
    if (soundOnError) playTypingFeedback("error");
    setErrorPulse(true);
    if (errorPulseTimerRef.current) window.clearTimeout(errorPulseTimerRef.current);
    errorPulseTimerRef.current = window.setTimeout(() => setErrorPulse(false), 130);
  }

  useEffect(() => () => {
    if (errorPulseTimerRef.current) window.clearTimeout(errorPulseTimerRef.current);
  }, []);

  const selectedStage = course.stages.find((stage) => stage.id === stageId) ?? course.stages[0];
  const selectedProfile = examProfiles[0];
  const exercise = kind === "practice"
    ? selectedStage.exercises[exerciseIndex % selectedStage.exercises.length]
    : getExamPassage(selectedProfile, layout, 0);
  const expected = exercise.target;
  const actual = useMemo(() => typingSourceToUnicode(source, layout).output, [layout, source]);
  const practiceComplete = kind === "practice" && exercise.keys.length > 0 && Array.from(source).length >= Array.from(exercise.keys).length;
  const exactComplete = expected.length > 0 && actual === expected;
  const score = useMemo(() => calculateTrainingScore(expected, actual, practiceComplete || exactComplete ? "final" : "live"), [actual, exactComplete, expected, practiceComplete]);
  const remainingSeconds = kind === "test" ? Math.max(0, testDuration - elapsedSeconds) : 0;
  const finished = kind === "practice"
    ? practiceComplete
    : score.complete || (remainingSeconds === 0 && startedAt !== undefined);
  const measuredSeconds = Math.max(1, elapsedSeconds);
  const wpm = calculateWpm(score.correctCharacters, measuredSeconds);
  const kdph = calculateKdph(Array.from(source).length, measuredSeconds);
  const weakKeys = useMemo(() => analyzeWeakKeys(exercise.keys, source), [exercise.keys, source]);
  const nextExpected = useMemo(() => getNextExpectedKey(exercise.keys, source), [exercise.keys, source]);
  const keyboard = keyboardForLayout(layout);
  const courseExercises = useMemo(() => course.stages.flatMap((stage) => stage.exercises), [course]);
  const exerciseById = useMemo(() => new Map(courseExercises.map((item) => [item.id, item])), [courseExercises]);
  const masteryPasses = useMemo(() => {
    const counts = new Map<string, number>();
    attempts
      .filter((attempt) => attempt.kind === "practice" && attempt.layoutId === layout)
      .forEach((attempt) => {
        const lesson = exerciseById.get(attempt.exerciseId);
        if (!lesson || attempt.accuracy < lesson.minimumAccuracy) return;
        counts.set(attempt.exerciseId, (counts.get(attempt.exerciseId) ?? 0) + 1);
      });
    return counts;
  }, [attempts, exerciseById, layout]);
  const completedExerciseIds = useMemo(
    () => new Set(
      courseExercises
        .filter((lesson) => (masteryPasses.get(lesson.id) ?? 0) >= lesson.requiredPasses)
        .map((lesson) => lesson.id),
    ),
    [courseExercises, masteryPasses],
  );
  const layoutAttempts = attempts.filter((attempt) => attempt.layoutId === layout && attempt.kind === "practice");
  const layoutName = TYPING_LAYOUT_PROFILES.find((profile) => profile.id === layout)?.name ?? layout;
  const fontStack = getDisplayFont(displayFont).cssStack;
  const countedErrors = score.substitutedCharacters + score.extraCharacters;
  const effectiveAccuracy = score.correctCharacters + countedErrors === 0
    ? 100
    : Math.round((score.correctCharacters / (score.correctCharacters + countedErrors)) * 100);
  const lessonPassed = kind === "practice" && finished && effectiveAccuracy >= exercise.minimumAccuracy;
  const currentMasteryPasses = masteryPasses.get(exercise.id) ?? 0;
  const attemptRecorded = attemptSaveStatus === "persisted" || attemptSaveStatus === "tab-only";
  const projectedMasteryPasses = currentMasteryPasses + (lessonPassed && !attemptRecorded ? 1 : 0);
  const lessonMastered = projectedMasteryPasses >= exercise.requiredPasses;
  const moduleExercises = selectedStage.exercises.filter((item) => item.moduleTitle === exercise.moduleTitle);
  const activeBlockIndex = exercise.drillBlocks.findIndex((_, blockIndex) => {
    const previousLength = exercise.drillBlocks.slice(0, blockIndex).reduce((total, block) => total + Array.from(block.keys).length + 1, 0);
    const blockEnd = previousLength + Array.from(exercise.drillBlocks[blockIndex].keys).length;
    return Array.from(source).length <= blockEnd;
  });

  function loadAttempts() {
    void attemptsRepository.list().then(setAttempts);
  }

  useEffect(() => {
    loadAttempts();
    window.addEventListener(TRAINING_ATTEMPTS_UPDATED_EVENT, loadAttempts);
    return () => window.removeEventListener(TRAINING_ATTEMPTS_UPDATED_EVENT, loadAttempts);
  }, []);

  useEffect(() => {
    localStorage.setItem("bhashayantra:training:keyboard-v2", String(showKeyboard));
    localStorage.setItem("bhashayantra:training:sound-v3", String(soundOnError));
    localStorage.setItem("bhashayantra:training:font-size", String(fontSize));
  }, [fontSize, showKeyboard, soundOnError]);

  useEffect(() => {
    if (startedAt === undefined || finished) return;
    const revision = sessionRevision.current;
    const refresh = () => {
      if (revision !== sessionRevision.current || !clockRef.current) return;
      const sample = readSessionClock(clockRef.current, performance.now());
      clockRef.current = sample.clock;
      setElapsedSeconds(sample.elapsedSeconds);
    };
    const timer = window.setInterval(refresh, 250);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    refresh();
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [finished, startedAt]);

  useEffect(() => {
    if (!finished || startedAt === undefined || attemptSavingRef.current) return;
    const revision = sessionRevision.current;
    attemptSavingRef.current = true;
    const attempt: TrainingAttempt = {
      id: createAttemptId(),
      kind,
      layoutId: layout,
      exerciseId: exercise.id,
      examProfileId: kind === "test" ? selectedProfile.id : undefined,
      completedAt: new Date().toISOString(),
      elapsedSeconds: measuredSeconds,
      accuracy: effectiveAccuracy,
      wpm,
      kdph,
      correctCharacters: score.correctCharacters,
      expectedCharacters: score.expectedCharacters,
      typedCharacters: score.typedCharacters,
      missingCharacters: score.missingCharacters,
      extraCharacters: score.extraCharacters,
      substitutedCharacters: score.substitutedCharacters,
      weakKeys,
    };
    void attemptsRepository.save(attempt).then(({ persisted }) => {
      if (revision === sessionRevision.current) setAttemptSaveStatus(persisted ? "persisted" : "tab-only");
    }).catch(() => {
      if (revision === sessionRevision.current) setAttemptSaveStatus("failed");
    });
  }, [effectiveAccuracy, exercise.id, finished, kdph, kind, layout, measuredSeconds, score, selectedProfile.id, startedAt, weakKeys, wpm]);

  function resetSession() {
    sessionRevision.current += 1;
    setInputRevision(sessionRevision.current);
    clockRef.current = null;
    composingRef.current = false;
    setCompositionDraft(null);
    setSource("");
    setStartedAt(undefined);
    setElapsedSeconds(0);
    setAttemptSaveStatus(null);
    attemptSavingRef.current = false;
    setErrorPulse(false);
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  }

  function chooseStage(nextStageId: CurriculumStageId) {
    setStageId(nextStageId);
    setExerciseIndex(0);
    if (kind === "practice") localStorage.setItem(practicePositionKey(course.id), JSON.stringify({ stageId: nextStageId, exerciseIndex: 0 }));
    resetSession();
  }

  function chooseExercise(nextIndex: number) {
    setExerciseIndex(nextIndex);
    if (kind === "practice") localStorage.setItem(practicePositionKey(course.id), JSON.stringify({ stageId: selectedStage.id, exerciseIndex: nextIndex }));
    resetSession();
  }

  function nextExercise() {
    if (exerciseIndex + 1 < selectedStage.exercises.length) {
      chooseExercise(exerciseIndex + 1);
      return;
    }
    const stageIndex = course.stages.findIndex((stage) => stage.id === selectedStage.id);
    const nextStage = course.stages[stageIndex + 1];
    if (nextStage) chooseStage(nextStage.id);
  }

  function previousExercise() {
    if (exerciseIndex > 0) chooseExercise(exerciseIndex - 1);
  }

  const updateSource = useCallback((value: string) => {
    if (finished) return;
    const now = performance.now();
    if (clockRef.current) {
      const sample = readSessionClock(clockRef.current, now);
      clockRef.current = sample.clock;
      setElapsedSeconds(sample.elapsedSeconds);
      if (sample.expired) return;
    }
    const bounded = boundWorkspaceText(value);
    if (!clockRef.current && bounded.length > 0) {
      clockRef.current = startSessionClock(kind === "test" ? testDuration : null, now);
      setStartedAt(now);
    }
    const complete = kind === "practice"
      ? Array.from(bounded).length >= Array.from(exercise.keys).length
      : typingSourceToUnicode(bounded, layout).output === expected;
    if (complete && clockRef.current) {
      clockRef.current = pauseSessionClock(clockRef.current, now);
      setElapsedSeconds(readSessionClock(clockRef.current, now).elapsedSeconds);
    }
    setSource(bounded);
  }, [exercise.keys, expected, finished, kind, layout, testDuration]);

  function handleKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if (composingRef.current || event.nativeEvent.isComposing || event.key === "Process" || event.keyCode === 229) return;
    if (event.key === "Backspace") {
      if (backspacePolicy === "full") return;
      if (backspacePolicy === "disabled") {
        event.preventDefault();
        return;
      }
      const caret = event.currentTarget.selectionStart;
      const selectionEnd = event.currentTarget.selectionEnd;
      const currentWordStart = source.lastIndexOf(" ", Math.max(0, caret - 1)) + 1;
      if (caret <= currentWordStart || selectionEnd > caret) event.preventDefault();
      return;
    }
    if (event.ctrlKey || event.altKey || event.metaKey || finished) return;
    const enteredKey = event.key === "Enter" ? "\n" : event.key === "Tab" ? "\t" : event.key.length === 1 ? event.key : undefined;
    if (!enteredKey) return;
    const caret = event.currentTarget.selectionStart;
    const expectedKey = Array.from(exercise.keys)[codePointCaret(source, caret)];
    if (enteredKey === expectedKey) return;
    showErrorFeedback();
    // Lessons always continue after an error. The inline key stream marks it red,
    // matching professional typing tutors without trapping the learner on one key.
  }

  function insertVirtualKey(key: string) {
    const expectedKey = Array.from(exercise.keys)[Array.from(source).length];
    if (key !== expectedKey) {
      showErrorFeedback();
    }
    updateSource(`${source}${key}`);
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  }

  async function clearHistory() {
    await attemptsRepository.clear(layout, "practice");
    loadAttempts();
  }

  const stageLabels: Record<CurriculumStageId, string> = {
    "learn-keys": t("learnKeys"),
    "practice-words": t("practiceWords"),
    sentences: t("typeSentences"),
    paragraphs: t("typeParagraphs"),
    "numeric-entry": t("numberDataEntry"),
  };

  return (
    <section className="academy" aria-labelledby="training-title">
      <header className="academy-header">
        <div>
          <span>{layoutName} / {exercise.phaseTitle}</span>
          <h1 id="training-title">{t("typingPractice")}</h1>
          <p>Structured key training, professional copy work, and exam readiness.</p>
        </div>
        <div className="academy-progress"><strong><SlidingNumber number={completedExerciseIds.size} initiallyStable /></strong><span>of {course.exerciseCount} mastered</span><progress value={completedExerciseIds.size} max={course.exerciseCount} /></div>
      </header>

      <div className="academy-grid">
        <aside className="academy-course" aria-label="Course map">
          <div className="academy-panel-title"><Layers3 aria-hidden="true" /><span>Course map</span></div>
          <div className="academy-stage-list" role="tablist" aria-label={t("exerciseCatalog")}>
            {course.stages.map((stage, stageIndex) => {
              const mastered = stage.exercises.filter((item) => completedExerciseIds.has(item.id)).length;
              return <button type="button" role="tab" aria-selected={selectedStage.id === stage.id} className={selectedStage.id === stage.id ? "active" : ""} key={stage.id} onClick={() => { setShowInstructions(false); chooseStage(stage.id); }}><span>{String(stageIndex + 1).padStart(2, "0")}</span><div><strong>{stageLabels[stage.id]}</strong><small>{mastered}/{stage.exercises.length} mastered</small></div><em>{Math.round((mastered / stage.exercises.length) * 100)}%</em></button>;
            })}
          </div>
          <button type="button" className="academy-instruction-link" onClick={() => setShowInstructions((current) => !current)}><BookOpenCheck aria-hidden="true" /> {showInstructions ? "Hide course method" : "View course method"}</button>
          <div className="academy-module">
            <span>Current module</span><strong>{exercise.moduleTitle}</strong><small>{exercise.phaseTitle}</small>
            {moduleExercises.map((item) => {
              const itemIndex = selectedStage.exercises.findIndex((lesson) => lesson.id === item.id);
              return <button type="button" key={item.id} className={item.id === exercise.id ? "active" : ""} onClick={() => chooseExercise(itemIndex)}>{completedExerciseIds.has(item.id) ? <CheckCircle2 aria-hidden="true" /> : <Target aria-hidden="true" />}<span>{item.drillLabel}<small>{item.minimumAccuracy}% · {item.requiredPasses} clean {item.requiredPasses === 1 ? "run" : "runs"}</small></span></button>;
            })}
          </div>
        </aside>

        <main className={`academy-workbench ${showInstructions ? "method-open" : ""}`}>
          <div className="academy-lessonbar">
            <label><span>Lesson</span><select value={exerciseIndex} onChange={(event) => chooseExercise(Number(event.target.value))}>{selectedStage.exercises.map((item, index) => <option key={item.id} value={index}>{completedExerciseIds.has(item.id) ? "✓" : "○"} {String(item.sequence).padStart(2, "0")} · {item.title}</option>)}</select></label>
            <span className={`tier-badge ${exercise.tier}`}>{exercise.tier === "free" ? t("free") : t("pro")}</span>
            <span>{exercise.practiceMode.toUpperCase()}</span>
            <span>{exercise.estimatedSeconds}s</span>
          </div>

          {showInstructions ? <CourseOrientation stageLabels={stageLabels} stageIds={course.stages.map((stage) => stage.id)} /> : <>
          <section className="academy-brief" aria-labelledby="lesson-overview-title"><div><span>{exercise.phaseTitle} · Module {exercise.moduleLesson}/{exercise.moduleLessonCount}</span><h2 id="lesson-overview-title">{exercise.title}</h2><p>{exercise.objective}</p></div><dl><div><dt>Accuracy gate</dt><dd>{exercise.minimumAccuracy}%</dd></div><div><dt>Target pace</dt><dd>{exercise.targetWpm} WPM</dd></div><div><dt>Clean runs</dt><dd>{currentMasteryPasses}/{exercise.requiredPasses}</dd></div></dl></section>

          <div className="drill-track" aria-label="Lesson drill sequence">{exercise.drillBlocks.map((block, index) => <div key={block.label} className={index < activeBlockIndex || activeBlockIndex < 0 ? "done" : index === activeBlockIndex ? "active" : ""}><span>{index + 1}</span><strong>{block.label}</strong><small>{block.purpose}</small></div>)}</div>

          <div className="academy-key-guidance">
            {exercise.stageId === "learn-keys" && layout !== "english-qwerty" && layout !== "bhashayantra-smart" && <LessonTokenGuide exercise={exercise} layoutName={layoutName} />}
            <div className="academy-keyline"><div><span>Physical keys to press</span><code>{exercise.keys}</code></div><div><span>Next</span><kbd>{nextExpected?.key === " " ? t("space") : nextExpected?.key ?? "—"}</kbd><small>{nextExpected?.finger ? t(nextExpected.finger) : "Ready"}</small></div></div>
          </div>

          <div className="academy-training-panes">
            <section className="academy-copyboard" style={{ fontFamily: fontStack, fontSize }}>
              <div className="academy-copyboard-title"><span>Source copy</span><small>{exercise.wordCount} {exercise.stageId === "learn-keys" ? "drill units" : "words"} · {exercise.characterCount} characters</small></div>
              {exercise.drillBlocks.map((block, index) => <div key={block.label} className={index === activeBlockIndex ? "copy-block active" : "copy-block"}><span>{block.label}</span><strong>{block.target}</strong></div>)}
            </section>
            <section className="academy-answer-pane">
              <label className="academy-input-label" htmlFor="training-input"><span>{t("yourTyping")}</span><small>{layout !== "english-qwerty" && layout !== "bhashayantra-smart" ? "Press the shown physical keys; Hindi appears in Unicode Preview" : "Timer starts with your first key"}</small></label>
              <div className={layout === "english-qwerty" ? "academy-editor-grid direct" : "academy-editor-grid"}>
                <textarea key={inputRevision} ref={textareaRef} id="training-input" className={errorPulse ? "error-pulse" : undefined} value={compositionDraft ?? source} maxLength={WORKSPACE_TEXT_LIMIT} onCompositionStart={() => { if (inputRevision === sessionRevision.current) composingRef.current = true; }} onCompositionEnd={(event) => { if (inputRevision !== sessionRevision.current || event.currentTarget !== textareaRef.current) return; composingRef.current = false; setCompositionDraft(null); updateSource(event.currentTarget.value); }} onChange={(event) => { if (inputRevision !== sessionRevision.current) return; if (composingRef.current || (event.nativeEvent as InputEvent).isComposing) setCompositionDraft(boundWorkspaceText(event.target.value)); else updateSource(event.target.value); }} onKeyDown={handleKeyDown} placeholder={t("trainingPlaceholder")} spellCheck={false} disabled={finished} autoFocus />
                {layout !== "english-qwerty" && <div className="academy-unicode-preview" style={{ fontFamily: fontStack, fontSize }}><span>Unicode preview</span><strong>{actual || "—"}</strong></div>}
              </div>
              <PracticeKeyStream expected={exercise.keys} actual={source} />
            </section>
          </div>

          {showKeyboard && <div className="training-keyboard academy-keyboard" aria-label={t("showCourseKeyboard")}>{keyboard.map((row, rowIndex) => <div className="training-keyboard-row" key={rowIndex}>{row.map((keyDefinition) => { const insertion = nextExpected?.key === keyDefinition.shiftKey ? keyDefinition.shiftKey : keyDefinition.key; const highlighted = nextExpected?.key === keyDefinition.key || nextExpected?.key === keyDefinition.shiftKey; return <button type="button" key={keyDefinition.key} className={`${keyDefinition.width ?? ""} ${highlighted ? "next" : ""}`} onClick={() => insertVirtualKey(insertion ?? keyDefinition.key)}><small>{keyDefinition.shiftLabel}</small><strong>{keyDefinition.label}</strong><span>{keyDefinition.key === " " ? t("space") : keyDefinition.key.toLocaleUpperCase()}</span></button>; })}</div>)}</div>}
          </>}
        </main>

        <aside className="academy-coach" aria-label="Live coach">
          <div className="academy-panel-title"><Gauge aria-hidden="true" /><span>Live coach</span></div>
          <div className="coach-score"><strong>{effectiveAccuracy}%</strong><span>accuracy</span><progress value={effectiveAccuracy} max="100" /></div>
          <div className="coach-metrics"><TrainingMetric label="WPM" value={String(wpm)} /><TrainingMetric label="KDPH" value={String(kdph)} /><TrainingMetric label="Correct" value={`${score.correctCharacters}/${score.expectedCharacters}`} /><TrainingMetric label={t("errors")} value={String(countedErrors)} /></div>
          <div className="coach-mastery"><span>Mastery contract</span><strong>{projectedMasteryPasses}/{exercise.requiredPasses} clean runs</strong><small>Each run needs {exercise.minimumAccuracy}% accuracy at {exercise.targetWpm} WPM recommended pace.</small></div>
          <details className="coach-settings"><summary><Settings2 aria-hidden="true" /> Session controls</summary><label>{t("backspacePolicy")}<select value={backspacePolicy} onChange={(event) => setBackspacePolicy(event.target.value as BackspacePolicy)}><option value="full">{t("fullBackspace")}</option><option value="current-word">{t("currentWordOnly")}</option><option value="disabled">{t("disableBackspace")}</option></select></label><label><input type="checkbox" checked={showKeyboard} onChange={(event) => setShowKeyboard(event.target.checked)} /> {t("showKeyboard")}</label><label><input type="checkbox" checked={soundOnError} onChange={(event) => setSoundOnError(event.target.checked)} /> Gentle error cue</label>{soundOnError && <Button size="sm" variant="outline" onClick={() => playTypingFeedback("preview")}><Volume2 aria-hidden="true" /> {t("testSound")}</Button>}<p className="coach-setting-note">Wrong keys always continue, stay marked red, and never block typing.</p><label>{t("fontSize")}<input type="range" min="18" max="36" step="2" value={fontSize} onChange={(event) => setFontSize(Number(event.target.value))} /></label></details>
          {source.length > 0 && weakKeys.length > 0 && <div className="coach-weak"><strong>{t("weakKeys")}</strong>{weakKeys.slice(0, 6).map((item) => <span key={item.key}><kbd>{item.key}</kbd><small>{item.errors}/{item.attempts} errors</small></span>)}</div>}
          <div className={finished ? lessonMastered ? "coach-status mastered" : "coach-status repeat" : "coach-status"}>{finished ? lessonMastered ? <><CheckCircle2 aria-hidden="true" /><strong>Lesson mastered</strong><span>All lessons remain available.</span></> : lessonPassed ? <><RotateCcw aria-hidden="true" /><strong>Clean run recorded</strong><span>Repeat once more for mastery.</span></> : <><AlertTriangle aria-hidden="true" /><strong>Accuracy gate missed</strong><span>Review errors and repeat.</span></> : <><Target aria-hidden="true" /><strong>Ready to train</strong><span>Start anywhere; mastery tracking stays active.</span></>}</div>
          <div className="academy-actions"><Button variant="outline" onClick={previousExercise} disabled={exerciseIndex === 0}><ChevronLeft aria-hidden="true" /> Previous</Button><Button variant="outline" onClick={resetSession}><RotateCcw aria-hidden="true" /> Reset</Button><Button onClick={nextExercise}>Next <ChevronRight aria-hidden="true" /></Button></div>
          {attemptSaveStatus === "persisted" && <p className="training-saved"><CheckCircle2 aria-hidden="true" /> {t("trainingSaved")}</p>}
          {attemptSaveStatus === "tab-only" && <p role="status">{t("trainingSavedForTab")}</p>}
          {attemptSaveStatus === "failed" && <p role="alert">{t("trainingSaveFailed")}</p>}
          <details className="academy-history-drawer">
            <summary><History aria-hidden="true" /> {t("attemptHistory")} <span>{layoutAttempts.length}</span></summary>
            {layoutAttempts.length === 0 ? <p>{t("noAttempts")}</p> : <><div className="academy-history-list">{layoutAttempts.slice(0, 6).map((attempt) => <div key={attempt.id}><span>{new Date(attempt.completedAt).toLocaleDateString(language === "hi" ? "hi-IN" : "en-IN")}</span><strong>{attempt.accuracy}% · {attempt.wpm} WPM</strong></div>)}</div><Button size="sm" variant="danger" onClick={() => void clearHistory()}><Trash2 aria-hidden="true" /> {t("clearHistory")}</Button></>}
          </details>
        </aside>
      </div>
    </section>
  );
}

function CourseOrientation({ stageLabels, stageIds }: { readonly stageLabels: Record<CurriculumStageId, string>; readonly stageIds: readonly CurriculumStageId[] }) {
  const fingerZones = [
    ["Left little", "1 Q A Z"], ["Left ring", "2 W S X"], ["Left middle", "3 E D C"], ["Left index", "4 5 R T F G V B"],
    ["Right index", "6 7 Y U H J N M"], ["Right middle", "8 I K ,"], ["Right ring", "9 O L ."], ["Right little", "0 P [ ] ; ' / - = \\"],
  ] as const;
  return <section className="academy-orientation" aria-labelledby="course-method-title">
    <header><span>Course method</span><h2 id="course-method-title">Professional touch-typing orientation</h2><p>Learn one controlled movement at a time, return every finger to the home row, and progress only after an accurate clean run.</p></header>
    <div className="orientation-foundation">
      <article><strong>1. Posture and sight line</strong><p>Sit upright with relaxed shoulders, wrists neutral and feet supported. Keep your eyes on the source copy; do not chase the on-screen keyboard.</p></article>
      <article><strong>2. Home-row anchors</strong><p>Find the raised marks on F and J without looking. Rest both thumbs lightly over Space and return each finger after every keystroke.</p></article>
      <article><strong>3. Accuracy before speed</strong><p>Use the required finger even when another feels faster. Error sound, move-on-error and backspace policy can simulate your target exam.</p></article>
      <article><strong>4. Measured progression</strong><p>Complete the warm-up, control, application and checkpoint blocks. Accuracy gates record mastery but never lock lessons.</p></article>
    </div>
    <div className="orientation-fingers"><div><span>Left hand</span><strong>F is the left anchor</strong></div>{fingerZones.slice(0, 4).map(([finger, keys]) => <article key={finger}><span>{finger}</span><kbd>{keys}</kbd></article>)}<div><span>Right hand</span><strong>J is the right anchor</strong></div>{fingerZones.slice(4).map(([finger, keys]) => <article key={finger}><span>{finger}</span><kbd>{keys}</kbd></article>)}</div>
    <div className="orientation-route" style={{ gridTemplateColumns: `1.35fr repeat(${stageIds.length}, minmax(0, 1fr))` }}><strong>Recommended course route</strong>{stageIds.map((stageId, index) => <span key={stageId}><em>{index + 1}</em>{stageLabels[stageId]}</span>)}</div>
    <footer><strong>Exam habit:</strong> read the rules before every attempt. Recruitment duration, correction, font, layout and scoring rules can change; use the verified profile and confirm the current notice.</footer>
  </section>;
}

function TrainingMetric({ label, value }: { readonly label: string; readonly value: string }) {
  return <div className="training-metric"><span>{label}</span><strong>{value}</strong></div>;
}

function LessonTokenGuide({ exercise, layoutName }: { readonly exercise: ReturnType<typeof getCurriculumCourse>["stages"][number]["exercises"][number]; readonly layoutName: string }) {
  const pairs = exercise.drillBlocks.flatMap((block) => {
    const keys = block.keys.trim().split(/\s+/u);
    const targets = block.target.trim().split(/\s+/u);
    return keys.map((key, index) => ({ key, target: targets[index] ?? "—" }));
  });
  const unique = pairs.filter((pair, index) => pairs.findIndex((candidate) => candidate.key === pair.key && candidate.target === pair.target) === index).slice(0, 12);
  return <section className="academy-token-guide" aria-label="Physical key to Hindi guide"><div><strong>How this layout works</strong><span>{layoutName} uses physical key sequences—not a display font. Press each sequence exactly; output stays Unicode.</span></div><div>{unique.map((pair) => <span key={`${pair.key}-${pair.target}`}><kbd>{pair.key}</kbd><b>→</b><strong>{pair.target}</strong></span>)}</div></section>;
}

function PracticeKeyStream({ expected, actual }: { readonly expected: string; readonly actual: string }) {
  const expectedKeys = Array.from(expected);
  const actualKeys = Array.from(actual);
  const start = Math.max(0, actualKeys.length - 36);
  const end = Math.min(expectedKeys.length, Math.max(110, actualKeys.length + 74));
  return <div className="practice-key-stream" aria-label="Live typed key accuracy">
    <div><strong>Live key accuracy</strong><span><i className="correct" /> correct <i className="wrong" /> wrong <i className="current" /> next</span></div>
    <code>{start > 0 && <em>…</em>}{expectedKeys.slice(start, end).map((expectedKey, offset) => {
      const index = start + offset;
      const typedKey = actualKeys[index];
      const state = typedKey === undefined ? index === actualKeys.length ? "current" : "pending" : typedKey === expectedKey ? "correct" : "wrong";
      const shown = state === "wrong" ? typedKey : expectedKey;
      return <span className={state} title={state === "wrong" ? `Expected ${JSON.stringify(expectedKey)}` : undefined} key={`${index}-${expectedKey}`}>{shown === " " ? "·" : shown === "\n" ? "↵" : shown}</span>;
    })}{end < expectedKeys.length && <em>…</em>}</code>
  </div>;
}
