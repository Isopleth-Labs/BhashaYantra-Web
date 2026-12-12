import { lazy, Suspense, useEffect, useEffectEvent, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, ClipboardList, Clock3, Download, FileSpreadsheet, FileText, LibraryBig } from "lucide-react";

import { downloadBrowserBlob } from "@/application/browser-files";
import { readTypingEventTime } from "@/application/session-clock";
import { getAccountStorageScope } from "@/data/browser-storage";
import { readOfficeProgress, saveOfficeProgress } from "@/data/repositories/office-progress";
import { scoreDataEntry, type DataEntryScore, type OfficeAcademyLesson } from "@/domain/office/office-academy";
import { OFFICE_LEARNING_PHASES, OFFICE_PROFESSIONAL_ACADEMY, officeLessonGuide } from "@/domain/office/office-professional-curriculum";
import { assessOfficeExcel, assessOfficeWord, type OfficeAssessmentScore } from "@/domain/office/office-pro-assessment";
import { createOfficeAttempt, type OfficeAttemptResult } from "@/domain/office/office-pro-attempt";
import { OFFICE_EXCEL_TIMED_PAPERS, OFFICE_WORD_TIMED_PAPERS } from "@/domain/office/office-pro-papers";
import { createOfficeWorkbook, officeCellInput, officeDateSerial, parseOfficeAddress, setOfficeCells, setOfficeFormat, type OfficeWorkbook } from "@/domain/office/spreadsheet";
import { createWordDocument, type WordDocumentSnapshot } from "@/domain/office/word-pro-model";
import { getDisplayFont, getTypingLayoutProfile, type ReadyTypingLayoutId, type UnicodeDisplayFontId } from "@/domain/typing/typing-profiles";
import type { OfficeDataEntryState } from "./OfficeProDataEntry";

import "./office-pro.css";

const loadWord = () => import("./OfficeProWordEditor");
const loadExcel = () => import("./OfficeProSheetEditor");
const loadDataEntry = () => import("./OfficeProDataEntry");
const WordEditor = lazy(() => loadWord().then(module => ({ default: module.OfficeProWordEditor })));
const ExcelEditor = lazy(() => loadExcel().then(module => ({ default: module.OfficeProSheetRun })));
const DataEntryEditor = lazy(() => loadDataEntry().then(module => ({ default: module.OfficeProDataEntry })));

type Track = OfficeAcademyLesson["track"];
export type OfficeStart = { readonly track: Track; readonly catalog: "academy" | "papers" };
type Work = { readonly track: "word"; readonly document: WordDocumentSnapshot }
  | { readonly track: "excel"; readonly workbook: OfficeWorkbook }
  | { readonly track: "data"; readonly entry: OfficeDataEntryState };
type Score = OfficeAssessmentScore | DataEntryScore | null;
type Attempt = ReturnType<typeof createOfficeAttempt<Work, Score>>;
type Result = OfficeAttemptResult<Work, Score>;

interface Run {
  readonly attempt: Attempt;
  readonly scope: string;
  readonly task: OfficeAcademyLesson | null;
  readonly initial: Work;
  readonly title: string;
  readonly id: string;
}

const TRACK = {
  word: { label: "Word", description: "Edit documents", icon: FileText, blank: "New document" },
  excel: { label: "Excel", description: "Build worksheets", icon: FileSpreadsheet, blank: "New workbook" },
  data: { label: "Data entry", description: "Enter office records", icon: ClipboardList, blank: "" },
} as const;
const PAPERS = { word: OFFICE_WORD_TIMED_PAPERS, excel: OFFICE_EXCEL_TIMED_PAPERS, data: [] };
const RSSB_SOURCE = "https://rssb.rajasthan.gov.in/storage/guideline_item/1734006440.pdf";

function documentFont(run: Run, preference: UnicodeDisplayFontId): UnicodeDisplayFontId {
  return run.task?.track === "word" ? run.task.language === "hi" ? "nirmala-ui" : "segoe-ui" : preference;
}

