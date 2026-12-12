'use client';

import { useEffect, useMemo, useState } from 'react';
import { CORPUS_VERSION, HINDI_INSCRIPT_COLLECTION, composePackPrompt, directInputAlphabet, loadLanguagePack, searchLanguagePacks, searchLexicon, selectPackMaterial,
  type PackFilters, type SentenceLength } from './linguistics/registry';
import { isPackLanguage, metricsPolicy, validateCustomText, type ChallengeSpec } from './typing-engine';
import { INSCRIPT_KEY_MAP } from '../../experiences/workstation/src/domain/typing/direct-layout-engine';
import styles from './arena.module.css';

type Pack = Awaited<ReturnType<typeof loadLanguagePack>>;
const inscriptAlphabet = directInputAlphabet(INSCRIPT_KEY_MAP);
const subjectTags = new Set(['Academic', 'Administrative', 'Legal', 'Mathematical', 'Medical', 'Scientific']);
function categoryGroup(category: string) {
  if (subjectTags.has(category)) return 'Subjects';
  if (/mark|grapheme|spelling|silent|conjunct|homograph|homophone/i.test(category)) return 'Spelling and form';
  return 'Word forms and usage';
}

const bands = ['Foundation', 'Beginner', 'Intermediate', 'Advanced', 'Expert', 'Master', 'Grandmaster'];

