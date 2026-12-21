'use client';

import { AppWindow, ArrowRight, Keyboard } from '@phosphor-icons/react';
import Link from 'next/link';
import { motion, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform } from 'motion/react';
import { useRef } from 'react';
import ctaStyles from './hero-cta.module.css';
import rails from './hero-rails.module.css';
import { CinematicAtmosphere } from './hero/atmosphere';
import { LaptopStage } from './hero/laptop-stage';
import { AudienceRail, HeroProofRail, type HeroCopyStyles } from './hero/rails';

export function Hero() {
  const sectionRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  const pointerX = useMotionValue(0);
  const pointerY = useMotionValue(0);
  const springX = useSpring(pointerX, { stiffness: 85, damping: 25 });
  const springY = useSpring(pointerY, { stiffness: 85, damping: 25 });
  const rotateY = useTransform(springX, [-1, 1], [-2.4, 2.4]);
  const rotateX = useTransform(springY, [-1, 1], [1.5, -1.5]);
  const { scrollYProgress } = useScroll({ target: sectionRef, offset: ['start start', 'end end'] });
  // Each copy state owns one continuous lifecycle. Avoid nesting it inside a
  // second fading parent, which made the final workspace copy appear to blink.
  const introCopyOpacity = useTransform(scrollYProgress, [0, 0.12, 0.28, 0.32], [1, 1, 0, 0], { clamp: true });
  const introCopyY = useTransform(scrollYProgress, [0, 0.12, 0.32], [0, 0, -14], { clamp: true });
  const liveCopyOpacity = useTransform(scrollYProgress, [0, 0.34, 0.48, 0.7, 0.78, 1], [0, 0, 1, 1, 0, 0], { clamp: true });
  const liveCopyY = useTransform(scrollYProgress, [0.34, 0.48, 0.7, 0.78], [16, 0, 0, -12], { clamp: true });
  const introVisibility = useTransform(scrollYProgress, value => value < 0.33 ? 'visible' : 'hidden');
  const workspaceVisibility = useTransform(scrollYProgress, value => value >= 0.33 && value < 0.79 ? 'visible' : 'hidden');
  const copyStyles: HeroCopyStyles = {
    intro: {
      opacity: introCopyOpacity,
      visibility: introVisibility,
    },
    workspace: {
      opacity: liveCopyOpacity,
      visibility: workspaceVisibility,
    },
  };
  const ctaOpacity = useTransform(scrollYProgress, [0, 0.68, 0.78], [1, 1, 0]);
  const ctaVisibility = useTransform(scrollYProgress, value => value < 0.79 ? 'visible' : 'hidden');
  const handlePointerMove = (event: React.PointerEvent<HTMLElement>) => {
    if (reduceMotion || event.pointerType === 'touch') return;
    const rect = event.currentTarget.getBoundingClientRect();
    pointerX.set(((event.clientX - rect.left) / rect.width) * 2 - 1);
    pointerY.set(((event.clientY - rect.top) / rect.height) * 2 - 1);
  };
  return (
    <section id="main-content" data-section="top" onPointerMove={handlePointerMove} onPointerLeave={() => { pointerX.set(0); pointerY.set(0); }} className={rails.hero}>
      <div ref={sectionRef} className="relative h-[164dvh]">
        <div className="sticky top-0 h-[100dvh] overflow-hidden">
          <CinematicAtmosphere progress={scrollYProgress} />
          <div className="absolute inset-x-0 top-[clamp(6.5rem,9.6vh,8rem)] z-20 px-4">
            <div className="mx-auto grid w-full max-w-[1120px] text-center">
              <motion.div style={{ ...copyStyles.intro, y: introCopyY }} className="[grid-area:1/1] grid justify-items-center motion-reduce:!visible motion-reduce:!opacity-100 motion-reduce:!transform-none">
                <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }} className="grid justify-items-center gap-1.5 motion-reduce:!opacity-100 motion-reduce:!transform-none"><span lang="hi" className="!font-[family-name:var(--font-devanagari)] text-sm font-semibold tracking-[0.08em] text-[#d09b4b] sm:text-[1.05rem]">भाषा · लिपि · प्रौद्योगिकी</span><small className="!font-[family-name:var(--font-ui)] text-xs font-medium leading-[1.4] tracking-normal text-[#a99d8c]">Language / Script / Technology</small></motion.div>
                <h1 className="!m-0 mt-3 grid w-full justify-items-center !font-[family-name:var(--font-display)] !text-[clamp(2.2rem,11.2vw,3.35rem)] !font-medium !leading-[0.94] tracking-[-0.045em] text-[#f3e9d9] sm:mt-4 sm:!text-[clamp(3.35rem,min(5vw,8vh),5.45rem)]">
                  <span className="-mb-[.12em] block overflow-hidden pb-[.12em]">
                    <motion.span initial={{ y: '112%' }} animate={{ y: 0 }} transition={{ duration: 0.95, delay: 0.06, ease: [0.16, 1, 0.3, 1] }} className="block motion-reduce:!transform-none">A professional</motion.span>
                  </span>
                  <span className="-mb-[.14em] block overflow-hidden px-[.1em] pb-[.14em]">
                    <motion.em initial={{ y: '112%' }} animate={{ y: 0 }} transition={{ duration: 1.08, delay: 0.16, ease: [0.16, 1, 0.3, 1] }} className="block translate-x-[0.08em] pb-2 !font-normal !leading-[1.1] text-[#cc9548] motion-reduce:!transform-none">typing workstation.</motion.em>
                  </span>
                </h1>
                <motion.p initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.3, ease: [0.16, 1, 0.3, 1] }} className="mx-auto mt-3 max-w-[680px] !font-[family-name:var(--font-ui)] text-[clamp(.92rem,1.08vw,1.12rem)] leading-[1.58] text-[#bcb09d] motion-reduce:!opacity-100 motion-reduce:!transform-none">Built for Indian languages. Designed for performance.<br className="hidden sm:block" /> Browser-based tools for typing, transcription and productivity.</motion.p>
              </motion.div>

              <motion.div style={{ ...copyStyles.workspace, y: liveCopyY }} className="[grid-area:1/1] grid justify-items-center motion-reduce:hidden">
                <div className="grid justify-items-center gap-1.5"><span lang="hi" className="!font-[family-name:var(--font-devanagari)] text-sm font-semibold tracking-[0.08em] text-[#d09b4b] sm:text-[1.05rem]">सोच हिन्दी में. टाइप कहीं भी.</span><small className="!font-[family-name:var(--font-ui)] text-xs font-medium leading-[1.4] tracking-normal text-[#a99d8c]">Hindi typing in your browser</small></div>
                <h2 className="!m-0 mt-3 grid w-full justify-items-center !font-[family-name:var(--font-display)] !text-[clamp(2.2rem,11.2vw,3.35rem)] !font-medium !leading-[0.94] tracking-[-0.045em] text-[#f3e9d9] sm:mt-4 sm:!text-[clamp(3.35rem,min(5vw,8vh),5.45rem)]">
                  <span className="block">Type Hindi in</span>
                  <em className="block translate-x-[0.08em] pb-2 !font-normal !leading-[1.1] text-[#cc9548]">your browser.</em>
                </h2>
                <p className="mx-auto mt-3 max-w-[650px] !font-[family-name:var(--font-ui)] text-[clamp(.92rem,1.08vw,1.12rem)] leading-[1.58] text-[#bcb09d]">Use Smart transliteration or classic keyboard layouts, then carry clean Unicode into Word, Excel, browsers and exams.</p>
              </motion.div>
            </div>
          </div>
          <LaptopStage progress={scrollYProgress} visualProgress={scrollYProgress} rotateX={rotateX} rotateY={rotateY} />
          <motion.div style={{ opacity: ctaOpacity, visibility: ctaVisibility }} initial={{ y: 22 }} animate={{ y: 0 }} transition={{ duration: 0.9, delay: 0.42, ease: [0.16, 1, 0.3, 1] }} className="absolute inset-x-4 bottom-[clamp(.75rem,2.2vh,1.5rem)] z-30 flex flex-col items-center justify-center gap-3 sm:flex-row sm:gap-4 motion-reduce:!transform-none">
            {/* Workstation needs its own document CSP and microphone policy. */}
            <a href="/workspace" className={`${ctaStyles.button} ${ctaStyles.primary}`}>
              <AppWindow size={18} aria-hidden="true" />
              <span>Open Workstation</span>
              <ArrowRight size={18} aria-hidden="true" />
            </a>
            <Link href="/play" className={`${ctaStyles.button} ${ctaStyles.secondary}`}>
              <Keyboard size={18} aria-hidden="true" />
              <span>Start Typing</span>
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
          </motion.div>
        </div>
      </div>
      <div className={rails.panels}>
        <HeroProofRail copyStyles={copyStyles} />
        <AudienceRail copyStyles={copyStyles} />
      </div>
    </section>
  );
}
