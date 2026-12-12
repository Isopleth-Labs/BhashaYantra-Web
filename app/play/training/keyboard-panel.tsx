'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { inputProfiles, keyboardTasks, newEvidence, observeEditorEdit, qwertyFinger, simulatedKeys, taskComplete, transitionDrills, transitionProgress,
  transitionProfiles, transitionReviewIds, transitionSequence, transitionSymbols, type InputProfile, type KeyboardTask, type TransitionKind } from './keyboard-tasks';
import { chooseReview, observeRecall, type RecallRecord } from './review';
import { readReview, saveRecall } from './review-store';
import styles from './training.module.css';

function EditingDrill({ task }: { task: KeyboardTask }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const seen = useRef(newEvidence(task.initial));
  const intervals = useRef<number[]>([]);
  const last = useRef<{code: string; time: number} | null>(null);
  const pair = useRef('');
  const [message, setMessage] = useState('');
  const [diagnostic, setDiagnostic] = useState('');
  const selection = (el: HTMLTextAreaElement) => {
    const data = seen.current;
    data.text = el.value;
    data.start = el.selectionStart;
    data.end = el.selectionEnd;
    const phrase = data.text.slice(data.start, data.end);
    if ((task.id === 'replace' && phrase === 'warm lamp') ||
        (task.id === 'edit-restore' && phrase === 'draft' && data.shiftArrow && data.text === task.initial) ||
        (task.id === 'replace-line' && phrase === 'Status: draft.' && data.lineStart && data.shiftArrow && data.text === task.initial)) data.selectedPhrase = true;
  };
  function handleKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || event.repeat || !event.nativeEvent.isTrusted) return;
    const data = seen.current;
    selection(event.currentTarget);
    const command = event.metaKey || event.ctrlKey;
    if (event.shiftKey && event.key.startsWith('Arrow')) data.shiftArrow = true;
    if (event.shiftKey && event.key.length === 1) data.shiftEntry = true;
    if (event.key === 'Backspace' || event.key === 'Delete') data.corrected = true;
    if (event.key === 'Home' || (event.metaKey && event.key === 'ArrowLeft')) data.lineStart = true;
    if (event.key === 'End' || (event.metaKey && event.key === 'ArrowRight')) data.lineEnd = true;
    if (command && event.key.toLowerCase() === 'a') data.selectAll = true;
    if (event.location === 3 && /^[0-9]$/.test(event.key)) data.padDigits = (data.padDigits + event.key).slice(-12);
    if (event.location === 0 && /^Digit[0-9]$/.test(event.code) && /^[0-9]$/.test(event.key))
      data.rowDigits = (data.rowDigits + event.key).slice(-12);
    if (event.code && /^(?:Key[A-Z]|Digit[0-9]|Numpad[0-9])$/.test(event.code) && !command && !event.altKey) {
      if (last.current && event.timeStamp >= last.current.time) {
        intervals.current.push(event.timeStamp - last.current.time);
        if (intervals.current.length > 128) intervals.current.shift();
        pair.current = last.current.code + ' → ' + event.code;
      }
      last.current = {code: event.code, time: event.timeStamp};
    } else last.current = null;
  }

  function check() {
    if (!field.current) return;
    selection(field.current);
    setMessage(taskComplete(task, seen.current) ? 'Task complete.' : 'Keep practising. Check the requested edit and key sequence.');
    const times = [...intervals.current].sort((a,b) => a-b);
    if (times.length) {
      const middle = Math.floor(times.length / 2);
      const median = times.length % 2 ? times[middle] : (times[middle-1] + times[middle]) / 2;
      setDiagnostic(pair.current + ' was the latest observed pair. Median interval across ' + times.length + ' transitions: ' + Math.round(median) + ' ms.');
    }
  }
  return <div className={styles.body}>
    <label>{task.instruction}
      <textarea ref={field} defaultValue={task.initial} aria-label="Keyboard exercise editor" rows={3}
        maxLength={300} spellCheck={false} onSelect={e => selection(e.currentTarget)} onKeyDown={handleKey}
        onBlur={() => {last.current = null;}} onCompositionStart={() => {last.current = null;}}
        onInput={e => {
          if (!e.nativeEvent.isTrusted) return;
          const inputType = (e.nativeEvent as InputEvent).inputType;
          observeEditorEdit(task, seen.current, inputType, e.currentTarget.value);
          selection(e.currentTarget);
        }}/>
    </label>
    <button className={styles.action} onClick={check}>Check task</button>
    <p role="status">{message}</p>{diagnostic && <small>{diagnostic}</small>}
  </div>;
}

