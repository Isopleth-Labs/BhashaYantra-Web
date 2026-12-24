'use client';

import { useEffect, useRef, type ReactNode } from 'react';

const loadScene = {
  pricing: () => import('./pricing-scene'),
  footer: () => import('./footer-scene'),
};

export function DeferredScene({ scene, className, children }: {
  scene: keyof typeof loadScene;
  className?: string;
  children: ReactNode;
}) {
  const scope = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = scope.current;
    if (!root) return;

    const motion = window.matchMedia('(prefers-reduced-motion: no-preference)');
    let observer: IntersectionObserver | undefined;
    let dispose: (() => void) | undefined;
    let generation = 0;

    function stop() {
      generation += 1;
      observer?.disconnect();
      dispose?.();
      dispose = undefined;
    }

    const observe = () => {
      stop();
      if (!motion.matches) return;
      const current = generation;
      let started = false;

      const mount = async () => {
        if (started || generation !== current) return;
        started = true;
        observer?.disconnect();
        try {
          const { mountScene } = await loadScene[scene]();
          if (generation === current) dispose = mountScene(root);
        } catch {
          // The original section remains visible if its animation cannot load.
        }
      };

      if (!('IntersectionObserver' in window)) {
        void mount();
        return;
      }
      observer = new IntersectionObserver(([entry]) => {
        if (entry?.isIntersecting && generation === current) void mount();
      }, { rootMargin: '600px 0px' });
      observer.observe(root);
    };

    observe();
    motion.addEventListener('change', observe);
    return () => {
      motion.removeEventListener('change', observe);
      stop();
    };
  }, [scene]);

  return <div ref={scope} className={className}>{children}</div>;
}