function startingWork(track: Track, task: OfficeAcademyLesson | null): Work {
  if (track === "word") return { track, document: createWordDocument(task?.track === "word" ? task.starter.join("\n") : "") };
  if (track === "excel") {
    if (task?.track !== "excel") return { track, workbook: createOfficeWorkbook() };
    const workbook = createOfficeWorkbook([], task.starter.sheetName);
    const edits = Object.entries(task.starter.cells).flatMap(([address, value]) => {
      const location = parseOfficeAddress(address);
      return location ? [{ ...location, input: officeCellInput(value) }] : [];
    });
    return { track, workbook: setOfficeCells(workbook, workbook.sheets[0].id, edits) };
  }
  if (task?.track !== "data") throw new Error("A data entry exercise is required.");
  return { track, entry: { rows: task.rows.map(() => task.columns.map(() => "")), incorrectObserved: [], correctedFields: [] } };
}

function assessWork(task: OfficeAcademyLesson | null, work: Work, elapsedMs: number): Score {
  if (task?.track === "word" && work.track === "word") return assessOfficeWord(task, work.document);
  if (task?.track === "excel" && work.track === "excel") return assessOfficeExcel(task, work.workbook);
  if (task?.track === "data" && work.track === "data") {
    return scoreDataEntry(task, work.entry.rows, { elapsedMs, correctedFieldIds: new Set(work.entry.correctedFields) });
  }
  return null;
}

const formatTime = (seconds: number) => Math.floor(seconds / 60).toString().padStart(2, "0") + ":" + (seconds % 60).toString().padStart(2, "0");
const durationLabel = (seconds: number | undefined) => seconds ? Math.floor(seconds / 60) + " min" : "Untimed";

