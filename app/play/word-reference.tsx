
'use client';

import { memo, useMemo, type RefObject } from 'react';
import { previewCaretIndex } from './preview-model';
import { segmentText, sessionBuffer, type sessionWords, type TypingSession } from './typing-engine';
import { useAlignedPromptWindow } from './aligned-prompt-window';
import { PromptCaretMotion } from './prompt-caret-motion';
import type { CaretMotion } from './typing-storage';
import type { TypoDisplay } from './word-editing';
import styles from './arena.module.css';

type Alignment = NonNullable<ReturnType<typeof sessionWords>>;
type Caret = ReturnType<Alignment['caretAt']>;
type Selection = { start: number; end: number; backward: boolean };
const extraLimit = 24;

function Extra({ text, offset, caret, from, to }: {
  text: readonly string[]; offset: number; caret: number; from: number; to: number;
}) {
  const tail = Math.max(0, text.length - extraLimit);
  const position = caret - offset;
  // Keep the tail at the word boundary and hold earlier pages steady while
  // the caret moves inside them. Changing the caret alone should not rewrap a run.
  const start = position >= 0 && position < tail
    ? Math.max(0, tail - Math.ceil((tail - position) / extraLimit) * extraLimit) : tail;
  const end = Math.min(text.length, start + extraLimit);
  return <>{start > 0 && <span className={styles.omittedGlyphs} title={start + ' earlier extra characters'}>…</span>}
    {text.slice(start, end).map((symbol, index) => {
      const at = offset + start + index;
      return <span key={at} className={styles.character} data-state="extra" data-buffer-offset={at}
        data-selected={at >= from && at < to} data-caret={at === caret}>
        {symbol === ' ' ? '·' : symbol === '\n' ? '↵' : symbol}
      </span>;
    })}
    {end < text.length && <span className={styles.omittedGlyphs} title={text.length - end + ' later extra characters'}>…</span>}
  </>;
}

const Word = memo(function Word({ symbols, refStart, refEnd, hasSpace, value, offset, committed, moreSpaces,
  anchor, extraCaret, spaceCaret, from, to, blind, display }: {
  symbols: readonly string[]; refStart: number; refEnd: number; hasSpace: boolean;
  value: string; offset: number; committed: boolean; moreSpaces: number;
  anchor: number; extraCaret: number; spaceCaret: number; from: number; to: number;
  blind: boolean; display: TypoDisplay;
}) {
  const actual = segmentText(value);
  const length = refEnd - refStart;
  const extras = actual.length > length ? actual.slice(length) : [];
  return <>
    <span className={styles.word} data-word-start={refStart}>{symbols.slice(refStart, refEnd).map((expected, index) => {
      const at = offset + Math.min(index, actual.length);
      const typed = actual[index];
      const wrong = typed !== undefined && typed !== expected;
      const replace = wrong && !blind && (display === 'typed' || display === 'both');
      const below = wrong && !blind ? display === 'below' ? typed : display === 'both' ? expected : null : null;
      return <span key={index} className={styles.character} data-prompt-index={refStart + index}
        data-caret={anchor === refStart + index} data-buffer-offset={offset < 0 ? undefined : at}
        data-buffer-empty={typed === undefined} data-selected={typed !== undefined && at >= from && at < to}
        data-state={blind ? 'pending' : typed === undefined ? committed ? 'missing' : 'pending' : wrong ? 'incorrect' : 'correct'}
        data-typed={wrong && !blind ? typed : undefined}>
        {replace ? typed === '\n' ? '↵' : typed : expected}
        {below && <span className={styles.typoNote}>{below === '\n' ? '↵' : below}</span>}
      </span>;
    })}{!blind && extras.length > 0 && <Extra text={extras} offset={offset + length} caret={extraCaret} from={from} to={to} />}</span>
    {hasSpace && <span className={styles.space}><span className={styles.character} data-prompt-index={refEnd}
      data-buffer-offset={offset < 0 ? undefined : offset + actual.length} data-buffer-empty={!committed}
      data-selected={committed && offset + actual.length >= from && offset + actual.length < to}
      data-state={committed && !blind ? 'correct' : 'pending'} data-caret={anchor === refEnd}> </span></span>}
    {!blind && moreSpaces > 0 && <Extra text={Array<string>(Math.min(moreSpaces, 240)).fill(' ')}
      offset={offset + actual.length + 1 + Math.max(0, Math.min(moreSpaces - 240, spaceCaret - offset - actual.length - 121))}
      caret={spaceCaret} from={from} to={to} />}
  </>;
});

