'use client';

import { ArrowCounterClockwise, ArrowLeft, Keyboard } from '@phosphor-icons/react';
import Link from 'next/link';
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Brand } from '../home/brand';
import { focusPassages, getFocusPassage, type FocusPassageId } from './practice-passages';
import { scorePracticeTranscript } from './practice-score';
import {
  createPracticePrompt, preparePreviewText, previewCaretIndex, previewSectionFeedback, splitPreviewPrompt,
  wordCounts, type WordCount,
} from './preview-model';
import {
  createInputAdapterState, createTimedPassageSession, finishSession, reduceInputEvent, tickSession,
  type InputAdapterState, type TypingInputEvent, type TypingResult, type TypingSession,
} from './typing-engine';
import styles from './focus-workspace.module.css';

const durations = [30, 60, 120] as const;
type Duration = typeof durations[number];
type PracticeMode = 'words' | 'timed';
type TimedOutcome = Readonly<{
  session: TypingResult;
  score: ReturnType<typeof scorePracticeTranscript>;
}>;

function remainingSeconds(session: TypingSession) {
  return Math.max(0, Math.ceil((session.config.durationSeconds * 1000 - session.elapsedMs) / 1000));
}

const metricFormat = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });

function formatMetric(value: number | null | undefined, unit: string) {
  return value == null ? 'Unavailable' : metricFormat.format(value) + unit;
}

const PromptSection = memo(function PromptSection({
  symbols, feedback, caret, selectionStart, selectionEnd,
}: {
  symbols: readonly string[];
  feedback: string;
  caret: number;
  selectionStart: number;
  selectionEnd: number;
}) {
  return symbols.map((symbol, index) => (
    <span key={index} className={styles.character}
      data-state={index >= feedback.length ? 'pending' : feedback[index] === '+' ? 'correct' : 'incorrect'}
      data-selected={index >= selectionStart && index < selectionEnd}
      data-caret={index === caret}>{symbol}</span>
  ));
});

