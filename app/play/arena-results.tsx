'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { segmentText, sessionWords, type TypingConfig, type TypingSession } from './typing-engine';
import type { HistoryRecord } from './typing-storage';
import { compareFinalWords, summarizeFinalPatterns, summarizeTimeline, type ArenaTimelineDatum } from './arena-result-data';
import shared from './arena.module.css';
import styles from './arena-outcomes.module.css';

const number = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 });

export function displayMetric(value: number | null | undefined, suffix = '') {
  return value == null ? '—' : number.format(value) + suffix;
}

function languageName(id: string) {
  if (id === 'english' || id === 'hindi') return id === 'english' ? 'English' : 'Hindi';
  return new Intl.DisplayNames('en', { type: 'language' }).of(id) ?? id;
}

function sameRules(record: HistoryRecord, config: TypingConfig, session: TypingSession) {
  const prior = record.config;
  return record.policy === session.result?.policy && record.soloRules?.space === session.soloRules?.space
    && record.soloRules?.correction === session.soloRules?.correction && record.measuredValid && record.reason !== 'failed' && record.reason !== 'manual'
    && prior?.mode === config.mode && prior.language === config.language
    && ['time', 'words'].includes(config.mode) && prior.durationSeconds === config.durationSeconds
    && prior.wordCount === config.wordCount && prior.numbers === config.numbers && prior.punctuation === config.punctuation
    && prior.difficulty === config.difficulty && prior.stopOnError === config.stopOnError && prior.quickEnd === config.quickEnd;
}

function Timeline({ points, history = false }: { points: readonly ArenaTimelineDatum[]; history?: boolean }) {
  if (!points.length) return null;
  const buckets = summarizeTimeline(points);
  const peak = Math.max(1, ...buckets.map(point => Math.max(point.rawWpm, point.wpm ?? 0)));
  const hasCorrectScores = points.some(point => point.wpm !== null);
  const hasErrors = !history && hasCorrectScores && points.some(point => point.errors > 0);
  const height = (value: number) => (value / peak * 100) + '%';
  const label = (start: number, end: number) => history ? displayMetric(end) : displayMetric(start) + '–' + displayMetric(end) + ' s';
  return <figure className={styles.timeline}>
    <figcaption>
      <strong>{history ? 'Recent attempts' : 'Speed over time'}</strong>
      <span className={styles.legend}>
        {hasCorrectScores && <span><i className={styles.correctSwatch} />Correct WPM</span>}
        <span><i className={styles.rawSwatch} />Raw WPM</span>
        {hasErrors && <span><i className={styles.errorSwatch} />Errors</span>}
      </span>
    </figcaption>
    <div className={styles.timelinePlot} aria-hidden="true">
      <div className={styles.timelineGrid}><span>{displayMetric(peak)}</span><span>{displayMetric(peak / 2)}</span><span>0</span></div>
      <div className={styles.chart}>
        {buckets.map(point => <div className={styles.bar} key={point.end}
          style={{ flexGrow: point.end - point.start }}
          title={label(point.start, point.end) + ' · ' + displayMetric(point.rawWpm, ' raw WPM')}>
          <span className={styles.rawBar} style={{ height: height(point.rawWpm) }} />
          {point.wpm !== null && <span className={styles.correctBar} style={{ height: height(point.wpm) }} />}
          {hasErrors && point.errors > 0 && <i className={styles.errorMark} />}
        </div>)}
      </div>
    </div>
    {!history && <div className={styles.axisLabels} aria-hidden="true">
      <span>{displayMetric(buckets[0]?.start, ' s')}</span><span>{displayMetric(buckets.at(-1)?.end, ' s')}</span>
    </div>}
    <details className={styles.disclosure}>
      <summary>{history ? 'Speed by attempt' : 'Timeline data'}</summary>
      <div className={shared.tableScroll}><table>
        <thead><tr><th scope="col">{history ? 'Attempt' : 'Interval'}</th>{hasCorrectScores && <th scope="col">Correct WPM</th>}
          <th scope="col">Raw WPM</th>{hasErrors && <th scope="col">Errors</th>}</tr></thead>
        <tbody>{buckets.map(point => <tr key={point.end}><th scope="row">{label(point.start, point.end)}</th>
          {hasCorrectScores && <td>{displayMetric(point.wpm)}</td>}<td>{displayMetric(point.rawWpm)}</td>
          {hasErrors && <td>{point.errors}</td>}</tr>)}</tbody>
      </table></div>
      {buckets.length < points.length && <p>Grouped rows average the recorded rates over each interval and sum its errors.</p>}
    </details>
  </figure>;
}

