'use client';

import { ArrowCounterClockwise, ArrowLeft, Books, Command, GearSix, Globe, Infinity as InfinityIcon, Keyboard, ListBullets, UsersThree } from '@phosphor-icons/react';
import Link from 'next/link';
import { lazy, memo, Suspense, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent } from 'react';
import { INSCRIPT_KEY_MAP } from '../../experiences/workstation/src/domain/typing/direct-layout-engine';
import { ArenaHistory, ArenaResults, displayMetric } from './arena-results';
import { ArenaDialog, ArenaSettings } from './arena-settings';
import { CommandPalette, type ArenaCommand } from './arena-command';
import { previewCaretIndex, previewSectionFeedback } from './preview-model';
import {
  createChallengeSession, createInputAdapterState, createSession, finishSession, getQuoteOptions, getLiveSessionMetrics, invalidateSession, normalizeConfig,
  reduceInputEvent, restartSession, sessionBuffer, sessionWords, tickSession, timePresets, typingLimits, validateCustomText, wordPresets,
  type ChallengeSpec, type TypingConfig, type TypingInputEvent, type TypingMode, type TypingSession,
} from './typing-engine';
import {
  appendHistory, DEFAULT_PREFERENCES, DEFAULT_UI_CONFIG, loadGhost, loadHistory, loadPreferences, saveGhost, savePreferences,
  type CaretMotion, type GhostPoint, type HistoryRecord, type TypingUIConfig, type WordGhost,
} from './typing-storage';
import { PromptCaretMotion } from './prompt-caret-motion';
import { WordReference } from './word-reference';
import { isStandardSpace, type SoloInputRules, type TypoDisplay } from './word-editing.ts';
import { ShapedReference } from './shaped-reference';
import { useAlignedPromptWindow } from './aligned-prompt-window';
import styles from './arena.module.css';

const PassageDrills = lazy(() => import('./focus-workspace').then(module => ({ default: module.FocusWorkspace })));
const ArenaRace = lazy(() => import('./arena-race'));
const Library = lazy(() => import('./arena-library'));
const Training = lazy(() => import('./training/training-panel'));
const trainingTitles = { grammar: 'Grammar', science: 'Scientific & technical', keyboard: 'Keyboard mastery', adaptive: 'Adaptive training' };
type TrainingSection = keyof typeof trainingTitles;
const raceEnabled = import.meta.env.VITE_ARENA_QA === 'enabled';

const modes: ReadonlyArray<{ id: TypingMode; label: string }> = [
  { id: 'time', label: 'Time' }, { id: 'words', label: 'Words' }, { id: 'quote', label: 'Quote' },
  { id: 'zen', label: 'Zen' }, { id: 'custom', label: 'Custom' },
];
const soloRules = (ui: TypingUIConfig): SoloInputRules => ({
  space: ui.spaceHandling ?? 'standard', correction: ui.correction ?? 'free',
});
const initialConfig = normalizeConfig({ mode: 'time', durationSeconds: 30 });
const languages = { english: 'English', hindi: 'Hindi' };
const modeDetails: Record<TypingMode, string> = {
  time: 'The clock starts on your first committed character.',
  words: 'Finish the words to see your result.',
  quote: 'Type the passage as written, including punctuation.',
  zen: 'Type freely, then finish when you’re ready.',
  custom: 'Practise with your own text. The passage stays in this tab.',
};
type Panel = 'settings' | 'history' | 'commands' | 'passage' | 'race' | 'library' | TrainingSection | null;
type Selection = { start: number; end: number; backward: boolean };
const initialSelection: Selection = { start: 0, end: 0, backward: false };

// Keep committed-buffer and selection updates in the reference surface.
// The surrounding controls only need the session lifecycle and sampled metrics.
function createReferenceStore(session: TypingSession) {
  const initial = { session, selection: initialSelection };
  let snapshot = initial;
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot: () => snapshot,
    getInitial: () => initial,
    update(next: TypingSession, selection: Selection) {
      const previous = snapshot.selection;
      if (snapshot.session.text === next.text && snapshot.session.promptGraphemes === next.promptGraphemes
        && previous.start === selection.start && previous.end === selection.end && previous.backward === selection.backward) return;
      snapshot = { session: next, selection };
      for (const listener of listeners) listener();
    },
  };
}

function storage() {
  try { return window.localStorage; } catch { return undefined; }
}

