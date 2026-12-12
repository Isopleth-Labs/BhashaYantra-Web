import { CalendarDays, Check, FileText, Printer, Search, X } from "lucide-react";
import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { examPaperSearchEntry, type ExamPaper, type ExamPaperDifficulty, type ExamPaperLength, type ExamPaperTopic } from "@/domain/training/exam-paper-catalog";
import { passageSearchExcerpt, searchPassages } from "@/domain/training/passage-search";
import { getDailyPracticePaper } from "@/domain/training/practice-tools";
import { Button } from "@/components/ui/button";
import { SearchHighlights } from "./SearchHighlights";
import "./passage-search.css";

interface ExamPaperLibraryProps {
  readonly papers: readonly ExamPaper[];
  readonly selectedId: string;
  readonly onSelect: (paper: ExamPaper) => void;
  readonly completedIds?: ReadonlySet<string>;
  readonly onPrint?: (papers: readonly ExamPaper[]) => void;
}

export function ExamPaperLibrary({ papers, selectedId, onSelect, completedIds, onPrint }: ExamPaperLibraryProps) {
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState<ExamPaperTopic | "all">("all");
  const [length, setLength] = useState<ExamPaperLength | "all">("all");
  const [difficulty, setDifficulty] = useState<ExamPaperDifficulty | "all">("all");
  const [progress, setProgress] = useState("all");
  const [selectionMessage, setSelectionMessage] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const topics = useMemo(() => [...new Map(papers.map(paper => [paper.topic, paper.topicLabel])).entries()], [papers]);
  const now = new Date();
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const daily = getDailyPracticePaper(papers, day);
  const matches = useMemo(() => searchPassages(papers.map(examPaperSearchEntry), query), [papers, query]);
  const filtered = matches.map(match => match.value).filter(paper => (topic === "all" || paper.topic === topic) && (length === "all" || paper.length === length)
    && (difficulty === "all" || paper.difficulty === difficulty)
    && (progress === "all" || Boolean(completedIds?.has(paper.id)) === (progress === "practised")));
  const hasFilters = Boolean(query || topic !== "all" || length !== "all" || difficulty !== "all" || progress !== "all");

  function resetFilters() {
    setQuery(""); setTopic("all"); setLength("all"); setDifficulty("all"); setProgress("all");
    setSelectionMessage("");
  }

  function select(paper: ExamPaper) {
    onSelect(paper);
    setSelectionMessage(`Selected ${paper.title}. Open the session when you are ready.`);
  }

  function searchKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "ArrowDown" && filtered.length) {
      event.preventDefault(); results.current?.querySelector<HTMLButtonElement>(".paper-choice")?.focus();
    } else if (event.key === "Enter" && filtered[0]) {
      event.preventDefault(); select(filtered[0]);
    } else if (event.key === "Escape") {
      event.preventDefault(); setQuery(""); setSelectionMessage("");
    }
  }

  function resultKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") { event.preventDefault(); searchInput.current?.focus(); return; }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(".paper-choice"));
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    event.preventDefault();
    if (event.key === "ArrowUp" && index === 0) searchInput.current?.focus();
    else buttons[Math.min(buttons.length - 1, index + (event.key === "ArrowDown" ? 1 : -1))]?.focus();
  }
  return <section className="exam-paper-library" aria-labelledby="paper-library-title">
    <div className="paper-library-title"><div><h2 id="paper-library-title">Choose your paper</h2><p>Original passages with stable IDs. Short drills build accuracy; extended papers build endurance.</p></div><span>{filtered.length} / {papers.length} sets</span></div>
    <div className="paper-library-actions">{daily && <Button variant="outline" size="sm" onClick={() => { resetFilters(); select(daily); }}><CalendarDays /> Today’s practice · {daily.topicLabel}</Button>}{onPrint && <Button variant="outline" size="sm" disabled={!filtered.length} onClick={() => onPrint(filtered.slice(0, 16))}><Printer /> Preview / print {filtered.length === 1 ? "sheet" : `${Math.min(16, filtered.length)} sheets`}</Button>}<span>Daily rotation from our original practice collection</span></div>
    <div className="passage-search-field">
      <label htmlFor="paper-query">Find a practice paper</label>
      <div className="passage-search-input"><Search aria-hidden="true" /><input ref={searchInput} id="paper-query" type="search" aria-controls="paper-search-results" aria-describedby="paper-search-help" value={query} maxLength={256} onChange={event => { setQuery(event.target.value); setSelectionMessage(""); }} onKeyDown={searchKey} placeholder="Search a title, topic, paper ID or words in the passage…" />{query && <button type="button" aria-label="Clear paper search" onClick={() => { setQuery(""); setSelectionMessage(""); searchInput.current?.focus(); }}><X aria-hidden="true" /></button>}</div>
      <p id="paper-search-help">Up to 16 search words; all must match. Enter selects the first result · ↓ browses results · Esc clears search.</p>
    </div>
    <div className="paper-library-filters">
      <label>Topic<select value={topic} onChange={event => setTopic(event.target.value as ExamPaperTopic | "all")}><option value="all">All topics</option>{topics.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <label>Paper length<select value={length} onChange={event => setLength(event.target.value as ExamPaperLength | "all")}><option value="all">All lengths</option><option value="short">Short drill</option><option value="full">Extended paper</option></select></label>
      <label>Difficulty<select value={difficulty} onChange={event => setDifficulty(event.target.value as ExamPaperDifficulty | "all")}><option value="all">All levels</option><option value="foundation">Foundation</option><option value="standard">Standard</option><option value="advanced">Advanced</option></select></label>
      <label>Local progress<select value={progress} onChange={event => setProgress(event.target.value)}><option value="all">All sets</option><option value="new">Not practised</option><option value="practised">Practised</option></select></label>
    </div>
    <div className="passage-search-summary"><span role="status" aria-live="polite" aria-atomic="true">{filtered.length} {filtered.length === 1 ? "paper" : "papers"}{query.trim() ? ` matching “${query.trim()}”` : " available"}{query.trim() && filtered.length > 0 ? " · best title matches first" : ""}</span>{hasFilters && <Button variant="ghost" size="sm" onClick={() => { resetFilters(); searchInput.current?.focus(); }}>Reset search & filters</Button>}</div>
    <div ref={results} id="paper-search-results" className="paper-library-grid" role="group" aria-label="Matching practice papers" onKeyDown={resultKey}>
      {filtered.map(paper => <button type="button" key={paper.id} aria-pressed={selectedId === paper.id} className={`paper-choice ${selectedId === paper.id ? "selected" : ""}`} onClick={() => select(paper)}>
        <FileText aria-hidden="true" /><span className="paper-choice-copy"><strong><SearchHighlights text={paper.title} query={query} /></strong><small>{paper.wordCount} words · {paper.difficulty} · <SearchHighlights text={paper.referenceCycle} query={query} /></small>{query.trim() && <span className="passage-search-excerpt"><SearchHighlights text={passageSearchExcerpt(paper.text, query)} query={query} /></span>}<small className="paper-search-id"><SearchHighlights text={paper.id} query={query} /></small></span><span className="paper-choice-origin"><span>{completedIds?.has(paper.id) ? "Practised locally" : "Original"}</span><span className="paper-choice-indicator" aria-hidden="true">{selectedId === paper.id && <Check />}</span></span>
      </button>)}
    </div>
    {!filtered.length && <div className="passage-search-empty"><Search aria-hidden="true" /><strong>No papers match this combination</strong><p>Try fewer words or reset the filters. Search covers this exam pattern’s original papers.</p><Button variant="outline" size="sm" onClick={() => { resetFilters(); searchInput.current?.focus(); }}>Show all papers</Button></div>}
    {selectionMessage && <p className="paper-library-note" role="status">{selectionMessage}</p>}
    {filtered.length > 0 && !filtered.some(paper => paper.id === selectedId) && <p className="paper-library-note">Your selected paper is outside these results. Select a result to change it.</p>}
    <p className="paper-library-note">These options share an independently authored topic corpus. They are not authentic previous-year papers or copied TypingWale material.</p>
  </section>;
}
