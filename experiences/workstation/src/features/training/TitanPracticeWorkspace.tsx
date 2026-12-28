import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CUSTOM_PASSAGE_LIMIT } from "@/application/workspace-input";
import { getAccountStorageScope, subscribeStorageScope } from "@/data/browser-storage";
import { clearTitanHistory, practiceMastery, readTitanHistory, saveTitanHistory, type PracticeHistoryEntry } from "@/data/repositories/titan-practice-history";
import { loadVocabulary, vocabularyFor } from "@/domain/training/apex-vocabulary";
import { listExamPapers, type ExamPaper } from "@/domain/training/exam-paper-catalog";
import { learningPassageKey, learningTopics, listLearningPassages, searchLearningPassages, type LearningPassage } from "@/domain/training/apex-passages";
import { getExamProfilesForLanguage } from "@/domain/training/exam-profiles";
import { analyzePracticeResult, customPracticeError, getCollectionWords, makeWordPrompt, practiceDurations, practiceLevels,
  practicePaperId, practiceReferenceMatchesLayout, practiceTime, practiceTokens, practiceWordCounts, splitPracticeGraphemes, timedPracticePaper, wordCollections,
  type PracticeArea, type PracticeLevel, type TestMode, type WordCollection } from "@/domain/training/titan-practice";
import { typingSourceToUnicode } from "@/domain/typing/typing-engine";
import { getDisplayFont, getTypingLayoutProfile, type ReadyTypingLayoutId, type UnicodeDisplayFontId } from "@/domain/typing/typing-profiles";
import { TitanPracticeRun, type PracticeRunConfig } from "./TitanPracticeRun";
import "./titan-practice.css";

const testModes: Record<TestMode, string> = { timed: "Timed test", "word-count": "Word-count test", paragraph: "Paragraph test", custom: "Custom passage", accuracy: "Accuracy practice" };
const areaNames: Record<PracticeArea, string> = { test: "Typing tests", words: "Word Practice", paragraphs: "Paragraph Practice" };
const tieredCollections: readonly WordCollection[] = ["common", "difficult", "examination", "office", "combinations", "vocabulary"];

function wordsWithRepeatedPairs(words: readonly string[]) {
  const targets = new Map<string, string[]>();
  for (const word of words.slice(0, 80)) {
    const units = splitPracticeGraphemes(word);
    for (const pair of new Set(units.slice(1).map((unit, index) => units[index] + unit))) {
      const matches = targets.get(pair) ?? [];
      matches.push(word);
      targets.set(pair, matches);
    }
  }
  return [...new Set([...targets.values()].filter(group => group.length >= 2).sort((a, b) => b.length - a.length).flat())];
}

export function TitanPracticeWorkspace(props: { readonly area: PracticeArea; readonly layout: ReadyTypingLayoutId; readonly displayFont: UnicodeDisplayFontId }) {
  const scope = useSyncExternalStore(subscribeStorageScope, getAccountStorageScope);
  return <PracticeWorkspace key={`${scope}:${props.area}:${props.layout}`} {...props} scope={scope} />;
}

