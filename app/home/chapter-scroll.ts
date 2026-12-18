import type LocomotiveScroll from 'locomotive-scroll';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

type ChapterStop = { id: string; y: number };

// Only explicit links and browser history target a held chapter shot.
// Wheel, touch and keyboard input always retain native distance and momentum.
export function installChapterSnapping(locomotive: LocomotiveScroll) {
  const story = document.getElementById('product-journey');
  const sections = Array.from(document.querySelectorAll<HTMLElement>('[data-product-chapter]'));
  if (!story || !sections.length) return;

  let stops: ChapterStop[] = [];
  let exitY = 0;
  let moving = false;
  let moveTargetY = 0;
  let moveTargetId = '';
  let transitionId = 0;
  let active = true;
  let lastPosition = scrollY;
  let recoveryTimer: ReturnType<typeof setTimeout> | undefined;
  let startupHashPending = Boolean(location.hash);
  let initialFrame = 0;
  let alignmentFrame = 0;

  const measure = () => {
    stops = sections.map(section => {
      const rect = section.getBoundingClientRect();
      const stageHeight = section.querySelector('[data-chapter-stage]')?.getBoundingClientRect().height ?? innerHeight;
      const top = rect.top + scrollY;
      const progress = Number(section.dataset.chapterSnap ?? 0.62);
      const y = Math.round(top + Math.max(0, rect.height - stageHeight) * progress);
      return { id: section.id, y };
    });
    const plans = document.getElementById('plans');
    exitY = plans ? Math.round(plans.getBoundingClientRect().top + scrollY - 84) : stops.at(-1)!.y + innerHeight;
    // Publish snap positions only after all layout reads, and only when changed.
    stops.forEach(({ y }, index) => {
      const data = sections[index].dataset;
      if (data.snapY !== String(y)) data.snapY = String(y);
    });
  };

  const syncPosition = () => {
    lastPosition = scrollY;
    if (!active || moving) return;
    const stop = stops.find(item => Math.abs(item.y - scrollY) <= 16);
    if (stop || Math.abs(exitY - scrollY) <= 3) {
      story.dataset.snapState = 'settled';
      story.dataset.snapTarget = stop?.id ?? 'plans';
    } else {
      story.dataset.snapState = 'free';
      delete story.dataset.snapTarget;
    }
  };

  const cancelMove = () => {
    // Stop/start uses Lenis's public API to stop interpolation and adopt the DOM.
    // Do not scrollTo a cached target when the visitor has dragged the scrollbar.
    transitionId += 1;
    clearTimeout(recoveryTimer);
    moving = false;
    adoptNativePosition();
    syncPosition();
  };

  const adoptNativePosition = () => {
    const lenis = locomotive.lenisInstance;
    if (!lenis) return;
    const wasStopped = lenis.isStopped;
    lenis.stop();
    if (!wasStopped) lenis.start();
  };

  const noteInput = () => {
    startupHashPending = false;
    cancelAnimationFrame(alignmentFrame);
    alignmentFrame = 0;
  };

  const onInput = () => {
    noteInput();
    if (moving) cancelMove();
  };

  const goTo = (y: number, id: string, immediate = false) => {
    if (!active) return;
    const token = ++transitionId;
    clearTimeout(recoveryTimer);
    moveTargetY = Math.round(Math.max(0, Math.min(y, locomotive.lenisInstance?.limit ?? y)));
    moveTargetId = id;
    // Native history/keyboard/scrollbar changes can leave Lenis's interpolation
    // behind the DOM. Every new transition begins at the position on screen.
    adoptNativePosition();
    moving = !immediate;
    story.dataset.snapState = immediate ? 'settled' : 'moving';
    story.dataset.snapTarget = id;
    const complete = () => {
      if (!active || token !== transitionId) return;
      clearTimeout(recoveryTimer);
      if (Math.abs(scrollY - moveTargetY) > 3) {
        cancelMove();
        return;
      }
      moving = false;
      lastPosition = scrollY;
      story.dataset.snapState = 'settled';
      window.dispatchEvent(new CustomEvent('bhashayantra:active-section', { detail: id }));
    };
    locomotive.scrollTo(moveTargetY, {
      duration: 1.15,
      immediate,
      easing: time => time < 0.5 ? 4 * time * time * time : 1 - Math.pow(-2 * time + 2, 3) / 2,
      onComplete: complete,
    });
    if (moving) {
      // A native interruption can stop Lenis without firing onComplete.
      // Clear the pending link target if the browser cancels navigation.
      recoveryTimer = setTimeout(() => {
        if (!active || token !== transitionId) return;
        if (Math.abs(scrollY - moveTargetY) <= 3) complete();
        else cancelMove();
      }, 1500);
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (['Home', 'End', 'Escape', 'ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', ' '].includes(event.key)) onInput();
  };

  const onClick = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
    if (!anchor || anchor.target === '_blank' || anchor.hasAttribute('download')) return;
    const url = new URL(anchor.href);
    if (url.origin !== location.origin || url.pathname !== location.pathname || !url.hash) return;
    const id = url.hash.slice(1);
    const target = document.getElementById(id);
    if (!target) return;
    event.preventDefault();
    noteInput();
    // Plans uses the live section offset, independent of all six chapter stops.
    // Read once before changing the fragment, even mid-transition.
    if (id === 'plans') {
      exitY = Math.round(target.getBoundingClientRect().top + scrollY - 84);
      history.pushState(null, '', url.hash);
      goTo(exitY, id);
      return;
    }
    measure();
    history.pushState(null, '', url.hash);
    const stop = stops.find(item => item.id === id);
    goTo(stop?.y ?? Math.max(0, target.getBoundingClientRect().top + scrollY - 84), id);
  };

  const hashTarget = () => location.hash === '#plans' ? { id: 'plans', y: exitY }
    : stops.find(item => `#${item.id}` === location.hash);
  const resolveHash = (immediate = false) => {
    measure();
    const stop = hashTarget();
    if (stop) goTo(stop.y, stop.id, immediate);
  };
  const alignAfterNativeNavigation = () => {
    if (alignmentFrame || !startupHashPending) return;
    alignmentFrame = requestAnimationFrame(() => {
      alignmentFrame = 0;
      if (active && startupHashPending) resolveHash(true);
    });
  };
  const onHashChange = () => {
    noteInput();
    cancelMove();
    // Back/Forward may restore the browser's raw fragment position *after*
    // popstate/hashchange. Keep the resolved stop authoritative until real
    // visitor input takes over, and reconcile again after that native scroll.
    startupHashPending = Boolean(hashTarget());
    resolveHash(true);
    alignAfterNativeNavigation();
  };
  const onLayout = () => {
    if (!active) return;
    measure();
    if (startupHashPending) resolveHash(true);
    else if (moving) {
      const stop = stops.find(item => item.id === moveTargetId);
      const y = stop?.y ?? (moveTargetId === 'plans' ? exitY : moveTargetY);
      if (Math.abs(y - moveTargetY) > 3) goTo(y, moveTargetId);
    } else syncPosition();
  };
  const onPageShow = () => {
    cancelMove();
    onLayout();
  };
  const onScroll = () => {
    if (startupHashPending) {
      const stop = hashTarget();
      if (stop && Math.abs(scrollY - stop.y) > 3) alignAfterNativeNavigation();
    }
    if (!moving && Math.abs(scrollY - lastPosition) > 3) {
      syncPosition();
    }
    lastPosition = scrollY;
  };

  measure();
  story.dataset.scrollSnap = 'anchors';
  syncPosition();
  const resizeObserver = new ResizeObserver(onLayout);
  resizeObserver.observe(story);
  ScrollTrigger.addEventListener('refresh', onLayout);
  window.addEventListener('resize', onLayout);
  window.addEventListener('load', onLayout);
  window.addEventListener('pageshow', onPageShow);
  window.addEventListener('hashchange', onHashChange);
  window.addEventListener('popstate', onHashChange);
  window.addEventListener('keydown', onKeyDown);
  document.addEventListener('click', onClick);
  window.addEventListener('touchstart', onInput, { passive: true });
  window.addEventListener('wheel', onInput, { passive: true });
  window.addEventListener('pointerdown', onInput, { passive: true });
  window.addEventListener('scroll', onScroll, { passive: true });
  initialFrame = requestAnimationFrame(() => {
    if (startupHashPending) resolveHash(true);
    else syncPosition();
  });

  return {
    destroy: () => {
      active = false;
      transitionId += 1;
      clearTimeout(recoveryTimer);
      cancelAnimationFrame(initialFrame);
      cancelAnimationFrame(alignmentFrame);
      resizeObserver.disconnect();
      ScrollTrigger.removeEventListener('refresh', onLayout);
      window.removeEventListener('resize', onLayout);
      window.removeEventListener('load', onLayout);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('popstate', onHashChange);
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('click', onClick);
      window.removeEventListener('touchstart', onInput);
      window.removeEventListener('wheel', onInput);
      window.removeEventListener('pointerdown', onInput);
      window.removeEventListener('scroll', onScroll);
      delete story.dataset.scrollSnap;
      delete story.dataset.snapState;
      delete story.dataset.snapTarget;
    },
  };
}
