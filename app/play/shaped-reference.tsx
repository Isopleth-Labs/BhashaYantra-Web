'use client';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { sessionBuffer, type TypingSession } from './typing-engine';
import styles from './arena.module.css';

const matchName = 'arena-match';
const errorName = 'arena-error';

function createFeedback(node: ChildNode, offsets: readonly number[]) {
  const matches = new Highlight();
  const mistakes = new Highlight();
  const registry = CSS.highlights;
  const runs: { start: number; range: StaticRange; highlight: Highlight }[] = [];
  let previous: readonly (string | undefined)[] = [];
  registry.set(matchName, matches);
  registry.set(errorName, mistakes);

  return {
    update(typed: readonly (string | undefined)[], prompt: readonly string[]) {
      const limit = Math.min(typed.length, prompt.length);
      const shared = Math.min(previous.length, limit);
      let start = 0;
      while (start < shared && previous[start] === typed[start]) start++;
      const previousLimit = Math.min(previous.length, prompt.length);
      previous = typed;
      if (start === limit && start === previousLimit) return;

      // Rebuild from the run before the changed boundary, which may merge
      // with the edited tail. Earlier correct and incorrect runs stay intact.
      const boundary = offsets[start];
      while (runs.length && runs[runs.length - 1].range.endOffset >= boundary) {
        const run = runs.pop()!;
        run.highlight.delete(run.range);
        start = Math.min(start, run.start);
      }
      while (start < limit) {
        if (typed[start] === undefined) { start++; continue; }
        const correct = typed[start] === prompt[start];
        let end = start + 1;
        while (end < limit && typed[end] !== undefined && (typed[end] === prompt[end]) === correct) end++;
        const range = new StaticRange({ startContainer: node, endContainer: node,
          startOffset: offsets[start], endOffset: offsets[end] });
        const highlight = correct ? matches : mistakes;
        highlight.add(range);
        runs.push({ start, range, highlight });
        start = end;
      }
    },
    dispose() {
      if (registry.get(matchName) === matches) registry.delete(matchName);
      if (registry.get(errorName) === mistakes) registry.delete(errorName);
    },
  };
}

// Keep one text node so font shaping and bidi resolution see the entire passage.
export function ShapedReference({ session, blind, caret, aligned }: { session: TypingSession; blind: boolean; caret: number | null; aligned?: readonly (string | undefined)[] }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const feedback = useRef<ReturnType<typeof createFeedback> | null>(null);
  const keepCaretVisible = useRef<((index: number | null) => void) | null>(null);
  const offsets = useMemo(() => {
    const positions = [0];
    for (const symbol of session.promptGraphemes) positions.push(positions[positions.length - 1] + symbol.length);
    return positions;
  }, [session.promptGraphemes]);

  useLayoutEffect(() => {
    const node = ref.current?.firstChild;
    if (!node || blind || typeof Highlight !== 'function' || typeof StaticRange !== 'function' || !CSS.highlights) return;
    const current = createFeedback(node, offsets);
    feedback.current = current;
    return () => {
      current.dispose();
      feedback.current = null;
    };
  }, [offsets, blind]);

  useLayoutEffect(() => {
    feedback.current?.update(aligned ?? sessionBuffer(session).symbols, session.promptGraphemes);
  }, [session, blind, aligned]);

  useLayoutEffect(() => {
    const region = ref.current;
    const node = region?.firstChild;
    if (!region || !node) return;
    region.scrollTop = 0;
    const range = new Range();
    let visibleThrough = -1;
    let visibleFrom = 0;
    let frame = 0;
    let latest: number | null = null;

    function measure(index: number) {
      if (!region || !node) return;
      if (region.scrollHeight <= region.clientHeight) {
        visibleFrom = 0;
        visibleThrough = offsets.length - 1;
        return;
      }
      const view = region.getBoundingClientRect();
      const through = Math.min(index + 12, offsets.length - 1);
      range.setStart(node, offsets[index]);
      range.setEnd(node, offsets[through]);
      const nearby = range.getBoundingClientRect();
      if (nearby.height && nearby.top >= view.top && nearby.bottom <= view.bottom) {
        visibleFrom = index;
        visibleThrough = through;
        return;
      }
      range.collapse(true);
      const line = range.getBoundingClientRect();
      if (!line.height) return;
      const top = line.top - view.top;
      const bottom = line.bottom - view.bottom;
      if (top < 0) region.scrollTop += Math.floor(top);
      else if (bottom > 0) region.scrollTop += Math.ceil(bottom);
      else {
        visibleFrom = index;
        visibleThrough = index;
      }
    }

    function reveal(index: number | null) {
      latest = index;
      if (index === null || frame || (index >= visibleFrom && index <= visibleThrough)) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (latest !== null) measure(latest);
      });
    }
    function clearCache() { visibleThrough = -1; }
    function reflow() {
      clearCache();
      if (latest !== null) reveal(latest);
    }
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(reflow) : undefined;
    observer?.observe(region);
    region.addEventListener('scroll', clearCache, { passive: true });
    document.fonts?.addEventListener('loadingdone', reflow);
    keepCaretVisible.current = reveal;
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      region.removeEventListener('scroll', clearCache);
      document.fonts?.removeEventListener('loadingdone', reflow);
      keepCaretVisible.current = null;
    };
  }, [offsets]);

  useEffect(() => {
    keepCaretVisible.current?.(caret === null ? null : Math.min(caret, offsets.length - 1));
  }, [caret, offsets]);
  return <p ref={ref} className={styles.nativeReference} aria-hidden="true" tabIndex={-1}>{session.prompt}</p>;
}
