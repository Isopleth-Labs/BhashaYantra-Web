import Image from 'next/image';
import { motion, useTransform, type MotionValue } from 'motion/react';
import styles from '../hero-reflection.module.css';

type LaptopStageProps = {
  progress: MotionValue<number>;
  visualProgress: MotionValue<number>;
  rotateX: MotionValue<number>;
  rotateY: MotionValue<number>;
};

export function LaptopStage({ progress, visualProgress, rotateX, rotateY }: LaptopStageProps) {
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
