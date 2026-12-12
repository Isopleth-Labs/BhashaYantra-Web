'use client';

import { useEffect, type RefObject } from 'react';
import type { CaretMotion } from './typing-storage';

type MotionProps = {
  viewport: RefObject<HTMLDivElement | null>;
  policy: Exclude<CaretMotion, 'instant'>;
  prompt: readonly string[];
};

export function PromptCaretMotion({ viewport, policy, prompt }: MotionProps) {
  useEffect(() => {
    const region = viewport.current;
    const surface = region?.parentElement;
    if (!region || !surface || typeof KeyframeEffect !== 'function' ||
      !('pseudoElement' in KeyframeEffect.prototype)) return;

    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const forced = matchMedia('(forced-colors: active)');
    const active = () => region.querySelector<HTMLElement>('[data-caret=true]');
    let previous = active();
    let animation: Animation | undefined;
    let frame = 0;
    let priorFrame = 0;
    let interval = 1000 / 60;
    let slowerInterval = 0;
    let slowerFrames = 0;
    let lastInput = -Infinity;
    let allowedBeforeInput = false;
    let currentForwardEdit = false;

    function stop() {
      animation?.cancel();
      animation = undefined;
    }

    function sample(now: number) {
      const delta = now - priorFrame;
      if (priorFrame && delta >= 3 && delta <= 24 && delta > interval * 1.6) {
        // A sustained slower cadence can be a display change. Ignore an isolated missed frame.
        slowerFrames = Math.abs(delta - slowerInterval) <= 2 ? slowerFrames + 1 : 1;
        slowerInterval = delta;
        if (slowerFrames === 3) {
          interval = delta;
          slowerFrames = 0;
        }
      } else {
        slowerFrames = 0;
        if (priorFrame && delta >= 3 && delta <= 24) interval += (delta - interval) * .15;
      }
      priorFrame = now;
      frame = requestAnimationFrame(sample);
    }

    function beforeInput(event: InputEvent) {
      const field = event.target;
      const interrupted = !!animation?.pending || animation?.playState === 'running';
      stop();
      allowedBeforeInput = field instanceof HTMLTextAreaElement && field.selectionStart === field.selectionEnd &&
        event.inputType === 'insertText' && !event.isComposing && !interrupted;
    }

    const durationMs = () => policy === 'adaptive' ? Math.min(20, Math.max(6, interval * 1.2)) : policy === 'short-8' ? 8 : 16;

    function input(event: Event) {
      if (!(event instanceof InputEvent)) {
        clearMotion();
        return;
      }
      const now = performance.now();
      const duration = durationMs();
      // Rapid edits should put feedback and the caret at their new positions together.
      currentForwardEdit = allowedBeforeInput && event.inputType === 'insertText' && !event.isComposing &&
        now - lastInput >= Math.max(40, interval * 2, duration + interval);
      allowedBeforeInput = false;
      lastInput = now;
      stop();
    }

    const observer = new MutationObserver(() => {
      const target = active();
      const from = previous;
      previous = target;
      const move = currentForwardEdit;
      currentForwardEdit = false;
      if (target === from) return;
      stop();
      if (!move || reduced.matches || forced.matches || !target || !from?.isConnected ||
        Number(target.dataset.promptIndex) !== Number(from.dataset.promptIndex) + 1) return;

      const origin = from.getBoundingClientRect();
      const destination = target.getBoundingClientRect();
      const offset = origin.left - destination.left;
      if (Math.abs(origin.top - destination.top) > 1 || offset >= 0 || Math.abs(offset) > Math.max(36, origin.width * 1.5)) return;

      const duration = durationMs();
      animation = target.animate([{ transform: `translateX(${offset}px)` }, { transform: 'translateX(0)' }],
        { duration, pseudoElement: '::after', easing: 'linear' });
    });

    function clearMotion() {
      allowedBeforeInput = false;
      currentForwardEdit = false;
      stop();
    }

    function keydown(event: KeyboardEvent) {
      if (event.key.startsWith('Arrow') || ['Home', 'End', 'PageUp', 'PageDown', 'Tab', 'Escape'].includes(event.key)) {
        clearMotion();
      }
    }

    observer.observe(region, { subtree: true, attributes: true, childList: true, attributeFilter: ['data-caret'] });
    surface.addEventListener('keydown', keydown, true);
    surface.addEventListener('pointerdown', clearMotion, true);
    surface.addEventListener('beforeinput', beforeInput, true);
    surface.addEventListener('input', input, true);
    surface.addEventListener('compositionstart', clearMotion, true);
    region.addEventListener('scroll', clearMotion, { passive: true });
    reduced.addEventListener('change', clearMotion);
    forced.addEventListener('change', clearMotion);
    if (policy === 'adaptive') frame = requestAnimationFrame(sample);

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      surface.removeEventListener('keydown', keydown, true);
      surface.removeEventListener('pointerdown', clearMotion, true);
      surface.removeEventListener('beforeinput', beforeInput, true);
      surface.removeEventListener('input', input, true);
      surface.removeEventListener('compositionstart', clearMotion, true);
      region.removeEventListener('scroll', clearMotion);
      reduced.removeEventListener('change', clearMotion);
      forced.removeEventListener('change', clearMotion);
      stop();
    };
  }, [viewport, policy, prompt]);

  return null;
}
