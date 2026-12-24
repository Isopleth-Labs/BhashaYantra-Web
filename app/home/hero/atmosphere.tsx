import Image from 'next/image';
import { motion, useTransform, type MotionValue } from 'motion/react';
import { DeferredHeroWebgl } from '../deferred-hero-webgl';

const mantra = 'भाषा  लिपि  अक्षर  शब्द  वाक्य  विचार  अभिव्यक्ति';

export function CinematicAtmosphere({ progress }: { progress: MotionValue<number> }) {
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
