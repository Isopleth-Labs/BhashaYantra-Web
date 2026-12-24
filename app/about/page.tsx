import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, ArrowsLeftRight, Keyboard, WifiSlash } from '@phosphor-icons/react/dist/ssr';
import { InfoShell } from '../info-shell';

export const metadata: Metadata = { title: 'About Isopleth Labs | BhashaYantra', description: 'Business information for Isopleth Labs, the developer and operator of BhashaYantra.' };

export default function AboutPage() {
  return (
    <InfoShell variant="about" eyebrow="About Isopleth Labs" title="Built around the way you write." intro="BhashaYantra is developed and operated by Isopleth Labs, India, with a focus on practical multilingual typing, training, and document workflows.">
      <section className="about-overview" aria-labelledby="about-purpose-title">
        <div className="about-copy">
          <h2 id="about-purpose-title">The script matters. So does the workflow.</h2>
          <p>Typing software should understand the difference between a language, a layout, a legacy encoding, and a display font.</p>
          <p>Isopleth Labs develops BhashaYantra as a browser-based professional workstation for Hindi and English typists, exam candidates, stenography learners, office users, and training institutes.</p>
          <div className="info-actions"><Link className="info-secondary" href="/product">Explore BhashaYantra <ArrowRight size={18} aria-hidden="true" /></Link></div>
        </div>
        <figure className="about-workspace">
          <Image src="/captures/bhashayantra-start-typing-live-clean.png" width={1680} height={945} sizes="(max-width: 900px) 92vw, 850px" alt="The BhashaYantra typing workspace, developed by Isopleth Labs" priority unoptimized />
          <figcaption>An early workstation preview for typing and document work.</figcaption>
        </figure>
      </section>
      <section className="about-principles" aria-label="Product approach">
        <article><Keyboard className="info-module-icon" size={28} aria-hidden="true" /><h3>Familiar input</h3><p>An original Smart Hindi input system alongside established keyboard layouts, with language and display-font choices kept distinct.</p></article>
        <article><ArrowsLeftRight className="info-module-icon" size={28} aria-hidden="true" /><h3>Clear compatibility</h3><p>Carefully labelled legacy compatibility, so users can review the supported conversion profile before working with their text.</p></article>
        <article><WifiSlash className="info-module-icon" size={28} aria-hidden="true" /><h3>Useful offline</h3><p>Core workflows are designed to remain useful offline. Account, activation, payment and optional online services need internet access.</p></article>
      </section>
      <section className="business-card" aria-labelledby="operator-title">
        <div><p className="info-kicker">Developer & operator</p><h2 id="operator-title">Isopleth Labs</h2></div>
        <dl><div><dt>Product</dt><dd>BhashaYantra website and browser Workstation</dd></div><div><dt>Business location</dt><dd>India</dd></div><div><dt>Customer contact</dt><dd><a href="mailto:isoplethlabs@gmail.com">isoplethlabs@gmail.com</a></dd></div><div><dt>Delivery model</dt><dd>Digital software and licence activation</dd></div></dl>
      </section>
      <section className="info-final-cta" aria-labelledby="about-contact-title">
        <div><h2 id="about-contact-title">A direct line to Isopleth Labs.</h2><p>Use the published contact route for product questions, customer care, billing or institutional licensing.</p></div>
        <Link className="info-primary" href="/contact">Get in touch <ArrowRight size={18} aria-hidden="true" /></Link>
      </section>
    </InfoShell>
  );
}

