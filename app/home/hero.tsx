'use client';

import { AppWindow, ArrowRight, BracketsCurly, FileText, GraduationCap, Keyboard, Timer, Translate, UserFocus } from '@phosphor-icons/react';
import Image from 'next/image';
import Link from 'next/link';
import { motion, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform, type MotionStyle, type MotionValue } from 'motion/react';
import { useRef, useState } from 'react';
import { DeferredHeroWebgl } from './deferred-hero-webgl';
import ctaStyles from './hero-cta.module.css';
import styles from './hero-reflection.module.css';
import rails from './hero-rails.module.css';

const heroRailStates = [
  {
    key: 'intro',
    label: 'Core capabilities',
    highlights: [
      { title: 'Multilingual', description: 'हिन्दी, English, ગુજરાતી and more.', Icon: Translate },
      { title: 'Unicode output', description: 'Clean, standard and future-ready.', Icon: BracketsCurly },
      { title: 'Browser based', description: 'Open the workstation in your browser.', Icon: AppWindow },
    ],
    audiences: [
      { label: 'Built for professionals', body: 'For content creators, translators, publishers and enterprises.', Icon: UserFocus },
      { label: 'Built for exam candidates', body: 'Reliable, efficient and exam-ready.', Icon: GraduationCap },
    ],
  },
  {
    key: 'workspace',
    label: 'Typing modes',
    highlights: [
      { title: 'Simple Smart', description: 'Write Roman Hindi and receive clean Devanagari as you type.', Icon: Translate },
      { title: 'Advanced Classic', description: 'Keep familiar Hindi layouts, shortcuts and professional control.', Icon: Keyboard },
      { title: 'Works everywhere', description: 'Type in Word, Excel, browsers, forms and exam portals.', Icon: AppWindow },
    ],
    audiences: [
      { label: 'For daily work', body: 'Direct Hindi input for documents, publishing and official communication.', Icon: FileText },
      { label: 'For timed exams', body: 'The same layouts and feedback inside focused practice and test tools.', Icon: Timer },
    ],
  },
] as const;

type HeroCopyStyles = Record<(typeof heroRailStates)[number]['key'], MotionStyle>;

const mantra = 'भाषा  लिपि  अक्षर  शब्द  वाक्य  विचार  अभिव्यक्ति';

function CinematicAtmosphere({ progress }: { progress: MotionValue<number> }) {
  const ornamentScale = useTransform(progress, [0, 1], [1.02, 1.16]);
  const ornamentRotate = useTransform(progress, [0, 1], [-1.5, 2]);
  const glowY = useTransform(progress, [0, 1], ['12%', '-5%']);
  const ribbonX = useTransform(progress, [0, 1], ['-4%', '-18%']);
  const ribbonReverseX = useTransform(progress, [0, 1], ['-18%', '-4%']);

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      <DeferredHeroWebgl />
      <motion.div style={{ scale: ornamentScale, rotate: ornamentRotate }} className="absolute inset-[-4%] origin-center">
        <Image src="/hero-ornament-v3.lossless.webp" alt="" fill priority unoptimized sizes="100vw" className="object-fill opacity-[0.32] contrast-[1.18] saturate-[.78]" />
      </motion.div>
      <motion.div style={{ y: glowY }} className="absolute inset-x-[13%] top-[38%] h-[55%] rounded-[50%] bg-[radial-gradient(ellipse,rgba(193,129,42,.28),rgba(90,57,20,.08)_45%,transparent_72%)] blur-3xl" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_58%_48%_at_50%_48%,rgba(35,25,13,.08),rgba(7,6,5,.32)_63%,rgba(4,4,3,.88)_100%),linear-gradient(180deg,rgba(5,5,4,.14),rgba(5,5,4,.35)_65%,#060604_100%)]" />
      <div className="absolute inset-x-0 top-[31%] -rotate-[7deg] overflow-hidden opacity-[0.12] [mask-image:linear-gradient(90deg,transparent,#000_24%,#000_76%,transparent)]">
        <motion.p style={{ x: ribbonX }} className="m-0 w-max whitespace-nowrap !font-[family-name:var(--font-devanagari)] text-[clamp(2.2rem,4vw,5rem)] tracking-[.4em] text-[#d1a053]">{mantra}　{mantra}　{mantra}</motion.p>
      </div>
      <div className="absolute inset-x-0 top-[67%] rotate-[5deg] overflow-hidden opacity-[0.08] [mask-image:linear-gradient(90deg,transparent,#000_20%,#000_80%,transparent)]">
        <motion.p style={{ x: ribbonReverseX }} className="m-0 w-max whitespace-nowrap !font-[family-name:var(--font-devanagari)] text-[clamp(1.8rem,3.5vw,4rem)] tracking-[.45em] text-[#c49245]">{mantra}　{mantra}　{mantra}</motion.p>
      </div>
      <div className="absolute inset-0 opacity-[0.22] [background-image:radial-gradient(rgba(226,182,109,.35)_0.55px,transparent_0.7px)] [background-size:7px_7px] [mask-image:radial-gradient(ellipse_at_center,#000,transparent_74%)]" />
    </div>
  );
}

