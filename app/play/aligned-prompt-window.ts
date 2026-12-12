'use client';

import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

const windowSize = 360;
const lookAhead = 104;
type PromptGeometry = { key: string; extraCaret?: number; extras: number; extraTail: string };
type ExtraScroll = { anchor: number; from: number; top: number; extras: number };

export function useAlignedPromptWindow(
  prompt: readonly string[], caret: number, focused: boolean, viewport: RefObject<HTMLDivElement | null>, geometry?: PromptGeometry,
) {
  const [window, setWindow] = useState({ prompt, from: 0 });
  const previousStart = window.prompt === prompt ? window.from : 0;
  const outside = caret < previousStart || (caret >= previousStart + windowSize && previousStart + windowSize < prompt.length);
  // Native selection can jump directly outside the current window. Include
  // the caret in this render, even before the next recycling callback.
  let from = outside ? Math.max(0, caret - lookAhead) : previousStart;
  if (outside) {
    for (let offset = 0; from > 0 && offset < 24 && !/\s/u.test(prompt[from - 1]); offset++) from--;
  }
  const through = Math.min(prompt.length, from + windowSize);
  const anchors = useRef(new Map<number, number>());
  const shift = useRef<{ index: number; top: number } | null>(null);
  const view = useRef<{ start: number; end: number } | null>(null);
  const pending = useRef(0);
  const overflowScroll = useRef<ExtraScroll | null>(null);
  const priorOverflow = useRef({ anchor: -1, extras: 0, tail: '' });
  const geometryKey = geometry?.key;
  const extraCaret = geometry?.extraCaret;
  const extras = geometry?.extras ?? 0;
  const extraTail = geometry?.extraTail ?? '';

  useLayoutEffect(() => {
    anchors.current.clear();
    shift.current = null;
    overflowScroll.current = null;
    priorOverflow.current = { anchor: -1, extras: 0, tail: '' };
    const element = viewport.current;
    if (!element) return;
    element.scrollTo({ top: 0, behavior: 'instant' });
    const invalidate = () => { view.current = null; };
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(invalidate) : null;
    observer?.observe(element);
    document.fonts?.addEventListener('loadingdone', invalidate);
    return () => {
      observer?.disconnect();
      document.fonts?.removeEventListener('loadingdone', invalidate);
      cancelAnimationFrame(pending.current);
      pending.current = 0;
      view.current = null;
    };
  }, [prompt, viewport]);

  useLayoutEffect(() => {
    const element = viewport.current;
    const previous = shift.current;
    shift.current = null;
    view.current = null;
    if (!element || !previous) return;
    const anchor = element.querySelector<HTMLElement>('[data-prompt-index="' + previous.index + '"]');
    if (anchor) element.scrollBy({ top: anchor.getBoundingClientRect().top - previous.top, behavior: 'instant' });
  }, [from, viewport]);

  useLayoutEffect(() => {
    view.current = null;
  }, [extraTail, extras, geometryKey]);

  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element || !focused) return;
    const lead = caret >= through - lookAhead && through < prompt.length;
    const behind = from > 0 && caret <= from + 24;
    const previous = priorOverflow.current;
    const grew = extras > previous.extras;
    const changedWidth = caret === previous.anchor && extras > 0 && extras === previous.extras && extraTail !== previous.tail;
    if ((extras || previous.extras) && (caret !== previous.anchor || extras !== previous.extras || extraTail !== previous.tail)) {
      priorOverflow.current = { anchor: caret, extras, tail: extraTail };
    }
    const remembered = overflowScroll.current;
    if (remembered && (remembered.from !== from || (!extras && remembered.anchor !== caret))) overflowScroll.current = null;
    const known = view.current;
    // An extra character can wrap below its reference separator. Its
    // native offset can change while the reference anchor stays the same.
    const visible = extraCaret === undefined && !outside && known && caret >= known.start && caret <= known.end;
    if (visible && !lead && !behind) return;

    const at = (index: number) => element.querySelector<HTMLElement>('[data-prompt-index="' + index + '"]');
    const active = element.querySelector<HTMLElement>('[data-caret=true]');
    if (active && !visible) {
      const rect = active.getBoundingClientRect();
      const bounds = element.getBoundingClientRect();
      let distance = rect.top < bounds.top ? rect.top - bounds.top
        : rect.bottom > bounds.bottom ? rect.bottom - bounds.bottom + 2 : 0;
      if (extraCaret === undefined && (grew || changedWidth) && distance > 0 && overflowScroll.current?.anchor !== caret) {
        overflowScroll.current = { anchor: caret, from, top: element.scrollTop, extras };
      }
      const expansion = overflowScroll.current?.anchor === caret ? overflowScroll.current : null;
      if (expansion && extraCaret === undefined) {
        if ((extras < expansion.extras || changedWidth) && distance >= 0) {
          // Return room released by a contracting word without scrolling
          // past the position where that word first expanded.
          const needed = Math.ceil(element.scrollTop + rect.bottom - bounds.bottom + 2);
          distance = Math.max(expansion.top, needed) - element.scrollTop;
        }
        if (!extras) overflowScroll.current = null;
        else if (extras !== expansion.extras) overflowScroll.current = { ...expansion, extras };
      }
      if (extraCaret !== undefined) {
        view.current = null;
      } else {
        // Inline LTR positions advance by wrapped lines. Find the visible
        // interval once per scroll, then reuse it for forward and reverse edits.
        let low = from;
        let high = caret;
        while (low < high) {
          const middle = (low + high) >>> 1;
          const candidate = at(middle);
          if (candidate && candidate.getBoundingClientRect().top < bounds.top + distance) low = middle + 1;
          else high = middle;
        }
        const start = low;
        low = caret;
        high = Math.max(caret, through - 1);
        while (low < high) {
          const middle = (low + high + 1) >>> 1;
          const candidate = at(middle);
          if (candidate && candidate.getBoundingClientRect().bottom <= bounds.bottom + distance) low = middle;
          else high = middle - 1;
        }
        view.current = { start, end: low };
      }
      if (distance) element.scrollBy({ top: distance, behavior: 'instant' });
    }
    if (!outside && !lead && !behind) return;

    pending.current = requestAnimationFrame(() => {
      pending.current = 0;
      if (outside) {
        setWindow({ prompt, from });
        return;
      }
      if (behind) {
        let previous = from;
        while (previous > 0 && previous + 24 >= caret) previous = anchors.current.get(previous) ?? 0;
        if (previous !== from) {
          const shared = at(Math.max(from, caret));
          if (shared) shift.current = { index: Math.max(from, caret), top: shared.getBoundingClientRect().top };
          setWindow({ prompt, from: previous });
          return;
        }
      }
      if (!active) return;
      if (lead) {
        // Recycle on a line boundary observed in the existing layout. The
        // shared anchor stays at its previous viewport height after the commit.
        const target = Math.max(from, Math.min(caret - 86, through - lookAhead));
        const origin = at(from);
        if (origin) {
          // Only remove fully scrolled lines. Removing another line would
          // require a negative scroll offset and move the entire passage.
          const topLimit = origin.getBoundingClientRect().top + element.scrollTop + 0.5;
          let low = from;
          let high = target;
          while (low < high) {
            const middle = (low + high + 1) >>> 1;
            const candidate = at(middle);
            if (candidate && candidate.getBoundingClientRect().top <= topLimit) low = middle;
            else high = middle - 1;
          }
          const top = at(low)?.getBoundingClientRect().top;
          if (top !== undefined) {
            high = low;
            low = from;
            while (low < high) {
              const middle = (low + high) >>> 1;
              const candidate = at(middle);
              if (candidate && candidate.getBoundingClientRect().top < top - 0.5) low = middle + 1;
              else high = middle;
            }
            if (low > from && low <= caret - 32) {
              anchors.current.set(low, from);
              shift.current = { index: low, top };
              setWindow({ prompt, from: low });
              return;
            }
          }
        }
      }

    });
    return () => {
      cancelAnimationFrame(pending.current);
      pending.current = 0;
    };
  }, [caret, extraCaret, extras, extraTail, focused, from, geometryKey, outside, prompt, through, viewport]);

  return { from, through };
}
