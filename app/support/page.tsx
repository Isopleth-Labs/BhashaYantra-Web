import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Check, CreditCard, Desktop, Key, Keyboard } from '@phosphor-icons/react/dist/ssr';
import { InfoShell } from '../info-shell';
import { supportEmail } from '../site-data';

export const metadata: Metadata = { title: 'BhashaYantra Support | Isopleth Labs', description: 'Get help with BhashaYantra installation, activation, payments, licences, typing modes, and technical issues.' };

export default function SupportPage() {
  const topics = [
    { title: 'Install & run', icon: Desktop, body: 'Help with Windows compatibility, installer warnings, startup issues, and identifying the app version.', href: '/delivery', label: 'Delivery guide' },
    { title: 'Licence & device', icon: Key, body: 'Help with activation, one-device rules, account access, and support-authorised device transfer.', href: '/terms', label: 'Licence terms' },
    { title: 'Payment & refund', icon: CreditCard, body: 'Help with payment status, duplicate charges, failed activation, or an eligible refund request.', href: '/refund', label: 'Refund policy' },
    { title: 'Product use', icon: Keyboard, body: 'Help with keyboard modes, conversion behaviour, practice, tests, stenography, or Office Skills.', href: '/features', label: 'Features & modes' },
  ];
  const checklist = ['Account email used for BhashaYantra', 'Windows version and BhashaYantra version', 'Plan name or payment ID for billing issues', 'Exact steps and expected result', 'Screenshot with personal data hidden', 'Any error message shown by the app'];
  return (
    <InfoShell variant="support" eyebrow="Customer support" title="Let’s get you back to work." intro="Isopleth Labs provides email support for installation, activation, licences, payments, account access, and technical issues.">
      <section className="support-grid" aria-label="Find support by topic">
        {topics.map(({ title, icon: Icon, body, href, label }) => <article key={title}><Icon className="info-module-icon" size={28} aria-hidden="true" /><h2>{title}</h2><p>{body}</p><Link href={href}>{label} <ArrowRight size={17} aria-hidden="true" /></Link></article>)}
      </section>
      <section className="support-contact" aria-labelledby="support-email-title">
        <div><p className="info-kicker">Email support</p><h2 id="support-email-title">{supportEmail}</h2><p>We aim to reply within two business days. Never send passwords, OTPs, UPI PINs, card PINs, or secret keys.</p></div>
        <a className="info-primary" href={`mailto:${supportEmail}?subject=${encodeURIComponent('BhashaYantra support request')}`}>Email support <ArrowRight size={18} aria-hidden="true" /></a>
      </section>
      <section className="info-section support-checklist-layout" aria-labelledby="support-details-title">
        <div className="info-section-heading"><h2 id="support-details-title">Help us reproduce the issue.</h2><p>Include these details with your message. Hide personal information in any screenshot.</p></div>
        <ul className="checklist">{checklist.map((item) => <li key={item}><Check size={18} aria-hidden="true" /><span>{item}</span></li>)}</ul>
      </section>
      <section className="info-section support-faq" aria-labelledby="support-faq-title">
        <div className="info-section-heading"><h2 id="support-faq-title">Before you email.</h2><p>Answers to common delivery, licence and activation questions.</p></div>
        <div className="faq-list">
          <details><summary>Does BhashaYantra include a physical shipment?<span aria-hidden="true">+</span></summary><p>No. BhashaYantra is Windows software delivered digitally after payment confirmation. No CD, USB drive, or printed package is shipped.</p></details>
          <details><summary>Can one licence be used on multiple computers?<span aria-hidden="true">+</span></summary><p>Individual plans cover one named user on one registered Windows device. Contact support for an authorised device transfer or institute licensing.</p></details>
          <details><summary>What should I send for an activation issue?<span aria-hidden="true">+</span></summary><p>Send your account email, Windows version, BhashaYantra version, plan name, and the exact error message. Never send a password or OTP.</p></details>
          <details><summary>How long do support replies take?<span aria-hidden="true">+</span></summary><p>Isopleth Labs aims to reply within two business days. Payment verification or technical investigation can sometimes require additional time.</p></details>
        </div>
      </section>
    </InfoShell>
  );
}
