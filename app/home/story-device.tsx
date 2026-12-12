import Image from 'next/image';
import type { Chapter } from './types';

export function StoryDevice({ chapters }: { chapters: ReadonlyArray<Chapter> }) {
  return (
    <figure data-story-device className="relative !m-0 w-full will-change-transform">
      <div
        data-device-aura
        className="pointer-events-none absolute -inset-x-[12%] -bottom-[22%] top-[22%] rounded-[50%] bg-[radial-gradient(ellipse,rgba(197,132,45,.28),rgba(74,44,17,.09)_43%,transparent_72%)] blur-3xl"
      />

      <div className="relative aspect-video overflow-hidden rounded-[1.05rem] border border-[#ddb267]/55 bg-[#090806] p-[clamp(.35rem,.55vw,.58rem)] shadow-[inset_0_1px_0_rgba(255,255,255,.2),0_48px_110px_rgba(0,0,0,.82),0_0_0_1px_rgba(0,0,0,.75)]">
        <span className="absolute left-1/2 top-[.24rem] z-30 size-1 -translate-x-1/2 rounded-full bg-[#565045] shadow-[0_0_5px_rgba(203,159,85,.45)]" />

        <div className="relative size-full overflow-hidden rounded-[.62rem] border border-[#c89445]/14 bg-[#0b0907]">
          {chapters.map((chapter, index) => (
            <div
              key={chapter.id}
              data-story-screen
              className={`absolute inset-0 will-change-[clip-path,opacity,transform,filter] ${index === 0 ? '' : 'invisible'}`}
            >
              <Image
                src={chapter.image}
                alt={chapter.alt}
                fill
                priority={index === 0}
                unoptimized
                sizes="(max-width: 1280px) 78vw, 52vw"
                className="object-contain brightness-[1.025] contrast-[1.035]"
              />
              <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(115deg,rgba(218,164,83,.055),transparent_34%,rgba(255,240,211,.03)_57%,transparent_78%)]" />
            </div>
          ))}

        </div>
      </div>

      <div className="relative left-1/2 h-[clamp(.72rem,1.1vw,1rem)] w-[109%] -translate-x-1/2 rounded-b-[62%] bg-[linear-gradient(180deg,#706c64_0%,#302f2c_30%,#0c0c0b_73%,#030303_100%)] shadow-[0_22px_34px_rgba(0,0,0,.78)]">
        <span className="absolute left-1/2 top-0 h-[36%] w-[14%] -translate-x-1/2 rounded-b-lg bg-[#3a3935]" />
      </div>
    </figure>
  );
}
