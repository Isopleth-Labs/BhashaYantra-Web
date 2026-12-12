import type { ReactNode } from 'react';
import { SiteHeader } from './home/site-header';
import { SiteFooter } from './home/site-footer';
import styles from './interior.module.css';

type PageVariant = 'product' | 'features' | 'about' | 'support' | 'contact' | 'policy' | 'general';

export function InfoShell({
  eyebrow,
  title,
  intro,
  variant = 'general',
  meta,
  children,
}: {
  eyebrow: string;
  title: string;
  intro: string;
  variant?: PageVariant;
  meta?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className={styles.page} id="main-content" data-interior-page={variant}>
      <SiteHeader currentPage={`/${variant}`} />
      <div className={styles.container}>
        <section className={styles.hero} aria-labelledby="interior-title">
          <p className={styles.eyebrow}>{eyebrow}</p>
          <h1 className={styles.title} id="interior-title">{title}</h1>
          <p className={styles.intro}>{intro}</p>
          {meta}
        </section>
        <div className={styles.content}>{children}</div>
      </div>
      <SiteFooter />
    </main>
  );
}