export default function Library({ onStart, previous }: { onStart: (spec: ChallengeSpec, text: string) => void; previous?: ChallengeSpec }) {
  const [id, setId] = useState<string>(previous?.pack ?? 'en-Latn');
  const [loaded, setLoaded] = useState<Pack | null>(null);
  const [failure, setFailure] = useState('');
  const [kind, setKind] = useState<'words' | 'sentences'>(previous?.kind === 'sentences' ? 'sentences' : 'words');
  const [category, setCategory] = useState(previous?.kind === 'words' ? previous.category : 'All');
  const [band, setBand] = useState(previous?.band ?? 0);
  const [count, setCount] = useState(previous?.kind === 'words' ? previous.count : 10);
  const [passageCollection, setPassageCollection] = useState(previous?.corpus === HINDI_INSCRIPT_COLLECTION);
  const [timer, setTimer] = useState(previous?.durationSeconds ?? 0);
  const [layout, setLayout] = useState<'system' | 'inscript'>(previous?.layout ?? 'system');
  const [seed, setSeed] = useState(previous ? (previous.seed + 1) >>> 0 : 0);
  const [query, setQuery] = useState('');
  const [languageQuery, setLanguageQuery] = useState('');
  const [frequency, setFrequency] = useState<string>(previous?.corpusFilters?.frequencyScope ?? String(previous?.frequency ?? 0));
  const [sentenceLength, setSentenceLength] = useState<SentenceLength | ''>(previous?.corpusFilters?.sentenceLength ?? '');
  const [punctuation, setPunctuation] = useState(previous?.corpusFilters?.punctuation ?? false);
  const [numbers, setNumbers] = useState(previous?.corpusFilters?.numbers ?? false);
  const [symbols, setSymbols] = useState(previous?.corpusFilters?.symbols ?? false);
  const [requireCorrection, setRequireCorrection] = useState(previous?.stopOnError === 'word');
  const availablePacks = useMemo(() => searchLanguagePacks(languageQuery), [languageQuery]);
  const pack = loaded?.meta.id === id ? loaded : null;

  useEffect(() => {
    let relevant = true;
    loadLanguagePack(id).then(value => {
      if (relevant) setLoaded(value);
    }).catch(() => {
      if (relevant) setFailure('This language pack could not load. Select another language or reopen the library to retry.');
    });
    return () => { relevant = false; };
  }, [id]);

  const passageSource = id === 'hi-Deva' && kind === 'sentences' && (passageCollection || layout === 'inscript')
    ? HINDI_INSCRIPT_COLLECTION : undefined;
  const filters = useMemo<PackFilters>(() => ({
    kind,
    ...(kind === 'words' ? {
      category, band: band || undefined,
      ...(frequency === 'tail' || frequency === 'unobserved'
        ? { frequencyScope: frequency } : { frequency: Number(frequency) || undefined }),
    } : { sentenceLength: sentenceLength || undefined, passageSource }),
    punctuation, numbers, symbols: layout === 'system' && symbols,
    inputAlphabet: layout === 'inscript' ? inscriptAlphabet : undefined,
  }), [kind, category, band, frequency, sentenceLength, passageSource, punctuation, numbers, symbols, layout]);
  const selection = useMemo(() => {
    if (!pack) return { text: '', availableCount: 0 };
    const availableCount = selectPackMaterial(pack, filters).length;
    return {
      availableCount,
      text: availableCount ? composePackPrompt(pack, { ...filters, seed, count: kind === 'sentences' ? 1 : count }) : '',
    };
  }, [pack, filters, seed, count, kind]);
  const text = selection.text;
  const matches = useMemo(() => pack && query.trim() ? searchLexicon(pack, query.trim(), 12) : [], [pack, query]);
  const validation = validateCustomText(text);

  function start() {
    if (!pack || !isPackLanguage(id) || !validation.valid) return;
    onStart({ pack: id, direction: pack.meta.direction, fontFamily: pack.meta.fontFamily,
      title: passageSource ? 'Hindi InScript passages' : kind === 'sentences' ? 'Sentence transcription' : category === 'All' ? 'Vocabulary' : category,
      kind, corpus: passageSource ?? id, contentVersion: passageSource ?? CORPUS_VERSION, category: kind === 'words' ? category : 'sentences', band: kind === 'words' ? band : undefined,
      frequency: filters.frequency, stopOnError: requireCorrection ? 'word' : undefined,
      corpusFilters: {
        frequencyScope: filters.frequencyScope, sentenceLength: filters.sentenceLength,
        punctuation: filters.punctuation, numbers: filters.numbers, symbols: filters.symbols,
      },
      layout, durationSeconds: timer || undefined, seed, count: kind === 'sentences' ? 1 : count, scoring: metricsPolicy, competitive: false }, text);
  }

  return <div className={styles.libraryBody}>
    <div className={styles.libraryFields}>
      <label>Find a language<input type="search" value={languageQuery} maxLength={60}
        placeholder="Language, script or keyboard" onChange={event => setLanguageQuery(event.target.value)} /></label>
      <label>Language &amp; script<select value={availablePacks.some(meta => meta.id === id) ? id : ''}
        disabled={!availablePacks.length} onChange={event => {
          const nextId = event.currentTarget.value;
          if (nextId === id) return;
          setId(nextId); setLoaded(null); setFailure(''); setCategory('All');
          setQuery(''); setBand(0); setLayout('system'); setFrequency('0');
        }}>
        {!availablePacks.some(meta => meta.id === id) && <option value="" disabled>
          {availablePacks.length ? 'Choose a matching pack' : 'No matching packs'}
        </option>}
        {availablePacks.map(meta => <option key={meta.id} value={meta.id}>{meta.label} · {meta.script}</option>)}
      </select></label>
    </div>
    {failure ? <p role="alert">{failure}</p> : !pack ? <p role="status">Loading language pack…</p> : <>
      <div className={styles.libraryFields}>
        <label>Material<select value={kind} onChange={e => setKind(e.target.value as typeof kind)}><option value="words">Vocabulary</option><option value="sentences">Sentence transcription</option></select></label>
        {kind === 'words' && <>
          <label>Category<select value={category} onChange={e => setCategory(e.target.value)}>
            <option>All</option>{['Word forms and usage', 'Subjects', 'Spelling and form'].map(group => {
              const categories = pack.categories.filter(tag => !tag.startsWith('Corpus top ') && categoryGroup(tag) === group);
              return categories.length > 0 && <optgroup key={group} label={group}>{categories.map(tag => <option key={tag}>{tag}</option>)}</optgroup>;
            })}
            {category.startsWith('Corpus top ') && <option hidden>{category}</option>}
          </select></label>
          <label>Corpus frequency<select value={frequency} onChange={e => setFrequency(e.target.value)}>
            <option value="0">All forms</option>{pack.frequencies.map(n => <option key={n} value={n}>Top {n.toLocaleString()} observed</option>)}
            {pack.entries.some(entry => entry.count === 1) && <option value="tail">Observed once</option>}
            {pack.entries.some(entry => entry.rank === null) && <option value="unobserved">Project examples absent from source</option>}
          </select></label>
          <label>Word complexity<select value={band} onChange={e => setBand(Number(e.target.value))}><option value={0}>All levels</option>{bands.map((b,i) => <option key={b} value={i+1}>{b}</option>)}</select></label>
          <label>Words<select value={count} onChange={e => setCount(Number(e.target.value))}>{[5,10,25,50,100].map(n => <option key={n}>{n}</option>)}</select></label>
        </>}
        {id === 'hi-Deva' && kind === 'sentences' && <label>Passage collection
          <select value={passageSource ?? 'source'} disabled={layout === 'inscript'}
            onChange={event => setPassageCollection(event.currentTarget.value === HINDI_INSCRIPT_COLLECTION)}>
            <option value="source">Source questions</option>
            <option value={HINDI_INSCRIPT_COLLECTION}>Original InScript practice</option>
          </select>
        </label>}
        {kind === 'sentences' && <label>Passage length<select value={sentenceLength} onChange={e => setSentenceLength(e.target.value as SentenceLength | '')}>
          <option value="">Any length</option><option value="short">Shortest quarter by grapheme count</option>
          <option value="long">Longest quarter by grapheme count</option>
        </select></label>}
        <label>Timer<select value={timer} onChange={e => setTimer(Number(e.target.value))}><option value={0}>Open practice</option>{[30,60,120].map(n => <option key={n} value={n}>{n} seconds</option>)}</select></label>
        {id === 'hi-Deva' && <label>Layout<select value={layout} onChange={e => setLayout(e.target.value as typeof layout)}><option value="system">System keyboard</option><option value="inscript">InScript</option></select></label>}
      </div>
      <details className={styles.tableDetails}>
        <summary>Typing rules</summary>
        <div className={styles.formRow}>
          <label><input type="checkbox" checked={punctuation} onChange={event => setPunctuation(event.currentTarget.checked)} /> Punctuation</label>
          <label><input type="checkbox" checked={numbers} onChange={event => setNumbers(event.currentTarget.checked)} /> Numbers</label>
          {layout === 'system' && <label><input type="checkbox" checked={symbols} onChange={event => setSymbols(event.currentTarget.checked)} /> Symbols</label>}
          <label><input type="checkbox" checked={requireCorrection} onChange={event => setRequireCorrection(event.currentTarget.checked)} /> Correct a word before advancing</label>
        </div>
        <p className={styles.muted}>{kind === 'words'
          ? 'Punctuation, numbers and symbols add practice characters to the selected vocabulary.'
          : 'Passage filters keep only source passages that already contain the selected characters.'}</p>
        {layout === 'inscript' && <p className={styles.muted}>InScript uses the shipped base and Shift layers. The selection omits source text that needs other characters.</p>}
        <p className={styles.muted}>Scoring uses NFC graphemes. Every five graphemes count as one word-equivalent.</p>
      </details>
      <p className={styles.libraryPreview} lang={id} dir={pack.meta.direction} style={{fontFamily:pack.meta.fontFamily}}>{text || 'No material matches these filters.'}</p>
      <small role="status" className={styles.muted}>{selection.availableCount > 0
        ? selection.availableCount.toLocaleString() + (kind === 'words' ? ' matching forms' : ' matching passages')
          + (kind === 'words' && count > selection.availableCount ? ' · Repeats in this drill' : '')
        : layout === 'inscript' && kind === 'sentences'
          ? 'Switch to the system keyboard for passages with characters outside the InScript layer.'
          : 'Change a filter to find practice material.'}</small>
      {passageSource && <p className={styles.muted}>Original BhashaYantra passages for the browser InScript layout.</p>}
      {text && !validation.valid && <p className={styles.muted}>{validation.error}</p>}
      <div className={styles.formRow}><button className={styles.primary} disabled={!validation.valid} onClick={start}>Start challenge</button>
        <button className={styles.secondary} disabled={selection.availableCount <= 1 && !numbers} onClick={() => setSeed(s => (s + 1) >>> 0)}>Next selection</button></div>
      <details className={styles.tableDetails}><summary>Explore this corpus</summary>
        <p>{pack.entries.length.toLocaleString()} distinct forms · {pack.sentences.length.toLocaleString()} passages</p>
        <p>{pack.provenance.source} · {pack.provenance.license} · {pack.provenance.formOrigin}</p>
        {id !== 'hi-Deva' && <p>Uses your installed system keyboard.</p>}
        <p>Ranks and singletons refer to this source. Complexity bands compare grapheme length, combining marks and occurrence counts within the pack. The corpus does not establish a general language frequency or native-speaker review.</p>
        <p><a href={pack.provenance.attribution} target="_blank" rel="noreferrer">Sources and licences · {CORPUS_VERSION}</a></p>
        <label>Find a word<input type="search" value={query} onChange={e => setQuery(e.target.value)} maxLength={80} /></label>
        {query && <ul>{matches.map(entry => <li key={entry.id}><details>
          <summary><bdi lang={id}>{entry.form}</bdi> · {entry.graphemes} graphemes</summary>
          <dl>
            <dt>Observed occurrences</dt><dd>{entry.count.toLocaleString()}</dd>
            {entry.rank !== null && <><dt>Corpus rank</dt><dd>{entry.rank.toLocaleString()}</dd></>}
            <dt>Complexity band</dt><dd>{bands[entry.band - 1]}</dd>
            {entry.categories.some(tag => !tag.startsWith('Corpus top ')) &&
              <><dt>Tags</dt><dd>{entry.categories.filter(tag => !tag.startsWith('Corpus top ')).join(' · ')}</dd></>}
          </dl>
        </details></li>)}</ul>}
        {query && !matches.length && <p>No matching words in this pack.</p>}
      </details>
    </>}
  </div>;
}
