'use client';

import { useGSAP } from '@gsap/react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useRef, type ReactNode } from 'react';

gsap.registerPlugin(ScrollTrigger);

export function FooterScene({ children, className }: { children: ReactNode; className?: string }) {
  const scope = useRef<HTMLDivElement>(null);

  useGSAP(() => {
    const media = gsap.matchMedia();
    media.add({
      motion: '(prefers-reduced-motion: no-preference)',
      desktop: '(min-width: 768px)',
    }, context => {
      if (!context.conditions?.motion || !scope.current) return;
      const root = scope.current;
      const art = root.querySelector<HTMLElement>('[data-footer-art]');
      if (!art) return;
      const stage = root.querySelector<HTMLElement>('[data-footer-stage]') ?? art;
      const desktop = Boolean(context.conditions.desktop);
      const content = root.querySelector<HTMLElement>('[data-footer-content]');
      const groups = root.querySelectorAll<HTMLElement>('[data-footer-reveal]');

      // A short, geometry-driven stagger establishes the reading order. Text
      // stays opaque and usable, including restored scroll and reverse entry.
      if (content && groups.length) {
        gsap.fromTo(groups,
          { y: desktop ? 30 : 16 },
          {
            y: 0,
            duration: 1,
            stagger: .1,
            ease: 'power4.out',
            scrollTrigger: {
              id: 'footer-type-arrival',
              trigger: content,
              start: 'clamp(top 96%)',
              end: 'clamp(top 60%)',
              scrub: .3,
              invalidateOnRefresh: true,
            },
          },
        );
      }
      const arrival = gsap.timeline({
        scrollTrigger: {
          id: 'footer-arrival',
          trigger: stage,
          start: 'clamp(top bottom)',
          end: 'clamp(top 25%)',
          scrub: true,
          invalidateOnRefresh: true,
        },
      });

      // A slow pull-back reveals the courtyard as a closing scene. There is no
      // fade, blur, pinning or scroll interception; reverse entry is reversible.
      arrival.fromTo(art,
        { y: desktop ? 36 : 16, scale: desktop ? 1.055 : 1.025, opacity: 1 },
        { y: 0, scale: 1, opacity: 1, duration: 1.2, ease: 'power3.out' },
        0,
      );
    });
    // Restore visible CSS defaults on unmount, breakpoint and motion changes.
    return () => media.revert();
  }, { scope });

  return <div ref={scope} className={className}>{children}</div>;
}
