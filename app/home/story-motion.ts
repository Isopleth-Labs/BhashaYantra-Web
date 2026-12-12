import { gsap } from 'gsap';

// Use inside a GSAP context so navigation and reduced-motion changes restore the original styles.
export function revealCinematicText(
  element: HTMLElement,
  {
    trigger = element,
    start = 'clamp(top 90%)',
    end = 'clamp(top 58%)',
    scrub = true,
    fromOpacity = 0.16,
  }: { trigger?: HTMLElement; start?: string; end?: string; scrub?: number | boolean; fromOpacity?: number } = {},
) {
  const words = element.querySelectorAll<HTMLElement>('[data-cinematic-word]');
  const details = element.querySelectorAll<HTMLElement>('[data-cinematic-detail]');
  const timeline = gsap.timeline({
    scrollTrigger: { trigger, start, end, scrub, invalidateOnRefresh: true },
  });

  if (words.length) {
    gsap.set(words, { autoAlpha: fromOpacity, yPercent: 32 });
    timeline.to(words,
      { autoAlpha: 1, yPercent: 0, duration: 0.8, stagger: 0.045, ease: 'power2.out' },
      0,
    );
  }

  if (details.length) {
    gsap.set(details, { opacity: fromOpacity === 0 ? 0 : 0.2, y: 16 });
    timeline.to(details,
      { opacity: 1, y: 0, duration: 0.6, stagger: 0.07, ease: 'power2.out' },
      0.16,
    );
  }

  return timeline;
}
