import type LocomotiveScroll from 'locomotive-scroll';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

type ScrollInput = { deltaX: number; deltaY: number; event: WheelEvent | TouchEvent };
type ChapterStop = { id: string; y: number; top: number };

// Snap to the fully revealed shot, rather than to the beginning of its reveal.
// Locomotive owns the animation so its input, GSAP, and Motion share one clock.
export function installChapterSnapping(locomotive: LocomotiveScroll) {
  const story = document.getElementById('product-journey');
  const sections = Array.from(document.querySelectorAll<HTMLElement>('[data-product-chapter]'));
  if (!story || !sections.length) return;

  let stops: ChapterStop[] = [];
  let exitY = 0;
  let moving = false;
  let moveOrigin: ChapterStop | undefined;
  let moveTargetY = 0;
  let moveTargetId = '';
  let transitionId = 0;
  let active = true;
  let lastPosition = scrollY;
  let lastSettledAt = -Infinity;
  let recoveryTimer: ReturnType<typeof setTimeout> | undefined;
  let startupHashPending = Boolean(location.hash);
  let direction = 0;
  let lastWheelAt = -Infinity;
  let wheelTravel = 0;
  let lastWheelDelta = 0;
  let gestureUsed = false;
  let precisionGesture = false;
  let waitingForEnergy = false;
  let touchOrigin: { x: number; y: number; scroll: number } | undefined;
  let touchPending = false;
  let touchDirection = 0;
  let touchDestination: { y: number; id: string } | undefined;
  let touchTimer: ReturnType<typeof setTimeout> | undefined;
  let initialFrame = 0;
  let alignmentFrame = 0;

  const measure = () => {
    stops = sections.map(section => {
      const rect = section.getBoundingClientRect();
      const stageHeight = section.querySelector('[data-chapter-stage]')?.getBoundingClientRect().height ?? innerHeight;
      const top = rect.top + scrollY;
      const progress = Number(section.dataset.chapterSnap ?? 0.62);
      const y = Math.round(top + Math.max(0, rect.height - stageHeight) * progress);
      return { id: section.id, y, top };
    });
    const plans = document.getElementById('plans');
    exitY = plans ? Math.round(plans.getBoundingClientRect().top + scrollY - 84) : stops.at(-1)!.y + innerHeight;
    // Publish snap positions only after all layout reads, and only when changed.
    stops.forEach(({ y }, index) => {
      const data = sections[index].dataset;
      if (data.snapY !== String(y)) data.snapY = String(y);
    });
  };

  const resetGesture = () => {
    direction = 0;
    lastWheelAt = -Infinity;
    lastWheelDelta = 0;
    wheelTravel = 0;
    gestureUsed = false;
    precisionGesture = false;
    waitingForEnergy = false;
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
    moveOrigin = undefined;
    adoptNativePosition();
    resetGesture();
    syncPosition();
  };

  const adoptNativePosition = () => {
    const lenis = locomotive.lenisInstance;
    if (!lenis) return;
    const wasStopped = lenis.isStopped;
    lenis.stop();
    if (!wasStopped) lenis.start();
  };

  const motionInterrupted = () => {
    const lenis = locomotive.lenisInstance;
    return moving && (lenis?.isScrolling !== 'smooth' || Math.abs((lenis?.scroll ?? scrollY) - scrollY) > 3);
  };

  const noteInput = () => {
    startupHashPending = false;
    cancelAnimationFrame(alignmentFrame);
    alignmentFrame = 0;
    touchPending = false;
    touchDestination = undefined;
    clearTimeout(touchTimer);
  };

  const goTo = (y: number, id: string, immediate = false) => {
    if (!active) return;
    const token = ++transitionId;
    clearTimeout(recoveryTimer);
    moveOrigin = stops.find(stop => Math.abs(stop.y - scrollY) <= 16);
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
      lastSettledAt = performance.now();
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
      // There must never be an unbounded input lock waiting for that callback.
      recoveryTimer = setTimeout(() => {
        if (!active || token !== transitionId) return;
        if (Math.abs(scrollY - moveTargetY) <= 3) complete();
        else cancelMove();
      }, 1500);
    }
  };

  const isInJourney = (y: number, nextDirection: number, delta = 0) => {
    if (!stops.length) return false;
    const entryY = stops[0].top - innerHeight * 0.25;
    if (y < entryY) return nextDirection > 0 && y + delta >= entryY;
    if (y > exitY + 10) return nextDirection < 0 && y + delta <= exitY;
    if (nextDirection > 0 && y >= exitY - 10) return false;
    return true;
  };

  const destination = (nextDirection: number, y = scrollY) => {
    const stop = nextDirection > 0
      ? stops.find(item => item.y > y + 14)
      : stops.findLast(item => item.y < y - 14);
    if (stop) return stop;
    return nextDirection > 0 ? { y: exitY, id: 'plans' }
      : { y: Math.max(0, stops[0].top - innerHeight), id: 'story-bridge' };
  };
  const step = (nextDirection: number, y = scrollY, reversing = false) => {
    // With a gentle cinematic acceleration, an early reversal can happen
    // before the origin is 14px behind us. Return to that held shot instead
    // of accidentally treating it as a request to skip to the prior chapter.
    if (moving && reversing && moveOrigin && Math.sign(moveTargetY - moveOrigin.y) === -nextDirection) {
      goTo(moveOrigin.y, moveOrigin.id);
      return;
    }
    const target = destination(nextDirection, y);
    goTo(target.y, target.id);
  };

  const isLocalControl = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest(
    'input, textarea, select, [contenteditable="true"], [data-lenis-prevent], [data-lenis-prevent-wheel], [role="dialog"], #mobile-navigation',
  ));

  const consumeInput = ({ deltaX, deltaY, event }: ScrollInput) => {
    if (!active || !(event instanceof WheelEvent) || event.ctrlKey || event.metaKey || isLocalControl(event.target) || Math.abs(deltaX) > Math.abs(deltaY) || !deltaY) return true;
    noteInput();
    // Reconcile before deciding whether to swallow input, not after it has
    // already been lost. This also covers a native jump without a scroll event.
    if (motionInterrupted()) cancelMove();
    if (!moving && Math.abs(scrollY - lastPosition) > 3) {
      resetGesture();
      syncPosition();
    }
    const nextDirection = Math.sign(deltaY);
    if (!isInJourney(scrollY, nextDirection, deltaY)) {
      resetGesture();
      return true;
    }
    if (event.cancelable) event.preventDefault();

    const now = event.timeStamp || performance.now();
    const reversed = nextDirection !== direction;
    const delta = Math.abs(deltaY);
    const pause = now - lastWheelAt;
    const decaying = lastWheelDelta > 0 && delta < lastWheelDelta * 0.94;
    const discreteNotch = event.deltaMode !== 0 ||
      (Math.abs(event.deltaX) < 1 && Number.isInteger(event.deltaY) && Math.abs(event.deltaY) >= 40);
    // Discrete mouse wheels keep sending equal notches while being turned.
    // Treating all of those as a single precision-wheel gesture locks the page.
    // Precision-wheel momentum, however, remains one gesture even after a
    // delayed frame or a completed transition.
    if (pause > 220 && decaying) waitingForEnergy = true;
    const freshGesture = reversed ||
      (pause > 220 && !decaying) ||
      (waitingForEnergy && !decaying && delta >= 4) ||
      (pause > 50 && delta >= Math.max(24, lastWheelDelta * 1.5));
    const repeatNotch = !moving && discreteNotch && !precisionGesture && !decaying &&
      performance.now() - lastSettledAt >= 140;
    if (freshGesture || repeatNotch) {
      wheelTravel = 0;
      gestureUsed = false;
      precisionGesture = !discreteNotch;
      waitingForEnergy = false;
    }
    if (!discreteNotch || decaying) precisionGesture = true;
    lastWheelAt = now;
    lastWheelDelta = delta;
    direction = nextDirection;
    wheelTravel += delta;
    // A trackpad's momentum tail belongs to the same gesture. It must not
    // advance more chapters after the first transition has finished.
    if (moving && !reversed) {
      gestureUsed = true;
      return false;
    }
    if (gestureUsed || wheelTravel < 24) return false;
    gestureUsed = true;
    step(nextDirection, scrollY, reversed);
    return false;
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || isLocalControl(event.target)) return;
    if (['Home', 'End', 'Escape'].includes(event.key)) {
      noteInput();
      cancelMove();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target instanceof Element && event.target.closest('button, a, [role="button"]') && event.key === ' ') return;
    const nextDirection = ['ArrowDown', 'PageDown'].includes(event.key) || (event.key === ' ' && !event.shiftKey) ? 1
      : ['ArrowUp', 'PageUp'].includes(event.key) || (event.key === ' ' && event.shiftKey) ? -1 : 0;
    if (!nextDirection || !isInJourney(scrollY, nextDirection)) return;
    noteInput();
    if (motionInterrupted()) cancelMove();
    event.preventDefault();
    if (!moving || nextDirection !== direction) {
      const reversing = nextDirection !== direction;
      direction = nextDirection;
      step(nextDirection, scrollY, reversing);
    }
  };

  const onClick = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
    if (!anchor || anchor.target === '_blank' || anchor.hasAttribute('download')) return;
    const url = new URL(anchor.href);
    if (url.origin !== location.origin || url.pathname !== location.pathname || !url.hash) return;
    const id = decodeURIComponent(url.hash.slice(1));
    const target = document.getElementById(id);
    if (!target) return;
    event.preventDefault();
    noteInput();
    resetGesture();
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

  const resolveHash = (immediate = false) => {
    measure();
    const stop = stops.find(item => `#${item.id}` === location.hash);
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
    startupHashPending = stops.some(item => `#${item.id}` === location.hash);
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
  const onPointerDown = (event: PointerEvent) => {
    noteInput();
    if (event.button === 1 || event.clientX >= document.documentElement.clientWidth) cancelMove();
  };

  // Native touch keeps its own swipe and momentum. Only settle after it stops.
  const settleTouch = () => {
    if (!touchPending) return;
    clearTimeout(touchTimer);
    touchTimer = setTimeout(() => {
      touchPending = false;
      const plannedStop = touchDestination;
      if (!plannedStop) return;
      const target = stops.find(item => item.id === plannedStop.id) ?? plannedStop;
      goTo(target.y, target.id);
    }, 180);
  };
  const onTouchStart = (event: TouchEvent) => {
    noteInput();
    touchPending = false;
    clearTimeout(touchTimer);
    const touch = event.touches[0];
    touchOrigin = touch && !isLocalControl(event.target) ? { x: touch.clientX, y: touch.clientY, scroll: scrollY } : undefined;
    if (moving && touchOrigin) {
      cancelMove();
    }
  };
  const onTouchEnd = (event: TouchEvent) => {
    const touch = event.changedTouches[0];
    if (!touchOrigin || !touch) return;
    const delta = touchOrigin.y - touch.clientY;
    if (Math.abs(delta) < 28 || Math.abs(touchOrigin.x - touch.clientX) > Math.abs(delta)) return;
    touchDirection = Math.sign(delta);
    touchPending = isInJourney(touchOrigin.scroll, touchDirection, delta);
    touchDestination = touchPending ? destination(touchDirection, touchOrigin.scroll) : undefined;
    settleTouch();
    touchOrigin = undefined;
  };

  const onScroll = () => {
    if (startupHashPending) {
      const stop = stops.find(item => `#${item.id}` === location.hash);
      if (stop && Math.abs(scrollY - stop.y) > 3) alignAfterNativeNavigation();
    }
    if (motionInterrupted() && Math.abs(scrollY - moveTargetY) > 3) {
      cancelMove();
    } else if (!moving && Math.abs(scrollY - lastPosition) > 3) {
      resetGesture();
      syncPosition();
    }
    lastPosition = scrollY;
    settleTouch();
  };

  measure();
  story.dataset.scrollSnap = 'enabled';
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
  window.addEventListener('touchstart', onTouchStart, { passive: true });
  window.addEventListener('touchend', onTouchEnd, { passive: true });
  window.addEventListener('pointerdown', onPointerDown, { passive: true });
  window.addEventListener('scroll', onScroll, { passive: true });
  initialFrame = requestAnimationFrame(() => {
    if (startupHashPending) resolveHash(true);
    else syncPosition();
  });

  return {
    consumeInput,
    destroy: () => {
      active = false;
      transitionId += 1;
      clearTimeout(recoveryTimer);
      clearTimeout(touchTimer);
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
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('scroll', onScroll);
      delete story.dataset.scrollSnap;
      delete story.dataset.snapState;
      delete story.dataset.snapTarget;
    },
  };
}
