import { Children, isValidElement, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowUpRight } from '@phosphor-icons/react/dist/ssr';
import { InfoShell } from './info-shell';
import styles from './document-layout.module.css';

const policies = [
  { title: 'Privacy Policy', label: 'Privacy', href: '/privacy', intro: 'How information is handled across accounts, licences, payments, support and local-first features.' },
  { title: 'Terms of Service', label: 'Terms', href: '/terms', intro: 'The terms for using the BhashaYantra website, browser Workstation licences and related services.' },
  { title: 'Refund & Cancellation Policy', label: 'Refunds & cancellation', href: '/refund', intro: 'Eligibility, request details and processing information for digital licence refunds.' },
  { title: 'Digital Delivery Policy', label: 'Digital delivery', href: '/delivery', intro: 'How digital access and activation instructions are provided after payment confirmation.' },
];

function textContent(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (isValidElement<{ children?: ReactNode }>(node)) return textContent(node.props.children);
  return Children.toArray(node).map(textContent).join('');
}

// Group existing page children without rewriting their policy text or form.
function documentSections(children: ReactNode) {
  const preface: ReactNode[] = [];
  const sections: { id: string; title: string; children: ReactNode[] }[] = [];
  for (const child of Children.toArray(children)) {
    if (isValidElement<{ children?: ReactNode }>(child) && child.type === 'h2') {
      const title = textContent(child.props.children);
      const id = `section-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
      sections.push({ id, title, children: [child] });
    } else if (sections.length) {
      sections[sections.length - 1].children.push(child);
    } else {
      preface.push(child);
    }
  }
  return { preface, sections };
}

export function LegalShell({ eyebrow, title, updated = '26 August 2026', children }: { eyebrow: string; title: string; updated?: string; children: ReactNode }) {
  const { preface, sections } = documentSections(children);
  const isContact = title === 'Contact us';
  const policy = policies.find((item) => item.title === title);
  return (
    <InfoShell
      variant={isContact ? 'contact' : 'policy'}
      eyebrow={eyebrow}
      title={title}
      intro={isContact ? 'Product questions, account help or institute enquiries. Talk directly with Isopleth Labs.' : policy?.intro ?? 'Business and service information from Isopleth Labs.'}
      meta={isContact ? undefined : <p className={styles.meta}>Last updated: {updated}</p>}
    >
      {isContact ? (
        <section className={styles.contactLayout} aria-label="Contact Isopleth Labs">
          <div className={styles.contactPreface}>{preface}</div>
          <aside className={styles.contactCopy} aria-label="Contact information">
            {sections.map((section) => <section className={styles.section} id={section.id} key={section.id}>{section.children}</section>)}
          </aside>
        </section>
      ) : (
        <>
          <nav className={styles.policyTabs} aria-label="Policies">
            {policies.map((item) => <Link key={item.href} href={item.href} aria-current={item.title === title ? 'page' : undefined}>{item.label}</Link>)}
          </nav>
          <div className={styles.layout}>
            <aside className={styles.sidebar} aria-label="Document navigation">
              <h2 className={styles.indexTitle}>On this page</h2>
              <nav className={styles.indexLinks} aria-label="Policy sections">
                {sections.map((section) => <a key={section.id} href={`#${section.id}`}>{section.title}</a>)}
              </nav>
              <div className={styles.related}><p>Questions about this policy?</p><Link href="/contact">Contact Isopleth Labs <ArrowUpRight size={16} aria-hidden="true" /></Link></div>
            </aside>
            <article className={styles.article} aria-label={title}>
              {preface}
              {sections.map((section) => <section className={styles.section} id={section.id} key={section.id}>{section.children}</section>)}
            </article>
          </div>
        </>
      )}
    </InfoShell>
  );
}
