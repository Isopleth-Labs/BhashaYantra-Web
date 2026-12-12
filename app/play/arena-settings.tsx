'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { arenaFonts, arenaLineHeights, validArenaColor, type CaretMotion, type TypingUIConfig } from './typing-storage';
import { type TypingConfig } from './typing-engine';
import styles from './arena.module.css';

const themeOptions = {
  dark: 'Obsidian', graphite: 'Graphite', light: 'Ivory', midnight: 'Midnight', forest: 'Deep forest',
  terminal: 'Classic terminal', contrast: 'High contrast', system: 'System', custom: 'Custom',
} satisfies Record<TypingUIConfig['theme'], string>;

export function ArenaDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const element = dialog.current;
    if (!element || element.open) return;
    element.showModal();
    element.querySelector<HTMLElement>('[data-dialog-focus]')?.focus();
  }, []);
  return <dialog ref={dialog} className={styles.dialog} aria-labelledby={id} onClose={onClose}
    onKeyDown={event => {
      if (event.key !== 'Tab' || event.defaultPrevented) return;
      const dialog = event.currentTarget;
      const items = Array.from(dialog.querySelectorAll<HTMLElement>(
        'a[href], button, input, select, textarea, summary, [tabindex]',
      )).filter(item => item.tabIndex >= 0 && !item.matches(':disabled') && item.getClientRects().length);
      const first = items[0];
      const last = items.at(-1);
      if (first && last && document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    }}>
    <header className={styles.dialogHeader}>
      <h2 id={id}>{title}</h2>
      <form method="dialog"><button className={styles.secondary}>Close</button></form>
    </header>
    {children}
  </dialog>;
}

const fontLabels = {
  interface: 'Interface', mono: 'System monospace', 'roboto-mono': 'Roboto Mono (Latin)', serif: 'Serif',
};