function HeroProofRail({ copyStyles }: { copyStyles: HeroCopyStyles }) {
  const [active, setActive] = useState(0);
  return (
    <motion.aside aria-label="BhashaYantra highlights" initial="hidden" animate="show" variants={{ hidden: { opacity: 0 }, show: { opacity: 1, transition: { staggerChildren: 0.09, delayChildren: 0.6 } } }} className={`${rails.rail} ${rails.highlights} motion-reduce:!opacity-100`}>
      {heroRailStates.map(({ key, label, highlights }) => (
        <motion.div key={key} style={copyStyles[key]} className={`grid min-w-0 content-start [grid-area:1/1] ${key === 'intro' ? 'motion-reduce:!visible motion-reduce:!opacity-100 motion-reduce:!transform-none' : 'motion-reduce:hidden'}`}>
          <p className="mb-4 ml-14 !font-[family-name:var(--font-ui)] text-xs font-medium leading-[1.4] tracking-normal text-[#a99d8c]">{label}</p>
          {highlights.map(({ title, description, Icon }, index) => (
            <motion.button key={title} type="button" aria-pressed={active === index} onFocus={() => setActive(index)} onHoverStart={() => setActive(index)} onClick={() => setActive(index)} variants={{ hidden: { opacity: 0, x: -18 }, show: { opacity: 1, x: 0, transition: { duration: 0.6, ease: [0.16, 1, 0.3, 1] } } }} className="relative grid min-h-[6rem] grid-cols-[2.5rem_1fr] items-center gap-4 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-[#d5b478]/70 motion-reduce:!opacity-100 motion-reduce:!transform-none">
              <span className={`relative z-10 grid size-10 place-items-center rounded-lg border transition-colors duration-150 ease-out ${active === index ? 'border-[#d5b478]/40 bg-[#211d16] text-[#dfcfb3]' : 'border-[#eee5d6]/12 bg-[#12100c]/90 text-[#b0a593]'}`}><Icon size={18} weight="regular" /></span>
              <span className="relative grid gap-1.5 !font-[family-name:var(--font-ui)]"><b className="text-sm font-semibold leading-[1.4] tracking-normal text-[#ddd2c0]">{title}</b><span className="max-w-[15rem] text-[0.9rem] leading-[1.55] text-[#a39a8b]">{description}</span></span>
            </motion.button>
          ))}
        </motion.div>
      ))}
    </motion.aside>
  );
}

function AudienceRail({ copyStyles }: { copyStyles: HeroCopyStyles }) {
  return (
    <aside aria-label="BhashaYantra audiences" className={`${rails.rail} ${rails.audiences}`}>
      {heroRailStates.map(({ key, audiences }) => (
        <motion.div key={key} style={copyStyles[key]} className={`grid min-w-0 content-center gap-10 [grid-area:1/1] ${key === 'intro' ? 'motion-reduce:!visible motion-reduce:!opacity-100 motion-reduce:!transform-none' : 'motion-reduce:hidden'}`}>
          {audiences.map(({ label, body, Icon }) => (
            <div key={label} className="grid grid-cols-[2.5rem_1fr] items-center gap-4">
              <span className="grid size-10 place-items-center rounded-lg border border-[#eee5d6]/12 bg-[#12100c]/90 text-[#b0a593]"><Icon size={18} weight="regular" /></span>
              <span className="grid gap-2 border-b border-[#eee5d6]/10 pb-5 !font-[family-name:var(--font-ui)]"><b className="text-sm font-semibold leading-[1.4] tracking-normal text-[#ddd2c0]">{label}</b><span className="text-[0.9rem] leading-[1.55] text-[#a29a8d]">{body}</span></span>
            </div>
          ))}
        </motion.div>
      ))}
    </aside>
  );
}

type LaptopStageProps = {
  progress: MotionValue<number>;
  visualProgress: MotionValue<number>;
  rotateX: MotionValue<number>;
  rotateY: MotionValue<number>;
};