export function WordReference({ session, alignment, selection, focused, viewport, blind, display, motion }: {
  session: TypingSession; alignment: Alignment; selection: Selection; focused: boolean; viewport: RefObject<HTMLDivElement | null>;
  blind: boolean; display: TypoDisplay; motion?: CaretMotion;
}) {
  const buffer = sessionBuffer(session);
  const start = previewCaretIndex(buffer, selection.start, buffer.symbols.length);
  const end = previewCaretIndex(buffer, selection.end, buffer.symbols.length);
  const caret = selection.backward ? start : end;
  const point: Caret = alignment.caretAt(caret);
  const extraLane = !blind && point.lane;
  const anchor = focused && !extraLane ? point.anchor : -1;
  let extraTail = '';
  if (!blind && alignment.extra) {
    const wordIndex = alignment.wordAt(caret);
    const typed = alignment.response.words[wordIndex];
    const expected = alignment.target[wordIndex];
    if (typed) {
      const expectedLength = expected ? expected.end - expected.start : 0;
      const begin = Math.max(typed.start + expectedLength, typed.end - extraLimit);
      if (begin < typed.end) {
        extraTail = session.text.slice(buffer.ends[begin - 1] ?? 0, buffer.ends[typed.end - 1]);
      }
    }
  }
  const referenceText = !blind && (display === 'typed' || display === 'both') ? session.text : '';
  const { from, through } = useAlignedPromptWindow(
    session.promptGraphemes, point.anchor, focused, viewport, {
      key: referenceText, extras: blind ? 0 : alignment.extra,
      extraCaret: extraLane ? caret : undefined, extraTail,
    },
  );
  const targets = alignment.target;
  const visible = useMemo(() => {
    let low = 0;
    let high = targets.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (targets[middle].through <= from) low = middle + 1;
      else high = middle;
    }
    const first = low;
    while (low < targets.length && targets[low].start < through) low++;
    return { first, words: targets.slice(first, low) };
  }, [targets, from, through]);
  const overflow = alignment.response.words[alignment.target.length];
  const endOfPrompt = through === session.promptGraphemes.length;
  const displayEndCaret = focused && endOfPrompt && point.anchor === through && (!extraLane || caret === buffer.symbols.length);
  const actualWord = (word: NonNullable<typeof overflow>) =>
    session.text.slice(buffer.ends[word.start - 1] ?? 0, buffer.ends[word.end - 1] ?? 0);
  return <div className={styles.viewport} ref={viewport} aria-hidden="true"><div className={styles.words}>
    {!blind && from === 0 && alignment.response.leading > 0 &&
      <Extra text={buffer.symbols.slice(0, alignment.response.leading)} offset={0}
        caret={focused && extraLane === 'leading' ? caret : -1} from={start} to={end} />}
    {visible.words.map((reference, index) => {
      const word = alignment.response.words[index + visible.first];
      const here = point.anchor >= reference.start && point.anchor <= reference.end;
      return <Word key={reference.start} symbols={session.promptGraphemes} refStart={reference.start}
        refEnd={reference.end} hasSpace={reference.end < reference.through} value={word ? actualWord(word) : ''}
        offset={word?.start ?? -1} committed={!!word && word.end < word.through}
        moreSpaces={word ? Math.max(0, word.through - word.end - 1) : 0}
        anchor={here ? anchor : -1} extraCaret={focused && here && extraLane === 'word' ? caret : -1}
        spaceCaret={focused && here && extraLane === 'space' ? caret : -1}
        from={start === end ? -1 : start} to={start === end ? -1 : end} blind={blind} display={display} />;
    })}
    {!blind && endOfPrompt && overflow &&
      <Extra text={buffer.symbols.slice(overflow.start)} offset={overflow.start}
        caret={focused && extraLane === 'overflow' ? caret : -1} from={start} to={end} />}
    {displayEndCaret && <span className={styles.character} data-prompt-index={through} data-caret="true"> </span>}
  </div>
    {focused && motion && motion !== 'instant' &&
      <PromptCaretMotion viewport={viewport} policy={motion} prompt={session.promptGraphemes} />}
  </div>;
}
