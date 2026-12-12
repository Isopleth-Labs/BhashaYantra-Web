import { useEffect, useRef, useState } from "react";
import { practiceTime, type analyzePracticeResult } from "@/domain/training/titan-practice";
import type { WordReviewKind } from "@/domain/training/titan-word-analysis";
import type { TypingLanguageCode } from "@/domain/typing/typing-profiles";
import type { PracticeRunConfig } from "./TitanPracticeRun";

const labels: Record<WordReviewKind, string> = {
  correct: "Correct", substitution: "Changed", missing: "Missing word", extra: "Extra word", incomplete: "Unfinished word", unreached: "Unreached",
};
const reasons = { deadline: "Time ended", complete: "Reference completed", finished: "Finished early" } as const;

export function TitanPracticeResult({ config, language, score, transcript, revisions, elapsedMs, reason, onRetry, onBack, onDrill, onUnseen, onAdvance }: {
  readonly config: PracticeRunConfig; readonly language: TypingLanguageCode;
  readonly score: ReturnType<typeof analyzePracticeResult>; readonly elapsedMs: number; readonly reason: keyof typeof reasons;
  readonly transcript: string; readonly revisions: number;
  readonly onRetry: () => void; readonly onBack: () => void; readonly onDrill: (words: readonly string[]) => void;
  readonly onUnseen?: () => void; readonly onAdvance?: () => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  const [chosen, setChosen] = useState(() => new Set(score.review.mistakeWords.slice(0, 40)));
  const [showAll, setShowAll] = useState(false);
  const [limit, setLimit] = useState(30);
  const { review } = score;
  const estimated = review.strategy === "bounded-lookahead";
  const assessed = review.summary.correct + review.summary.substitution + review.summary.missing + review.summary.extra;
  const rows = showAll ? review.rows : review.rows.filter(row => row.kind !== "correct" && row.kind !== "unreached");
  const mastered = estimated ? [] : config.retryWords.filter(word => review.rows.some(row => row.kind === "correct" && row.reference === word) && !review.mistakeWords.includes(word));
  useEffect(() => { title.current?.focus(); }, []);

  function toggle(word: string, checked: boolean) {
    const next = new Set(chosen);
    if (checked && next.size < 40) next.add(word);
    if (!checked) next.delete(word);
    setChosen(next);
  }

  return <section className="titan-panel titan-result">
    <header className="titan-desk-header"><div><h2 ref={title} tabIndex={-1}>Practice result</h2><p>{config.title} · {reasons[reason]}</p></div><strong>{practiceTime(elapsedMs / 1000)}</strong></header>
    <dl className="titan-metrics">
      <div><dt>{estimated ? "Estimated word accuracy" : "Word accuracy"}</dt><dd>{score.accuracy === null ? "—" : `${score.accuracy}%`}</dd></div>
      <div><dt>{estimated ? "Estimated correct practice WPM" : "Correct practice WPM"}</dt><dd>{score.correctWpm ?? "—"}</dd></div>
      <div><dt>Gross practice WPM</dt><dd>{score.grossWpm ?? "—"}</dd></div>
      <div><dt>Committed graphemes</dt><dd>{score.graphemes}</dd></div>
    </dl>
    <p><strong>{estimated ? "Estimated word alignment" : "Exact word alignment"}.</strong> One practice WPM unit is five non-space graphemes. Accuracy is correct words divided by {assessed} assessed words.</p>
    <dl className="titan-word-totals" aria-label="Word counts">
      <div><dt>Correct</dt><dd>{review.summary.correct}</dd></div>
      <div><dt>Substitutions</dt><dd>{review.summary.substitution}</dd></div>
      <div><dt>Omissions</dt><dd>{review.summary.missing}</dd></div>
      <div><dt>Insertions</dt><dd>{review.summary.extra}</dd></div>
      <div><dt>Unfinished</dt><dd>{review.summary.incomplete}</dd></div>
      <div><dt>Unreached</dt><dd>{review.summary.unreached}</dd></div>
    </dl>
    <details><summary>Scoring method and editing activity</summary><p>Practice scoring policy <code>{score.policy}</code>. {revisions} observed revision {revisions === 1 ? "action" : "actions"} from accepted native deletion, undo, redo or virtual-keyboard replacement. {score.codePoints} Unicode code points. The table shows errors present at Finish.</p></details>
    {config.retryWords.length > 0 && !estimated && <p role="status">{mastered.length} of {config.retryWords.length} selected words typed correctly in this drill.</p>}
    <div className="titan-actions">
      <button className="titan-primary" type="button" disabled={estimated || !chosen.size} onClick={() => onDrill([...chosen])}>Practise selected mistakes</button>
      <button type="button" onClick={onRetry}>Retry practice</button>
      {onUnseen && <button type="button" onClick={onUnseen}>Start unseen passage</button>}
      {onAdvance && !estimated && score.accuracy !== null && score.accuracy >= 90 && review.summary.correct >= 5 && <button type="button" onClick={onAdvance}>Next difficulty</button>}
      <button type="button" onClick={onBack}>Back to setup</button>
    </div>
    <details><summary>Passage comparison</summary><div className="titan-transcripts">
      <div><h3>Reference</h3><pre lang={language}>{config.reference}</pre></div>
      <div><h3>Your committed text</h3><pre lang={language}>{transcript || "—"}</pre></div>
    </div></details>
    <section aria-label="Word-level analysis" className="titan-word-review">
      <h3>Word-level analysis</h3>
      <label className="titan-check"><input type="checkbox" checked={showAll} onChange={event => { setShowAll(event.target.checked); setLimit(30); }} /> Show all words</label>
      {estimated && <p>This transcript exceeded the exact alignment budget. Word counts and correct speed are estimates. Mistake drills and progression use exact reviews.</p>}
      {review.characterDetailLimited && <p>Some unusually long words have limited character detail.</p>}
      {rows.length ? <div className="titan-scroll-table"><table>
        <thead><tr><th scope="col">Expected word</th><th scope="col">Typed word</th><th scope="col">Error category</th><th scope="col">Practise</th></tr></thead>
        <tbody>{rows.slice(0, limit).map((row, index) => {
          const canPractise = !estimated && (row.kind === "missing" || row.kind === "substitution") && review.mistakeWords.includes(row.reference);
          return <tr key={index}>
            <td lang={language}>{row.reference || "—"}</td><td lang={language}>{row.typed || "—"}</td>
            <td>{labels[row.kind]}{row.differences.length > 0 && <ul aria-label="Character differences">{row.differences.slice(0, 12).map((difference, at) => <li key={at}>{difference.kind} <span lang={language}>{difference.reference || "∅"} → {difference.typed || "∅"}</span></li>)}</ul>}</td>
            <td>{canPractise && <input type="checkbox" aria-label={`Practise ${row.reference}`} checked={chosen.has(row.reference)}
              disabled={chosen.size >= 40 && !chosen.has(row.reference)} onChange={event => toggle(row.reference, event.target.checked)} />}</td>
          </tr>;
        })}</tbody>
      </table></div> : <p>No word mistakes in the assessed text.</p>}
      {rows.length > limit && <button type="button" onClick={() => setLimit(value => value + 30)}>Show 30 more words</button>}
      {review.spacing.length > 0 && <details><summary>{review.spacing.length} spacing differences</summary>
        <ul>{review.spacing.slice(0, 20).map((item, index) => <li key={index}>Near word {(item.referenceIndex ?? item.typedIndex ?? 0) + 1} · expected {JSON.stringify(item.reference)}, typed {JSON.stringify(item.typed)}</li>)}</ul>
      </details>}
    </section>
  </section>;
}
