'use client';

import { List, X } from '@phosphor-icons/react';
import Link from 'next/link';
import { type CSSProperties, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Brand } from './brand';
import { chapters } from './data';
import styles from './site-header.module.css';

const navigationItems = [
  ...chapters.map(({ id, nav }) => ({ id, href: `#${id}`, label: nav })),
  { id: 'plans', href: '#plans', label: 'Plans' },
];

const pageNavigationItems = [
  { id: '/product', href: '/product', label: 'Product' },
  { id: '/features', href: '/features', label: 'Features' },
  { id: '/support', href: '/support', label: 'Support' },
  { id: '/about', href: '/about', label: 'About' },
  { id: '/contact', href: '/contact', label: 'Contact' },
  { id: '/buy', href: '/buy', label: 'Get BhashaYantra' },
];

const subscribeToHydration = () => () => undefined;
const browserReady = () => true;
const serverReady = () => false;

// One visual header for the site, with chapter or page navigation semantics.
export function SiteHeader({ currentPage }: { currentPage?: string } = {}) {
  const shellRef = useRef<HTMLDivElement>(null);
  const inlineNavRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const mobilePanelRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  // SSR can paint the button before React is ready to handle its activation.
  const menuInteractive = useSyncExternalStore(subscribeToHydration, browserReady, serverReady);
  const [activeSection, setActiveSection] = useState('top');
  const isPageNavigation = currentPage !== undefined;
  const items = isPageNavigation ? pageNavigationItems : navigationItems;
  const NavigationLink = isPageNavigation ? Link : 'a';
  const isCurrent = (id: string) => isPageNavigation
    ? currentPage === id
    : activeSection === id || (id === 'start-typing' && activeSection === 'top');
  const activeIndex = items.findIndex(({ id }) => isCurrent(id));
  const indicatorStyle = {
    '--navigation-count': items.length,
    '--active-nav-index': Math.max(activeIndex, 0),
    '--active-nav-visible': activeIndex >= 0 ? 1 : 0,
  } as CSSProperties;

  useEffect(() => {
    if (!menuOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMenuOpen(false);
      menuButtonRef.current?.focus({ preventScroll: true });
    };
    // CSS owns the breakpoint. Close the disclosure when its container has
    // room for the inline strip, including rotation or browser zoom changes.
    const resizeObserver = new ResizeObserver(() => {
      const inlineNav = inlineNavRef.current;
      if (!inlineNav || getComputedStyle(inlineNav).display === 'none') return;
      const focused = document.activeElement;
      if (focused && mobilePanelRef.current?.contains(focused)) {
        const href = focused.closest('a')?.getAttribute('href');
        const counterpart = Array.from(inlineNav.querySelectorAll<HTMLAnchorElement>('a'))
          .find((link) => link.getAttribute('href') === href);
        counterpart?.focus({ preventScroll: true });
      } else if (focused === menuButtonRef.current) {
        const currentLink = inlineNav.querySelector<HTMLAnchorElement>('a[aria-current]')
          ?? inlineNav.querySelector<HTMLAnchorElement>('a');
        currentLink?.focus({ preventScroll: true });
      }
      setMenuOpen(false);
    });
    if (shellRef.current) resizeObserver.observe(shellRef.current);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      resizeObserver.disconnect();
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (isPageNavigation) return;
    // Product sections overlap by design. Their scroll timeline announces the
    // visible chapter; a geometric observer would select the previous section.
    const sections = Array.from(document.querySelectorAll<HTMLElement>('[data-section]:not([data-product-chapter])'));
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (visible) setActiveSection((visible.target as HTMLElement).dataset.section ?? 'top');
      },
      { rootMargin: '-24% 0px -58% 0px', threshold: [0, 0.08, 0.22, 0.5] },
    );
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, [isPageNavigation]);

  useEffect(() => {
    if (isPageNavigation) return;
    const syncFilmSection = (event: Event) => {
      const section = (event as CustomEvent<string>).detail;
      if (section) setActiveSection(section);
    };
    window.addEventListener('bhashayantra:active-section', syncFilmSection);
    return () => window.removeEventListener('bhashayantra:active-section', syncFilmSection);
  }, [isPageNavigation]);

  return (
    <header className={styles.header} data-navigation={isPageNavigation ? 'pages' : 'chapters'}>
      <div ref={shellRef} className={styles.headerShell}>
        <Brand compact />

        <nav ref={inlineNavRef} aria-label="Primary navigation" className={styles.desktopNav} style={indicatorStyle}>
          {!isPageNavigation && <span aria-hidden="true" className={styles.indicatorTrack}>
            <span className={styles.activeIndicator} />
          </span>}
          {items.map(({ id, href, label }) => (
            <NavigationLink key={id} href={href} aria-current={isCurrent(id) ? (isPageNavigation ? 'page' : 'location') : undefined} className={styles.navLink}>
              <span className={styles.linkLabel}>{label}</span>
            </NavigationLink>
          ))}
        </nav>

        <button
          ref={menuButtonRef}
          type="button"
          disabled={!menuInteractive}
          aria-expanded={menuOpen}
          aria-controls="mobile-navigation"
          aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
          onClick={() => setMenuOpen((value) => !value)}
          className={styles.menuTrigger}
        >
          {menuOpen ? <X size={20} weight="bold" /> : <List size={21} weight="bold" />}
        </button>
        <div
          ref={mobilePanelRef}
          id="mobile-navigation"
          data-lenis-prevent
          aria-hidden={!menuOpen}
          inert={!menuOpen}
          className={`${styles.mobilePanel} ${menuOpen ? styles.mobilePanelOpen : ''}`}
        >
          <nav aria-label="Mobile navigation" className={styles.mobileNav}>
            {items.map(({ id, href, label }) => (
              <NavigationLink
                key={id}
                href={href}
                aria-current={isCurrent(id) ? (isPageNavigation ? 'page' : 'location') : undefined}
                onClick={() => {
                  setMenuOpen(false);
                  menuButtonRef.current?.focus({ preventScroll: true });
                }}
                className={styles.navLink}
              >
                <span className={styles.linkLabel}>{label}</span>
              </NavigationLink>
            ))}
          </nav>
        </div>
      </div>
    </header>
  );
}
