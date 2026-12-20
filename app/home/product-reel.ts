import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import type { ChapterMode } from './types';

type Scene = {
  section: HTMLElement;
  stage: HTMLElement;
  ghost: HTMLElement;
  light: HTMLElement;
  copy: HTMLElement;
  eyebrow: HTMLElement;
  words: HTMLElement[];
  lines: HTMLElement[];
  body: HTMLElement;
  facts: HTMLElement[];
  frame: HTMLElement;
  aperture: HTMLElement;
  image: HTMLElement;
  echo: HTMLElement;
  echoWord: HTMLElement;
  letters: HTMLElement[];
  arts: HTMLElement[];
  contour: HTMLElement;
  baseline: HTMLElement;
  sweep: HTMLElement;
  at: number;
  mode: ChapterMode;
};

const wordOrder: Record<ChapterMode, 'start' | 'end' | 'center' | 'edges'> = {
  typing: 'start', convert: 'start', practice: 'center',
  test: 'start', steno: 'edges', office: 'start',
};

function readNumber(target: HTMLElement, property: string) {
  // The reel animates inline opacity. Reading it directly avoids a computed
  // style flush for every descendant on every scroll update.
  if (property === 'opacity' && target.style.opacity !== '') return Number(target.style.opacity);
  return Number(gsap.getProperty(target, property)) || 0;
}