function KeySimulation() {
  const [index, setIndex] = useState(0);
  const [step, setStep] = useState(0);
  const [message,setMessage] = useState('');
  const sequence = [simulatedKeys[index % simulatedKeys.length], simulatedKeys[(index + 5) % simulatedKeys.length]];
  return <div className={styles.body}>
    <p>Select the two key labels in order using the on-screen keyboard.</p>
    <strong>{sequence.join(' → ')}</strong>
    <div className={styles.keyGrid}>{simulatedKeys.map(key => <button key={key} disabled={step === 2} onClick={() => {
      if (key !== sequence[step]) { setMessage('Try the highlighted sequence from the beginning.'); setStep(0); return; }
      setStep(step + 1);
      setMessage(step === 0 ? 'First key selected.' : 'Sequence complete.');
    }}>{key}</button>)}</div>
    <p role="status">{message}</p><button className={styles.action} onClick={() => {setIndex(index+1); setStep(0); setMessage('');}}>Next sequence</button>
  </div>;
}

function TransitionDrill({ kind, profile }: { kind: TransitionKind; profile: InputProfile }) {
  const [index, setIndex] = useState(0);
  const [input, setInput] = useState('');
  const [committed, setCommitted] = useState('');
  const [deletions, setDeletions] = useState(0);
  const [records, setRecords] = useState<RecallRecord[]>([]);
  const [persistent, setPersistent] = useState(true);
  const [reviewing, setReviewing] = useState(false);
  const [reviewClock, setReviewClock] = useState(0);
  const needsCorrection = useRef(false);
  const recorded = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  const ids = transitionReviewIds(kind, profile);
  const expected = transitionSequence(kind, index);
  const { correct, complete, mismatch } = transitionProgress(committed, expected);
  const target = transitionSymbols(expected);
  const hindi = kind === 'hindi-transitions';
  const finger = profile === 'qwerty' && target[correct] ? qwertyFinger(target[correct]) : undefined;

  useEffect(() => {
    let active = true;
    const keys = transitionReviewIds(kind, profile);
    readReview().then(rows => {
      if (!active) return;
      setReviewClock(Date.now());
      setRecords(current => rows.filter(row => keys.includes(row.id) && !current.some(value => value.id === row.id)).concat(current));
    }, () => { if (active) setPersistent(false); });
    return () => { active = false; };
  }, [kind, profile]);

  async function storeAttempt(passed: boolean, now: number) {
    const id = ids[index];
    const previous = records.find(record => record.id === id);
    setReviewClock(now);
    let result = observeRecall(id, previous, passed, now);
    if (persistent) {
      try { result = await saveRecall(id, passed, now); }
      catch { setPersistent(false); }
    }
    setRecords(rows => rows.some(row => row.id === id && row.attempts > result.attempts)
      ? rows : rows.filter(row => row.id !== id).concat(result));
  }

  function commit(text: string, deleted: boolean, now: number) {
    setCommitted(text);
    if (deleted) setDeletions(count => count + 1);
    const progress = transitionProgress(text, expected);
    if (progress.mismatch || deleted) needsCorrection.current = true;
    if (!progress.complete || recorded.current) return;
    recorded.current = true;
    void storeAttempt(!needsCorrection.current, now);
  }

  function next(useReview: boolean, now: number) {
    setInput('');
    setCommitted('');
    setDeletions(0);
    needsCorrection.current = false;
    recorded.current = false;
    setReviewing(useReview);
    setReviewClock(now);
    const suggested = useReview ? chooseReview(ids, records, ids[index], now) : null;
    setIndex(suggested ? ids.indexOf(suggested.id) : (index + 1) % ids.length);
    field.current?.focus();
  }

  const firstPasses = records.reduce((sum, item) => sum + item.correct, 0);
  const total = records.reduce((sum, item) => sum + item.attempts, 0);
  const due = records.filter(item => item.dueAt <= reviewClock).length;
  const delayed = records.reduce((sum, item) => sum + item.delayedAttempts, 0);
  const delayedCorrect = records.reduce((sum, item) => sum + item.delayedCorrect, 0);

  return <div className={styles.body}>
    <div className={styles.keycaps} role="group" lang={hindi ? 'hi' : 'en'} aria-label={'Target sequence ' + expected}>
      {target.map((character, position) => <kbd key={position}
        data-step={position < correct ? 'matched' : position === correct ? 'active' : 'pending'}>{character}</kbd>)}
    </div>
    {hindi && <p className={styles.meta}>Use your installed Hindi input method. The targets show committed text.</p>}
    <label>Type the sequence<input ref={field} autoComplete="off" spellCheck={false} autoCapitalize="off"
      lang={hindi ? 'hi' : 'en'} value={input} maxLength={40} readOnly={complete} onPaste={event => event.preventDefault()} onDrop={event => event.preventDefault()}
      onCompositionEnd={event => commit(event.currentTarget.value, false, Date.now())}
      onChange={event => {
        const native = event.nativeEvent as InputEvent;
        const text = event.currentTarget.value;
        setInput(text);
        if (!native.isComposing) commit(text, !!native.inputType?.startsWith('delete'), Date.now());
      }}/></label>
    <p role="status">{complete ? 'Sequence complete. Deletions: ' + deletions + '.'
      : mismatch ? 'Correct the typed sequence and continue.' : correct + ' of ' + target.length + ' matched'}</p>
    {finger && <details><summary>US QWERTY finger placement</summary>
      <p>{finger} for “{target[correct]}”.</p>
    </details>}
    <div className={styles.row}>
      <button className={styles.action} onClick={() => next(reviewing, Date.now())}>{complete ? 'Next sequence' : 'Skip sequence'}</button>
      <button className={styles.link} aria-pressed={reviewing} onClick={() => next(!reviewing, Date.now())}>
        {reviewing ? 'Return to sequence order' : 'Review due sequences'}
      </button>
    </div>
    <details><summary>Keyboard review history</summary>
      <p>{firstPasses} of {total} completions without a committed mismatch or deletion. {due} due for review.</p>
      <p>{delayedCorrect} of {delayed} correct after a gap of at least 24 hours.</p>
      <p>Review uses the input profile you selected. It measures committed text.</p>
      {!persistent && <p role="status">Review history stays in this session.</p>}
    </details>
  </div>;
}