export function FocusWorkspace() {
  const [mode, setMode] = useState<PracticeMode>('words');
  const [wordCount, setWordCount] = useState<WordCount>(25);
  const [variant, setVariant] = useState(0);
  const [duration, setDuration] = useState<Duration>(30);
  const [passageId, setPassageId] = useState<FocusPassageId>('en-path');
  const [committedText, setCommittedText] = useState('');
  const [selection, setSelection] = useState({ start: 0, end: 0, direction: 'none' });
  const selectionRef = useRef(selection);
  const [focused, setFocused] = useState(false);
  const [showInput, setShowInput] = useState(false);
  const [clock, setClock] = useState(30);
  const [timingActive, setTimingActive] = useState(false);
  const [outcome, setOutcome] = useState<TimedOutcome | null>(null);
  const [inputNotice, setInputNotice] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const wordsRef = useRef<HTMLDivElement>(null);
  const resultHeadingRef = useRef<HTMLHeadingElement>(null);
  const composingRef = useRef(false);
  const resettingRef = useRef(false);
  const focusRequestedRef = useRef(false);
  const sessionRef = useRef<TypingSession | null>(null);
  const adapterRef = useRef<InputAdapterState | null>(null);
  const generationRef = useRef(0);
  const promptId = useId();
  const hintId = useId();
  const passageIdControl = useId();
  const passage = getFocusPassage(passageId);
  const prompt = useMemo(() => mode === 'timed' ? passage.text : createPracticePrompt(wordCount, variant),
    [mode, passage, wordCount, variant]);
  const preparedPrompt = useMemo(() => preparePreviewText(prompt), [prompt]);
  const preparedInput = useMemo(() => preparePreviewText(committedText), [committedText]);
  const promptSections = useMemo(() => splitPreviewPrompt(preparedPrompt.symbols), [preparedPrompt]);
  const feedback = useMemo(() => promptSections.map(section => previewSectionFeedback(section, preparedInput.symbols, mode === 'timed')),
    [promptSections, preparedInput, mode]);
  const selectedStart = previewCaretIndex(preparedInput, selection.start, preparedPrompt.symbols.length);
  const selectedEnd = previewCaretIndex(preparedInput, selection.end, preparedPrompt.symbols.length);
  const caretIndex = selection.direction === 'backward' ? selectedStart : selectedEnd;

  const publishTimed = useCallback((next: TypingSession) => {
    const previous = sessionRef.current;
    if (!previous || previous === next) return;
    sessionRef.current = next;
    if (next.text !== previous.text) setCommittedText(next.text);
    const nextClock = remainingSeconds(next);
    if (nextClock !== remainingSeconds(previous)) setClock(nextClock);
    if (next.status !== previous.status) setTimingActive(next.status === 'running');
    if (next.result && !previous.result) {
      const score = next.result.invalidReasons.includes('segmentation-fallback')
        ? null : scorePracticeTranscript(next.prompt, next.text, next.result.elapsedMs);
      setOutcome({ session: next.result, score });
      setInputNotice('');
    }
  }, []);

  useLayoutEffect(() => {
    resettingRef.current = false;
    // A deliberate desktop entry is ready to type. Mobile keeps its keyboard
    // closed until the user taps the actual input surface.
    if (focusRequestedRef.current || window.matchMedia('(pointer: fine)').matches) {
      inputRef.current?.focus({ preventScroll: true });
    }
    focusRequestedRef.current = false;
  }, [variant, showInput]);

  useEffect(() => {
    if (!timingActive) return;
    function synchronize() {
      const session = sessionRef.current;
      if (session && generationRef.current === variant) publishTimed(tickSession(session, performance.now()));
    }
    const timer = window.setInterval(synchronize, 100);
    document.addEventListener('visibilitychange', synchronize);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', synchronize);
    };
  }, [publishTimed, timingActive, variant]);

  useEffect(() => {
    if (!outcome) return;
    const input = inputRef.current;
    const session = sessionRef.current;
    if (input && session && input.value !== session.text) input.value = session.text;
    composingRef.current = false;
    resultHeadingRef.current?.focus();
  }, [outcome]);

  useEffect(() => {
    const viewport = wordsRef.current;
    if (!viewport || !focused) return;
    // Only caret scrolling needs geometry. Publish character feedback in the input
    // event, and coalesce the layout reads before the next frame.
    const frame = window.requestAnimationFrame(() => {
      if (viewport !== wordsRef.current) return;
      const caret = viewport.querySelector<HTMLElement>('[data-caret="true"]');
      if (!caret) return;
      const scroll = viewport.scrollTop;
      if (caretIndex === 0) {
        if (scroll !== 0) viewport.scrollTop = 0;
        return;
      }
      const top = caret.offsetTop;
      const bottom = top + caret.offsetHeight;
      const height = viewport.clientHeight;
      if (top < scroll) viewport.scrollTop = top;
      else if (bottom > scroll + height) viewport.scrollTop = bottom - height + 8;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [caretIndex, focused, prompt]);

  function timedInput(input: HTMLTextAreaElement, event: TypingInputEvent) {
    const session = sessionRef.current;
    const adapter = adapterRef.current;
    if (!session || !adapter) return;
    const next = reduceInputEvent(session, adapter, event);
    adapterRef.current = next.adapter;
    publishTimed(next.session);
    if (next.adapter.composing || (event.type === 'input' && event.isComposing)) return;
    if (input.value !== next.session.text) input.value = next.session.text;
    readSelection(input);
  }

  function commitInput(input: HTMLTextAreaElement, nativeEvent?: InputEvent) {
    if (input !== inputRef.current || resettingRef.current) return;
    const isComposing = composingRef.current || nativeEvent?.isComposing;
    if (!sessionRef.current) {
      if (isComposing) return;
      setCommittedText(input.value);
      readSelection(input);
      return;
    }
    const inputType = nativeEvent?.inputType ?? '';
    if (inputType.startsWith('insertFromPaste') || inputType === 'insertFromDrop') {
      rejectAssistedInput(input);
      return;
    }
    if (isComposing) {
      publishTimed(tickSession(sessionRef.current, performance.now()));
      return;
    }
    if (inputNotice) setInputNotice('');
    timedInput(input, {
      type: 'input',
      text: input.value,
      nowMs: performance.now(),
      source: inputType === 'insertReplacementText' ? 'replacement' : 'keyboard',
      isComposing: nativeEvent?.isComposing,
    });
  }

  function readSelection(input: HTMLTextAreaElement) {
    if (input !== inputRef.current || composingRef.current || resettingRef.current) return;
    const next = { start: input.selectionStart, end: input.selectionEnd, direction: input.selectionDirection };
    const previous = selectionRef.current;
    if (next.start === previous.start && next.end === previous.end && next.direction === previous.direction) return;
    selectionRef.current = next;
    setSelection(next);
  }

  function restart(nextMode = mode, nextCount = wordCount, nextDuration = duration, nextPassage = passageId) {
    // Close the old prompt's event boundary before the keyed input remounts.
    resettingRef.current = true;
    focusRequestedRef.current = true;
    composingRef.current = false;
    generationRef.current++;
    sessionRef.current = nextMode === 'timed'
      ? createTimedPassageSession(getFocusPassage(nextPassage).text, nextDuration) : null;
    adapterRef.current = nextMode === 'timed' ? createInputAdapterState() : null;
    setMode(nextMode);
    setWordCount(nextCount);
    setDuration(nextDuration);
    setPassageId(nextPassage);
    setVariant(generationRef.current);
    setCommittedText('');
    const initialSelection = { start: 0, end: 0, direction: 'none' };
    selectionRef.current = initialSelection;
    setSelection(initialSelection);
    setClock(nextDuration);
    setTimingActive(false);
    setOutcome(null);
    setInputNotice('');
    if (wordsRef.current) wordsRef.current.scrollTop = 0;
  }

  function rejectAssistedInput(restore?: HTMLTextAreaElement) {
    const session = sessionRef.current;
    if (!session) return;
    const next = tickSession(session, performance.now());
    publishTimed(next);
    if (restore && restore.value !== next.text) {
      restore.value = next.text;
      readSelection(restore);
    }
    if (!next.result) setInputNotice('Paste and drop are disabled during timed practice.');
  }

  function blockAssistedInput(event: { currentTarget: HTMLTextAreaElement; preventDefault(): void }) {
    if (mode === 'timed' && !outcome && event.currentTarget === inputRef.current && !resettingRef.current) {
      event.preventDefault();
      rejectAssistedInput();
    }
  }

  const timed = mode === 'timed';
  const status = timed
    ? inputNotice || (outcome ? 'Practice complete.' : timingActive ? 'Timer running.' : 'The timer starts when you type.')
    : committedText === prompt ? 'Prompt complete. Restart for another practice.'
      : preparedInput.symbols.length > preparedPrompt.symbols.length ? 'Extra text entered. Edit your input or restart.'
        : 'Practice preview. No timed score is recorded.';

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Brand compact />
        <Link href="/" className={styles.back}><ArrowLeft size={17} aria-hidden="true" /><span>Website</span></Link>
      </header>

      <main id="main-content" className={styles.workspace}>
        <h1 className={styles.srOnly}>Focus Typing</h1>
        <div className={styles.configuration}>
          <div className={styles.settings} aria-label="Practice settings">
            <div className={styles.mode} role="group" aria-label="Practice mode">
              <Keyboard size={18} aria-hidden="true" />
              <button type="button" className={styles.count} aria-pressed={!timed} onClick={() => {
                if (timed) restart('words');
              }}>Words</button>
              <button type="button" className={styles.count} aria-pressed={timed} onClick={() => {
                if (!timed) restart('timed');
              }}>Timed</button>
            </div>
            {timed ? (
              <div className={styles.counts} role="group" aria-label="Time limit">
                {durations.map(seconds => (
                  <button key={seconds} type="button" aria-pressed={seconds === duration} className={styles.count}
                    onClick={() => restart('timed', wordCount, seconds)}>{seconds}s</button>
                ))}
              </div>
            ) : (
              <div className={styles.counts} role="group" aria-label="Prompt word count">
                {wordCounts.map(count => (
                  <button key={count} type="button" aria-pressed={count === wordCount}
                    className={styles.count} onClick={() => restart('words', count)}>{count}</button>
                ))}
              </div>
            )}
            <span className={styles.language}>English practice</span>
          </div>
          {timed ? (
            <div className={styles.passageTools}>
              <div className={styles.passageChoice}>
                <label htmlFor={passageIdControl}>Passage</label>
                <select id={passageIdControl} value={passageId} onChange={event => restart('timed', wordCount, duration, getFocusPassage(event.currentTarget.value).id)}>
                  {focusPassages.map(option => (
                    <option key={option.id} value={option.id}>{option.title} · {option.words} words</option>
                  ))}
                </select>
              </div>
              {!outcome ? (
                <span className={styles.clock} role="timer" aria-label="Time remaining" aria-live="off">
                  {Math.floor(clock / 60)}:{String(clock % 60).padStart(2, '0')}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>

        <section className={styles.practice} aria-label="English typing practice">
          <p id={promptId} className={styles.srOnly}>Practice prompt: {prompt}</p>
          <div className={styles.inputSurface} data-focused={focused} data-editor={showInput}>
            <div className={styles.wordViewport} ref={wordsRef} aria-hidden="true">
              <div className={styles.words}>
                {promptSections.map(({ start, symbols }, index) => {
                  const end = start + symbols.length;
                  const sectionCaret = focused && caretIndex >= start && caretIndex < end ? caretIndex - start : -1;
                  const overlaps = selectedStart < selectedEnd && selectedStart < end && selectedEnd > start;
                  return <PromptSection key={start} symbols={symbols} feedback={feedback[index]} caret={sectionCaret}
                    selectionStart={overlaps ? Math.max(0, selectedStart - start) : 0}
                    selectionEnd={overlaps ? Math.min(symbols.length, selectedEnd - start) : 0} />;
                })}
                {caretIndex === preparedPrompt.symbols.length && focused
                  ? <span className={styles.endCaret} data-caret="true"> </span> : null}
              </div>
            </div>
            <textarea key={`${wordCount}:${variant}`} ref={inputRef} className={styles.input} aria-label="Typing input"
              aria-describedby={`${promptId} ${hintId}`} maxLength={prompt.length + 128} readOnly={!!outcome}
              autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
              wrap="soft" onFocus={event => {
                if (event.currentTarget === inputRef.current) setFocused(true);
              }} onBlur={event => {
                if (event.currentTarget === inputRef.current) setFocused(false);
              }}
              onPointerDown={event => {
                // The default surface is a read-only prompt, not a mouse editor.
                // Pointer entry always resumes at the end instead of mapping a
                // scrolled prompt line to a different hidden native text line.
                if (showInput || event.button !== 0 || event.currentTarget !== inputRef.current) return;
                event.preventDefault();
                const input = event.currentTarget;
                input.focus({ preventScroll: true });
                input.setSelectionRange(input.value.length, input.value.length);
                readSelection(input);
              }}
              onChange={event => commitInput(event.currentTarget, event.nativeEvent as InputEvent)}
              onPaste={blockAssistedInput}
              onDrop={blockAssistedInput}
              onSelect={event => readSelection(event.currentTarget)}
              onCompositionStart={event => {
                if (event.currentTarget !== inputRef.current || resettingRef.current || outcome) return;
                composingRef.current = true;
                timedInput(event.currentTarget, { type: 'composition-start' });
              }}
              onCompositionEnd={event => {
                if (event.currentTarget !== inputRef.current || resettingRef.current || !composingRef.current) return;
                composingRef.current = false;
                if (sessionRef.current) {
                  timedInput(event.currentTarget, { type: 'composition-end', text: event.currentTarget.value, nowMs: performance.now() });
                } else {
                  commitInput(event.currentTarget);
                }
              }} />
          </div>
          <p id={hintId} className={styles.hint}>{outcome ? 'Review your result below or retry the passage.'
            : showInput ? 'Edit your text in the input above.'
              : focused ? 'Type the passage. Use the arrow keys to edit or Tab to reach practice controls.'
                : 'Click or tap the passage to focus.'}</p>
          <div className={styles.actions}>
            <button className={styles.restart} type="button" aria-label="Restart practice" onClick={() => restart()}>
              <ArrowCounterClockwise size={22} aria-hidden="true" />
            </button>
            <button type="button" className={styles.editToggle} aria-pressed={showInput} onClick={() => {
              focusRequestedRef.current = true;
              setShowInput(value => !value);
            }}>{showInput ? 'Hide input' : 'Show input'}</button>
            {timed && !outcome ? (
              <button type="button" className={styles.finish} disabled={!timingActive} onClick={() => {
                if (generationRef.current === variant && !resettingRef.current && sessionRef.current) {
                  publishTimed(finishSession(sessionRef.current, performance.now()));
                }
              }}>Finish test</button>
            ) : null}
          </div>
          <p className={styles.status} role="status" aria-live="polite">{status}</p>
          {outcome ? (
            <section className={styles.result} aria-labelledby="focus-result">
              <div className={styles.resultHeader}>
                <div>
                  <h2 id="focus-result" ref={resultHeadingRef} tabIndex={-1}>Practice result</h2>
                  <p>{outcome.session.reason === 'deadline' ? 'Time expired'
                    : outcome.session.reason === 'completed' ? 'Passage completed' : 'Finished early'}
                    {' · '}{formatMetric(outcome.session.elapsedMs / 1000, ' s')}
                  </p>
                </div>
                <button type="button" className={styles.finish} onClick={() => restart()}>Retry passage</button>
              </div>
              {outcome.score ? (
                <>
                  <dl className={styles.metrics}>
                    <div><dt>Gross speed</dt><dd>{formatMetric(outcome.score.grossWpm, ' WPM')}</dd></div>
                    <div><dt>Correct speed</dt><dd>{formatMetric(outcome.score.correctWpm, ' WPM')}</dd></div>
                    <div><dt>Transcript accuracy</dt><dd>{formatMetric(outcome.score.accuracy, '%')}</dd></div>
                  </dl>
                  <details className={styles.scoringDetails}>
                    <summary>How this was scored</summary>
                    <p>Each five graphemes count as one word equivalent. Gross uses the final typed text.
                      Correct speed uses exact matches. Accuracy includes edits within the assessed prefix
                      and excludes the unreached suffix.</p>
                    <p>{outcome.score.typed} typed · {outcome.score.correct} matched · {outcome.score.substitutions} substituted ·{' '}
                      {outcome.score.extras} extra · {outcome.score.omissions} omitted · {outcome.score.unreached} unreached</p>
                    <p>{outcome.session.insertionAttempts} inserted during the run ·{' '}
                      {Math.max(0, outcome.session.insertionAttempts - outcome.score.typed)} removed or replaced,
                      including changes to correct text.</p>
                    <p>{passage.title} · {passage.id} v{passage.version} · {outcome.score.policy}</p>
                  </details>
                </>
              ) : <p>Transcript scoring was unavailable for this run.</p>}
              {outcome.session.invalidReasons.includes('assisted-input') ? (
                <p>Text replacement was detected. Treat this result as assisted practice.</p>
              ) : null}
            </section>
          ) : null}
        </section>

        {!timed ? <div className={styles.shortcuts}><kbd>tab</kbd><span>then</span><kbd>enter</kbd><span>restart practice</span></div> : null}
      </main>

      <footer className={styles.footer}><span>Nothing is submitted or saved.</span><span>Focus / BhashaYantra</span></footer>
    </div>
  );
}
