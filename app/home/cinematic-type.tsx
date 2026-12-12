'use client';

import { useGSAP } from '@gsap/react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Fragment, useRef, type ReactNode } from 'react';
import { revealCinematicText } from './story-motion';

gsap.registerPlugin(ScrollTrigger);

export function CinematicHeading({
  text,
  accentFrom,
  id,
  className = '',
  accentClassName,
}: {
  text: string;
  accentFrom: number;
  id?: string;
  className?: string;
  accentClassName?: string;
}) {
  const words = text.split(' ');
  const accentClass = accentClassName ?? 'bg-[linear-gradient(165deg,#e5bc7a_5%,#cc9548_48%,#ae7834_100%)] bg-clip-text font-normal italic leading-[1.15] text-transparent';

  return (
    <h2
      id={id}
      aria-label={text}
      className={`!m-0 !font-[family-name:var(--font-display)] !font-medium !leading-[1.08] tracking-[-0.04em] text-balance text-[#f3e9d9] ${className}`}
    >
      {words.map((word, index) => (
        <Fragment key={`${word}-${index}`}>
          <span aria-hidden="true" className="-mb-[.16em] inline-block overflow-hidden pb-[.16em] align-bottom">
            <span
              data-cinematic-word
              className={`inline-block ${index >= accentFrom ? accentClass : ''}`}
            >
              {word}
            </span>
          </span>
          {index < words.length - 1 ? ' ' : null}
        </Fragment>
      ))}
    </h2>
  );
}

export function CinematicReveal({ children, className = '' }: { children: ReactNode; className?: string }) {
  const scope = useRef<HTMLDivElement>(null);

  useGSAP(() => {
    const media = gsap.matchMedia();
    media.add('(prefers-reduced-motion: no-preference)', () => {
      const element = scope.current;
      if (!element) return;
      const blocks = element.querySelectorAll<HTMLElement>('[data-cinematic-block]');
      if (blocks.length) blocks.forEach(block => revealCinematicText(block));
      else revealCinematicText(element);
    });
    return () => media.revert();
  }, { scope });

  return <div ref={scope} className={className}>{children}</div>;
}