// One reel, one scroll clock. Semantic chapter sections retain their anchors;
// their visual planes share the viewport instead of sliding over one another.
export function installProductReel(story: HTMLDivElement, mobile: boolean) {
  story.dataset.motion = 'reel';
  const sections = Array.from(story.querySelectorAll<HTMLElement>('[data-product-chapter]'));
  // Timeline units stay independent of physical travel. Leave a readable
  // interval after the reveal, including when the visitor scrolls in reverse.
  const beat = 1.2;
  const lead = 0.10;
  const chapterTravel = () => story.getBoundingClientRect().height -
    sections[0].querySelector('[data-chapter-stage]')!.getBoundingClientRect().height;
  const scenes: Scene[] = [];
  const pointerCleanups: Array<() => void> = [];

  sections.forEach(section => {
    const one = (selector: string) => section.querySelector<HTMLElement>(selector)!;
    const all = (selector: string) => Array.from(section.querySelectorAll<HTMLElement>(selector));
    const stage = one('[data-chapter-stage]');
    const words = all('[data-title-word]');
    if (!stage || !words.length) return;
    scenes.push({
      section, stage, words,
      ghost: one('[data-ghost-word]'), light: one('[data-light-field]'),
      copy: one('[data-copy]'), eyebrow: one('[data-eyebrow]'),
      lines: all('[data-title-line]'), body: one('[data-body]'),
      facts: all('[data-fact]'), frame: one('[data-media]'),
      aperture: one('[data-product-aperture]'), image: one('[data-product-image]'),
      echo: one('[data-english-echo]'), echoWord: one('[data-echo-word]'),
      letters: all('[data-echo-letter]'), arts: all('[data-echo-art]'),
      contour: one('[data-echo-contour]'), baseline: one('[data-echo-baseline]'),
      sweep: one('[data-echo-sweep]'),
      at: scenes.length * beat,
      mode: section.dataset.mode as ChapterMode,
    });
  });

  if (!scenes.length) {
    delete story.dataset.motion;
    return;
  }

  const last = scenes[scenes.length - 1];
  let announced = '';
  let released = false;
  const release = (value: boolean) => {
    if (released === value) return;
    released = value;
    // At the end of the reel the sticky and fixed bounds are identical.
    // Releasing into document flow lets the complete last shot accompany
    // pricing into view, rather than fading to an empty viewport.
    Object.assign(last.stage.style, {
      position: value ? 'sticky' : 'fixed',
      top: '0px', right: value ? 'auto' : '0px',
      bottom: value ? 'auto' : '0px', left: value ? 'auto' : '0px',
    });
    story.dataset.reelReleased = String(value);
  };
  const endTime = (scenes.length + lead) * beat;
  const clock = { value: 0 };
  const reel = gsap.timeline({ defaults: { ease: 'power3.out' } });
  reel.to(clock, { value: 1, duration: endTime, ease: 'none' }, 0);

  scenes.forEach((scene, index) => {
    const { stage, ghost, light, copy, eyebrow, words, lines, body, facts, frame, aperture, image,
      echo, echoWord, letters, arts, contour, baseline, sweep, at, mode } = scene;
    const lateral = mode === 'convert' || mode === 'steno';
    const direction = index % 2 ? -1 : 1;
    const initialWordY = mode === 'office' ? 78 : lateral ? 72 : 108;
    const titleStagger = mode === 'test' ? 0.038 : mode === 'office' ? 0.022 : 0.032;
    const echoStagger = 0.018;

    gsap.set(stage, { autoAlpha: 0, zIndex: index + 1 });
    gsap.set(copy, { autoAlpha: 1, x: 0, y: 0 });
    gsap.set(lines, { autoAlpha: 1, x: 0, y: 0, yPercent: 0 });
    gsap.set(words, {
      autoAlpha: 0, y: 0, yPercent: initialWordY,
      x: (wordIndex: number) => lateral ? (mode === 'steno' && wordIndex % 2 ? -20 : 20) : 0,
      rotation: 0,
    });
    gsap.set(eyebrow, { autoAlpha: 0, y: 8 });
    gsap.set(body, { autoAlpha: 0, y: 14 });
    gsap.set(facts, { autoAlpha: 0, y: 10 });
    gsap.set(frame, { autoAlpha: 0.2, x: mobile ? 0 : direction * 22, y: mobile ? 18 : 30, scale: 0.974, rotationX: mobile ? 0 : 2, transformPerspective: 1400, clipPath: 'none', filter: 'none' });
    gsap.set(scene.section.querySelectorAll('[data-screen-surface]'), {
      x: 0, y: 0, scale: 1, rotation: 0,
    });
    gsap.set(aperture, { clipPath: 'inset(5% 0% 5% 0%)' });
    gsap.set(image, { x: 0, y: 0, scale: mobile ? 1.025 : 1.045, rotation: 0 });
    gsap.set(ghost, { autoAlpha: mobile ? 0.45 : 0.035, x: direction * -8, y: 0, scale: 1 });
    gsap.set(light, { autoAlpha: 0.22, xPercent: direction * 7, yPercent: 0, scale: 1 });
    gsap.set(echo, { autoAlpha: 0, x: 0, y: 10 });
    gsap.set(echoWord, { autoAlpha: 1, x: 0, y: 0 });
    gsap.set(letters, { autoAlpha: 0, x: 0, y: 18, rotation: 0, scaleY: 1 });
    gsap.set(arts, { autoAlpha: 0, x: 0, y: 12, rotation: 0, scale: 1 });
    gsap.set(contour, { autoAlpha: 0, y: 2 });
    gsap.set(baseline, { autoAlpha: 0, scaleX: 0, transformOrigin: '0% 50%' });
    gsap.set(sweep, { autoAlpha: 0, xPercent: -145 });

    reel
      .to(stage, { autoAlpha: 1, duration: 0.3, ease: 'sine.inOut' }, at)
      // Offset the work surface, headline, and illustrated signature. Each
      // shares the same scroll clock but settles with its own follow-through.
      .to(frame, { autoAlpha: 1, x: 0, y: 0, scale: 1, rotationX: 0, duration: 0.66, ease: 'power4.out' }, at + 0.02)
      .to(aperture, { clipPath: 'inset(0% 0% 0% 0%)', duration: 0.54, ease: 'power3.out' }, at + 0.06)
      .to(image, { scale: 1, duration: 0.78, ease: 'power3.out' }, at + 0.04)
      .to(eyebrow, { autoAlpha: 1, y: 0, duration: 0.28 }, at + 0.06)
      .to(words, {
        autoAlpha: 1, x: 0, y: 0, yPercent: 0,
        duration: mode === 'test' ? 0.34 : 0.4,
        stagger: { each: titleStagger, from: wordOrder[mode] },
      }, at + 0.1)
      .to(body, { autoAlpha: 1, y: 0, duration: 0.3 }, at + 0.37)
      .to(facts, { autoAlpha: 1, y: 0, duration: 0.23, stagger: 0.025 }, at + 0.48)
      .to(ghost, { autoAlpha: mobile ? 1 : 0.11, x: 0, duration: 0.68, ease: 'sine.inOut' }, at + 0.04)
      .to(light, { autoAlpha: mobile ? 0.5 : 0.62, xPercent: 0, duration: 0.76, ease: 'sine.inOut' }, at)
      .to(echo, { autoAlpha: 0.98, y: 0, duration: 0.35 }, at + 0.37)
      .to(baseline, { autoAlpha: 0.68, scaleX: 1, duration: 0.34 }, at + 0.4)
      .to(letters, {
        autoAlpha: 1, y: 0, duration: 0.31,
        stagger: { each: echoStagger, from: wordOrder[mode] },
      }, at + 0.39)
      .to(arts, {
        autoAlpha: 0.82, y: 0, duration: 0.37,
        stagger: { each: 0.03, from: mode === 'practice' ? 'center' : 'edges' },
      }, at + 0.38)
      .to(contour, { autoAlpha: 0.52, y: 0, duration: 0.1 }, at + 0.7);

    if (index) {
      const previous = scenes[index - 1];
      // The previous full frame remains behind the dissolve. Its copy clears
      // through the baseline before the next headline appears, avoiding ghosts.
      reel
        .to(previous.words, { autoAlpha: 0, y: 0, yPercent: -112, x: 0, duration: 0.18, ease: 'power2.in' }, at - 0.08)
        .to([previous.eyebrow, previous.body, ...previous.facts], {
          autoAlpha: 0, y: -7, duration: 0.14, ease: 'power2.in',
        }, at - 0.08)
        .to(previous.echo, { autoAlpha: 0, y: -8, duration: 0.16, ease: 'power2.in' }, at - 0.04)
        .to(previous.frame, { y: mobile ? -8 : -16, scale: 1.018, duration: 0.35, ease: 'power2.inOut' }, at - 0.04)
        .set(previous.stage, { autoAlpha: 0 }, at + 0.42);
    }

    if (!mobile && matchMedia('(pointer: fine)').matches) {
      const followX = gsap.quickTo(echoWord, 'x', { duration: 0.65, ease: 'power3.out' });
      const followArt = gsap.quickTo(arts, 'x', { duration: 0.9, ease: 'power3.out' });
      const onPointer = (event: PointerEvent) => {
        if (readNumber(stage, 'opacity') < 0.99) return;
        const offset = (event.clientX / innerWidth - 0.5) * 4;
        followX(offset);
        followArt(-offset * 0.6);
      };
      const onLeave = () => { followX(0); followArt(0); };
      stage.addEventListener('pointermove', onPointer);
      stage.addEventListener('pointerleave', onLeave);
      pointerCleanups.push(() => {
        stage.removeEventListener('pointermove', onPointer);
        stage.removeEventListener('pointerleave', onLeave);
      });
    }
  });

  const publishState = () => {
    let dominant: Scene | undefined;
    scenes.forEach(scene => {
      const opacity = readNumber(scene.stage, 'opacity');
      const held = opacity >= 0.99 && readNumber(scene.body, 'opacity') >= 0.99 &&
        readNumber(scene.frame, 'opacity') >= 0.99 &&
        scene.words.every(word => readNumber(word, 'opacity') >= 0.99 &&
          Math.abs(readNumber(word, 'y')) < 0.5 && Math.abs(readNumber(word, 'yPercent')) < 0.5 &&
          Math.abs(readNumber(word, 'x')) < 0.5) &&
        scene.facts.every(fact => readNumber(fact, 'opacity') >= 0.99) &&
        scene.letters.every(letter => readNumber(letter, 'opacity') >= 0.99);
      const state = `${scene.mode}:${held ? 'held' : opacity > 0.01 ? 'handoff' : 'offstage'}`;
      const data = scene.stage.dataset;
      if (data.scVerifyState !== state) data.scVerifyState = state;
      if (data.scVerifyHold !== String(held)) data.scVerifyHold = String(held);
      if (opacity > 0.5) dominant = scene;
    });
    const shot = dominant?.section.id || 'opening';
    if (story.dataset.reelShot !== shot) story.dataset.reelShot = shot;
    if (dominant && reel.scrollTrigger?.isActive && announced !== dominant.section.id) {
      announced = dominant.section.id;
      window.dispatchEvent(new CustomEvent('bhashayantra:active-section', { detail: announced }));
    }
  };

  ScrollTrigger.create({
    id: 'bhashayantra-product-reel',
    trigger: story,
    animation: reel,
    start: () => `top ${lead * chapterTravel() / scenes.length}px`,
    end: 'bottom bottom',
    scrub: true,
    onUpdate: publishState,
    onEnter: () => release(false),
    onEnterBack: () => release(false),
    onLeave: () => release(true),
    onRefresh: trigger => { release(trigger.progress >= 1); publishState(); },
  });
  publishState();

  return () => {
    pointerCleanups.forEach(cleanup => cleanup());
    scenes.forEach(scene => {
      scene.stage.dataset.scVerifyState = `${scene.mode}:static`;
      delete scene.stage.dataset.scVerifyHold;
    });
    ['position', 'top', 'right', 'bottom', 'left'].forEach(property => last.stage.style.removeProperty(property));
    delete story.dataset.motion;
    delete story.dataset.reelShot;
    delete story.dataset.reelReleased;
  };
}
