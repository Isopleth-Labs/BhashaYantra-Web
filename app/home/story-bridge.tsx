'use client';

import {
  motion,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
  type MotionValue,
} from 'motion/react';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import styles from './story-bridge.module.css';

type ProgressProps = {
  progress: MotionValue<number>;
};

function LanguageWord({
  progress,
  pointerX,
  pointerY,
}: ProgressProps & { pointerX: MotionValue<number>; pointerY: MotionValue<number> }) {
  const planeRotateX = useTransform(pointerY, [-1, 1], [1.15, -1.15], { clamp: true });
  const planeRotateY = useTransform(pointerX, [-1, 1], [-2.1, 2.1], { clamp: true });
  const romanOpacity = useTransform(progress, [0, 0.1, 0.48, 0.6], [0.58, 1, 1, 0], { clamp: true });
  const romanY = useTransform(progress, [0, 0.16, 0.48, 0.6], [22, 0, 0, -54], { clamp: true });
  const romanScale = useTransform(progress, [0, 0.16, 0.48, 0.6], [0.94, 1, 1, 1.045], { clamp: true });
  const romanRotateX = useTransform(progress, [0, 0.16, 0.48, 0.6], [7, 0, 0, -14], { clamp: true });
  const romanZ = useTransform(progress, [0, 0.16, 0.48, 0.6], [-68, 0, 0, -154], { clamp: true });
  const romanLetterSpacing = useTransform(
    progress,
    [0, 0.16, 0.48, 0.6],
    ['-0.075em', '-0.047em', '-0.047em', '-0.018em'],
    { clamp: true },
  );
  const hindiOpacity = useTransform(progress, [0, 0.52, 0.62, 0.72, 0.8, 1], [0, 0, 1, 1, 0, 0], { clamp: true });
  const hindiY = useTransform(progress, [0.52, 0.62, 0.72, 0.8], [34, 0, 0, -22], { clamp: true });
  const hindiScale = useTransform(progress, [0.52, 0.62, 0.72, 0.8], [0.89, 1, 1, 1.018], { clamp: true });
  const hindiRotateX = useTransform(progress, [0.52, 0.62, 0.72, 0.8], [14, 0, 0, -5], { clamp: true });
  const hindiZ = useTransform(progress, [0.52, 0.62, 0.72, 0.8], [-126, 0, 0, -54], { clamp: true });
  const hindiLetterSpacing = useTransform(
    progress,
    [0.52, 0.62, 0.72, 0.8],
    ['0.035em', '-0.018em', '-0.018em', '-0.005em'],
    { clamp: true },
  );
  const auraOpacity = useTransform(
    progress,
    [0, 0.2, 0.48, 0.61, 0.79, 0.9],
    [0.04, 0.12, 0.18, 0.3, 0.14, 0],
    { clamp: true },
  );
  const auraScale = useTransform(progress, [0, 0.48, 0.64, 0.9], [0.76, 1, 1.16, 1.3], { clamp: true });
  const auraX = useTransform(progress, [0.08, 0.61, 0.88], [54, 0, -64], { clamp: true });

  return (
    <div className={styles.wordStage} aria-hidden="true">
      <motion.span className={styles.wordAura} style={{ opacity: auraOpacity, scale: auraScale, x: auraX }} />
      <motion.div className={styles.languagePlane} style={{ rotateX: planeRotateX, rotateY: planeRotateY }}>
        <motion.span
          className={`${styles.languageLabel} ${styles.romanWord}`}
          style={{
            opacity: romanOpacity,
            y: romanY,
            z: romanZ,
            scale: romanScale,
            rotateX: romanRotateX,
            letterSpacing: romanLetterSpacing,
          }}
        >
          namaste
        </motion.span>
        <motion.span
          lang="hi"
          className={`${styles.languageLabel} ${styles.hindiWord}`}
          style={{
            opacity: hindiOpacity,
            y: hindiY,
            z: hindiZ,
            scale: hindiScale,
            rotateX: hindiRotateX,
            letterSpacing: hindiLetterSpacing,
          }}
        >
          नमस्ते
        </motion.span>
      </motion.div>
    </div>
  );
}

function FinalCopy({ progress }: ProgressProps) {
  const opacity = useTransform(progress, [0, 0.67, 0.78, 1], [0, 0, 1, 1], { clamp: true });
  const y = useTransform(progress, [0.67, 0.78, 1], [26, 0, 0], { clamp: true });
  const scale = useTransform(progress, [0.67, 0.78, 1], [0.968, 1, 1], { clamp: true });
  const leadOpacity = useTransform(progress, [0, 0.66, 0.75, 1], [0, 0, 1, 1], { clamp: true });
  const leadX = useTransform(progress, [0.66, 0.75, 0.95, 1], [-34, 0, -2, 0], { clamp: true });
  const leadY = useTransform(progress, [0.66, 0.75, 1], [15, 0, 0], { clamp: true });
  const leadZ = useTransform(progress, [0.66, 0.75, 1], [-94, 0, 0], { clamp: true });
  const leadRotateY = useTransform(progress, [0.66, 0.75, 1], [-6, 0, 0], { clamp: true });
  const lockOpacity = useTransform(progress, [0, 0.7, 0.79, 1], [0, 0, 1, 1], { clamp: true });
  const lockX = useTransform(progress, [0.7, 0.79, 0.96, 1], [38, 0, 2, 0], { clamp: true });
  const lockY = useTransform(progress, [0.7, 0.79, 1], [19, 0, 0], { clamp: true });
  const lockZ = useTransform(progress, [0.7, 0.79, 1], [-104, 0, 0], { clamp: true });
  const lockRotateY = useTransform(progress, [0.7, 0.79, 1], [7, 0, 0], { clamp: true });
  const detailOpacity = useTransform(progress, [0, 0.76, 0.84, 1], [0, 0, 1, 1], { clamp: true });
  const detailY = useTransform(progress, [0.76, 0.84, 1], [10, 0, 0], { clamp: true });

  return (
    <motion.div className={styles.finalCopy} style={{ opacity, y, scale }}>
      <motion.h2 id="story-bridge-title" className={styles.storyTitle}>
        <motion.span
          className={styles.titleLead}
          style={{ opacity: leadOpacity, x: leadX, y: leadY, z: leadZ, rotateY: leadRotateY }}
        >
          Your thought stays
        </motion.span>
        <motion.em
          className={styles.titleLock}
          style={{ opacity: lockOpacity, x: lockX, y: lockY, z: lockZ, rotateY: lockRotateY }}
        >
          intact.
        </motion.em>
      </motion.h2>
      <motion.p className={styles.storyDetail} style={{ opacity: detailOpacity, y: detailY }}>
        Roman keys become clean Hindi Unicode inside the real BhashaYantra workstation.
      </motion.p>
    </motion.div>
  );
}

