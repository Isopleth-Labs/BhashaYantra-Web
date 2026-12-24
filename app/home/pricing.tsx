import { ArrowRight, Check, ShieldCheck } from '@phosphor-icons/react/dist/ssr';
import Image from 'next/image';
import Link from 'next/link';
import { CinematicHeading } from './cinematic-type';
import { plans } from './data';
import { DeferredScene } from './deferred-scene';
import styles from './pricing.module.css';

const included = ['Typing, practice and test tools', 'One registered device', 'One named individual'] as const;

export function Pricing() {
  return (
    <section id="plans" data-section="plans" aria-labelledby="pricing-title" className={styles.section}>
      <DeferredScene scene="pricing" className={styles.container}>
        <div data-pricing-intro className={styles.intro}>
          <figure className={styles.keeperStage} aria-hidden="true">
            <div data-pricing-keeper className={styles.keeperArrival}>
              <div className={styles.keeperPose}>
                <Image
                  src="/pricing-script-keeper-v3.webp"
                  alt=""
                  width={1024}
                  height={1536}
                  sizes="(max-width: 767px) 144px, 224px"
                  className={styles.keeperImage}
                />
              </div>
            </div>
          </figure>
          <header className={styles.header}>
            <p className={styles.eyebrow}>Choose your access</p>
            <CinematicHeading
              id="pricing-title"
              text="One workstation. Your timeline."
              accentFrom={2}
              accentClassName={styles.headingAccent}
              className={styles.heading}
            />
            <p className={styles.description}>
              Individual Workstation licences for one registered device. Prices are in INR, with digital delivery after successful payment.
            </p>
          </header>
        </div>

        {/* Compact access passes. Shared licence facts live below the comparison,
            so the cards communicate the actual choice: price and access period. */}
        <div data-pricing-grid className={styles.grid}>
          {plans.map((plan) => {
            return (
              <div key={plan.id} data-pricing-pass className={styles.passShell}>
              <article aria-labelledby={`pricing-${plan.id}`} className={`${styles.card} ${plan.featured ? styles.featured : ''}`}>
                <div className={styles.cardTop}>
                  <span className={styles.accessLabel}>Individual licence</span>
                  {plan.featured && <span className={styles.recommended}>Recommended</span>}
                </div>
                <div className={styles.cardIntro}>
                  <h3 id={`pricing-${plan.id}`} className={styles.planName}>{plan.name}</h3>
                  <p className={styles.note}>{plan.note}</p>
                </div>

                <div className={styles.priceBlock}>
                  <p className={styles.price}>
                    <span className={styles.currency}>₹</span>
                    <strong>{plan.price.replace('₹', '')}</strong>
                  </p>
                  <p className={styles.term}><strong>{plan.term}</strong><span>access period</span></p>
                </div>

                <Link href={`/buy#${plan.id}`} className={styles.cta}>
                  <span>Choose {plan.name}</span>
                  <ArrowRight size={18} weight="bold" aria-hidden="true" />
                </Link>
              </article>
              </div>
            );
          })}
        </div>

        <div className={styles.inclusions}>
          <div className={styles.includedHeading}>
            <Image unoptimized src="/bhashayantra-medallion.lossless.webp" alt="" width={36} height={36} />
            <p className={styles.includedLabel}>Included with every licence</p>
          </div>
          <ul className={styles.featureList}>
            {included.map((item) => (
              <li key={item}><Check size={17} weight="bold" aria-hidden="true" /><span>{item}</span></li>
            ))}
          </ul>
        </div>

        <div className={styles.assurance}>
          <span><ShieldCheck size={19} weight="regular" aria-hidden="true" />Razorpay-hosted secure payment</span>
          <span>Digital delivery only</span>
          <span>Support by Isopleth Labs</span>
        </div>
      </DeferredScene>
    </section>
  );
}
