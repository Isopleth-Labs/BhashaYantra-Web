'use client';

import { useEffect, useRef, useState } from 'react';
import { grammarItems, grammarVerdict, transferItems, type GrammarItem, type LessonLanguage } from './grammar';
import KeyboardPanel from './keyboard-panel';
import { chooseReview, observeRecall, posterior, type RecallRecord } from './review';
import { readReview, saveRecall } from './review-store';
import { makeProblem, notationSets, parseNumericalAnswer, problemTopics, type Representation } from './science';
import styles from './training.module.css';

export type TrainingSection = 'grammar' | 'science' | 'keyboard' | 'adaptive';
export interface TrainingProps {
  section: TrainingSection;
  onPractice: (text: string, language?: LessonLanguage) => void;
  language?: LessonLanguage;
}

function AnswerForm({ item, onAnswer, disabled = false, submitLabel }: {
  item: GrammarItem; onAnswer: (answer: string) => void; disabled?: boolean; submitLabel?: string;
}) {
  const [answer, setAnswer] = useState('');
  return <form className={styles.body} onSubmit={event => {
    event.preventDefault();
    if (answer.trim() && !disabled) onAnswer(answer);
  }}>
    <p lang={item.language === 'hindi' ? 'hi' : 'en'}>{item.prompt}</p>
    {item.choices ? <fieldset disabled={disabled}><legend>Choose an answer</legend>
      {item.choices.map(choice => <label className={styles.choice} key={choice}>
        <input type="radio" name="training-answer" checked={answer === choice} onChange={() => setAnswer(choice)}/>
        {choice}</label>)}</fieldset>
      : <label>Your answer<input autoComplete="off" spellCheck={false} maxLength={500} value={answer}
        disabled={disabled} onChange={event => setAnswer(event.currentTarget.value)} /></label>}
    <button type="submit" className={styles.action} disabled={!answer.trim() || disabled}>
      {submitLabel ?? (item.selfReview ? 'Compare with examples' : 'Check answer')}
    </button>
  </form>;
}

function Feedback({ item, verdict }: { item: GrammarItem; verdict: ReturnType<typeof grammarVerdict> }) {
  return <div role="status" className={styles.feedback}>
    <strong>{verdict === 'self-review' ? 'Compare your construction' : verdict === 'correct' ? 'Correct' : 'Review this form'}</strong>
    {verdict !== 'correct' && <p>{item.answers.join(' / ')}</p>}
    <p>{item.explanation}</p>
  </div>;
}

function Grammar({language, onPractice}: Required<Pick<TrainingProps,'language'|'onPractice'>>) {
  const items = grammarItems.filter(item => item.language === language);
  const [advanced, setAdvanced] = useState(false);
  const level = advanced ? items.filter(item => item.advanced) : items;
  const topics = [...new Set(level.map(item => item.kind))];
  const [topic, setTopic] = useState<string>('');
  const bank = topic ? level.filter(item => item.kind === topic) : level;
  const [index,setIndex] = useState(0);
  const [verdict,setVerdict] = useState<ReturnType<typeof grammarVerdict> | null>(null);
  const item = bank[index];
  function change(next: number) { setIndex(next); setVerdict(null); }
  return <div className={styles.body}>
    <div className={styles.row}>
      <label>Level<select value={advanced ? 'advanced' : 'all'} onChange={event => {
        setAdvanced(event.currentTarget.value === 'advanced');
        setTopic('');
        change(0);
      }}><option value="all">All levels</option><option value="advanced">Advanced</option></select></label>
      <label>Grammar topic<select value={topic} onChange={event => {
        setTopic(event.currentTarget.value);
        change(0);
      }}>
        <option value="">All topics</option>
        {topics.map(kind => <option key={kind}>{kind}</option>)}
      </select></label>
      <label>Grammar exercise<select value={index} onChange={event => change(Number(event.currentTarget.value))}>
        {bank.map((entry, i) => <option key={entry.id} value={i}>{entry.kind} · {i + 1}</option>)}
      </select></label>
    </div>
    <AnswerForm item={item} key={item.id} disabled={!!verdict} onAnswer={answer => setVerdict(grammarVerdict(item,answer))}/>
    {verdict && <Feedback item={item} verdict={verdict}/>}
    <div className={styles.row}>
      <button onClick={() => change((index + 1) % bank.length)}>Next exercise</button>
      <button onClick={() => onPractice(item.passage, language)}>Transcribe sentence</button>
    </div>
  </div>;
}