export function StoryBridge() {
  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [ButterflyRelay, setRelay] = useState<typeof import('./butterfly-relay').ButterflyRelay | null>(null);
  useEffect(() => {
    const bridge = sectionRef.current;
    if (!bridge) return;
    let active = true;
    let started = false;
    let idle: number | undefined;
    const prepare = () => {
      if (!active || started) return;
      started = true;
      observer.disconnect();
      void import('./butterfly-relay').then(module => {
        if (active) setRelay(() => module.ButterflyRelay);
      }).catch(() => { /* Decorative layer only. Keep the story and navigation available. */ });
    };
    // Prepare the wing mesh before the first gesture when possible. Early
    // scrolls and direct chapter links take priority over idle scheduling.
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) prepare();
    }, { rootMargin: `${Math.round(window.innerHeight * 0.55)}px 0px` });
    observer.observe(bridge);
    const products = document.getElementById('product-journey');
    if (products) observer.observe(products);
    const warm = () => {
      if (started || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      if (window.requestIdleCallback) idle = window.requestIdleCallback(prepare, { timeout: 800 });
      else prepare();
    };
    if (document.readyState === 'complete') warm();
    else window.addEventListener('load', warm, { once: true });
    return () => {
      active = false;
      observer.disconnect();
      window.removeEventListener('load', warm);
      if (idle !== undefined) window.cancelIdleCallback(idle);
    };
  }, []);
  const reducedMotion = Boolean(useReducedMotion());
  const { scrollYProgress } = useScroll({ target: sectionRef, offset: ['start start', 'end end'] });
  const progress = useSpring(scrollYProgress, { stiffness: 72, damping: 25, mass: 0.68 });
  const pointerX = useMotionValue(0);
  const pointerY = useMotionValue(0);
  const pointerActive = useMotionValue(0);
  const relayX = useSpring(pointerX, { stiffness: 88, damping: 25, mass: 0.38 });
  const relayY = useSpring(pointerY, { stiffness: 88, damping: 25, mass: 0.38 });
  const relayActive = useSpring(pointerActive, { stiffness: 110, damping: 22, mass: 0.34 });
  const haloX = useTransform(relayX, [-1, 1], [-56, 56], { clamp: true });
  const haloY = useTransform(relayY, [-1, 1], [-28, 28], { clamp: true });
  const haloOpacity = useTransform(relayActive, [0, 1], [0.035, 0.2], { clamp: true });

  const upperGlowOpacity = useTransform(progress, [0, 0.12, 0.44, 0.74, 1], [0.02, 0.15, 0.2, 0.07, 0], { clamp: true });
  const lowerGlowOpacity = useTransform(progress, [0, 0.58, 0.86, 1], [0, 0.02, 0.18, 0.1], { clamp: true });
  const lowerGlowScale = useTransform(progress, [0.54, 1], [0.72, 1.12], { clamp: true });

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (reducedMotion) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    pointerX.set(((event.clientX - bounds.left) / bounds.width - 0.5) * 2);
    pointerY.set(((event.clientY - bounds.top) / bounds.height - 0.5) * 2);
    pointerActive.set(1);
  };

  const resetPointer = () => {
    pointerX.set(0);
    pointerY.set(0);
    pointerActive.set(0);
  };

  return (
    <section
      id="story-bridge"
      ref={sectionRef}
      aria-labelledby="story-bridge-title"
      data-sc-act="flow"
      data-sc-drift="#060604"
      className={styles.section}
    >
      <div
        ref={stageRef}
        className={styles.stage}
        onPointerMove={handlePointerMove}
        onPointerEnter={(event) => {
          if (event.pointerType !== 'touch' && !reducedMotion) pointerActive.set(1);
        }}
        onPointerLeave={resetPointer}
      >
        <div className={styles.grain} aria-hidden="true" />
        <motion.div className={styles.upperGlow} style={{ opacity: upperGlowOpacity }} aria-hidden="true" />
        <motion.div className={styles.lowerGlow} style={{ opacity: lowerGlowOpacity, scale: lowerGlowScale }} aria-hidden="true" />
        <motion.div
          className={styles.pointerHalo}
          style={{ x: haloX, y: haloY, opacity: haloOpacity }}
          aria-hidden="true"
        />
        {ButterflyRelay && <ButterflyRelay
          progress={progress}
          pointerX={pointerX}
          pointerY={pointerY}
          pointerActive={pointerActive}
          reducedMotion={reducedMotion}
        />}
        <LanguageWord progress={progress} pointerX={relayX} pointerY={relayY} />
        <FinalCopy progress={progress} />
      </div>
    </section>
  );
}
