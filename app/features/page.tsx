import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, ArrowsLeftRight, BookOpen, CheckCircle, Keyboard, Microphone, Table, Timer } from '@phosphor-icons/react/dist/ssr';
import { InfoShell } from '../info-shell';
import { productModules, productPlans, typingModes } from '../site-data';

export const metadata: Metadata = {
  title: 'BhashaYantra Features & Typing Modes',
  description: 'See supported BhashaYantra typing modes, conversion coverage, practice tools, typing tests, stenography, and Office Skills.',
};

const moduleIcons = [Keyboard, ArrowsLeftRight, BookOpen, Timer, Microphone, Table];

export default function FeaturesPage() {
  return (
    <InfoShell
      variant="features"
      eyebrow="Features & compatibility"
      title="Your layout. Clear compatibility."
      intro="Choose Hindi or English input, review verified conversion coverage, and explore the tools available in the Windows workstation."
    >
      <section className="info-section" aria-labelledby="features-input-title">
        <div className="info-section-heading">
          <h2 id="features-input-title">Different ways to write.</h2>
          <p>Typing language, keyboard layout and display font remain separate choices.</p>
        </div>
        <div className="info-mode-comparison">
          <div className="info-mode-group">
            <h3>Smart and classic Hindi</h3>
            {typingModes.slice(0, 2).map(([name, body]) => (
              <article key={name}><Keyboard className="info-module-icon" size={23} aria-hidden="true" /><div><h4>{name}</h4><p>{body}</p></div></article>
            ))}
          </div>
          <div className="info-mode-group">
            <h3>Layout-specific input</h3>
            <div className="info-layout-options">
              {typingModes.slice(2).map(([name, body]) => <article key={name}><h4>{name}</h4><p>{body}</p></article>)}
            </div>
          </div>
        </div>
      </section>

      <section className="info-converter-detail" aria-labelledby="features-conversion-title">
        <figure className="info-converter-visual">
          <Image
            src="/captures/bhashayantra-convert-live-clean.png"
            width={1680}
            height={945}
            sizes="(max-width: 767px) 92vw, (max-width: 1280px) 60vw, 880px"
            alt="BhashaYantra Exchange Converter showing editable Roman Hindi text beside Hindi Unicode output"
            unoptimized
          />
          <figcaption>The Exchange Converter, shown in Roman Hindi mode.</figcaption>
        </figure>
        <div className="info-converter-copy">
          <h2 id="features-conversion-title">Verified conversion, clearly labelled.</h2>
          <p>KrutiDev 010 and Unicode text conversion is the verified compatibility profile. DevLys and Shree-Lipi are not advertised as ready until their mapping corpora and family variants pass validation.</p>
          <div className="status-panel">
            <article>
              <span><CheckCircle size={17} aria-hidden="true" /> Verified profile</span>
              <h3>KrutiDev 010 ⇄ Unicode</h3>
              <p>Side-by-side text review, copy, and file export.</p>
            </article>
            <article>
              <span>Unicode display fonts</span>
              <h3>Mangal, Noto Sans Devanagari, Nirmala UI</h3>
              <p>Display-font choice stays separate from the input layout.</p>
            </article>
          </div>
        </div>
      </section>

      <section className="info-section" aria-labelledby="features-tools-title">
        <div className="info-section-heading">
          <h2 id="features-tools-title">Six tools, one learning record.</h2>
          <p>Build typing skills, measure progress and practise workplace tasks in the same application.</p>
        </div>
        <div className="feature-detail-list">
          {productModules.map(([, name, body], index) => {
            const Icon = moduleIcons[index];
            return <article key={name}><Icon className="info-module-icon" size={25} aria-hidden="true" /><div><h3>{name}</h3><p>{body}</p></div></article>;
          })}
        </div>
        <Link className="info-feature-link" href="/product">See the Windows workstation <ArrowRight size={18} aria-hidden="true" /></Link>
      </section>

      <section className="info-notice" aria-labelledby="features-availability-title">
        <strong id="features-availability-title">Availability note</strong>
        <p>Core typing, practice, tests, and locally saved results are designed for offline use. Account, licence activation, payment, and optional cloud services require internet access.</p>
      </section>

      <section className="info-final-cta" aria-labelledby="features-plans-title">
        <div>
          <h2 id="features-plans-title">The complete personal workstation.</h2>
          <p>Plans start at {productPlans[0].price} for {productPlans[0].period} on one registered Windows device.</p>
        </div>
        <Link className="info-primary" href="/buy">Compare plans <ArrowRight size={18} aria-hidden="true" /></Link>
      </section>
    </InfoShell>
  );
}

