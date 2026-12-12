'use client';

import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import LocomotiveScroll from 'locomotive-scroll';
import { MotionConfig, useReducedMotion } from 'motion/react';
import { useEffect, type ReactNode } from 'react';
import { ScrollCraftRuntime } from './scrollcraft-runtime';
import { installChapterSnapping } from './chapter-scroll';

gsap.registerPlugin(ScrollTrigger);

function ScrollTimelineSync({ reduceMotion }: { reduceMotion: boolean }) {
  useEffect(() => {
    const root = document.documentElement;
    const previousScrollBehavior = root.style.scrollBehavior;
    root.style.scrollBehavior = 'auto';

    let chapterSnapping: ReturnType<typeof installChapterSnapping>;
    const locomotive = new LocomotiveScroll({
      lenisOptions: {
        anchors: reduceMotion ? { offset: -84 } : false,
        autoRaf: false,
        lerp: 0.085,
        smoothWheel: !reduceMotion,
        stopInertiaOnNavigate: reduceMotion,
        syncTouch: false,
        virtualScroll: input => chapterSnapping?.consumeInput(input) ?? true,
      },
      scrollCallback: () => ScrollTrigger.update(),
      initCustomTicker: (render) => gsap.ticker.add(render),
      destroyCustomTicker: (render) => gsap.ticker.remove(render),
    });

    if (!reduceMotion) chapterSnapping = installChapterSnapping(locomotive);

    gsap.ticker.lagSmoothing(0);
    ScrollTrigger.refresh();
    let active = true;
    // Local fonts can settle after the first layout; keep all text reveals on the same geometry.
    void document.fonts.ready.then(() => {
      if (!active) return;
      locomotive.resize();
      ScrollTrigger.refresh();
    });

    return () => {
      active = false;
      chapterSnapping?.destroy();
      locomotive.destroy();
      root.style.scrollBehavior = previousScrollBehavior;
    };
  }, [reduceMotion]);

  return null;
}

export function CinematicShell({ children }: { children: ReactNode }) {
  const reduceMotion = Boolean(useReducedMotion());
  return (
    <MotionConfig reducedMotion="user">
      <>
        <ScrollTimelineSync reduceMotion={reduceMotion} />
        <ScrollCraftRuntime>{children}</ScrollCraftRuntime>
      </>
    </MotionConfig>
  );
}
