import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, ArrowUpRight, Check, CreditCard, EnvelopeSimple, Monitor, ShieldCheck } from '@phosphor-icons/react/dist/ssr';
import { SiteHeader } from '../home/site-header';
import { SiteFooter } from '../home/site-footer';
import { PurchaseChooser } from './purchase-chooser';
import styles from './buy-page.module.css';

export const metadata: Metadata = {
  title: 'Buy BhashaYantra | INR Plans',
  description: 'Choose a BhashaYantra browser Workstation licence in INR and request a secure Razorpay-hosted payment link from Isopleth Labs.',
};

const included = ['One named individual', 'One registered browser installation', 'Typing, practice, tests & local results', 'Digital delivery only'];

const steps = [
  { title: 'Request your link', icon: EnvelopeSimple, description: 'Choose your licence and email Isopleth Labs. We send the matching secure payment link.' },
  { title: 'Pay securely', icon: CreditCard, description: 'Review your plan and price on the Razorpay-hosted page before completing payment.' },
  { title: 'Open the browser Workstation', icon: Monitor, description: 'After successful provider confirmation, receive your access and activation instructions digitally.' },
];

export default function BuyPage() {
  return (
    <main id="main-content" className={styles.page}>
      <SiteHeader currentPage="/buy" />

      <div className={styles.container}>
        <section className={styles.intro} aria-labelledby="purchase-title">
          <h1 id="purchase-title" className={styles.title}>Your workstation. Your timeline.</h1>
          <p className={styles.subtitle}>Hindi and English typing, practice and tests. Choose a licence period for one registered browser installation.</p>
        </section>

        <PurchaseChooser />

        <section className={styles.inclusions} aria-labelledby="included-title">
          <h2 id="included-title" className={styles.includedTitle}>Included with every licence</h2>
          <ul className={styles.includedList}>
            {included.map((item) => <li key={item}><Check size={17} aria-hidden="true" /><span>{item}</span></li>)}
          </ul>
        </section>

        <section className={styles.workstation} aria-labelledby="workstation-title">
          <div className={styles.workstationCopy}>
            <h2 id="workstation-title" className={styles.sectionTitle}>The tools stay the same.<br />The time is yours.</h2>
            <p>Every plan includes the core typing, practice and test tools. The difference is your access period, not a different set of features.</p>
            <Link href="/product" className={styles.productLink}>Explore the workstation <ArrowRight size={19} aria-hidden="true" /></Link>
          </div>
          <figure className={styles.workspaceFigure}>
            <Image src="/captures/bhashayantra-start-typing-live-clean.png" alt="BhashaYantra typing workspace with Hindi input and Unicode output" width={1680} height={945} sizes="(max-width: 767px) 100vw, (max-width: 1600px) 55vw, 820px" unoptimized />
          </figure>
        </section>

        <section className={styles.process} aria-labelledby="process-title">
          <h2 id="process-title" className={styles.sectionTitle}>From your choice to your first keystroke.</h2>
          <ol className={styles.processList}>
            {steps.map(({ title, icon: Icon, description }) => (
              <li key={title} className={styles.step}>
                <Icon className={styles.stepIcon} size={25} weight="regular" aria-hidden="true" />
                <h3>{title}</h3>
                <p>{description}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className={styles.help} aria-labelledby="help-title">
          <div className={styles.helpIntro}>
            <h2 id="help-title" className={styles.sectionTitle}>Clear before you commit.</h2>
            <p>Questions about your plan, payment or device? Isopleth Labs can help.</p>
            <Link href="/support" className={styles.supportLink}>Talk to support <ArrowUpRight size={17} aria-hidden="true" /></Link>
          </div>
          <div className={styles.faq}>
            <details open>
              <summary>How do I pay?</summary>
              <p>Prices are in Indian rupees. Requesting a payment link opens an email to Isopleth Labs; it does not charge you. Payment happens only on the matching Razorpay-hosted page sent for your selected plan.</p>
            </details>
            <details>
              <summary>When will I receive my licence?</summary>
              <p>Software access and activation instructions are delivered digitally after successful payment confirmation. Verification and review may take up to two business days. No physical item is shipped.</p>
              <Link href="/delivery" className={styles.policyLink}>Digital delivery policy <ArrowUpRight size={16} aria-hidden="true" /></Link>
            </details>
            <details>
              <summary>Will my licence renew automatically?</summary>
              <p>No. Each plan is a fixed-duration licence for one named individual on one registered browser installation. There is no automatic renewal. Contact support if you need help with your registered device.</p>
            </details>
            <details>
              <summary>What if I need a refund or activation help?</summary>
              <p>Duplicate charges, activation failures and verified blocking technical issues can be reviewed under the published refund policy. For plan, payment or activation questions, contact Isopleth Labs support.</p>
              <Link href="/refund" className={styles.policyLink}>Refunds & cancellation <ArrowUpRight size={16} aria-hidden="true" /></Link>
            </details>
          </div>
        </section>

        <p className={styles.safety}><ShieldCheck size={22} aria-hidden="true" /><span><strong>Before you pay.</strong> Confirm your plan, price, account email and one-device rule on the payment page. Never share an OTP, UPI PIN or card PIN. Activation follows successful payment confirmation.</span></p>
      </div>

      <SiteFooter />
    </main>
  );
}