function shortClock(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

function promptWindow(prompt: readonly string[], from: number, to: number) {
  const groups: Array<{ start: number; symbols: readonly string[]; lineBreak: boolean; space: boolean }> = [];
  let word: string[] = [];
  for (let index = from; index < to; index++) {
    const symbol = prompt[index];
    if (!/\s/u.test(symbol)) {
      word.push(symbol);
      continue;
    }
    if (word.length) groups.push({ start: index - word.length, symbols: word, lineBreak: false, space: false });
    word = [];
    groups.push({ start: index, symbols: [symbol], lineBreak: symbol.includes('\n'), space: true });
  }
  if (word.length) groups.push({ start: to - word.length, symbols: word, lineBreak: false, space: false });
  const sections: { key: number; words: typeof groups; start: number; end: number; symbols: string[] }[] = [];
  for (const group of groups) {
    const key = Math.floor(group.start / 36);
    let section = sections.at(-1);
    if (!section || section.key !== key) {
      section = { key, words: [], start: group.start, end: group.start, symbols: [] };
      sections.push(section);
    }
    section.words.push(group);
    section.end = group.start + group.symbols.length;
  }
  for (const section of sections) section.symbols = prompt.slice(section.start, section.end);
  return { sections, to };
}

const PromptWord = memo(function PromptWord({ group, feedback, caret, selection }: {
  group: ReturnType<typeof promptWindow>['sections'][number]['words'][number]; feedback: string; caret: number; selection: string;
}) {
  const [start, end] = selection.split(':').map(Number);
  return <span className={group.space ? styles.space : styles.word}>
    {group.symbols.map((symbol, index) => <span key={index} className={styles.character} data-caret={index === caret} data-prompt-index={group.start + index}
      data-selected={index >= start && index < end}
      data-state={feedback[index] === '+' ? 'correct' : feedback[index] === '-' ? 'incorrect' : 'pending'}>
      {symbol.includes('\n') ? '↵' : symbol}
    </span>)}
    {group.lineBreak && <br />}
  </span>;
});

const PromptSection = memo(function PromptSection({ section, feedback, caret, start, end }: {
  section: ReturnType<typeof promptWindow>['sections'][number]; feedback: string; caret: number; start: number; end: number;
}) {
  // A fragment leaves word wrapping and the DOM used for caret measurement intact.
  return <>{section.words.map(group => {
    const length = group.symbols.length;
    const offset = group.start - section.start;
    const active = caret >= group.start && caret < group.start + length ? caret - group.start : -1;
    const selected = start < end && start < group.start + length && end > group.start
      ? Math.max(0, start - group.start) + ':' + (end - group.start) : '0:0';
    return <PromptWord key={group.start} group={group} feedback={feedback.slice(offset, offset + length)} caret={active} selection={selected} />;
  })}</>;
});

const Prompt = memo(function Prompt({ session, selection, focused, viewport, hideFeedback, caretMotion }: {
  session: TypingSession; selection: Selection; focused: boolean;
  viewport: React.RefObject<HTMLDivElement | null>; hideFeedback: boolean; caretMotion?: CaretMotion;
}) {
  const typed = sessionBuffer(session);
  const normalized = typed.symbols;
  const start = previewCaretIndex(typed, selection.start, typed.symbols.length);
  const end = previewCaretIndex(typed, selection.end, typed.symbols.length);
  const caret = selection.backward ? start : end;
  const { from, through } = useAlignedPromptWindow(session.promptGraphemes, caret, focused, viewport);
  const part = useMemo(() => promptWindow(session.promptGraphemes, from, through), [session.promptGraphemes, from, through]);
  const extra = part.to === session.promptGraphemes.length ? typed.symbols.slice(part.to, part.to + 72) : [];
  const character = (index: number, symbol: string, overflow = false) => <span key={index} className={styles.character} data-prompt-index={index}
    data-caret={focused && index === caret} data-selected={index >= start && index < end}
    data-state={overflow ? 'extra' : hideFeedback || index >= normalized.length ? 'pending'
      : normalized[index] === symbol ? 'correct' : 'incorrect'}>
    {symbol === '\n' || symbol === '\r\n' ? '↵' : symbol}
  </span>;
  return <div className={styles.viewport} ref={viewport} aria-hidden="true"><div className={styles.words}>
    {part.sections.map(section => {
      const selected = start < end && start < section.end && end > section.start;
      return <PromptSection key={section.key} section={section}
        feedback={hideFeedback ? '' : previewSectionFeedback(section, normalized)}
        caret={focused && caret >= section.start && caret < section.end ? caret : -1}
        start={selected ? Math.max(start, section.start) : 0} end={selected ? Math.min(end, section.end) : 0} />;
    })}
    {extra.length > 0 && <span className={styles.word}>{extra.map((symbol, index) => character(part.to + index, symbol, true))}</span>}
    {focused && caret >= part.to + extra.length && part.to === session.promptGraphemes.length && <span className={styles.character} data-caret="true" data-prompt-index={caret}> </span>}
  </div>
    {focused && caretMotion && caretMotion !== 'instant' && <PromptCaretMotion viewport={viewport} policy={caretMotion} prompt={session.promptGraphemes} />}
  </div>;
});

const PracticeReference = memo(function PracticeReference({ store, native, focused, showEditor, viewport, blind, caretMotion, typoDisplay }: {
  store: ReturnType<typeof createReferenceStore>; native: boolean; focused: boolean; showEditor: boolean;
  viewport: React.RefObject<HTMLDivElement | null>; blind: boolean; caretMotion?: CaretMotion; typoDisplay: TypoDisplay;
}) {
  const { session, selection } = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getInitial);
  const alignment = sessionWords(session);
  if (native) {
    const buffer = sessionBuffer(session);
    const caret = focused ? previewCaretIndex(buffer, selection.backward ? selection.start : selection.end, buffer.symbols.length) : null;
    return <ShapedReference session={session} blind={blind}
      caret={caret === null ? null : alignment?.caretAt(caret).anchor ?? caret} aligned={alignment?.targetFeedback()} />;
  }
  if (alignment) return <WordReference session={session} alignment={alignment} selection={selection}
    focused={focused && !showEditor} viewport={viewport} blind={blind} display={typoDisplay} motion={caretMotion} />;
  return <Prompt session={session} selection={selection} focused={focused && !showEditor} viewport={viewport} hideFeedback={blind} caretMotion={caretMotion} />;
});

