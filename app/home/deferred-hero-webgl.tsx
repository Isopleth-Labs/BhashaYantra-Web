'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';

type LiquidBackground = typeof import('./hero-liquid').LiquidFormBackground;
const reducedMotionQuery = '(prefers-reduced-motion: reduce)';

function subscribeToMotionChange(notify: () => void) {
  const preference = window.matchMedia(reducedMotionQuery);
  preference.addEventListener('change', notify);
  return () => preference.removeEventListener('change', notify);
}

export function DeferredHeroWebgl() {
  const reduced = useSyncExternalStore(
    subscribeToMotionChange,
    () => window.matchMedia(reducedMotionQuery).matches,
    () => false,
  );
  const [LiquidFormBackground, setBackground] = useState<LiquidBackground>();

  useEffect(() => {
    if (reduced || window.matchMedia(reducedMotionQuery).matches) return;

    let cancelled = false;
    let paint = 0;
    let idle: number | undefined;
    let timer: number | undefined;

    async function load() {
      try {
        const { LiquidFormBackground: Background } = await import('./hero-liquid');
        if (!cancelled) setBackground(() => Background);
      } catch {
        // The existing hero artwork is the fallback for this decorative layer.
      }
    }

    // Leave a paint between mounting the hero and scheduling its WebGL layer.
    paint = window.requestAnimationFrame(() => {
      paint = window.requestAnimationFrame(() => {
        if (typeof window.requestIdleCallback === 'function') {
          idle = window.requestIdleCallback(() => void load(), { timeout: 500 });
        } else {
          timer = window.setTimeout(() => void load(), 0);
        }
      });
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(paint);
      if (idle !== undefined) window.cancelIdleCallback(idle);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [reduced]);

  return !reduced && LiquidFormBackground ? (
    <LiquidFormBackground speed={0.15} morph={0.82} noiseScale={0.64} mouseAmount={0.07} metal={0.76} camera={7.2} tintHue={31} tintAmount={0.28} className="absolute -inset-[8%] size-[116%] opacity-[0.22] saturate-[.72]" />
  ) : null;
}
