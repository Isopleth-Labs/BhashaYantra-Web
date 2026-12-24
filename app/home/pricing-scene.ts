import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

export function mountScene(root: HTMLDivElement) {
  // DeferredScene owns motion preference and unmount. Keep the two width
  // subscriptions local so disposal removes them along with the timelines.
  const desktopQuery = window.matchMedia('(min-width: 768px)');
  const wideQuery = window.matchMedia('(min-width: 900px)');
  const animate = () => {
    const intro = root.querySelector<HTMLElement>('[data-pricing-intro]');
    const keeper = root.querySelector<HTMLElement>('[data-pricing-keeper]');
    const heading = intro?.querySelector<HTMLElement>('h2');
    const words = heading?.querySelectorAll<HTMLElement>('[data-cinematic-word]');
    const description = intro?.querySelector<HTMLElement>('header > p:last-child');
    const grid = root.querySelector<HTMLElement>('[data-pricing-grid]');
    const passes = Array.from(root.querySelectorAll<HTMLElement>('[data-pricing-pass]'));
    const desktop = desktopQuery.matches;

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
      const preparePasses = wideQuery.matches;
      if (preparePasses) gsap.set(passes, { willChange: 'transform' });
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
      if (preparePasses) folio.set(passes, { willChange: 'auto' });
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
  };

  // Crossing both breakpoints in one resize dispatches two change events.
  const layout = () => wideQuery.matches ? 'wide' : desktopQuery.matches ? 'desktop' : 'phone';
  let current = layout();
  let scene = gsap.context(animate, root);
  function resize() {
    const next = layout();
    if (next === current) return;
    current = next;
    scene.revert();
    scene = gsap.context(animate, root);
  }
  desktopQuery.addEventListener('change', resize);
  wideQuery.addEventListener('change', resize);
  return () => {
    desktopQuery.removeEventListener('change', resize);
    wideQuery.removeEventListener('change', resize);
    scene.revert();
  };
}