function Science({onPractice}: Pick<TrainingProps,'onPractice'>) {
  const [mode, setMode] = useState('notation');
  const [domain, setDomain] = useState('Mathematics');
  const [index, setIndex] = useState(0);
  const [representation, setRepresentation] = useState<Representation>('plain');
  const [topic, setTopic] = useState<typeof problemTopics[number]>(problemTopics[0]);
  const [seed, setSeed] = useState(0);
  const [answer,setAnswer] = useState('');
  const [checked,setChecked] = useState(false);
  const example = notationSets[domain][index];
  const problem = makeProblem(topic, seed);
  function resetProblem() {setChecked(false);setAnswer('');}
  return <div className={styles.body}>
    <label>Exercise type<select value={mode} onChange={e => setMode(e.currentTarget.value)}>
      <option value="notation">Notation transcription</option><option value="solve">Solve a problem</option>
    </select></label>
    {mode === 'notation' ? <>
      <div className={styles.row}>
        <label>Subject<select value={domain} onChange={e => {setDomain(e.currentTarget.value);setIndex(0);setRepresentation('plain');}}>
          {Object.keys(notationSets).map(name => <option key={name}>{name}</option>)}</select></label>
        <label>Challenge<select value={index} onChange={e => {setIndex(Number(e.currentTarget.value)); setRepresentation('plain');}}>
          {notationSets[domain].map((entry,i) => <option key={entry.title} value={i}>{entry.title}</option>)}</select></label>
        <label>Notation<select value={representation} onChange={e => setRepresentation(e.currentTarget.value as Representation)}>
          <option value="plain">Plain text</option>{example.unicode && <option value="unicode">Unicode</option>}
          {example.latex && <option value="latex">LaTeX</option>}</select></label>
      </div>
      <pre className={styles.sample}>{example[representation]}</pre>
      {representation === 'unicode' && <p className={styles.meta}>Use a system keyboard, IME or operating system symbol picker. Plain text offers keyboard-friendly characters.</p>}
      {representation === 'latex' && <p className={styles.meta}>Type the source notation literally, including backslashes and braces.</p>}
      {example.plain.includes('\n') && <p className={styles.meta}>Match the line breaks and indentation.</p>}
      <button className={styles.action} onClick={() => onPractice(example[representation] ?? example.plain)}>Type this notation</button>
    </> : <>
      <label>Problem topic<select value={topic} onChange={e => {setTopic(e.currentTarget.value as typeof topic); resetProblem();}}>
        {problemTopics.map(name => <option key={name}>{name}</option>)}</select></label>
      <form className={styles.body} onSubmit={e => {e.preventDefault();setChecked(true);}}>
        <p>{problem.question}</p><label>Numeric answer ({problem.unit})
          <input value={answer} required autoComplete="off" maxLength={60} onChange={e => {setAnswer(e.currentTarget.value);setChecked(false);}}/>
        </label><button className={styles.action} disabled={!answer.trim()}>Check calculation</button>
      </form>
      {checked && <p role="status">{parseNumericalAnswer(answer) === problem.expected ? 'Correct. ' : 'Expected ' + problem.expected + ' ' + problem.unit + '. '}{problem.reasoning}</p>}
      <button className={styles.link} onClick={() => {setSeed(seed+1);resetProblem();}}>New problem</button>
    </>}
  </div>;
}

function TransferCheck({ language, onReturn }: { language: LessonLanguage; onReturn: () => void }) {
  const items = transferItems.filter(item => item.language === language);
  const [results, setResults] = useState<boolean[]>([]);
  const current = items[results.length];
  const correct = results.filter(Boolean).length;

  return <div className={styles.body}>
    <div className={styles.row}>
      <h3>Transfer check</h3>
      <button className={styles.link} onClick={onReturn}>Return to review</button>
    </div>
    <p>Apply grammar from your review to different sentences. This check uses the same questions each time.</p>
    {current ? <>
      <p className={styles.meta} role="status">Exercise {results.length + 1} of {items.length} · {current.kind}</p>
      <AnswerForm key={current.id} item={current} submitLabel="Record answer"
        onAnswer={answer => setResults([...results, grammarVerdict(current, answer) === 'correct'])}/>
    </> : <>
      <p role="status">{correct} of {items.length} correct. The transfer check leaves your review schedule unchanged.</p>
      <details><summary>Review the answers</summary>
        {items.map((item, index) =>
          <Feedback key={item.id} item={item} verdict={results[index] ? 'correct' : 'different'}/>
        )}
      </details>
    </>}
  </div>;
}

const reviewTopics = new Map(grammarItems.map(item => [item.id, item.kind]));