function PracticeWorkspace({ area, layout, displayFont, scope }: {
  readonly area: PracticeArea; readonly layout: ReadyTypingLayoutId; readonly displayFont: UnicodeDisplayFontId; readonly scope: string;
}) {
  const profile = getTypingLayoutProfile(layout);
  const language = profile.language;
  const [nativeHindi, setNativeHindi] = useState(language === "hi");
  const font = getDisplayFont(displayFont).cssStack;
  const [mode, setMode] = useState<TestMode>("timed");
  const [caretStyle, setCaretStyle] = useState<"highlight" | "underline">("highlight");
  const [duration, setDuration] = useState<number>(60);
  const [wordCount, setWordCount] = useState<number>(25);
  const [wordTiming, setWordTiming] = useState(false);
  const [collection, setCollection] = useState<WordCollection>("common");
  const [vocabulary, setVocabulary] = useState<Awaited<ReturnType<typeof loadVocabulary>> | "unavailable" | null>(null);
  const [level, setLevel] = useState<PracticeLevel>("standard");
  const [order, setOrder] = useState<"seeded" | "sequential">("seeded");
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 2 ** 32));
  const [custom, setCustom] = useState("");
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState("");
  const [difficulty, setDifficulty] = useState("");
  const [length, setLength] = useState("");
  const [familiarity, setFamiliarity] = useState("");
  const [passageSource, setPassageSource] = useState<"original" | "topics" | "custom">("original");
  const baselineProfile = language === "en" ? "general-english" : "general-hindi";
  const [pattern, setPattern] = useState(baselineProfile);
  const [selected, setSelected] = useState("");
  const [history, setHistory] = useState(() => readTitanHistory());
  const [notice, setNotice] = useState("");
  const [setupError, setSetupError] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [run, setRun] = useState<{ config: PracticeRunConfig; key: number } | null>(null);
  const surface = useRef<HTMLElement>(null);
  const runKey = run?.key;
  useLayoutEffect(() => {
    const pane = surface.current;
    if (runKey === undefined || !pane) return;
    // Stacked training layouts scroll the document instead of the practice pane.
    if (getComputedStyle(pane).overflowY === "visible") {
      pane.scrollIntoView({ block: "start", inline: "nearest", behavior: "instant" });
    } else {
      pane.scrollTop = 0;
    }
  }, [runKey]);
  useEffect(() => {
    if (runKey === undefined) return;
    const pane = surface.current;
    const viewport = window.visualViewport;
    let frame = 0;
    const adjustEditor = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const editor = document.activeElement;
        if (!pane || !(editor instanceof HTMLTextAreaElement) || !editor.matches(".titan-editor") || !pane.contains(editor)) return;
        const paneBounds = pane.getBoundingClientRect();
        const editorBounds = editor.getBoundingClientRect();
        const header = pane.querySelector<HTMLElement>(".titan-desk > .titan-desk-header");
        const viewportTop = viewport?.offsetTop ?? 0;
        const covered = header && getComputedStyle(header).position === "sticky" ? header.getBoundingClientRect().bottom : paneBounds.top;
        const top = Math.max(paneBounds.top, covered, viewportTop) + 4;
        const bottom = Math.min(paneBounds.bottom, viewportTop + (viewport?.height ?? window.innerHeight)) - 4;
        if (top >= bottom) return;
        if (editorBounds.top < top || editorBounds.height > bottom - top) pane.scrollTop += editorBounds.top - top;
        else if (editorBounds.bottom > bottom) pane.scrollTop += editorBounds.bottom - bottom;
      });
    };
    window.addEventListener("resize", adjustEditor);
    viewport?.addEventListener("resize", adjustEditor);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", adjustEditor);
      viewport?.removeEventListener("resize", adjustEditor);
    };
  }, [runKey]);
  const method = nativeHindi ? "native-hi" : layout;
  const methodName = nativeHindi ? "System keyboard" : profile.name;
  useEffect(() => {
    if (collection !== "vocabulary" || vocabulary !== null) return;
    let alive = true;
    void loadVocabulary(language).then(bank => { if (alive) setVocabulary(bank); }, () => { if (alive) setVocabulary("unavailable"); });
    return () => { alive = false; };
  }, [collection, language, vocabulary]);

  const originals = useMemo(() => listExamPapers(baselineProfile), [baselineProfile]);
  const patterns = useMemo(() => getExamProfilesForLanguage(language).filter(item => listExamPapers(item.id).length > 0), [language]);
  const methodHistory = useMemo(() => history.filter(item => item.language === language && item.layout === method), [history, language, method]);
  const attempted = useMemo(() => new Set(methodHistory.flatMap(item => item.papers)), [methodHistory]);
  const languageHistory = useMemo(() => history.filter(item => item.language === language), [history, language]);
  const seenPapers = useMemo(() => new Set(languageHistory.flatMap(item => item.papers)), [languageHistory]);
  const seenTopics = useMemo(() => {
    return new Set([
      ...languageHistory.flatMap(item => item.sourceTopics ?? []),
      ...originals.filter(paper => seenPapers.has(practicePaperId(paper))).flatMap(paper => paper.provenance.sourceTopicIds),
      ...(run?.config.papers[0]?.sourceTopics ?? []),
    ]);
  }, [languageHistory, originals, run, seenPapers]);
  const mastery = useMemo(() => practiceMastery(history, language, method), [history, language, method]);
  const paperChoices = useMemo(() => listExamPapers(pattern, {
    query, topic: topic ? topic as ExamPaper["topic"] : undefined, difficulty: difficulty ? difficulty as ExamPaper["difficulty"] : undefined,
  }).filter(paper => {
    if (familiarity && attempted.has(practicePaperId(paper)) !== (familiarity === "attempted")) return false;
    if (length === "short") return paper.wordCount <= 200;
    if (length === "medium") return paper.wordCount > 200 && paper.wordCount <= 400;
    if (length === "full") return paper.wordCount > 400;
    return true;
  }), [attempted, difficulty, familiarity, length, pattern, query, topic]);
  const selection = paperChoices.find(paper => paper.id === selected) ?? paperChoices[0];
  const useTopicLibrary = area === "paragraphs" && passageSource === "topics";
  const learningChoices = useMemo(() => {
    if (!useTopicLibrary) return [];
    const candidates = listLearningPassages(language, method, "practice").filter(passage =>
      (!topic || passage.topic === topic) && (!difficulty || passage.difficulty === difficulty)
      && (!familiarity || attempted.has(learningPassageKey(passage)) === (familiarity === "attempted")));
    return searchLearningPassages(candidates, query);
  }, [attempted, difficulty, familiarity, language, method, query, topic, useTopicLibrary]);
  const learningSelection = learningChoices.find(paper => paper.id === selected) ?? learningChoices[0];
  const unseen = run && listLearningPassages(language, method, "transfer").find(paper =>
    !seenPapers.has(learningPassageKey(paper)) && !seenTopics.has(paper.topic));
  const isWords = area === "words" || (area === "test" && mode === "word-count");
  const isCustom = (area === "test" && mode === "custom") || (area === "paragraphs" && passageSource === "custom") || (area === "words" && collection === "custom");
  const isTimed = (area === "test" && mode === "timed") || (area === "words" && wordTiming);
  const error = isCustom ? customPracticeError(custom, isWords) : null;
  const priorMistakes = mastery.filter(item => item.last === "missed");
  const missedPairWords = useMemo(() => collection === "mistake-combinations"
    ? wordsWithRepeatedPairs(mastery.filter(item => item.last === "missed").map(item => item.word)) : [], [collection, mastery]);
  const layoutWords = useMemo(() => {
    if (collection !== "layout" || nativeHindi) return [];
    if (layout === "bhashayantra-smart") return [...new Set(practiceTokens("mera naam aap ghar pani din kaam samay raat school koshish duniya bharat kitab").map(
      keys => typingSourceToUnicode(keys, layout).output.trim()).filter(word => /^\p{Script=Devanagari}+$/u.test(word)))];
    const words = [...new Set([...getCollectionWords(language, "combinations", level), ...getCollectionWords(language, "examination", level)])];
    return language === "en" ? words : words.filter(word => practiceReferenceMatchesLayout(word, layout));
  }, [collection, language, layout, level, nativeHindi]);
  const vocabularyWords = useMemo(() => vocabulary && vocabulary !== "unavailable" && collection === "vocabulary" ? vocabularyFor(vocabulary, level, method) : [],
    [collection, level, method, vocabulary]);

  function start(config: PracticeRunConfig) {
    setSetupError("");
    if (!config.reference.trim()) return;
    const reference = config.reference.replace(/\r\n?/gu, "\n").normalize("NFC");
    if (language === "hi" && !nativeHindi && layout !== "bhashayantra-smart" && !practiceReferenceMatchesLayout(reference, layout)) {
      setSetupError("This reference cannot be entered exactly with the selected layout. Choose another reference or use the system Hindi keyboard.");
      return;
    }
    setNotice("");
    setRun(previous => ({ config: { ...config, reference }, key: (previous?.key ?? 0) + 1 }));
  }

  function openPaper(paper: ExamPaper, timed: boolean) {
    const material = timed ? timedPracticePaper(paper, originals) : { reference: paper.text, papers: [{ id: practicePaperId(paper), startWord: 0, sourceTopics: paper.provenance.sourceTopicIds }] };
    start({ ...material, area, title: paper.title, duration: timed ? duration : null, privateReference: false, retryWords: [] });
  }

  function openLearningPassage(paper: LearningPassage) {
    start({ reference: paper.text, area: "paragraphs", title: paper.use === "transfer" ? `Transfer assessment · ${paper.title}` : paper.title,
      duration: null, privateReference: false, retryWords: [], papers: [{ id: learningPassageKey(paper), startWord: 0, sourceTopics: [paper.topic],
        purpose: paper.use === "transfer" ? "transfer" : undefined }] });
  }

  function openWords(nextLevel = level) {
    const chosen = area === "words" ? collection : "common";
    const previousWords = chosen === "mistake-combinations" ? missedPairWords : priorMistakes.map(item => item.word).slice(0, 40);
    const reviewing = chosen === "mistakes" || chosen === "mistake-combinations";
    const words = reviewing ? previousWords.slice(0, 40) : chosen === "custom" ? practiceTokens(custom)
      : chosen === "layout" ? layoutWords : chosen === "vocabulary" ? vocabulary && vocabulary !== "unavailable" ? vocabularyFor(vocabulary, nextLevel, method) : []
        : getCollectionWords(language, chosen, nextLevel);
    const reference = makeWordPrompt(words, isTimed ? 3200 : wordCount, order, seed);
    start({ reference, area, title: area === "test" ? "Word-count test" : wordCollections[chosen], duration: isTimed ? duration : null,
      wordCountTarget: isTimed ? undefined : practiceTokens(reference).length, privateReference: chosen === "custom", papers: [],
      retryWords: reviewing ? [...new Set(practiceTokens(reference))] : [], level: nextLevel });
  }

  function launch() {
    if (error) return;
    if (isWords) { openWords(); return; }
    if (isCustom) {
      start({ area, title: "Private custom passage", reference: custom.trim(), duration: null, privateReference: true, papers: [], retryWords: [] });
      return;
    }
    if (useTopicLibrary) { if (learningSelection) openLearningPassage(learningSelection); return; }
    if (selection) openPaper(selection, isTimed);
  }

  function drill(words: readonly string[]) {
    const privateReference = run?.config.privateReference ?? false;
    const reference = [...words, ...words].join(" ");
    start({ area: "words", title: "Mistake practice", reference, duration: null, wordCountTarget: words.length * 2,
      privateReference, papers: [], retryWords: [...words] });
  }

  const recordScore = useCallback((config: PracticeRunConfig, result: { elapsedMs: number }, score: ReturnType<typeof analyzePracticeResult>) => {
    const review = score.review;
    const estimated = review.strategy === "bounded-lookahead";
    const lastReached = review.rows.reduce((last, row) => row.kind === "unreached" ? last : Math.max(last, row.referenceIndex ?? -1), -1);
    const missed = config.privateReference || estimated ? [] : review.mistakeWords.filter(word => word.length <= 120).slice(0, 40);
    const recovered = config.privateReference || estimated ? [] : config.retryWords.filter(word => word.length <= 120 && !review.mistakeWords.includes(word)
      && review.rows.some(row => row.kind === "correct" && row.reference === word)).slice(0, 40);
    const reachedPapers = config.papers.filter(paper => paper.startWord <= lastReached);
    const transfer = reachedPapers.find(paper => paper.purpose === "transfer");
    const purpose = transfer ? (seenPapers.has(transfer.id) ? "repeat-transfer" : "transfer") : config.retryWords.length ? "repeat-words" : undefined;
    const at = Date.now();
    const entry: PracticeHistoryEntry = { id: globalThis.crypto?.randomUUID?.() ?? `practice-${at}-${Math.random().toString(36).slice(2)}`,
      at, area: config.area, language, layout: method, title: config.title, elapsedMs: result.elapsedMs, accuracy: score.accuracy, correctWpm: score.correctWpm,
      policy: score.policy, estimated, purpose,
      papers: reachedPapers.map(paper => paper.id), sourceTopics: [...new Set(reachedPapers.flatMap(paper => paper.sourceTopics))], missed, recovered };
    const saved = saveTitanHistory(entry, scope);
    if (!saved) return;
    setHistory(saved.history);
    setNotice(saved.persisted ? "Saved to practice history." : "Storage is full or unavailable. This result is saved only in this tab.");
  }, [language, method, scope, seenPapers]);

  const nextLevel = run?.config.level ? practiceLevels[practiceLevels.indexOf(run.config.level) + 1] : undefined;
  const unavailableWords = isWords && area === "words" && ((collection === "mistakes" && !priorMistakes.length)
    || (collection === "layout" && !layoutWords.length) || (collection === "mistake-combinations" && !missedPairWords.length)
    || (collection === "vocabulary" && !vocabularyWords.length));
  const emptyWordReason = collection === "mistakes" ? "Complete an original word or passage session to collect mistakes for this input method."
    : collection === "mistake-combinations" ? "This input method needs two missed words that share a letter pair."
      : collection === "layout" ? "Choose Layout keys to use the selected keyboard."
        : vocabulary === "unavailable" ? "Extended vocabulary could not load. Choose another collection or reload the workspace."
          : !vocabulary ? "Loading extended vocabulary…" : "Use system Hindi or a keyboard with verified word mappings for this collection.";
  return <section ref={surface} className="titan-workspace" aria-label={areaNames[area]} data-reference-caret={caretStyle}>
    <div className="titan-content">
      {notice && <p className="titan-status" role="status">{notice}</p>}
      {!run ? <>
        <header className="titan-heading"><h1>{areaNames[area]}</h1><p>{language === "en" ? methodName : `Hindi · ${methodName}`}</p></header>
        <section className="titan-panel titan-setup" aria-label="Practice setup" onChange={() => setSetupError("")}>
          <div className="titan-fields">
            {area === "test" && <label>Test mode<select value={mode} onChange={event => setMode(event.target.value as TestMode)}>{Object.entries(testModes).map(([value, title]) => <option value={value} key={value}>{title}</option>)}</select></label>}
            <label>Reference caret<select value={caretStyle} onChange={event => setCaretStyle(event.target.value as typeof caretStyle)}><option value="highlight">Highlight</option><option value="underline">Underline</option></select></label>
            {language === "hi" && <label>Hindi input method<select value={nativeHindi ? "native" : "layout"} onChange={event => { setNativeHindi(event.target.value === "native"); setConfirmClear(false); }}>
              <option value="native">System Hindi keyboard or IME</option><option value="layout">{profile.name} layout keys</option>
            </select></label>}
            {isTimed && <label>Duration<select value={duration} onChange={event => setDuration(Number(event.target.value))}>
              {practiceDurations.map(seconds => <option value={seconds} key={seconds}>{seconds < 60 ? `${seconds} seconds` : `${seconds / 60} ${seconds === 60 ? "minute" : "minutes"}`}</option>)}
            </select></label>}
            {area === "words" && <>
              <label>Word collection<select value={collection} onChange={event => setCollection(event.target.value as WordCollection)}>{Object.entries(wordCollections).map(([value, title]) => <option key={value} value={value}>{title}</option>)}</select></label>
              <label>Session length<select value={wordTiming ? "timed" : "words"} onChange={event => setWordTiming(event.target.value === "timed")}><option value="words">Word count</option><option value="timed">Timed</option></select></label>
            </>}
            {isWords && <>
              {!isTimed && <label>Word count<select value={wordCount} onChange={event => setWordCount(Number(event.target.value))}>{practiceWordCounts.map(value => <option value={value} key={value}>{value}</option>)}</select></label>}
              <label>Order<select value={order} onChange={event => setOrder(event.target.value as typeof order)}><option value="seeded">Seeded shuffle</option><option value="sequential">Sequential</option></select></label>
              {order === "seeded" && <label>Shuffle seed<input type="number" min={0} max={4294967295} value={seed} onChange={event => setSeed(Math.max(0, Math.min(4294967295, Math.trunc(Number(event.target.value) || 0))))} /></label>}
              {(area === "test" || tieredCollections.includes(collection)) && <label>Difficulty<select value={level} onChange={event => setLevel(event.target.value as PracticeLevel)}>{practiceLevels.map(value => <option key={value} value={value}>{value}</option>)}</select></label>}
            </>}
            {area === "paragraphs" && <label>Passage source<select value={passageSource} onChange={event => { setPassageSource(event.target.value as typeof passageSource); setSelected(""); setTopic(""); }}><option value="original">Original library</option><option value="topics">Topic library</option><option value="custom">Private custom passage</option></select></label>}
          </div>
          {language === "hi" && !nativeHindi && <small>{profile.coverageNote}</small>}
          {isCustom && <div className="titan-custom"><label htmlFor="titan-custom-text">{isWords ? "Custom words" : "Custom passage text"}</label>
            <textarea id="titan-custom-text" value={custom} onChange={event => setCustom(event.target.value)} maxLength={CUSTOM_PASSAGE_LIMIT}
              placeholder={isWords ? "Separate words with spaces or new lines" : "Enter the text you want to type"} aria-describedby="titan-custom-note" />
            <small id="titan-custom-note">Custom text stays in this session.</small></div>}
          {!isWords && !isCustom && <div className="titan-fields titan-catalog">
            <label>Search passages<input type="search" value={query} onChange={event => setQuery(event.target.value)} maxLength={120} /></label>
            <label>Topic<select value={topic} onChange={event => setTopic(event.target.value)}><option value="">All topics</option>{useTopicLibrary
              ? Object.entries(learningTopics).map(([id, label]) => <option key={id} value={id}>{label}</option>)
              : originals.filter(paper => paper.length === "short").map(paper => <option key={paper.topic} value={paper.topic}>{paper.topicLabel}</option>)}</select></label>
            <label>Difficulty<select value={difficulty} onChange={event => setDifficulty(event.target.value)}><option value="">All levels</option>{practiceLevels.map(value => <option key={value} value={value}>{value}</option>)}</select></label>
            {!useTopicLibrary && <label>Word-count range<select value={length} onChange={event => setLength(event.target.value)}><option value="">All lengths</option><option value="short">Up to 200 words</option><option value="medium">201–400 words</option><option value="full">Over 400 words</option></select></label>}
            {!useTopicLibrary && <label>Exam suitability<select value={pattern} onChange={event => { setPattern(event.target.value); setSelected(""); }}>{patterns.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
            <label>Attempted passages<select value={familiarity} onChange={event => setFamiliarity(event.target.value)}><option value="">All passages</option><option value="unseen">Unattempted</option><option value="attempted">Previously attempted</option></select></label>
            <label className="titan-passage-select">Passage<select value={(useTopicLibrary ? learningSelection : selection)?.id ?? ""} onChange={event => setSelected(event.target.value)} disabled={useTopicLibrary ? !learningSelection : !selection}>
              {!(useTopicLibrary ? learningSelection : selection) && <option value="">No matches</option>}
              {useTopicLibrary ? learningChoices.map(paper => <option key={paper.id} value={paper.id}>{paper.title} · {paper.stats.words} words</option>)
                : paperChoices.map(paper => <option key={paper.id} value={paper.id}>{paper.title} · {paper.wordCount} words</option>)}
            </select></label>
          </div>}
          {!isWords && !isCustom && <small>{useTopicLibrary ? "Original topic passages. Unseen assessments use a separate set." : "Original practice passages. Exam patterns organise the catalog."}</small>}
          {mode === "accuracy" && area === "test" && <p>Correct errors at your own pace. Accuracy leads the result.</p>}
          {area === "words" && collection === "vocabulary" && <small>{vocabularyWords.length > 0 && `${vocabularyWords.length.toLocaleString()} entries for this level and keyboard. `}<a href={`/workstation/licenses/vocabulary-${language}.html`}>Source credits</a> · <a href="/workstation/licenses/cc-by-sa-4.html">CC BY-SA 4.0</a></small>}
          {setupError && <p className="titan-status" role="alert">{setupError}</p>}
          {unavailableWords && <p className="titan-status" role="status">{emptyWordReason}</p>}
          {isCustom && error && custom.length > 0 && <p className="titan-status" role="alert">{error}</p>}
          <div className="titan-actions"><button type="button" className="titan-primary" onClick={launch}
            disabled={Boolean(error) || unavailableWords || (!isWords && !isCustom && !(useTopicLibrary ? learningSelection : selection))}>Start practice</button></div>
        </section>
      </> : <TitanPracticeRun key={run.key} config={run.config} layout={layout} language={language} nativeHindi={nativeHindi} font={font}
        onBack={() => { setRun(null); setSetupError(""); }} onScore={recordScore} onDrill={drill}
        onUnseen={unseen ? () => openLearningPassage(unseen) : undefined}
        onAdvance={nextLevel && isWords && (area === "test" || tieredCollections.includes(collection)) ? () => { setLevel(nextLevel); openWords(nextLevel); } : undefined} />}
      {run && setupError && <p className="titan-status" role="alert">{setupError}</p>}
      <details className="titan-panel titan-history">
        <summary>Practice history <span>{methodHistory.length} {methodHistory.length === 1 ? "session" : "sessions"}</span></summary>
        {methodHistory.length ? <>
          <ul>{methodHistory.slice(0, 20).map(row => <li key={row.id}><strong>{row.title}</strong><span>{row.purpose === "transfer" ? "First assessment" : row.purpose === "repeat-transfer" ? "Repeat assessment" : row.purpose === "repeat-words" ? "Repeated words" : methodName} · {practiceTime(row.elapsedMs / 1000)}</span><span>{row.estimated ? "Estimate · " : ""}{row.accuracy === null ? "—" : `${row.accuracy}%`} · {row.correctWpm ?? "—"} WPM</span></li>)}</ul>
          {methodHistory.length > 20 && <p>Showing the 20 most recent sessions for this input method.</p>}
          {confirmClear ? <div className="titan-actions">Clear practice history for this input method? <button type="button" onClick={() => { const cleared = clearTitanHistory(scope, language, method); if (getAccountStorageScope() === scope) setHistory(readTitanHistory()); setNotice(cleared ? "Practice history cleared." : "Could not persist the history change."); setConfirmClear(false); }}>Clear history</button><button type="button" onClick={() => setConfirmClear(false)}>Keep history</button></div>
            : <button type="button" onClick={() => setConfirmClear(true)}>Clear practice history</button>}
        </> : <p>No finished sessions for this input method.</p>}
        {mastery.length > 0 && <section className="titan-mastery"><h3>Mistake practice progress</h3><ul>{mastery.slice(0, 20).map(item => <li key={item.word}><strong lang={language}>{item.word}</strong><span>Mistake in {item.misses} {item.misses === 1 ? "session" : "sessions"}</span><span>Correct in {item.correct} {item.correct === 1 ? "drill" : "drills"}{item.delayedRepeat && <> · Correct again after a day</>}</span></li>)}</ul></section>}
      </details>
    </div>
  </section>;
}
