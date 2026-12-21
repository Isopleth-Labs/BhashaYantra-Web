import { AppWindow, BracketsCurly, FileText, GraduationCap, Keyboard, Timer, Translate, UserFocus } from '@phosphor-icons/react';
import { motion, type MotionStyle } from 'motion/react';
import { useState } from 'react';
import rails from '../hero-rails.module.css';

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

export type HeroCopyStyles = Record<(typeof heroRailStates)[number]['key'], MotionStyle>;

export function HeroProofRail({ copyStyles }: { copyStyles: HeroCopyStyles }) {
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

export function AudienceRail({ copyStyles }: { copyStyles: HeroCopyStyles }) {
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
