'use client';

import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { ArrowRight, ArrowUpRight, EnvelopeSimple } from '@phosphor-icons/react';
import { productPlans, supportEmail } from '../site-data';
import styles from './buy-page.module.css';

const defaultPlan = 'exam-pass-90';

function subscribeToPlan(onChange: () => void) {
  window.addEventListener('hashchange', onChange);
  window.addEventListener('popstate', onChange);
  return () => {
    window.removeEventListener('hashchange', onChange);
    window.removeEventListener('popstate', onChange);
  };
}

function getSelectedPlan() {
  const id = window.location.hash.slice(1);
  return productPlans.some((plan) => plan.id === id) ? id : defaultPlan;
}

function selectPlan(id: string) {
  // Preserve the router's history state and the visitor's scroll position.
  window.history.replaceState(window.history.state, '', `#${id}`);
  window.dispatchEvent(new Event('hashchange'));
}

function purchaseHref(name: string, price: string, period: string) {
  const subject = `Buy BhashaYantra ${name} - ${price}`;
  const body = `Hello Isopleth Labs,\n\nI want to purchase BhashaYantra ${name} (${price} for ${period}) for one registered Windows device.\n\nPlease send the secure Razorpay payment link and activation instructions.\n\nName:\nAccount email:\n`;
  return `mailto:${supportEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function PurchaseChooser() {
  const selectedId = useSyncExternalStore(subscribeToPlan, getSelectedPlan, () => defaultPlan);
  const selected = productPlans.find((plan) => plan.id === selectedId) ?? productPlans[1];

  return (
    <section className={styles.chooser} aria-label="Choose a BhashaYantra licence">
      <fieldset className={styles.options}>
        <legend className={styles.choiceTitle}>Choose your licence</legend>
        <div className={styles.optionList}>
          {productPlans.map((plan) => (
            <label key={plan.id} id={plan.id} className={`${styles.option} ${selectedId === plan.id ? styles.selected : ''}`}>
              <input className={styles.radio} type="radio" name="licence" value={plan.id} checked={selectedId === plan.id} onChange={() => selectPlan(plan.id)} aria-label={`${plan.name}, ${plan.period}, ${plan.price}`} />
              <span className={styles.optionCopy}>
                <span className={styles.optionName}>{plan.name}{'featured' in plan && plan.featured && <span className={styles.badge}>Recommended</span>}</span>
                <span className={styles.optionPeriod}>{plan.period} of access</span>
              </span>
              <span className={styles.optionPrice}>{plan.price}</span>
            </label>
          ))}
        </div>
        <p className={styles.optionsNote}>Same core tools in every plan. Fixed-duration access, no automatic renewal.</p>
      </fieldset>

      <aside className={styles.summary} aria-label="Selected licence">
        <div aria-live="polite" aria-atomic="true">
          <div key={selected.id} className={styles.summaryDetails}>
            <p className={styles.summaryLabel}>Your selected licence</p>
            <h2 className={styles.summaryName}>{selected.name}</h2>
            <p className={styles.summaryDescription}>{selected.description}</p>
            <div className={styles.priceLine}>
              <p className={styles.total}><span className={styles.rupee}>₹</span><strong>{selected.price.slice(1)}</strong></p>
              <p className={styles.duration}><strong>{selected.period}</strong><span>fixed-duration licence</span></p>
            </div>
            <dl className={styles.summaryRules}>
              <div><dt>Licensed to</dt><dd>One named individual</dd></div>
              <div><dt>Works on</dt><dd>One registered Windows device</dd></div>
            </dl>
          </div>
        </div>
        <a className={styles.requestLink} href={purchaseHref(selected.name, selected.price, selected.period)}>Request payment link <ArrowRight size={20} aria-hidden="true" /></a>
        <p className={styles.requestHint}><EnvelopeSimple size={16} aria-hidden="true" />Opens an email to Isopleth Labs</p>
        <Link href="/support" className={styles.supportLink}>Need help choosing? <ArrowUpRight size={16} aria-hidden="true" /></Link>
      </aside>
    </section>
  );
}
