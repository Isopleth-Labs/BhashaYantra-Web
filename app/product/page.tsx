import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, ArrowsLeftRight, BookOpen, Keyboard, Microphone, Table, Timer } from '@phosphor-icons/react/dist/ssr';
import { InfoShell } from '../info-shell';
import { productModules, typingModes } from '../site-data';

export const metadata: Metadata = {
  title: 'BhashaYantra Windows Software | Product',
  description: 'Explore the BhashaYantra Windows typing workstation for Hindi and English typing, conversion, practice, tests, stenography, and office skills.',
};

const supportingModules = [
  { module: productModules[0], icon: Keyboard },
  { module: productModules[3], icon: Timer },
  { module: productModules[4], icon: Microphone },
  { module: productModules[5], icon: Table },
];

export default function ProductPage() {
  return (
    <InfoShell
      variant="product"
      eyebrow="Windows workstation"
      title="One workstation. Six focused tools."
      intro="Hindi and English typing, conversion, practice and exam-style measurement, built together for Windows."
    >
      <section className="info-product-lead" aria-labelledby="product-workspace-title">
        <div>
          <h2 id="product-workspace-title">Built for work before and after the exam.</h2>
          <p>The desktop app is offline-first for core typing and local practice. Internet access is required only for services such as account verification, payment confirmation, and optional online features.</p>
          <div className="info-actions">
            <a className="info-primary" href="#product-map">Explore the tools <ArrowRight size={18} aria-hidden="true" /></a>
            <Link className="info-secondary" href="/features">See supported modes <ArrowRight size={18} aria-hidden="true" /></Link>
          </div>
        </div>
        <figure>
          <Image
            src="/captures/bhashayantra-start-typing-live-clean.png"
            width={1680}
            height={945}
            sizes="(max-width: 767px) 92vw, (max-width: 1280px) 58vw, 860px"
            alt="BhashaYantra Start Typing workspace on Windows"
            priority
            unoptimized
          />
          <figcaption>The Start Typing workspace in the Windows app.</figcaption>
        </figure>
      </section>

      <section className="info-section" id="product-map" aria-labelledby="product-map-title">
        <div className="info-section-heading">
          <h2 id="product-map-title">From first key to workplace speed.</h2>
          <p>Type, convert, train and measure in one application.</p>
        </div>
        <div className="info-product-map">
          <article className="info-map-primary">
            <div className="info-map-copy">
              <ArrowsLeftRight className="info-module-icon" size={25} aria-hidden="true" />
              <h3>{productModules[1][1]}</h3>
              <p>{productModules[1][2]}</p>
            </div>
            <figure>
              <Image
                src="/captures/bhashayantra-convert-live-clean.png"
                width={1680}
                height={945}
                sizes="(max-width: 767px) 92vw, (max-width: 1280px) 58vw, 880px"
                alt="The BhashaYantra Exchange Converter with Roman Hindi source and Hindi Unicode output"
                unoptimized
              />
              <figcaption>The Exchange Converter, shown in Roman Hindi mode.</figcaption>
            </figure>
          </article>
          <article className="info-map-secondary">
            <div className="info-map-copy">
              <BookOpen className="info-module-icon" size={25} aria-hidden="true" />
              <h3>{productModules[2][1]}</h3>
              <p>{productModules[2][2]}</p>
            </div>
            <figure>
              <Image
                src="/captures/bhashayantra-practice-live-clean.png"
                width={1680}
                height={945}
                sizes="(max-width: 767px) 92vw, (max-width: 1280px) 34vw, 500px"
                alt="BhashaYantra Typing Practice showing a course map, a vocabulary lesson and live accuracy coaching"
                unoptimized
              />
              <figcaption>Structured lessons with on-screen key guidance.</figcaption>
            </figure>
          </article>
        </div>
        <div className="info-module-support">
          {supportingModules.map(({ module: [, name, body], icon: Icon }) => (
            <article key={name}>
              <Icon className="info-module-icon" size={25} aria-hidden="true" />
              <div><h3>{name}</h3><p>{body}</p></div>
            </article>
          ))}
        </div>
      </section>

      <section className="info-input-system" aria-labelledby="product-input-title">
        <div className="info-section-heading">
          <h2 id="product-input-title">A familiar layout or a smarter input.</h2>
          <p>BhashaYantra separates typing language, keyboard layout, legacy encoding, and display font. That keeps each mode predictable and avoids presenting a font as if it were a keyboard.</p>
        </div>
        <div className="info-input-groups">
          <div className="compact-list">
            {typingModes.slice(0, 2).map(([name, body]) => <article key={name}><h3>{name}</h3><p>{body}</p></article>)}
          </div>
          <div className="compact-list">
            {typingModes.slice(2).map(([name, body]) => <article key={name}><h3>{name}</h3><p>{body}</p></article>)}
          </div>
        </div>
      </section>

      <section className="info-specs" aria-label="Product specifications">
        <div><span>Platform</span><strong>Windows desktop</strong></div>
        <div><span>Core use</span><strong>Offline-first</strong></div>
        <div><span>Output</span><strong>Unicode Hindi + English</strong></div>
        <div><span>Licence</span><strong>One named user, one device</strong></div>
      </section>

      <section className="info-final-cta" aria-labelledby="product-plans-title">
        <div>
          <h2 id="product-plans-title">Choose the time you need.</h2>
          <p>Actual INR prices and the complete digital purchase process are available on the Buy page.</p>
        </div>
        <Link className="info-primary" href="/buy">View plans <ArrowRight size={18} aria-hidden="true" /></Link>
      </section>
    </InfoShell>
  );
}