function LaptopStage({ progress, visualProgress, rotateX, rotateY }: LaptopStageProps) {
  const y = useTransform(progress, [0, 0.38, 0.9], [26, 0, -52]);
  const scale = useTransform(progress, [0, 0.46, 0.9], [0.91, 1, 1.09]);
  const workspaceReveal = useTransform(visualProgress, [0.18, 0.68], [0, 1], { clamp: true });
  const workspaceClip = useTransform(workspaceReveal, [0, 1], ['inset(0 100% 0 0)', 'inset(0 0% 0 0)']);
  const workspaceScale = useTransform(workspaceReveal, [0, 1], [1.035, 1]);
  const splashScale = useTransform(workspaceReveal, [0, 1], [1, 1.018]);
  const workspaceOpacity = useTransform(workspaceReveal, [0.72, 1], [0, 1]);
  const screenGlow = useTransform(progress, [0.08, 0.48], [0.14, 0.34]);
  return (
    <motion.div style={{ y, scale, rotateX, rotateY, transformPerspective: 1500 }} className="absolute left-1/2 top-[clamp(22rem,42vh,31.5rem)] z-20 w-[min(92vw,78vh,66rem)] -translate-x-1/2 sm:w-[min(84vw,78vh,66rem)] xl:w-[min(58vw,74vh,68rem)] motion-reduce:!transform-none" aria-label="BhashaYantra changing from blueprint to workspace preview">
      <motion.div initial={{ opacity: 0, y: 36, scale: 0.965 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 1.15, delay: 0.2, ease: [0.16, 1, 0.3, 1] }} className="relative motion-reduce:!opacity-100 motion-reduce:!transform-none">
      <motion.div style={{ opacity: screenGlow }} className="pointer-events-none absolute -inset-x-[12%] -bottom-[24%] top-[24%] rounded-[50%] bg-[radial-gradient(ellipse,rgba(196,131,42,.55),rgba(72,42,14,.12)_42%,transparent_70%)] blur-3xl" />
      <div className="relative aspect-[1.73] overflow-hidden rounded-[1.05rem] border border-[#ddb267]/55 bg-[#090806] p-[clamp(.35rem,.55vw,.58rem)] shadow-[inset_0_1px_0_rgba(255,255,255,.2),0_48px_110px_rgba(0,0,0,.82),0_0_0_1px_rgba(0,0,0,.75)]">
        <span className="absolute left-1/2 top-[.24rem] z-10 size-1 -translate-x-1/2 rounded-full bg-[#565045] shadow-[0_0_5px_rgba(203,159,85,.45)]" />
        <div className="relative size-full overflow-hidden rounded-[.62rem] border border-[#c89445]/14 bg-[#0b0907]">
          <motion.div style={{ scale: splashScale }} className="absolute inset-0 motion-reduce:!transform-none"><Image src="/bhashayantra-splash-reference.lossless.webp" alt="BhashaYantra blueprint splash screen" fill priority unoptimized sizes="(max-width:1280px) 78vw,51vw" className="object-cover" /></motion.div>
          <motion.div style={{ clipPath: workspaceClip, scale: workspaceScale, willChange: 'transform, clip-path' }} className="absolute inset-0 origin-right motion-reduce:!hidden"><Image src="/captures/bhashayantra-start-typing-live-clean.png" alt="BhashaYantra live Start Typing workspace" fill unoptimized loading="eager" fetchPriority="low" sizes="(max-width:1280px) 78vw,51vw" className="object-cover" /><div className={styles.reflection} /></motion.div>
        </div>
      </div>
      <div className="relative left-1/2 h-[clamp(.72rem,1.1vw,1rem)] w-[109%] -translate-x-1/2 rounded-b-[62%] bg-[linear-gradient(180deg,#706c64_0%,#302f2c_30%,#0c0c0b_73%,#030303_100%)] shadow-[0_22px_34px_rgba(0,0,0,.78)]"><span className="absolute left-1/2 top-0 h-[36%] w-[14%] -translate-x-1/2 rounded-b-lg bg-[#3a3935]" /></div>
      <motion.div style={{ opacity: workspaceOpacity, willChange: 'opacity' }} className="absolute -right-[3%] top-[8%] hidden rounded-lg border border-[#eee5d6]/14 bg-[#12100c]/90 px-3 py-2 !font-[family-name:var(--font-ui)] text-xs font-medium leading-[1.4] tracking-normal text-[#c9beac] backdrop-blur-md sm:block motion-reduce:!hidden">Live workspace</motion.div>
      </motion.div>
    </motion.div>
  );
}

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
            <Link href="/workspace" className={`${ctaStyles.button} ${ctaStyles.primary}`}>
              <AppWindow size={18} aria-hidden="true" />
              <span>Open Workstation</span>
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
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