export function ArenaSettings({ config, ui, onConfig, onUI, initialQuery = '' }: {
  config: TypingConfig; ui: TypingUIConfig; initialQuery?: string;
  onConfig: (change: Partial<TypingConfig>) => void;
  onUI: (change: Partial<TypingUIConfig>) => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const motionHint = useId();
  const wordRulesHint = useId();
  const [colorWarning, setColorWarning] = useState('');
  const mapped = config.language === 'hindi' && ui.hindiInput === 'inscript';
  const toggle = (label: string, checked: boolean, apply: (checked: boolean) => void) =>
    <label className={styles.setting}><span>{label}</span><input type="checkbox" checked={checked}
      onChange={event => apply(event.currentTarget.checked)} /></label>;
  const editors = [
    { name: 'Theme appearance color', node: <label className={styles.setting}>Theme
      <select aria-label="Theme" value={ui.theme} onChange={e => onUI({ theme: e.currentTarget.value as TypingUIConfig['theme'] })}>
        {Object.entries(themeOptions).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
      </select></label> },
    { name: 'Correct incorrect text color custom', node: ui.theme === 'custom' && <div className={styles.customColors}>
      {(['correctColor', 'incorrectColor'] as const).map(key => {
        const label = key === 'correctColor' ? 'Correct text' : 'Incorrect text';
        const color = ui[key] ?? (key === 'correctColor' ? '#ecdfc7' : '#f09185');
        return <label className={styles.setting} key={key}>{label}
          <input type="color" value={color} onChange={event => {
            const value = event.currentTarget.value;
            if (validArenaColor(value)) {
              setColorWarning('');
              onUI({ [key]: value });
            } else {
              setColorWarning(label + ' needs stronger contrast against the typing surface.');
            }
          }} />
        </label>;
      })}
      {colorWarning && <p role="status">{colorWarning}</p>}
    </div> },
    { name: 'Font family serif mono Roboto Latin', node: <label className={styles.setting}>Font family
      <select value={ui.fontFamily ?? 'interface'} onChange={e => onUI({ fontFamily: e.currentTarget.value as TypingUIConfig['fontFamily'] })}>
        {arenaFonts.map(font => <option key={font} value={font}>{fontLabels[font]}</option>)}
      </select></label> },
    { name: 'Font size text', node: <label className={styles.setting}>Font size
      <select value={ui.fontSize} onChange={e => onUI({ fontSize: Number(e.currentTarget.value) as TypingUIConfig['fontSize'] })}>
        {[22, 28, 34].map(size => <option value={size} key={size}>{size} pixels</option>)}
      </select></label> },
    { name: 'Line height spacing', node: <label className={styles.setting}>Line height
      <select value={ui.lineHeight ?? 1.65} onChange={e => onUI({ lineHeight: Number(e.currentTarget.value) as TypingUIConfig['lineHeight'] })}>
        {arenaLineHeights.map((height, index) => <option value={height} key={height}>{['Compact', 'Balanced', 'Airy'][index]}</option>)}
      </select></label> },
    { name: 'Caret style cursor', node: <label className={styles.setting}>Caret style
      <select value={ui.caretStyle} onChange={e => onUI({ caretStyle: e.currentTarget.value as TypingUIConfig['caretStyle'] })}>
        <option value="line">Line</option><option value="block">Block</option><option value="underline">Underline</option>
      </select></label> },
    { name: 'Caret movement cursor motion animation', node: <div>
      <label className={styles.setting}>Caret movement
        <select value={ui.caretMotion ?? 'instant'} aria-describedby={motionHint}
          onChange={e => onUI({ caretMotion: e.currentTarget.value as CaretMotion })}>
          <option value="instant">Instant</option>
          <option value="short-8">Short · 8 ms</option>
          <option value="short-16">Short · 16 ms</option>
          <option value="adaptive">Refresh-aware adaptive</option>
        </select>
      </label>
      <p className={styles.muted} id={motionHint}>Movement applies to the line caret during forward typing. Backspace and line changes stay instant.</p>
    </div> },
    { name: 'Correction freedom backspace confidence previous words', node: <div>
      <label className={styles.setting}>Correction freedom
        <select value={ui.correction ?? 'free'} aria-describedby={wordRulesHint}
          onChange={event => onUI({ correction: event.currentTarget.value as TypingUIConfig['correction'] })}>
          <option value="free">Free editing</option>
          <option value="previous-errors">Previous errors only</option>
          <option value="current-word">Current word only</option>
          <option value="none">No correction</option>
        </select>
      </label>
      <p className={styles.muted} id={wordRulesHint}>Applies to Solo words and timed word practice. Changing a word rule starts a fresh attempt.</p>
    </div> },
    { name: 'Space handling word separators strict exact whitespace', node: <label className={styles.setting}>Space handling
      <select value={ui.spaceHandling ?? 'standard'} aria-describedby={wordRulesHint}
        onChange={event => onUI({ spaceHandling: event.currentTarget.value as TypingUIConfig['spaceHandling'] })}>
        <option value="standard">Standard word separators</option>
        <option value="strict">Strict Space</option>
        <option value="exact">Exact whitespace</option>
      </select>
    </label> },
    { name: 'Typo feedback show typed extra expected', node: <label className={styles.setting}>Typo feedback
      <select value={ui.typoDisplay ?? 'expected'}
        onChange={event => onUI({ typoDisplay: event.currentTarget.value as TypingUIConfig['typoDisplay'] })}>
        <option value="expected">Highlight expected text</option>
        <option value="typed">Show typed text in place</option>
        <option value="below">Show typed text below</option>
        <option value="both">Show typed text with expected text below</option>
      </select>
    </label> },
    { name: 'Caret animation blink', node: toggle('Caret blink', ui.smoothCaret, smoothCaret => onUI({ smoothCaret })) },
    { name: 'Reduce motion animation', node: toggle('Reduce motion', ui.reduceMotion ?? false, reduceMotion => onUI({ reduceMotion })) },
    { name: 'Focus mode hide controls', node: toggle('Focus while typing', ui.focusMode ?? false, focusMode => onUI({ focusMode })) },
    { name: 'Show native input editor', node: toggle('Show native editor', ui.showInput, showInput => onUI({ showInput })) },
    { name: 'Live timer clock elapsed', node: toggle('Show timer', ui.showTimer ?? true, showTimer => onUI({ showTimer })) },
    { name: 'Live WPM speed', node: toggle('Show live speed', ui.showWpm ?? ui.liveStats, showWpm => onUI({ showWpm })) },
    { name: 'Live accuracy', node: toggle('Show live accuracy', ui.showAccuracy ?? ui.liveStats, showAccuracy => onUI({ showAccuracy })) },
    { name: 'Sound audio feedback', node: toggle('Typing sound', ui.sound, sound => onUI({ sound })) },
    { name: 'Sound audio volume', node: ui.sound && <label className={styles.setting}>Sound volume
      <input type="range" min="0" max="1" step="0.05" value={ui.soundVolume}
        onChange={e => onUI({ soundVolume: Number(e.currentTarget.value) })} /></label> },
    { name: 'Difficulty normal expert master', node: <label className={styles.setting}>Difficulty
      <select disabled={mapped} value={config.difficulty} onChange={e => onConfig({ difficulty: e.currentTarget.value as TypingConfig['difficulty'] })}>
        <option value="normal">Normal</option><option value="expert">Expert</option><option value="master">Master</option>
      </select></label> },
    { name: 'Stop on errors letter word correction', node: <label className={styles.setting}>Stop on error
      <select aria-label="Stop on error" disabled={mapped} value={config.stopOnError} onChange={e => onConfig({ stopOnError: e.currentTarget.value as TypingConfig['stopOnError'] })}>
        <option value="off">Off</option><option value="letter">Character</option><option value="word">Word</option>
      </select></label> },
    { name: 'Show feedback blind', node: toggle('Hide feedback while typing', ui.blind, blind => onUI({ blind })) },
  ].filter(entry => entry.node && entry.name.toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <label className={styles.search}>Search settings
      <input type="search" data-dialog-focus value={query} onChange={e => setQuery(e.currentTarget.value)} placeholder="Try caret or difficulty" />
    </label>
    <div className={styles.settingList}>
      {mapped && <p className={styles.muted}>InScript keys use normal practice so matras can be entered after their consonant.</p>}
      {editors.map(entry => <div key={entry.name}>{entry.node}</div>)}
      {!editors.length && <p role="status">No matching settings.</p>}
    </div>
  </>;
}
