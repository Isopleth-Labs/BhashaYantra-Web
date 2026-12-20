import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Check, CreditCard, Desktop, Key, Keyboard } from '@phosphor-icons/react/dist/ssr';
import { InfoShell } from '../info-shell';
import { supportEmail } from '../site-data';

export const metadata: Metadata = { title: 'BhashaYantra Support | Isopleth Labs', description: 'Get help with BhashaYantra browser access, activation, payments, licences, typing modes, and technical issues.' };

export default function SupportPage() {
  const topics = [
    { title: 'Browser access', icon: Desktop, body: 'Help with opening Workstation, signing in, and troubleshooting browser compatibility.', href: '/workspace', label: 'Open Workstation' },
    { title: 'Licence & device', icon: Key, body: 'Help with activation, registered device limits, account access, and support-authorised device transfer.', href: '/terms', label: 'Licence terms' },
    { title: 'Payment & refund', icon: CreditCard, body: 'Help with payment status, duplicate charges, failed activation, or an eligible refund request.', href: '/refund', label: 'Refund policy' },
    { title: 'Product use', icon: Keyboard, body: 'Help with keyboard modes, conversion behaviour, practice, tests, stenography, or Office Skills.', href: '/features', label: 'Features & modes' },
  ];
  const checklist = ['Account email used for BhashaYantra', 'Browser name and version', 'Plan name or payment ID for billing issues', 'Exact steps and expected result', 'Screenshot with personal data hidden', 'Any error message shown by the app'];
  return (
    <InfoShell variant="support" eyebrow="Customer support" title="Let’s get you back to work." intro="Isopleth Labs provides email support for browser access, activation, licences, payments, account access, and technical issues.">
      <section className="support-grid" aria-label="Find support by topic">
        {topics.map(({ title, icon: Icon, body, href, label }) => {
          // Workstation must load its own document policy instead of inheriting Support's CSP.
          const TopicLink = href === '/workspace' ? 'a' : Link;
          return <article key={title}><Icon className="info-module-icon" size={28} aria-hidden="true" /><h2>{title}</h2><p>{body}</p><TopicLink href={href}>{label} <ArrowRight size={17} aria-hidden="true" /></TopicLink></article>;
        })}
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
          <details><summary>Is the Windows application still available?<span aria-hidden="true">+</span></summary><p>The Windows application is permanently discontinued. <a href="/workspace">Open Workstation</a> to use BhashaYantra in your browser.</p></details>
          <details><summary>Can one licence be used on multiple computers?<span aria-hidden="true">+</span></summary><p>Your account shows the number of registered devices your licence allows. Contact support for an authorised device transfer or institute licensing.</p></details>
          <details><summary>What should I send for an activation issue?<span aria-hidden="true">+</span></summary><p>Send your account email, browser name and version, plan name, and the exact error message. Never send a password or OTP.</p></details>
          <details><summary>How long do support replies take?<span aria-hidden="true">+</span></summary><p>Isopleth Labs aims to reply within two business days. Payment verification or technical investigation can sometimes require additional time.</p></details>
        </div>
      </section>
    </InfoShell>
  );
}