export function ArenaWorkspace() {
  const [session, setSession] = useState(() => createSession(initialConfig, 0, soloRules(DEFAULT_UI_CONFIG)));
  const current = useRef(session);
  const adapter = useRef(createInputAdapterState());
  const generation = useRef(0);
  const [revision, setRevision] = useState(0);
  const [ui, setUI] = useState<TypingUIConfig>(DEFAULT_UI_CONFIG);
  const [history, setHistory] = useState<readonly HistoryRecord[]>([]);
  const [recentGhost, setRecentGhost] = useState<WordGhost | null>(null);
  const [racingGhost, setRacingGhost] = useState<WordGhost | null>(null);
  const ghostPoints = useRef<GhostPoint[]>([]);
  const [beforeResult, setBeforeResult] = useState<readonly HistoryRecord[]>([]);
  const [panel, setPanel] = useState<Panel>(null);
  const [legacy, setLegacy] = useState(false);
  const [draft, setDraft] = useState('');
  const privatePassage = useRef('');
  const [warning, setWarning] = useState('');
  const [notice, setNotice] = useState('');
  const [reference] = useState(() => createReferenceStore(session));
  const [focused, setFocused] = useState(false);
  const [settingsQuery, setSettingsQuery] = useState('');
  const [raceIntent, setRaceIntent] = useState<'create' | 'join'>();
  const [live, setLive] = useState(() => getLiveSessionMetrics(session));
  const input = useRef<HTMLTextAreaElement>(null);
  const focusAfterReset = useRef(false);
  const panelInvoker = useRef<HTMLElement | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const audio = useRef<AudioContext | null>(null);
  const loaded = useRef(false);
  const promptId = useId();
  const hintId = useId();

  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    const settings = loadPreferences(storage());
    const savedHistory = loadHistory(storage());
    const restored = settings.value === DEFAULT_PREFERENCES ? initialConfig
      : normalizeConfig({ ...settings.value.config, mode: settings.value.config.mode === 'custom' ? 'words' : settings.value.config.mode });
    const first = createSession(restored, 0, soloRules(settings.value.ui));
    current.current = first;
    setSession(first);
    reference.update(first, initialSelection);
    setUI(settings.value.ui);
    setLive(getLiveSessionMetrics(first));
    setHistory(savedHistory.value);
    setRecentGhost(loadGhost(storage()));
    setWarning(settings.warning ?? savedHistory.warning ?? '');
    const active = document.activeElement;
    if ((active === document.body || active === document.documentElement) && matchMedia('(hover: hover) and (pointer: fine)').matches) {
      input.current?.focus({ preventScroll: true });
    }
  }, [reference]);
  useEffect(() => () => { void audio.current?.close().catch(() => undefined); }, []);
  useLayoutEffect(() => {
    if (panel) {
      if (!panelInvoker.current && document.activeElement instanceof HTMLElement) panelInvoker.current = document.activeElement;
      return;
    }
    const invoker = panelInvoker.current;
    panelInvoker.current = null;
    if (focusAfterReset.current || (invoker && !invoker.isConnected)) {
      focusAfterReset.current = false;
      input.current?.focus({ preventScroll: true });
    } else {
      invoker?.focus({ preventScroll: true });
    }
  }, [revision, panel]);

  useLayoutEffect(() => {
    const field = input.current;
    if (!field) return;
    function enforceNativeRules(event: InputEvent) {
      const active = current.current;
      const rules = active.soloRules;
      if (!field || !rules || event.isComposing || adapter.current.composing) return;
      const { selectionStart: start, selectionEnd: end } = field;
      if (rules.space === 'standard' && event.inputType === 'insertText' && event.data === ' ' &&
        !isStandardSpace(field.value, start, end)) {
        event.preventDefault();
        return;
      }
      if (rules.correction === 'free') return;
      const buffer = sessionBuffer(active);
      const words = sessionWords(active);
      const floor = rules.correction === 'none' ? field.value.length
        : buffer.ends[(rules.correction === 'current-word' ? words?.currentStart ?? 0 : words?.protectedThrough ?? 0) - 1] ?? 0;
      if (start < floor || (start === end && start === floor && event.inputType.startsWith('delete') &&
        (rules.correction === 'none' || event.inputType.endsWith('Backward')))) event.preventDefault();
    }
    field.addEventListener('beforeinput', enforceNativeRules);
    return () => field.removeEventListener('beforeinput', enforceNativeRules);
  }, [revision, session.result, panel]);

  function storeUI(config: TypingConfig, appearance: TypingUIConfig) {
    window.setTimeout(() => {
      const saved = savePreferences(storage(), config, appearance);
      if (saved.warning) setWarning(saved.warning);
    }, 0);
  }

  function activate(next: TypingSession) {
    generation.current++;
    current.current = next;
    adapter.current = createInputAdapterState();
    setRevision(generation.current);
    setSession(next);
    setLive(getLiveSessionMetrics(next));
    reference.update(next, initialSelection);
    setRacingGhost(null);
    ghostPoints.current = [];
    setNotice('');
    if (input.current) input.current.value = '';
    if (viewport.current) viewport.current.scrollTop = 0;
  }

  function restart(same = true) {
    const previous = current.current;
    focusAfterReset.current = true;
    if (previous.challenge && !same) {
      setPanel(previous.challenge.kind === 'transcription' && previous.challenge.corpus in trainingTitles ? previous.challenge.corpus as TrainingSection : 'library');
      return;
    }
    if (previous.config.mode === 'quote' && !same) {
      const count = getQuoteOptions(previous.config.language).length;
      const index = (previous.config.quoteIndex + 1) % count;
      configure({ quoteIndex: index });
    } else {
      activate(restartSession(previous, same));
    }
  }

  function startChallenge(spec: ChallengeSpec, passage: string) {
    focusAfterReset.current = true;
    activate(createChallengeSession(spec, passage, soloRules(ui)));
    setPanel(null);
  }

  function configure(change: Partial<TypingConfig>) {
    const previous = current.current;
    const changedLanguage = change.language && change.language !== previous.config.language;
    const requested = normalizeConfig({ ...previous.config, ...(changedLanguage ? { quoteIndex: 0 } : {}), ...change });
    let config = requested.language === 'hindi' && ui.hindiInput === 'inscript'
      ? normalizeConfig({ ...requested, difficulty: 'normal', stopOnError: 'off' }) : requested;
    if (config.mode === 'custom') {
      config = { ...config, customText: validateCustomText(change.customText ?? previous.config.customText, true).text };
    }
    if (config.mode === 'custom' && !config.customText) {
      setDraft(privatePassage.current);
      setPanel('passage');
      return;
    }
    const variant = config.mode === 'quote' ? 0 : previous.variant;
    activate(createSession(config, variant, soloRules(ui)));
    storeUI(config, ui);
  }

  function publish(next: TypingSession) {
    const previous = current.current;
    if (previous === next) return;
    current.current = next;
    if (next.config.mode === 'words' && !next.invalidReasons.length && next.startedAtMs !== null
      && (next.text !== previous.text || next.result)) {
      const last = ghostPoints.current.at(-1);
      if (next.result || !last || next.elapsedMs - last.elapsedMs >= 250) {
        const correct = next.result?.characters.correct ?? (sessionWords(next)?.correct ?? sessionBuffer(next).correct);
        if (last?.elapsedMs === next.elapsedMs) ghostPoints.current.pop();
        if (ghostPoints.current.length < 899 || next.result) ghostPoints.current.push({ elapsedMs: next.elapsedMs, correct });
      }
    }
    if (next.status !== previous.status || next.result !== previous.result) setSession(next);
    if (next.result && !previous.result) {
      setBeforeResult(history);
      setLive(next.result);
      const completed = next.result;
      const points = ghostPoints.current;
      const ghostRun = completed.mode === 'words' && completed.reason === 'completed' && completed.measuredValid && points.length >= 2
        ? { config: next.config, variant: next.variant, soloRules: next.soloRules, points } : null;
      if (ghostRun) setRecentGhost(ghostRun);
      window.setTimeout(() => {
        const saved = appendHistory(storage(), completed, Date.now(), next.challenge ? undefined : next.config);
        setHistory(saved.value);
        if (saved.warning) setWarning(saved.warning);
        if (ghostRun) saveGhost(storage(), ghostRun);
      }, 0);
    }
  }
  const publishRef = useRef(publish);
  useEffect(() => { publishRef.current = publish; });
  useEffect(() => {
    if (session.status !== 'running') return;
    const run = generation.current;
    function sample() {
      if (run !== generation.current) return;
      const next = tickSession(current.current, performance.now());
      publishRef.current(next);
      if (!next.result) setLive(getLiveSessionMetrics(next));
      if (next.result && input.current && input.current.value !== next.text) input.current.value = next.text;
    }
    const interval = window.setInterval(sample, 240);
    document.addEventListener('visibilitychange', sample);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', sample);
    };
  }, [session.status, revision]);

  function sound() {
    if (!ui.sound || !ui.soundVolume || typeof AudioContext === 'undefined') return;
    try {
      const context = audio.current ??= new AudioContext();
      if (context.state === 'suspended') void context.resume().catch(() => undefined);
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = 490;
      gain.gain.setValueAtTime(ui.soundVolume * 0.035, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.055);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + 0.055);
    } catch { /* Audio is optional. */ }
  }

  function readSelection(element: HTMLTextAreaElement) {
    if (element !== input.current || adapter.current.composing) return;
    reference.update(current.current, {
      start: element.selectionStart, end: element.selectionEnd, backward: element.selectionDirection === 'backward',
    });
  }

  function accept(element: HTMLTextAreaElement, event: TypingInputEvent) {
    if (element !== input.current) return;
    const previous = current.current;
    const next = reduceInputEvent(previous, adapter.current, event);
    adapter.current = next.adapter;
    publish(next.session);
    if (next.adapter.composing || (event.type === 'input' && event.isComposing)) return;
    if (element.value !== next.session.text) {
      const caret = Math.min(element.selectionStart, next.session.text.length);
      element.value = next.session.text;
      element.setSelectionRange(caret, caret);
    }
    if (next.session.insertionAttempts > previous.insertionAttempts) sound();
    readSelection(element);
  }

  function openSettings(query = '') {
    setSettingsQuery(query);
    setPanel('settings');
  }

  function openRace(intent?: 'create' | 'join') {
    setRaceIntent(intent);
    setPanel('race');
  }

  function openCommands() { setPanel('commands'); }

  function racePersonalGhost() {
    if (!recentGhost) return;
    focusAfterReset.current = true;
    setPanel(null);
    activate(createSession(recentGhost.config, recentGhost.variant, recentGhost.soloRules));
    setRacingGhost(recentGhost);
  }

  function changePractice(change: Partial<TypingConfig>) {
    focusAfterReset.current = true;
    setPanel(null);
    configure(change);
  }

  function changeHindiInput(hindiInput: 'inscript' | 'system') {
    const config = normalizeConfig({ ...current.current.config, language: 'hindi', mode: 'words', quoteIndex: 0,
      ...(hindiInput === 'inscript' ? { difficulty: 'normal', stopOnError: 'off' } : {}) });
    const nextUI = { ...ui, hindiInput };
    focusAfterReset.current = true;
    setPanel(null);
    setUI(nextUI);
    activate(createSession(config, current.current.variant, soloRules(nextUI)));
    storeUI(config, nextUI);
  }

  function shortcuts(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing || adapter.current.composing || event.repeat || panel) return;
    if (event.key === 'Escape' && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      openCommands();
    } else if (event.altKey && ['r', 'n'].includes(event.key.toLowerCase())) {
      event.preventDefault();
      restart(event.key.toLowerCase() === 'r');
    }
  }

  function mapHindiKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (config.language !== 'hindi' || (session.challenge?.layout ?? ui.hindiInput) !== 'inscript' || session.result
      || event.nativeEvent.isComposing || adapter.current.composing || event.ctrlKey || event.metaKey || event.altKey) return;
    const letter = INSCRIPT_KEY_MAP[event.key];
    if (!letter) return;
    event.preventDefault();
    const editor = event.currentTarget;
    editor.setRangeText(letter, editor.selectionStart, editor.selectionEnd, 'end');
    current.current = invalidateSession(current.current, 'mapped-key-edits');
    accept(editor, { type: 'input', text: editor.value, nowMs: performance.now(), source: 'keyboard' });
  }

  const config = session.config;
  const practiceText = config.mode !== 'zen';
  const challenge = session.challenge;
  const lang = challenge?.pack ?? (config.language === 'hindi' ? 'hi' : 'en');
  const latinFontOverride = lang === 'en-Latn' && ui.fontFamily === 'roboto-mono';
  const needsNativeShaping = useMemo(() => config.mode === 'custom' &&
    /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(session.prompt), [config.mode, session.prompt]);
  const nativeReference = challenge ? !challenge.pack.endsWith('-Latn') : needsNativeShaping || config.language === 'hindi';
  const showEditor = nativeReference || !practiceText || ui.showInput;
  const quoteOptions = getQuoteOptions(config.language);
  const paletteCommands: ArenaCommand[] = panel === 'commands' ? [
    { id: 'multiplayer', label: 'Open multiplayer', terms: 'race duel local ghost private room', section: 'Practice' },
    { id: 'library', label: 'Open Language Lab', terms: 'library change script keyboard vocabulary category frequency difficulty', section: 'Practice' },
    ...Object.entries(trainingTitles).map(([id, label]) => ({ id, label, terms: 'start training practice', section: 'Practice' })),
    ...(raceEnabled ? [
      { id: 'race-create', label: 'Create a friend room', terms: 'multiplayer race', section: 'Multiplayer' },
      { id: 'race-join', label: 'Join a private room', terms: 'multiplayer race invitation', section: 'Multiplayer' },
    ] : []),
    { id: 'retry', label: 'Retry same passage', terms: 'restart test', section: 'Solo' },
    { id: 'new', label: 'New test', section: 'Solo' },
    { id: 'drills', label: 'Timed passage drills', section: 'Solo' },
    ...modes.map(mode => ({ id: mode.id, label: mode.label + ' mode', terms: 'change mode', section: 'Solo' })),
    ...timePresets.map(duration => ({ id: 'duration-' + duration, label: duration + ' seconds', terms: 'change time duration', section: 'Solo' })),
    ...wordPresets.map(count => ({ id: 'count-' + count, label: count + ' words', terms: 'change word count', section: 'Solo' })),
    { id: 'punctuation', label: (config.punctuation ? 'Disable' : 'Enable') + ' punctuation', section: 'Solo' },
    { id: 'numbers', label: (config.numbers ? 'Disable' : 'Enable') + ' numbers', section: 'Solo' },
    { id: 'en', label: 'Use English', terms: 'change language', section: 'Input' },
    { id: 'hi', label: 'Use Hindi system keyboard', terms: 'change language layout', section: 'Input' },
    { id: 'hi-inscript', label: 'Use Hindi InScript', terms: 'change language keyboard layout', section: 'Input' },
    { id: 'history', label: 'Practice history', section: 'Results' },
    ...['theme', 'font', 'caret', 'difficulty'].map(label => ({ id: 'settings-' + label, label: 'Change ' + label, section: 'Settings' })),
    { id: 'settings', label: 'Open all settings', section: 'Settings' },
  ] : [];

  function runCommand(id: string) {
    if (id === 'library' || id === 'history' || Object.hasOwn(trainingTitles, id)) {
      setPanel(id as Panel);
      return;
    }
    if (id === 'multiplayer') return openRace();
    if (id.startsWith('settings')) return openSettings(id.slice('settings-'.length));
    if (id === 'race-create' || id === 'race-join') return openRace(id === 'race-create' ? 'create' : 'join');
    if (id === 'retry' || id === 'new') {
      setPanel(null);
      return restart(id === 'retry');
    }
    if (id === 'drills') {
      setPanel(null);
      return setLegacy(true);
    }
    if (id === 'hi' || id === 'hi-inscript') return changeHindiInput(id === 'hi' ? 'system' : 'inscript');
    if (id === 'en') return changePractice({ language: 'english', mode: config.mode === 'custom' ? 'words' : config.mode });
    if (id === 'punctuation' || id === 'numbers') {
      return changePractice({ mode: config.mode === 'time' ? 'time' : 'words', [id]: !config[id] });
    }
    const mode = modes.find(option => option.id === id);
    if (mode) return changePractice({ mode: mode.id, customText: privatePassage.current });
    const duration = timePresets.find(value => id === 'duration-' + value);
    if (duration) return changePractice({ mode: 'time', durationSeconds: duration });
    const count = wordPresets.find(value => id === 'count-' + value);
    if (count) changePractice({ mode: 'words', wordCount: count });
  }

  if (legacy) return <div>
    <button className={styles.returnToArena} onClick={() => setLegacy(false)}>Back to Arena</button>
    <Suspense fallback={<p role="status">Loading timed passage drills…</p>}><PassageDrills /></Suspense>
  </div>;

  return <div className={styles.page} data-theme={ui.theme} data-motion={ui.reduceMotion ? 'reduced' : 'normal'}
    data-font={ui.fontFamily ?? 'interface'} data-focus={ui.focusMode && focused && session.status === 'running'}
    style={{ '--arena-text-size': ui.fontSize + 'px', '--arena-line-height': ui.lineHeight ?? 1.65,
      '--custom-correct': ui.correctColor, '--custom-incorrect': ui.incorrectColor } as CSSProperties}
    onKeyDown={shortcuts}>
    <header className={styles.header}>
      <Link className={styles.wordmark} href="/" aria-label="BhashaYantra home"><InfinityIcon size={28} weight="bold" aria-hidden="true" />bhashayantra</Link>
      <nav className={styles.nav} aria-label="Arena">
        <button className={styles.navIcon} aria-label="Practice library" title="Practice library" onClick={() => setPanel('library')}><Books size={21} aria-hidden="true" /></button>
        <button className={styles.navIcon} aria-label="History" title="History" onClick={() => setPanel('history')}><ListBullets size={21} aria-hidden="true" /></button>
        <button className={styles.navIcon} aria-label="Settings" title="Settings" onClick={() => openSettings()}><GearSix size={21} aria-hidden="true" /></button>
        <Link className={styles.website} href="/"><ArrowLeft size={16} aria-hidden="true" /> Website</Link>
      </nav>
    </header>

    <main className={styles.main} id="main-content">
      <h1 className={styles.srOnly}>Typing Arena</h1>
      <div className={styles.activityBar} role="group" aria-label="Arena activities">
        <button type="button" aria-pressed={panel !== 'race' && !(panel && Object.hasOwn(trainingTitles, panel))}
          onClick={() => {
            if (session.result) restart();
            else input.current?.focus({ preventScroll: true });
          }}><Keyboard size={18} aria-hidden="true" />Solo</button>
        <button type="button" aria-haspopup="dialog" onClick={() => openRace()}><UsersThree size={19} aria-hidden="true" />Multiplayer</button>
        <button type="button" aria-haspopup="dialog" onClick={() => setPanel('grammar')}><Books size={17} aria-hidden="true" />Training</button>
      </div>
      <div className={styles.toolbar}>
        <div className={styles.modeList} role="group" aria-label="Practice mode">{modes.map(mode =>
          <button key={mode.id} type="button" aria-pressed={!challenge && mode.id === config.mode}
            onClick={() => configure({ mode: mode.id, customText: privatePassage.current })}>{mode.label}</button>)}</div>
        <div className={styles.ruleList}>
          {!challenge && config.language === 'hindi' && <label>Input
            <select aria-label="Hindi input" value={ui.hindiInput ?? 'system'} onChange={event => {
              const hindiInput = event.currentTarget.value as TypingUIConfig['hindiInput'];
              const nextUI = { ...ui, hindiInput };
              const nextConfig = hindiInput === 'inscript' ? normalizeConfig({ ...config, difficulty: 'normal', stopOnError: 'off' }) : config;
              setUI(nextUI);
              activate(createSession(nextConfig, session.variant, soloRules(nextUI)));
              storeUI(nextConfig, nextUI);
            }}>
              <option value="system">System keyboard</option><option value="inscript">InScript keys</option>
            </select></label>}
          {!challenge && (config.mode === 'time' || config.mode === 'words') && <div className={styles.presets} role="group" aria-label={config.mode === 'time' ? 'Time presets' : 'Word presets'}>
            {(config.mode === 'time' ? timePresets : wordPresets).map(value => <button key={value} aria-label={value + (config.mode === 'time' ? ' seconds' : ' words')}
              aria-pressed={value === (config.mode === 'time' ? config.durationSeconds : config.wordCount)}
              onClick={() => configure(config.mode === 'time' ? { durationSeconds: value } : { wordCount: value })}>{value}</button>)}
          </div>}
          {!challenge && (config.mode === 'time' || config.mode === 'words') && <details className={styles.moreRules}><summary aria-label="Practice options" title="Practice options">···</summary><div>          {!challenge && (config.mode === 'time' || config.mode === 'words') && <label>
            {config.mode === 'time' ? 'Duration' : 'Word count'}
            <select aria-label={config.mode === 'time' ? 'Duration' : 'Word count'} value={config.mode === 'time' ? config.durationSeconds : config.wordCount}
              onChange={event => configure(config.mode === 'time'
                ? { durationSeconds: Number(event.currentTarget.value) } : { wordCount: Number(event.currentTarget.value) })}>
              {[...new Set([...(config.mode === 'time' ? timePresets : wordPresets), config.mode === 'time' ? config.durationSeconds : config.wordCount])]
                .sort((a, b) => a - b).map(value => <option key={value} value={value}>{value}{config.mode === 'time' ? ' s' : ' words'}</option>)}
            </select>
          </label>}
<form className={styles.numberForm} onSubmit={event => {
            event.preventDefault();
            const field = new FormData(event.currentTarget).get('custom-amount');
            const value = typeof field === 'string' ? Number(field) : 0;
            if (Number.isSafeInteger(value) && value > 0 && value <= (config.mode === 'time' ? typingLimits.maxDurationSeconds : typingLimits.maxWordCount)) {
              configure(config.mode === 'time' ? { durationSeconds: value } : { wordCount: value });
              event.currentTarget.reset();
            }
          }}>
            <input name="custom-amount" type="number" min="1" max={config.mode === 'time' ? 600 : 1000}
              aria-label={config.mode === 'time' ? 'Custom seconds' : 'Custom word count'} placeholder={config.mode === 'time' ? 'Seconds' : 'Words'} required />
            <button className={styles.secondary}>Set</button>
          </form>
            <button type="button" aria-pressed={config.punctuation} onClick={() => configure({ punctuation: !config.punctuation })}>Punctuation</button>
            <button type="button" aria-pressed={config.numbers} onClick={() => configure({ numbers: !config.numbers })}>Numbers</button>
          </div></details>}
          {config.mode === 'quote' && <label>Passage
            <select aria-label="Passage" value={config.quoteIndex} onChange={event => configure({ quoteIndex: Number(event.currentTarget.value) })}>
              {quoteOptions.map((quote, index) => <option key={quote.id} value={quote.index}>{quote.length} · {index + 1}</option>)}
            </select></label>}
          {!challenge && config.mode === 'custom' && <button className={styles.secondary} onClick={() => { setDraft(privatePassage.current); setPanel('passage'); }}>Edit passage</button>}

        </div>
      </div>

      <div className={styles.intro}>
        <label className={styles.language}><Globe size={15} aria-hidden="true" />
          <select aria-label="Language" value={challenge ? 'pack' : config.language} onChange={event => {
            if (event.target.value === 'library') setPanel('library');
            else configure({ language: event.target.value as TypingConfig['language'], ...(challenge ? { mode: 'words' as const } : {}) });
          }}>
            {challenge && <option value="pack">{new Intl.DisplayNames('en', { type: 'language' }).of(challenge.pack)}</option>}
            {Object.entries(languages).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            <option value="library">Explore languages…</option>
          </select>
        </label>
        <button className={styles.textLink} onClick={() => setPanel('library')}>{challenge?.title ?? 'Vocabulary'}</button>
      </div>
      {!session.result && <section className={styles.practice} aria-label={(challenge?.title ?? languages[config.language]) + ' typing practice'}>
        <div className={styles.statusBar}>
          <span>{challenge?.title ?? ''}</span>
          <div>
            {(ui.showTimer ?? true) && <span className={styles.clock} role="timer" aria-label={config.mode === 'time' ? 'Time remaining' : 'Elapsed time'}>
              {shortClock(live.remainingSeconds ?? Math.floor(live.elapsedMs / 1000))}
            </span>}
            {(ui.showWpm ?? ui.liveStats) && session.startedAtMs !== null && <span>{displayMetric(practiceText ? live.wpm : live.rawWpm)} WPM</span>}
            {(ui.showAccuracy ?? ui.liveStats) && live.accuracy !== null && <span>{displayMetric(live.accuracy, '%')}</span>}
          </div>
          <span className={styles.focusCue} data-engaged={focused}>
            {focused ? (session.status === 'running' ? 'Typing' : 'Ready to type') : 'Select passage to type'}
          </span>
        </div>
        {racingGhost && <div className={styles.ghostLane}>
          <span>Previous run</span>
          <progress aria-label="Recorded ghost progress" max={session.promptGraphemes.length}
            value={session.startedAtMs === null ? 0 : (racingGhost.points.findLast(point => point.elapsedMs <= live.elapsedMs)?.correct ?? 0)} />
          <span>Local replay</span>
        </div>}
        <p className={styles.srOnly} id={promptId} lang={lang}>{practiceText ? 'Practice prompt: ' + session.prompt : ''}</p>
        <div className={styles.surface} data-caret-style={ui.caretStyle} data-blink={ui.smoothCaret} data-focused={focused}
          data-editor={showEditor} data-typo-notes={!ui.blind && (ui.typoDisplay === 'below' || ui.typoDisplay === 'both')} lang={lang} dir={challenge?.direction ?? (needsNativeShaping ? 'auto' : 'ltr')} style={challenge?.fontFamily && !latinFontOverride ? { fontFamily: challenge.fontFamily } : undefined}>
          {practiceText && <PracticeReference store={reference} native={nativeReference} focused={focused} showEditor={showEditor}
            viewport={viewport} blind={ui.blind} typoDisplay={ui.typoDisplay ?? 'expected'}
            caretMotion={ui.caretStyle === 'line' && !ui.reduceMotion ? ui.caretMotion : undefined} />}
          <textarea key={revision} ref={input} aria-label="Typing input" aria-describedby={promptId + ' ' + hintId}
            className={styles.input} dir={needsNativeShaping ? 'auto' : undefined} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
            maxLength={config.mode === 'zen' ? typingLimits.zenText : typingLimits.inputText}
            placeholder={!practiceText ? 'Start typing here…' : showEditor ? 'Type or edit your response' : undefined}
            onFocus={event => {
              // Chrome can return focus with the editing selection still in the dialog.
              // Use Arena's last range because the textarea can report zero during close.
              if (panel === 'commands' && panelInvoker.current === event.currentTarget && !adapter.current.composing) {
                const { start, end, backward } = reference.getSnapshot().selection;
                event.currentTarget.setSelectionRange(start, end, backward ? 'backward' : 'forward');
              }
              setFocused(true);
            }}
            onBlur={() => setFocused(false)}
            onSelect={event => readSelection(event.currentTarget)}
            onKeyDown={event => {
              if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === 'i'
                && !event.nativeEvent.isComposing && !adapter.current.composing && session.prompt.includes('\t')) {
                event.preventDefault();
                document.execCommand('insertText', false, '\t');
              } else mapHindiKey(event);
            }}
            onPointerDown={event => {
              if (showEditor || event.button !== 0) return;
              event.preventDefault();
              const element = event.currentTarget;
              element.focus({ preventScroll: true });
              const hit = document.elementsFromPoint(event.clientX, event.clientY)
                .map(node => node.closest<HTMLElement>('[data-buffer-offset]'))
                .find(node => node && viewport.current?.contains(node));
              if (hit && !adapter.current.composing) {
                const bounds = hit.getBoundingClientRect();
                const after = !hit.dataset.bufferEmpty || hit.dataset.bufferEmpty === 'false';
                const offset = Number(hit.dataset.bufferOffset) + Number(after && event.clientX > bounds.x + bounds.width / 2);
                const nativeOffset = sessionBuffer(current.current).ends[offset - 1] ?? 0;
                if (event.shiftKey) {
                  const anchor = element.selectionDirection === 'backward' ? element.selectionEnd : element.selectionStart;
                  element.setSelectionRange(Math.min(anchor, nativeOffset), Math.max(anchor, nativeOffset), nativeOffset < anchor ? 'backward' : 'forward');
                } else element.setSelectionRange(nativeOffset, nativeOffset);
              }
              readSelection(element);
            }}
            onChange={event => {
              const native = event.nativeEvent as InputEvent;
              const kind = native.inputType ?? '';
              accept(event.currentTarget, { type: 'input', text: event.currentTarget.value, nowMs: performance.now(),
                isComposing: native.isComposing, source: kind.startsWith('insertFromPaste') || kind === 'insertFromDrop' ? 'paste'
                  : kind === 'insertReplacementText' ? 'replacement' : 'keyboard' });
            }}
            onCompositionStart={event => accept(event.currentTarget, { type: 'composition-start' })}
            onCompositionEnd={event => accept(event.currentTarget, { type: 'composition-end', text: event.currentTarget.value, nowMs: performance.now() })}
            onPaste={event => {
              event.preventDefault();
              setNotice('Paste your source text in Custom mode.');
            }}
            onDrop={event => event.preventDefault()} />
        </div>
        <div className={styles.practiceFooter}>
          <p id={hintId} className={styles.srOnly}>{config.language === 'hindi' && (ui.hindiInput === 'inscript'
            ? 'InScript base and Shift keys · Normal practice · ' : 'System Hindi keyboard · ')}{modeDetails[config.mode]}{session.prompt.includes('\t') ? ' Press Alt+I to type a tab.' : ''}</p>
          <div className={styles.resultActions}>
            <button className={styles.secondary} title="Retry same passage" aria-label="Restart same passage" onClick={() => restart()}><ArrowCounterClockwise size={19} aria-hidden="true" />Restart</button>
            {(config.mode === 'zen' || session.exactCustom) && <button className={styles.primary} disabled={session.status !== 'running'}
              onClick={() => publish(finishSession(current.current, performance.now()))}>Finish</button>}
            {config.mode !== 'zen' && <button className={styles.secondary} onClick={() => restart(false)}>New test</button>}
          </div>
        </div>
        {notice && <p role="status" className={styles.notice}>{notice}</p>}
      </section>}

      {session.result && <ArenaResults session={session} history={beforeResult} onRetry={() => restart()}
        onNew={() => restart(false)} onPersonalGhost={recentGhost ? racePersonalGhost : undefined} onMistakes={words => {
          const text = words.join(' ');
          privatePassage.current = text;
          focusAfterReset.current = true;
          configure({ mode: 'custom', customText: text });
        }} />}
      {warning && <p className={styles.notice} role="status">{warning}</p>}

      <footer className={styles.footer}>
        <button className={styles.secondary} onClick={openCommands}><Command size={16} aria-hidden="true" /> Commands <kbd>Esc</kbd></button>
        <span><kbd>Alt R</kbd> Retry <span className={styles.footerDivider}>·</span> <kbd>Alt N</kbd> New test</span>
        <button className={styles.secondary} onClick={() => { activate(restartSession(current.current, true)); setLegacy(true); }}>Timed passage drills</button>
      </footer>
      <div className={styles.bottomLine}><span>Arena Infinity</span><button onClick={() => openSettings()}>Theme · {ui.theme === 'dark' ? 'Obsidian' : ui.theme}</button></div>
    </main>

    {(panel === 'library' || (panel && panel in trainingTitles)) && <ArenaDialog title={panel === 'library' ? 'Practice library' : trainingTitles[panel as TrainingSection]} onClose={() => setPanel(null)}>
      <nav className={styles.trainingNav} aria-label="Practice areas">
        {Object.entries({ library: 'Vocabulary', ...trainingTitles }).map(([id,label]) =>
          <button key={id} aria-pressed={panel === id} onClick={() => setPanel(id as Panel)}>{label}</button>)}
      </nav>
      <Suspense fallback={<p role="status">Loading practice…</p>}>{panel === 'library'
        ? <Library onStart={startChallenge} previous={challenge?.kind === 'transcription' ? undefined : challenge} />
        : <Training section={panel as TrainingSection} language={config.language} onPractice={(text, lessonLanguage) => {
          const language = lessonLanguage ?? (panel === 'science' ? 'english' : config.language);
          const pack = language === 'hindi' ? 'hi-Deva' : 'en-Latn';
          startChallenge({ pack, kind: 'transcription', title: trainingTitles[panel as TrainingSection], direction: 'ltr',
            contentVersion: 'training-1', corpus: panel, category: panel, seed: 0, count: 1, layout: 'system', scoring: 'local-grapheme-v1', competitive: false }, text);
        }} />}</Suspense>
    </ArenaDialog>}
    {panel === 'settings' && <ArenaDialog title="Settings" onClose={() => setPanel(null)}>
      <ArenaSettings initialQuery={settingsQuery} config={config} ui={ui} onConfig={configure} onUI={change => {
        const next = { ...ui, ...change };
        setUI(next);
        if ((change.correction !== undefined || change.spaceHandling !== undefined) && current.current.soloRules) {
          const running = current.current;
          focusAfterReset.current = true;
          activate(running.challenge ? createChallengeSession(running.challenge, running.prompt, soloRules(next))
            : createSession(running.config, running.variant, soloRules(next)));
        }
        storeUI(config, next);
      }} />
    </ArenaDialog>}
    {panel === 'history' && <ArenaDialog title="Practice history" onClose={() => setPanel(null)}><ArenaHistory records={history} /></ArenaDialog>}
    {panel === 'race' && <ArenaDialog title={raceEnabled ? 'Race rooms' : 'Multiplayer'} onClose={() => setPanel(null)}>
      {raceEnabled ? <Suspense fallback={<p role="status">Connecting to the race service…</p>}>
        <ArenaRace initialIntent={raceIntent} onPersonalGhost={recentGhost ? racePersonalGhost : undefined} />
      </Suspense> : <div className={styles.offlineRace}>
        <p>Live rooms are unavailable in this build.</p>
        <h3>Personal Ghost</h3>
        {recentGhost
          ? <button className={styles.primary} onClick={racePersonalGhost}>Race your ghost</button>
          : <p>Complete a valid Words attempt to race against your own recorded pace.</p>}
      </div>}
    </ArenaDialog>}
    {panel === 'commands' && <CommandPalette commands={paletteCommands} onRun={runCommand} onClose={() => setPanel(null)} />}
    {panel === 'passage' && <ArenaDialog title="Your practice passage" onClose={() => setPanel(null)}>
      <form className={styles.passageForm} onSubmit={event => {
        event.preventDefault();
        const valid = validateCustomText(draft, true);
        if (!valid.valid) return;
        privatePassage.current = valid.text;
        focusAfterReset.current = true;
        configure({ mode: 'custom', customText: valid.text });
        setPanel(null);
      }}>
        <label>Passage <textarea rows={7} value={draft} maxLength={typingLimits.customText}
          onChange={event => setDraft(event.currentTarget.value)} data-dialog-focus required /></label>
        <p className={styles.muted}>{draft.length} / {typingLimits.customText} characters. Saved results contain totals only.</p>
        <button className={styles.primary} disabled={!validateCustomText(draft, true).valid}>Start custom practice</button>
      </form>
    </ArenaDialog>}
  </div>;
}
