import { ArrowUp, ArrowUpRight } from '@phosphor-icons/react/dist/ssr';
import Image from 'next/image';
import { Brand } from './brand';
import { DeferredScene } from './deferred-scene';
import styles from './site-footer.module.css';

const groups = [
  { title: 'Explore', links: [['Product', '/product'], ['Features', '/features'], ['Pricing & buy', '/buy']] },
  { title: 'Company', links: [['About Isopleth Labs', '/about'], ['Contact', '/contact'], ['Support', '/support']] },
  { title: 'Policies', links: [['Privacy', '/privacy'], ['Terms', '/terms'], ['Refunds & cancellation', '/refund'], ['Digital delivery', '/delivery']] },
] as const;

export function SiteFooter() {
  return (
    <footer id="site-footer" role="contentinfo" aria-label="BhashaYantra footer" className={styles.footer}>
      <DeferredScene scene="footer" className={styles.canvas}>
        <div className={styles.content} data-footer-content>
          <div className={styles.navigationLayout}>
            <div className={styles.operator} data-footer-reveal>
              <Brand compact />
              <p className={styles.business}>BhashaYantra is developed and operated by <strong>Isopleth Labs, India.</strong></p>
            </div>
            <div className={styles.groups}>
              {groups.map((group) => (
                <nav key={group.title} aria-labelledby={`footer-${group.title.toLowerCase()}`} className={styles.navigation} data-footer-reveal>
                  <h2 id={`footer-${group.title.toLowerCase()}`} className={styles.groupTitle}>{group.title}</h2>
                  <ul className={styles.linkList}>
                    {group.links.map(([label, href]) => (
                      <li key={href}>
                        <a href={href} className={styles.link}>
                          <span className={styles.linkLabel}>{label}</span>
                          <ArrowUpRight className={styles.linkArrow} size={16} weight="regular" aria-hidden="true" />
                        </a>
                      </li>
                    ))}
                  </ul>
                </nav>
              ))}
            </div>
          </div>
          <div className={styles.utility} data-footer-reveal>
            <span>© 2026 Isopleth Labs</span>
            <a href="#main-content" className={styles.backToTop}>
              <span>Back to top</span>
              <span className={styles.backIcon}><ArrowUp size={18} weight="regular" aria-hidden="true" /></span>
            </a>
          </div>
        </div>
        <div className={styles.artStage} data-footer-stage aria-hidden="true">
          <div className={styles.artPlane} data-footer-art>
            <Image src="/footer-painted-courtyard-v10.webp?v=bccf53ba" alt="" width={2172} height={724} sizes="(max-width: 767px) 158vw, 100vw" unoptimized className={styles.artImage} />
          </div>
        </div>
      </DeferredScene>
    </footer>
  );
}
