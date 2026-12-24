'use client';

import { useGSAP } from '@gsap/react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Image from 'next/image';
import { useRef } from 'react';
import type { Chapter, ChapterMode } from './types';
import styles from './product-chapter.module.css';

gsap.registerPlugin(ScrollTrigger);

const chapterWords: Record<ChapterMode, string> = {
  typing: 'टंकण',
  convert: 'लिप्यंतरण',
  practice: 'अभ्यास',
  test: 'परीक्षण',
  steno: 'आशुलिपि',
  office: 'कार्यालय',
};

const chapterEnglishEchoes: Record<ChapterMode, string> = {
  typing: 'Typing',
  convert: 'Convert',
  practice: 'Practice',
  test: 'Test',
  steno: 'Steno',
  office: 'Office',
};

const chapterTitleLines: Record<ChapterMode, ReadonlyArray<string>> = {
  typing: ['Every key', 'finds its script.'],
  convert: ['Legacy copy,', 'brought', 'forward.'],
  practice: ['Memory is built', 'one key at a time.'],
  test: ['Practice under', 'measured pressure.'],
  steno: ['Listen. Capture.', 'Transcribe.'],
  office: ['Typing that survives', 'the workplace.'],
};

function ChapterFilm({ chapter, isLast }: { chapter: Chapter; isLast: boolean }) {
  const englishEchoLabel = chapterEnglishEchoes[chapter.mode];

  return (
    <section
      id={chapter.id}
      className={styles.chapter}
      data-product-chapter
      data-chapter-snap="0.62"
      data-mode={chapter.mode}
      data-section={chapter.id}
      data-last={isLast ? 'true' : 'false'}
      aria-labelledby={`${chapter.id}-title`}
    >
      <div className={styles.stage} data-chapter-stage data-sc-verify-state={`${chapter.mode}:static`}>
        <div className={styles.atmosphere} aria-hidden="true">
          <span lang="hi" className={styles.ghostWord} data-ghost-word>
            {chapterWords[chapter.mode]}
          </span>
          <span className={styles.lightField} data-light-field />
          <span className={styles.filmGrain} />
        </div>

        <span className={styles.englishEcho} data-english-echo aria-hidden="true">
          <span className={styles.englishEchoText} data-echo-word>
            {Array.from(englishEchoLabel).map((letter, letterIndex) => (
              <span
                className={styles.englishEchoLetter}
                data-echo-letter
                key={`${letter}-${letterIndex}`}
              >
                <span
                  className={styles.englishEchoLetterFace}
                  data-echo-letter-face
                  data-char={letter}
                >
                  {letter}
                </span>
              </span>
            ))}
          </span>
          <span className={styles.englishEchoCrew} data-echo-crew>
            <Image
              className={`${styles.englishEchoArt} ${styles.englishEchoArtLeft}`}
              unoptimized
              src="/bhashayantra-type-artisans-v1.webp"
              alt=""
              width={2048}
              height={768}
              sizes="(max-width: 899px) 68vw, 24vw"
              draggable={false}
              data-echo-art="left"
            />
            <Image
              className={`${styles.englishEchoArt} ${styles.englishEchoArtCenter}`}
              unoptimized
              src="/bhashayantra-type-artisans-v1.webp"
              alt=""
              width={2048}
              height={768}
              sizes="(max-width: 899px) 68vw, 24vw"
              draggable={false}
              data-echo-art="center"
            />
            <Image
              className={`${styles.englishEchoArt} ${styles.englishEchoArtRight}`}
              unoptimized
              src="/bhashayantra-type-artisans-v1.webp"
              alt=""
              width={2048}
              height={768}
              sizes="(max-width: 899px) 68vw, 24vw"
              draggable={false}
              data-echo-art="right"
            />
          </span>
          <span className={styles.englishEchoContour} data-echo-contour>
            {englishEchoLabel}
          </span>
          <span className={styles.englishEchoSweep} data-echo-sweep />
          <span className={styles.englishEchoBaseline} data-echo-baseline />
        </span>

        <div className={styles.composition} data-composition>
          <article className={styles.copy} data-copy>
            <div className={styles.eyebrow} data-eyebrow>
              <span aria-hidden="true" />
              <p>{chapter.eyebrow}</p>
            </div>

            <h2 id={`${chapter.id}-title`} className={styles.title} aria-label={chapterTitleLines[chapter.mode].join(' ')}>
              {chapterTitleLines[chapter.mode].map((line, lineIndex) => (
                <span className={styles.titleLine} data-accent={lineIndex > 0 ? 'true' : 'false'} key={line}>
                  <span data-title-line>
                    {line.split(' ').map((word, wordIndex) => (
                      <span key={`${word}-${wordIndex}`}>
                        {wordIndex > 0 ? ' ' : ''}
                        <span className={styles.titleWord} data-title-word>{word}</span>
                      </span>
                    ))}
                  </span>
                </span>
              ))}
            </h2>

            <p className={styles.body} data-body>{chapter.body}</p>

            <dl className={styles.facts} data-facts>
              {chapter.facts.map(([label, value]) => (
                <div key={label} data-fact>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </article>

          <figure className={styles.media} data-media>
            <span className={styles.mediaGlow} aria-hidden="true" />
            <div className={styles.screen} data-screen-surface>
              <div className={styles.aperture} data-product-aperture>
              <Image
                src={chapter.image}
                alt={chapter.alt}
                width={1600}
                height={900}
                sizes="(max-width: 899px) 100vw, 58vw"
                unoptimized
                loading="lazy"
                draggable={false}
                data-product-image
              />
              </div>
            </div>
          </figure>
        </div>

      </div>
    </section>
  );
}

export function ProductStory({ chapters }: { chapters: ReadonlyArray<Chapter> }) {
  const root = useRef<HTMLDivElement>(null);

  useGSAP(() => {
    const story = root.current;
    if (!story) return;
    // Fixed stages otherwise bring all six offscreen chapters into the initial viewport.
    // Preserve the server-rendered sections, links and native sticky layout until approach.
    let active = true;
    const mediaQuery = gsap.matchMedia();
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      void import('./product-reel').then(({ installProductReel }) => {
        if (!active) return;
        mediaQuery.add({
          desktop: '(min-width: 900px)',
          mobile: '(max-width: 899px)',
          motion: '(prefers-reduced-motion: no-preference)',
        }, context => {
          if (!context.conditions?.motion) return;
          return installProductReel(story, Boolean(context.conditions.mobile));
        });
      }).catch(() => { /* Static sticky chapters remain navigable without the chunk. */ });
    }, { rootMargin: `${window.innerHeight * 2}px 0px` });
    observer.observe(story);
    return () => {
      active = false;
      observer.disconnect();
      mediaQuery.revert();
    };
  }, { scope: root, dependencies: [chapters] });

  return (
    <div ref={root} id="product-journey" className={styles.story} data-product-story>
      {chapters.map((chapter, index) => (
        <ChapterFilm key={chapter.id} chapter={chapter} isLast={index === chapters.length - 1} />
      ))}
    </div>
  );
}