function Timer({ run, onExpire }: { readonly run: Run; readonly onExpire: (run: Run) => void }) {
  const expire = useEffectEvent(onExpire);
  const [time, setTime] = useState(() => run.attempt.read(readTypingEventTime()));
  useEffect(() => {
    function refresh() {
      const sample = run.attempt.read(readTypingEventTime());
      setTime(previous => previous.elapsedSeconds === sample.elapsedSeconds && previous.remainingSeconds === sample.remainingSeconds ? previous : sample);
      if (sample.expired) expire(run);
    }
    refresh();
    const timer = window.setInterval(refresh, 200);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [run]);
  return <div className="office-run-clock" data-urgent={time.remainingSeconds !== null && time.remainingSeconds <= 30 || undefined}>
    <Clock3 aria-hidden="true" /><div><span>{time.remainingSeconds === null ? "Elapsed" : "Time remaining"}</span>
      <strong role="timer" aria-label={time.remainingSeconds === null ? "Elapsed time" : "Time remaining"}>{formatTime(time.remainingSeconds ?? time.elapsedSeconds)}</strong>
    </div>
  </div>;
}

function TaskBrief({ task, forRun }: { readonly task: OfficeAcademyLesson; readonly forRun?: boolean }) {
  const points = task.track === "data" ? task.rows.length * task.columns.length : task.criteria.reduce((total, item) => total + item.points, 0);
  const guide = officeLessonGuide(task);
  return <details className="office-task-panel" open>
    <summary><ClipboardList aria-hidden="true" /><span>{task.track === "data" ? "Entry instructions" : "Task sheet"}</span><small>{points} points</small></summary>
    <ol>{task.instructions.map((instruction, index) => <li key={index}><span>{instruction}</span>
      {task.track !== "data" && <small aria-label={task.criteria[index].points + " points"}>{task.criteria[index].points}</small>}
    </li>)}</ol>
    {guide.steps.length > 0 && <details className="office-lesson-guide">
      <summary>Show guidance</summary>
      <ul>{guide.steps.map(step => <li key={step}>{step}</li>)}</ul>
    </details>}
    {forRun && <p className="office-task-note">Scores appear after submission.</p>}
  </details>;
}

function FileButton({ track, disabled, action }: { readonly track: Track; readonly disabled: boolean; readonly action: () => void }) {
  return <button type="button" className="office-button" onClick={action} disabled={disabled}><Download aria-hidden="true" />{track === "word" ? "Download DOCX" : "Download XLSX"}</button>;
}

export function OfficeEfficiencyWorkspace({ displayFont, layout, initial }: { readonly displayFont: UnicodeDisplayFontId; readonly layout: ReadyTypingLayoutId; readonly initial?: OfficeStart }) {
  const [track, setTrack] = useState<Track>(initial?.track ?? "word");
  const [catalog, setCatalog] = useState<OfficeStart["catalog"]>(initial?.catalog ?? "academy");
  const [selection, setSelection] = useState<OfficeAcademyLesson | null>(null);
  const [work, setWork] = useState<Work | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState("");
  const [storage, setStorage] = useState<"saved" | "session" | "stale" | null>(null);
  const runRef = useRef<Run | null>(null);
  const published = useRef<string | null>(null);
  const generation = useRef(0);
  const lifetime = useRef({ mounted: false });
  const heading = useRef<HTMLHeadingElement>(null);
  const screen = result ? "result" : work ? "active" : selection ? "briefing" : "catalog";

  useEffect(() => {
    const state = lifetime.current;
    state.mounted = true;
    return () => { state.mounted = false; };
  }, []);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [screen]);

  async function start(task: OfficeAcademyLesson | null = selection, selectedTrack: Track = track) {
    const actualTrack = task?.track ?? selectedTrack;
    const request = ++generation.current;
    setPreparing(true);
    setNotice("");
    try {
      if (actualTrack === "word") await loadWord();
      else if (actualTrack === "excel") await loadExcel();
      else await loadDataEntry();
      if (!lifetime.current.mounted || request !== generation.current) return;
      const starter = startingWork(actualTrack, task);
      const initial = starter.track === "word" ? { ...starter, document: {
        ...starter.document, language: task?.track === "word" ? task.language : getDisplayFont(displayFont).language,
      } } : starter;
      const id = crypto.randomUUID();
      const policyVersion = task?.policyVersion ?? "office-document/1";
      const attempt = createOfficeAttempt({ id, taskId: task?.id ?? "blank", policyVersion, durationSeconds: task?.durationSeconds ?? null },
        initial, readTypingEventTime(), (state, elapsedMs) => assessWork(task, state, elapsedMs));
      const opened = { id, attempt, scope: getAccountStorageScope(), task, initial, title: task?.title ?? (actualTrack === "word" ? "Untitled document" : "Untitled workbook") };
      runRef.current = opened;
      setRun(opened);
      published.current = null;
      setStorage(null);
      setExporting(false);
      setResult(null);
      setWork(initial);
    } catch {
      if (lifetime.current.mounted && request === generation.current) setNotice("The editor could not open. Try again.");
    } finally {
      if (lifetime.current.mounted && request === generation.current) setPreparing(false);
    }
  }

  function finish(run = runRef.current) {
    if (!run || run !== runRef.current || published.current === run.id || run.scope !== getAccountStorageScope()) return;
    const completed = run.attempt.finish(readTypingEventTime());
    published.current = run.id;
    setResult(completed);
    if (run.task && completed.score) {
      setStorage(saveOfficeProgress({
        attemptId: completed.id, taskId: completed.taskId, policyVersion: completed.policyVersion, elapsedMs: Math.round(completed.elapsedMs),
        points: completed.score.points, maximumPoints: completed.score.maximumPoints,
      }, run.scope));
    }
  }

  function edit(next: Work) {
    const run = runRef.current;
    if (!run || run.scope !== getAccountStorageScope() || published.current === run.id) return false;
    if (!run.attempt.replace(next, readTypingEventTime())) {
      finish(run);
      return false;
    }
    if (next.track === "data") setWork(next);
    return true;
  }

  function backToCatalog(newSelection: OfficeAcademyLesson | null = null) {
    generation.current++;
    runRef.current = null;
    setRun(null);
    setPreparing(false);
    setExporting(false);
    setWork(null);
    setResult(null);
    setNotice("");
    setSelection(newSelection);
    if (newSelection) {
      setTrack(newSelection.track);
      setCatalog("academy");
    }
  }

  async function exportFile() {
    const run = runRef.current;
    if (!run || run.scope !== getAccountStorageScope() || exporting) return;
    const request = generation.current;
    const snapshot = result?.state ?? run.attempt.getState();
    setExporting(true);
    setNotice("");
    try {
      let file: Blob;
      let suffix: string;
      if (snapshot.track === "word") {
        const { createOfficeDocx } = await import("@/application/office-word-export");
        const font = getDisplayFont(documentFont(run, displayFont)).name;
        file = await createOfficeDocx(snapshot.document, font);
        suffix = ".docx";
      } else {
        const { createOfficeXlsx } = await import("@/application/office-workbook-export");
        let workbook: OfficeWorkbook;
        if (snapshot.track === "excel") workbook = snapshot.workbook;
        else {
          if (run.task?.track !== "data") return;
          const { columns } = run.task;
          const records = snapshot.entry.rows.map(row => row.map((text, index) => {
            const kind = columns[index].kind;
            if (!text) return "";
            if (kind === "date" && officeDateSerial(text.trim()) !== undefined) return text.trim();
            if (kind === "number" && officeCellInput(text).type === "number") return Number(text);
            return "'" + text;
          }));
          workbook = createOfficeWorkbook([columns.map(column => "'" + column.label), ...records], "Records");
          columns.forEach((column, index) => {
            if (column.kind !== "number" || column.precision === undefined) return;
            workbook = setOfficeFormat(workbook, workbook.sheets[0].id, { top: 1, bottom: records.length, left: index, right: index },
              { numberFormat: "number", decimals: column.precision });
          });
        }
        file = await createOfficeXlsx(workbook);
        suffix = ".xlsx";
      }
      if (!lifetime.current.mounted || request !== generation.current || run.scope !== getAccountStorageScope()) return;
      const basename = run.title.replace(/[\u0000-\u001f<>:"/\\|?*]/gu, "-").slice(0, 100).trim() || "Office Skills";
      downloadBrowserBlob(file, basename + suffix);
      setNotice("Download requested.");
    } catch {
      if (lifetime.current.mounted && request === generation.current) setNotice("The file could not be prepared. Try the download again.");
    } finally {
      if (lifetime.current.mounted && request === generation.current) setExporting(false);
    }
  }

  const trackInfo = TRACK[track];
  const TrackIcon = trackInfo.icon;
  const lessons = catalog === "papers" && track !== "data" ? PAPERS[track] : OFFICE_PROFESSIONAL_ACADEMY[track];
  const lessonRows = screen === "catalog" ? lessons.map(task => ({ task, progress: readOfficeProgress(task.id, task.policyVersion) })) : [];
  const groups = catalog === "papers"
    ? [{ id: "papers", label: "Original practice papers", rows: lessonRows }]
    : OFFICE_LEARNING_PHASES.map(phase => ({ ...phase, rows: lessonRows.filter(({ task }) => officeLessonGuide(task).phase === phase.id) }));
  const progressCount = lessonRows.filter(item => item.progress).length;
  const currentGuide = selection ? officeLessonGuide(selection) : null;

  return <section className="office-pro" aria-label="Office Skills">
    {screen === "catalog" && <>
      <header className="office-pro-hero">
        <div><div className="office-pro-kicker"><LibraryBig aria-hidden="true" /> BhashaYantra Academy</div>
          <h1 ref={heading} tabIndex={-1}>Office Skills</h1>
          <p>Build documents, work with spreadsheets and practise entering office records.</p>
        </div>
        {track !== "data" && <button type="button" className="office-primary" disabled={preparing} onClick={() => void start(null, track)}><TrackIcon aria-hidden="true" /> {trackInfo.blank}</button>}
      </header>
      <div className="office-pro-track-switch" aria-label="Office skill track">
        {(Object.keys(TRACK) as Track[]).map(key => {
          const info = TRACK[key];
          return <button key={key} type="button" aria-pressed={track === key} onClick={() => { setTrack(key); setCatalog("academy"); }}>
            <span className="office-track-icon"><info.icon aria-hidden="true" /></span>
            <span><strong>{info.label}</strong><small>{info.description}</small></span>
            {track === key && <Check className="office-track-selected" aria-hidden="true" />}
          </button>;
        })}
      </div>
      <div className="office-pro-catalog">
        <header><div><h2>{track === "data" ? "Data entry exercises" : catalog === "academy" ? trackInfo.label + " Academy" : "Timed practice papers"}</h2>
          <p>{catalog === "papers" && track !== "data" ? "Original BhashaYantra training papers with a ten-minute timer." : "Start with foundations and work toward timed assignments."}</p></div>
          {track !== "data" && <div className="office-catalog-switch" aria-label="Office catalog">
            <button type="button" aria-pressed={catalog === "academy"} onClick={() => setCatalog("academy")}>Academy</button>
            <button type="button" aria-pressed={catalog === "papers"} onClick={() => setCatalog("papers")}>Timed papers</button>
          </div>}
        </header>
        {catalog === "academy" && <div className="office-curriculum-progress">
          <label htmlFor="office-curriculum-progress">{progressCount} of {lessons.length} exercises attempted</label>
          <progress id="office-curriculum-progress" value={progressCount} max={lessons.length} />
        </div>}
        {groups.filter(group => group.rows.length).map(group => <section className="office-learning-phase" key={group.id}>
          <h3>{group.label}</h3>
          <ol className="office-lesson-list">{group.rows.map(({ task, progress }, index) => <li key={task.id}>
            <button type="button" className="office-lesson" onClick={() => { setSelection(task); setNotice(""); }}>
              <span className="office-lesson-number" aria-label={(catalog === "papers" ? "Paper " : "Lesson ") + (index + 1)}>{String(index + 1).padStart(2, "0")}</span>
              <span className="office-lesson-name"><strong lang={task.track === "word" ? task.language : undefined}>{task.title}</strong>
                <small>{durationLabel(task.durationSeconds)}{progress ? " · Last " + progress.points + "/" + progress.maximumPoints : ""}</small>
              </span>
              <ArrowRight aria-hidden="true" />
            </button>
          </li>)}</ol>
        </section>)}
      </div>
    </>}
    {screen === "briefing" && selection && <>
      <button type="button" className="office-back" onClick={() => backToCatalog()}><ArrowLeft aria-hidden="true" /> All exercises</button>
      <header className="office-pro-paper-header">
        <div>
          <div className="office-pro-kicker"><TrackIcon aria-hidden="true" /> {selection.category === "exam-pattern" ? "Original exam-pattern practice" : trackInfo.label + " Academy"}</div>
          <h1 ref={heading} tabIndex={-1} lang={selection.track === "word" ? selection.language : undefined}>{selection.title}</h1>
          <p>{selection.durationSeconds ? durationLabel(selection.durationSeconds) + " · Timer starts when the editor opens." : "Untimed · Submit when you’re ready to see your score."}</p>
          {selection.track === "word" && selection.language === "hi" && <p>Use your system Hindi keyboard to enter Unicode text.</p>}
          {selection.policyVersion.startsWith("office-original-papers/") && <p>For official requirements, read the <a href={RSSB_SOURCE} target="_blank" rel="noreferrer">RSSB Phase II notice</a>.</p>}
        </div>
        <button type="button" className="office-primary" disabled={preparing} onClick={() => void start()}>{preparing ? "Opening…" : "Start exercise"} <ArrowRight aria-hidden="true" /></button>
      </header>
      {currentGuide && <section className="office-learning-objective">
        <h2>What you’ll practise</h2>
        <p>{currentGuide.objective}</p>
        <p>{currentGuide.explanation}</p>
        {currentGuide.prerequisites.length > 0 && <p>Suggested first: {OFFICE_PROFESSIONAL_ACADEMY[selection.track].filter(item => currentGuide.prerequisites.includes(item.id)).map(item => item.title).join(", ")}</p>}
      </section>}
      {currentGuide?.phase === "timed" ? <p className="office-assessment-note">The task sheet opens with the timer.</p> : <TaskBrief task={selection} />}
    </>}
    {screen === "active" && run && work && <>
      <header className="office-run-header">
        <div><div className="office-pro-kicker">{run.task ? run.task.category === "exam-pattern" ? "Exam-pattern practice" : trackInfo.label + " Academy" : "Office Skills"}</div>
          <h1 ref={heading} tabIndex={-1} lang={run.task?.track === "word" ? run.task.language : undefined}>{run.title}</h1></div>
        <div className="office-run-actions">
          <Timer key={run.id} run={run} onExpire={finish} />
          {run.task && <button type="button" className="office-primary" onClick={() => finish()}>Submit exercise <Check aria-hidden="true" /></button>}
          {!run.task && <button type="button" className="office-button" onClick={() => finish()}>Finish editing</button>}
        </div>
      </header>
      <div className="office-run-tools"><FileButton track={work.track} disabled={exporting} action={() => void exportFile()} />
        {work.track === "word" ? <>
          {run.task?.track === "word" && <span>Exercise: {run.task.language === "hi" ? "Hindi" : "English"}</span>}
          <span title={"Workstation typing preset: " + getTypingLayoutProfile(layout).name}>Word input: System keyboard / IME</span>
        </> : <span>{work.track === "excel" ? "Workbook · Local calculations" : "Records · Fictional training data"}</span>}</div>
      <div className={"office-run-grid" + (run.task && work.track !== "data" ? " office-run-with-tasks" : "")}>
        {run.task && <TaskBrief task={run.task} forRun />}
        <div className="office-work-surface">
          <Suspense fallback={<p role="status">Opening editor…</p>}>
            {work.track === "word" && run.initial.track === "word" && <WordEditor key={run.id} initial={run.initial.document}
              displayFont={documentFont(run, displayFont)}
              language={run.initial.document.language}
              onChange={readDocument => edit({ track: "word", get document() { return readDocument(); } })} />}
            {work.track === "excel" && <ExcelEditor key={run.id} initial={work.workbook} onCommit={workbook => edit({ track: "excel", workbook })} />}
            {work.track === "data" && run.task?.track === "data" && <DataEntryEditor key={run.id} lesson={run.task} state={work.entry} onChange={entry => edit({ track: "data", entry })} />}
          </Suspense>
        </div>
      </div>
    </>}
    {screen === "result" && run && result && <>
      <button type="button" className="office-back" onClick={() => backToCatalog()}><ArrowLeft aria-hidden="true" /> Back to Office Skills</button>
      <header className="office-pro-paper-header">
        <div><div className="office-pro-kicker"><Check aria-hidden="true" /> {result.finishReason === "time" ? "Time expired · Submitted" : "Session complete"}</div>
          <h1 ref={heading} tabIndex={-1} lang={run.task?.track === "word" ? run.task.language : undefined}>{run.title}</h1>
          <p>{formatTime(Math.floor(result.elapsedMs / 1000))} elapsed{run.task ? " · " + result.policyVersion : ""}</p>
        </div>
        {result.score && <div className="office-result-mark"><strong>{result.score.points}<small> / {result.score.maximumPoints}</small></strong><span>Points earned</span></div>}
      </header>
      {result.score && <div className="office-result-card">
        <h2>{result.state.track === "data" ? "Entry report" : "Assessment"}</h2>
        {"criteria" in result.score ? <ul className="office-criteria-results">
          {result.score.criteria.map(item => <li key={item.id}><div>{item.label}{item.feedback && <small>{item.feedback}</small>}</div><strong data-earned={item.awarded > 0}>{item.awarded} / {item.points}</strong></li>)}
        </ul> : <><dl className="office-data-metrics">
          <div><dt>Field accuracy</dt><dd>{result.score.fieldAccuracy}%</dd></div>
          <div><dt>Correct records</dt><dd>{result.score.correctRecords} / {result.score.totalRecords}</dd></div>
          <div><dt>Correct records/min</dt><dd>{result.score.correctRecordsPerMinute}</dd></div>
          <div><dt>Incorrect fields</dt><dd>{result.score.incorrectFields}</dd></div>
          <div><dt>Omitted fields</dt><dd>{result.score.omittedFields}</dd></div>
          <div><dt>Numeric precision</dt><dd>{result.score.numericFields ? result.score.numericPrecisionCorrect + " / " + result.score.numericFields : "—"}</dd></div>
          <div><dt>Corrected fields</dt><dd>{result.score.correctedFields}</dd></div>
        </dl>{run.task?.track === "data" && <DataReview lesson={run.task} score={result.score} />}</>}
        {storage === "session" && <p role="status">This score is available for the current tab.</p>}
      </div>}
      <footer className="office-result-actions">
        <FileButton track={result.state.track} disabled={exporting} action={() => void exportFile()} />
        {run.task && <button type="button" className="office-button" disabled={preparing} onClick={() => void start(run.task)}>Try again</button>}
        {run.task?.track === "data" && run.task.worksheet && <button type="button" className="office-primary" onClick={() => { if (run.task?.track === "data" && run.task.worksheet) backToCatalog(run.task.worksheet); }}>Continue in Excel <ArrowRight aria-hidden="true" /></button>}
      </footer>
    </>}
    <p className="office-notice" role="status">{notice}</p>
  </section>;
}

function DataReview({ lesson, score }: { readonly lesson: Extract<OfficeAcademyLesson, { track: "data" }>; readonly score: DataEntryScore }) {
  const unresolved = score.fields.filter(field => field.status !== "correct");
  if (unresolved.length === 0) return null;
  return <details className="office-lesson-guide office-field-review">
    <summary>Review {unresolved.length} fields</summary>
    <ul>{unresolved.map(({ id, rowIndex, columnIndex, status }) => <li key={id}>
      Record {rowIndex + 1} · {lesson.columns[columnIndex].label} · {status === "omitted" ? "Required field is empty"
        : status === "precision" ? "Check the number of decimal places" : "Value differs from the required entry"}
    </li>)}</ul>
  </details>;
}
