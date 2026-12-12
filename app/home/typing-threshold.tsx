import { CinematicHeading } from './cinematic-type';
import { storyType } from './story-typography';

export function TypingThresholdWords() {
  const romanLetters = 'namaste'.split('');

  return (
    <div
      data-bridge-word-stage
      aria-label="namaste becomes नमस्ते"
      className="relative grid w-[min(88vw,64rem)] place-items-center [perspective:1200px]"
    >
      <span
        data-threshold-roman
        aria-hidden="true"
        className="[grid-area:1/1] flex items-baseline justify-center !font-[family-name:var(--font-display)] text-[clamp(5.2rem,min(13vw,18vh),11.5rem)] font-medium leading-none tracking-[-0.065em] text-[#f3e9d9] will-change-transform"
      >
        {romanLetters.map((letter, index) => (
          <span key={`${letter}-${index}`} data-threshold-letter className="inline-block will-change-transform">
            {letter}
          </span>
        ))}
      </span>
      <span
        data-threshold-hindi
        aria-hidden="true"
        lang="hi"
        className="opacity-0 [grid-area:1/1] bg-[linear-gradient(158deg,#f4dcae_2%,#d8a354_46%,#a46b2b_100%)] bg-clip-text pb-[.12em] !font-[family-name:var(--font-devanagari)] text-[clamp(5rem,min(12vw,17vh),10.8rem)] font-semibold leading-[1.25] text-transparent will-change-transform [text-shadow:0_22px_80px_rgba(187,120,35,.16)] motion-reduce:opacity-100"
      >
        नमस्ते
      </span>
    </div>
  );
}

export function TypingThresholdCopy({
  id = 'typing-threshold-title',
  animated = true,
  className = '',
}: {
  id?: string;
  animated?: boolean;
  className?: string;
}) {
  return (
    <div data-bridge-copy className={`${animated ? 'opacity-0 motion-reduce:opacity-100' : 'opacity-100'} grid w-[min(86vw,44rem)] justify-items-center gap-4 text-center ${className}`}>
      <CinematicHeading
        id={id}
        text="Your thought stays intact."
        accentFrom={3}
        className="!text-[clamp(2.7rem,5.4vw,5.5rem)]"
      />
      <p data-bridge-detail className={`!m-0 max-w-[36rem] text-pretty ${storyType.body}`}>
        Roman keys become clean Hindi Unicode inside the real BhashaYantra workstation.
      </p>
    </div>
  );
}
