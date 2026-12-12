'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

const links = [
  ['Product', '/product'],
  ['Features', '/features'],
  ['Support', '/support'],
  ['About', '/about'],
  ['Contact', '/contact'],
] as const;

export function InfoNavigation({ current }: { current?: string }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [open]);

  return (
    <>
      <nav className="info-desktop-nav" aria-label="Primary navigation">
        {(current ? links : links.slice(0, 3)).map(([label, href]) => <Link key={href} href={href} aria-current={current === href ? 'page' : undefined}>{label}</Link>)}
        <Link className="info-header-cta" href="/buy">Get BhashaYantra</Link>
      </nav>
      <button className="info-menu-button" type="button" aria-expanded={open} aria-controls="info-mobile-menu" onClick={() => setOpen((value) => !value)}>
        <span>{open ? 'Close' : 'Menu'}</span><i aria-hidden="true" /><i aria-hidden="true" />
      </button>
      <div className={`info-mobile-menu ${open ? 'is-open' : ''}`} id="info-mobile-menu" aria-hidden={!open}>
        <nav aria-label="Mobile navigation">
          {links.map(([label, href], index) => <Link key={href} href={href} aria-current={current === href ? 'page' : undefined} onClick={() => setOpen(false)}><span>0{index + 1}</span>{label}</Link>)}
          <Link className="info-mobile-cta" href="/buy" onClick={() => setOpen(false)}>Get BhashaYantra <span>→</span></Link>
        </nav>
      </div>
    </>
  );
}