function TransitionPractice({ kind }: { kind: TransitionKind }) {
  const [profile, setProfile] = useState<InputProfile>('system');
  return <div className={styles.body}>
    <label>Input profile<select value={profile} onChange={event => setProfile(event.currentTarget.value as InputProfile)}>
      {transitionProfiles(kind).map(id => <option key={id} value={id}>{inputProfiles[id]}</option>)}
    </select></label>
    <TransitionDrill key={profile} kind={kind} profile={profile}/>
  </div>;
}

export default function KeyboardPanel() {
  const [choice,setChoice] = useState<string>(keyboardTasks[0].id);
  const [run,setRun] = useState(0);
  const task = keyboardTasks.find(item => item.id === choice);
  const transition = Object.hasOwn(transitionDrills, choice) ? choice as TransitionKind : null;
  return <div className={styles.body}>
    <label>Keyboard task<select value={choice} onChange={e => setChoice(e.currentTarget.value)}>
      <optgroup label="Key transitions">{Object.entries(transitionDrills).map(([id, item]) => <option key={id} value={id}>{item.title}</option>)}</optgroup>
      <optgroup label="Editing tasks">{keyboardTasks.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</optgroup>
      <option value="simulation">Function and navigation keys · simulation</option>
    </select></label>
    {task ? <><EditingDrill task={task} key={choice + run}/><button className={styles.link} onClick={() => setRun(run+1)}>Reset editor</button></> : transition ? <TransitionPractice kind={transition} key={transition}/> : <KeySimulation/>}
  </div>;
}