export function ArenaResults({ session, history, onRetry, onNew, onMistakes, onPersonalGhost }: {
  session: TypingSession; history: readonly HistoryRecord[]; onRetry: () => void; onNew: () => void;
  onMistakes: (words: readonly string[]) => void;
  onPersonalGhost?: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  useEffect(() => { heading.current?.focus(); }, []);
  const words = useMemo(() => session.prompt ? compareFinalWords(session.prompt, session.text, session.config.mode === 'time') : null, [session]);
  const patterns = useMemo(() => session.prompt
    ? summarizeFinalPatterns(session.promptGraphemes, sessionWords(session)?.targetFeedback() ?? segmentText(session.text)) : null, [session]);
  const outcome = session.result;
  if (!outcome) return null;
  const personalBest = history.reduce<number | null>((best, item) =>
    !session.challenge && sameRules(item, session.config, session) && item.wpm !== null ? Math.max(best ?? 0, item.wpm) : best, null);
  const comparison = personalBest !== null && outcome.reason !== 'failed' && outcome.reason !== 'manual' && outcome.measuredValid
    && outcome.wpm !== null ? outcome.wpm - personalBest : null;
  const zen = outcome.mode === 'zen';
  const elapsedMinutes = outcome.elapsedMs / 60000;
  const locale = session.challenge?.pack ?? (outcome.language === 'hindi' ? 'hi' : 'en');
  const wordRate = elapsedMinutes > 0 && typeof Intl.Segmenter === 'function'
    ? Array.from(new Intl.Segmenter(locale, { granularity: 'word' }).segment(session.text)).filter(part => part.isWordLike).length / elapsedMinutes
    : null;
  const label = outcome.reason === 'failed' ? 'Difficulty rule ended the test' : 'Practice complete';
  const timeline = zen ? outcome.timeline.map(point => ({ ...point, wpm: null })) : outcome.timeline;
  return <section className={styles.result} aria-labelledby={titleId} data-arena-view="results">
    <header className={styles.resultHeader}>
      <div><h2 id={titleId} tabIndex={-1} ref={heading}>{label}</h2>
        <p>{languageName(outcome.language)} · {session.challenge?.title ?? outcome.mode}</p></div>
      <div className={styles.actions}>
        <button className={shared.secondary} onClick={onRetry}>Retry same passage</button>
        <button className={shared.primary} onClick={onNew}>New test</button>
      </div>
    </header>
    <dl className={styles.scoreRow}>
      <div className={styles.mainScore}><dt>{zen ? 'Raw WPM' : 'Correct WPM'}</dt><dd>{displayMetric(zen ? outcome.rawWpm : outcome.wpm)}</dd></div>
      {!zen && <><div><dt>Accuracy</dt><dd>{displayMetric(outcome.accuracy, '%')}</dd></div>
        <div><dt>Raw WPM</dt><dd>{displayMetric(outcome.rawWpm)}</dd></div></>}
      <div><dt>Consistency</dt><dd>{displayMetric(outcome.consistency, '%')}</dd></div>
      <div><dt>Duration</dt><dd>{displayMetric(outcome.elapsedMs / 1000, ' s')}</dd></div>
    </dl>
    {!outcome.measuredValid && <p className={shared.notice}>Practice only · {outcome.invalidReasons.map(reason => reason === 'mapped-key-edits'
      ? 'InScript component key edits are excluded from personal bests' : reason.replaceAll('-', ' ')).join(', ')}</p>}
    <Timeline points={timeline} />
    <details className={styles.disclosure}><summary>Scoring and character breakdown</summary>
      <dl className={styles.breakdown}>
        <div><dt>Committed grapheme attempts</dt><dd>{outcome.insertionAttempts}</dd></div>
        <div><dt>Final graphemes per minute</dt><dd>{elapsedMinutes > 0 ? displayMetric(outcome.typedGraphemes / elapsedMinutes) : '—'}</dd></div>
        <div><dt>Word-like segments per minute</dt><dd>{displayMetric(wordRate)}</dd></div>
        {!zen && <>
          <div><dt>Incorrect grapheme attempts</dt><dd>{outcome.insertionAttempts - outcome.correctInsertionAttempts}</dd></div>
          <div><dt>Correct positions</dt><dd>{outcome.characters.correct}</dd></div>
          <div><dt>Incorrect positions</dt><dd>{outcome.characters.incorrect}</dd></div>
          <div><dt>Extra graphemes</dt><dd>{outcome.characters.extra}</dd></div>
          {outcome.mode !== 'time' && <div><dt>Unentered graphemes</dt><dd>{outcome.characters.missed}</dd></div>}
        </>}
        {personalBest !== null && <div><dt>Previous comparable best</dt><dd>{displayMetric(personalBest, ' WPM')}</dd></div>}
        {comparison !== null && <div><dt>Difference from best</dt><dd>{comparison > 0 ? '+' : ''}{displayMetric(comparison, ' WPM')}</dd></div>}
      </dl>
      <p>Five graphemes equal one word equivalent. Raw speed counts committed insertions and replacements. Consistency describes variation in sampled raw speed and requires at least five full seconds.</p>
      {zen ? <p>Free typing measures pace and time.</p>
        : <p>Correct speed uses matching positions in the final buffer. Accuracy divides correct grapheme attempts by all grapheme attempts. The timeline shows correct-attempt speed, which can differ from the final score. Word-like segments include unfinished words.</p>}
    </details>
    {words && <details className={styles.disclosure}><summary>Word review and mistake practice</summary>
      <p>Words are compared by position after splitting at whitespace, which keeps these diagnostics separate from the grapheme score.</p>
      <dl className={styles.breakdown}>
        <div><dt>Matching words</dt><dd>{words.matching}</dd></div>
        <div><dt>Mismatched words</dt><dd>{words.mismatching}</dd></div>
        <div><dt>Extra words</dt><dd>{words.extra}</dd></div>
        {words.unentered !== null && <div><dt>Unentered words</dt><dd>{words.unentered}</dd></div>}
      </dl>
      {patterns && patterns.singles.length > 0 && <div className={styles.patternGroups}>
        <div><h3>Grapheme mismatches</h3>
          <ul className={styles.weakKeys}>
            {patterns.singles.map(([text, count]) => <li key={text}><bdi lang={locale}>{text}</bdi> <small>×{count}</small></li>)}
          </ul>
        </div>
        {patterns.pairs.length > 0 && <div><h3>Repeated grapheme pairs</h3>
          <ul className={styles.weakKeys}>
            {patterns.pairs.map(([text, count]) => <li key={text}><bdi lang={locale}>{text}</bdi> <small>×{count}</small></li>)}
          </ul>
        </div>}
      </div>}
      {patterns && patterns.singles.length > 0 && <p>Patterns describe the final response at its recorded positions. An omission or insertion can shift later positions.</p>}
      {words.practice.length > 0 && <button className={shared.secondary} onClick={() => onMistakes(words.practice)}>Practise missed words</button>}
    </details>}
    {onPersonalGhost && <details className={styles.disclosure}><summary>Personal Ghost</summary>
      <p>Compare your pace with a recorded eligible Words test from this browser.</p>
      <button className={shared.secondary} onClick={onPersonalGhost}>Race your ghost</button>
    </details>}
  </section>;
}

export function ArenaHistory({ records }: { records: readonly HistoryRecord[] }) {
  const [language, setLanguage] = useState('all');
  const [mode, setMode] = useState('all');
  const filtered = records.filter(record => (language === 'all' || record.language === language) && (mode === 'all' || record.mode === mode));
  const showTrend = language !== 'all' && mode !== 'all' && (language === 'english' || language === 'hindi');
  const average = (select: (record: HistoryRecord) => number | null) => {
    const values = filtered.slice(0, 10).map(select).filter((value): value is number => value !== null);
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  };
  return <>
    <p className={shared.muted}>Results are saved on this browser.</p>
    <div className={shared.formRow}>
      <label>History language <select value={language} onChange={e => setLanguage(e.currentTarget.value)}>
        <option value="all">All</option>{Array.from(new Set(['english', 'hindi', ...records.map(record => record.language)])).map(id => <option key={id} value={id}>{languageName(id)}</option>)}
      </select></label>
      <label>History mode <select value={mode} onChange={e => setMode(e.currentTarget.value)}>
        <option value="all">All</option>{['time', 'words', 'quote', 'zen', 'custom'].map(value => <option key={value}>{value}</option>)}
      </select></label>
    </div>
    {filtered.length ? <>
      {showTrend && <>
        <dl className={styles.breakdown}>
          <div><dt>Recent average speed</dt><dd>{displayMetric(average(record => mode === 'zen' ? record.rawWpm : record.wpm), ' WPM')}</dd></div>
          {mode !== 'zen' && <div><dt>Recent average accuracy</dt><dd>{displayMetric(average(record => record.accuracy), '%')}</dd></div>}
        </dl>
        <Timeline history points={filtered.slice(0, 12).reverse().map((record, index) => ({
          second: index + 1, wpm: record.wpm, rawWpm: record.rawWpm, errors: 0,
        }))} />
      </>}
      <div className={shared.tableScroll}><table>
        <thead><tr><th scope="col">Date</th><th scope="col">Language</th><th scope="col">Mode</th><th scope="col">Correct WPM</th>
          {mode === 'zen' && <th scope="col">Raw WPM</th>}<th scope="col">Accuracy</th></tr></thead>
        <tbody>{filtered.map(record => <tr key={record.id}>
          <td>{new Date(record.dateISO).toLocaleDateString()}</td><td>{languageName(record.language)}</td><td>{record.mode}</td>
          <td>{displayMetric(record.wpm)}</td>{mode === 'zen' && <td>{displayMetric(record.rawWpm)}</td>}<td>{displayMetric(record.accuracy, '%')}</td>
        </tr>)}</tbody>
      </table></div>
    </> : <p>No practice results for this selection.</p>}
  </>;
}
