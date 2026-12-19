import Image from 'next/image';
import Link from 'next/link';

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link
      href="/"
      aria-label="BhashaYantra home"
      className="group flex min-w-0 items-center gap-3.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-[#e4b566] focus-visible:ring-offset-4 focus-visible:ring-offset-[#0c0c0a]"
    >
      <span className={`${compact ? 'size-11' : 'size-12'} relative shrink-0 drop-shadow-[0_10px_18px_rgba(0,0,0,.45)]`}>
        <Image unoptimized src="/bhashayantra-medallion.lossless.webp" alt="" fill sizes={compact ? '44px' : '48px'} className="object-contain transition-transform duration-300 motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:scale-[1.035] motion-reduce:transition-none" />
      </span>
      <span className="grid min-w-0">
        <strong className={`${compact ? 'text-[clamp(1.375rem,1.55vw,1.625rem)]' : '!font-[var(--font-display)] text-[clamp(1.15rem,1.6vw,1.45rem)]'} !font-semibold !leading-none tracking-[-0.025em] text-[#eee4d3]`}>
          Bhasha<span className="text-[#c89348]">Yantra</span>
        </strong>
        <small className={`mt-1.5 truncate uppercase ${compact ? 'text-[clamp(9px,0.5vw,10px)] font-medium tracking-[0.08em] text-[#b4a184] max-[360px]:hidden' : '!font-[var(--font-ui)] text-[0.44rem] font-bold tracking-[0.2em] text-[#a97b3d]'}`}>
          Professional typing workstation
        </small>
      </span>
    </Link>
  );
}
