'use client';

import { useGSAP } from '@gsap/react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useRef, type ReactNode } from 'react';

gsap.registerPlugin(ScrollTrigger);

/** A short folio-opening beat, not another pinned chapter or scroll controller.
 * The section, prices and purchase controls stay in ordinary document flow. */
export function PricingScene({ children, className }: { children: ReactNode; className?: string }) {
  const scope = useRef<HTMLDivElement>(null);

  useGSAP(() => {
    const media = gsap.matchMedia();
    media.add({
      motion: '(prefers-reduced-motion: no-preference)',
      desktop: '(min-width: 768px)',
    }, context => {
      if (!context.conditions?.motion || !scope.current) return;
      const root = scope.current;
      const intro = root.querySelector<HTMLElement>('[data-pricing-intro]');
      const keeper = root.querySelector<HTMLElement>('[data-pricing-keeper]');
      const heading = intro?.querySelector<HTMLElement>('h2');
      const words = heading?.querySelectorAll<HTMLElement>('[data-cinematic-word]');
      const description = intro?.querySelector<HTMLElement>('header > p:last-child');
      const grid = root.querySelector<HTMLElement>('[data-pricing-grid]');
      const passes = Array.from(root.querySelectorAll<HTMLElement>('[data-pricing-pass]'));
      const desktop = Boolean(context.conditions.desktop);

      if (intro) {
        const arrival = gsap.timeline({
          scrollTrigger: {
            id: 'pricing-intro',
            trigger: intro,
            start: 'clamp(top 96%)',
            end: 'clamp(top 54%)',
            scrub: true,
            invalidateOnRefresh: true,
          },
        });
        // The native word masks retain full glyph/descender room. The complete
        // heading settles before it reaches the reading line, in either direction.
        if (words?.length) arrival.fromTo(words,
          { yPercent: 86 },
          { yPercent: 0, duration: 0.86, stagger: 0.055, ease: 'power4.out' }, 0.04);
        if (description) arrival.fromTo(description,
          { y: 12 },
          { y: 0, duration: 0.75, ease: 'power3.out' }, 0.22);
        if (keeper) {
          arrival.fromTo(keeper,
            { y: desktop ? 42 : 24, x: desktop ? -16 : 0, rotation: -5, scale: 0.94 },
            { y: 0, x: 0, rotation: 0, scale: 1, duration: 1.2, ease: 'power4.out' }, 0);
        }
      }

      if (desktop && grid) {
        const folio = gsap.timeline({
          scrollTrigger: {
            id: 'pricing-folio',
            trigger: grid,
            start: 'clamp(top 98%)',
            end: 'clamp(top 62%)',
            scrub: true,
            invalidateOnRefresh: true,
          },
        });
        // The centre pass anchors the opening; outer passes unfold into comparison.
        passes.forEach((pass, index) => {
          const side = index - 1;
          folio.fromTo(pass,
            { x: -side * 30, y: side === 0 ? 26 : 44, rotation: side * 3, rotationY: -side * 9, scale: 0.965 },
            { x: 0, y: 0, rotation: 0, rotationY: 0, scale: 1, duration: 1.18, ease: 'power4.out' },
            side === 0 ? 0 : 0.12);
        });
      } else {
        // Phone passes stay upright and arrive individually, without a tall scrub tax.
        passes.forEach((pass, index) => {
          gsap.fromTo(pass, { y: 28, scale: 0.988 }, {
            y: 0,
            scale: 1,
            ease: 'power3.out',
            scrollTrigger: {
              id: `pricing-pass-${index}`,
              trigger: pass,
              start: 'clamp(top 98%)',
              end: 'clamp(top 76%)',
              scrub: true,
              invalidateOnRefresh: true,
            },
          });
        });
      }
    });
    // Restores visible CSS defaults on unmount, breakpoint and motion changes.
    return () => media.revert();
  }, { scope });

  return <div ref={scope} className={className}>{children}</div>;
}