function Adaptive({language}: {language: LessonLanguage}) {
  const ids = grammarItems.filter(item => item.language === language && !item.selfReview).map(item => item.id);
  const [records, setRecords] = useState<RecallRecord[]>([]);
  const [current,setCurrent] = useState<ReturnType<typeof chooseReview> | null>(null);
  const [verdict,setVerdict] = useState<'correct'|'different'|null>(null);
  const [saved,setSaved] = useState(false);
  const [persistent,setPersistent] = useState(true);
  const [transfer, setTransfer] = useState(false);
  const submitted = useRef(false);
  useEffect(() => {
    let cancelled = false;
    function prepare(rows: RecallRecord[], available: boolean) {
      if (cancelled) return;
      const bank = grammarItems.filter(item => item.language === language && !item.selfReview).map(item => item.id);
      const scoped = rows.filter(row => bank.includes(row.id));
      setRecords(scoped);
      setPersistent(available);
      const last = [...scoped].sort((a,b) => b.lastAt - a.lastAt)[0];
      setCurrent(chooseReview(bank, scoped, last?.id ?? null, Date.now(), reviewTopics));
    }
    readReview().then(rows => prepare(rows, true), () => prepare([], false));
    return () => {cancelled = true;};
  },[language]);
  if (transfer) return <TransferCheck language={language} onReturn={() => setTransfer(false)}/>;
  if (!current) return <p role="status">Loading practice history…</p>;
  const item = grammarItems.find(entry => entry.id === current.id)!;
  const sample = records.find(record => record.id === item.id);
  const estimate = posterior(sample);
  async function assess(answer: string) {
    if (submitted.current) return;
    submitted.current = true;
    const correct = grammarVerdict(item,answer) === 'correct';
    setVerdict(correct ? 'correct' : 'different');
    const now = Date.now();
    let observed: RecallRecord;
    try {
      observed = persistent ? await saveRecall(item.id, correct, now) : observeRecall(item.id,sample,correct,now);
    } catch {setPersistent(false); observed = observeRecall(item.id,sample,correct,now);}
    setRecords(previous => [...previous.filter(record => record.id !== item.id), observed]);
    setSaved(true);
  }
  const totals = records.reduce((s,r) => ({
    attempts:s.attempts+r.attempts, correct:s.correct+r.correct, first:s.first+Number(r.firstCorrect),
    delayed:s.delayed+r.delayedAttempts, retained:s.retained+r.delayedCorrect,
  }), {attempts:0,correct:0,first:0,delayed:0,retained:0});
  return <div className={styles.body}>
    <div className={styles.row}>
      <p className={styles.meta}>{current.reason} · {item.kind} · {language === 'english' ? 'English' : 'Hindi'}</p>
      <button className={styles.link} onClick={() => setTransfer(true)}>Try transfer check</button>
    </div>
    <AnswerForm key={item.id} item={item} disabled={verdict !== null} onAnswer={answer => {void assess(answer);}}/>
    {verdict && <Feedback item={item} verdict={verdict}/>}
    {saved && <button className={styles.action} onClick={() => {
      setCurrent(chooseReview(ids,records,item.id,Date.now(), reviewTopics));
      submitted.current = false; setVerdict(null);setSaved(false);
    }}>Next recommended exercise</button>}
    <details><summary>Review history and estimates</summary>
      <p>{totals.correct} correct across {totals.attempts} graded responses. First exposures correct: {totals.first} of {records.length}.</p>
      <p>After at least 24 hours since the previous attempt: {totals.retained} correct across {totals.delayed} reviews.</p>
      {sample && <p>For this item, the estimated correct-response rate is {Math.round(estimate.mean * 100)}% with a posterior standard deviation of {Math.round(estimate.sd * 100)} percentage points. The estimate starts with one success and one failure as prior weights.</p>}
      {sample?.recentAccuracy !== undefined && <p>The weighted recent accuracy estimate is {Math.round(sample.recentAccuracy * 100)}%. Each new answer contributes one quarter of that estimate.</p>}
      <p>Review mixes scheduled recalls and first exposures across topics. The estimates describe these exercises. Only numeric item history is saved in this browser.</p>
    </details>
    {!persistent && <small role="status">Browser storage is unavailable. This session keeps its review history in memory.</small>}
  </div>;
}

function LanguageLesson({ section, language, onPractice }: TrainingProps) {
  const [lessonLanguage, setLessonLanguage] = useState<LessonLanguage>(language ?? 'english');
  return <div className={styles.body}>
    <label>Lesson language<select value={lessonLanguage}
      onChange={event => setLessonLanguage(event.currentTarget.value === 'hindi' ? 'hindi' : 'english')}>
      <option value="english">English</option><option value="hindi">Hindi</option>
    </select></label>
    {section === 'adaptive' ? <Adaptive key={lessonLanguage} language={lessonLanguage}/>
      : <Grammar key={lessonLanguage} language={lessonLanguage} onPractice={onPractice}/>}
  </div>;
}

export default function TrainingPanel({ section, language, onPractice }: TrainingProps) {
  if (section === 'keyboard') return <KeyboardPanel/>;
  if (section === 'science') return <Science onPractice={onPractice}/>;
  return <LanguageLesson section={section} language={language} onPractice={onPractice}/>;
}
