import { BookOpen, FileUp, Pencil, Plus, Save, Search, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { boundWorkspaceText, CUSTOM_PASSAGE_LIMIT } from "@/application/workspace-input";
import { getBrowserStorageWarning, subscribeStorageWarning } from "@/data/browser-storage";
import { LocalPrivatePassagesRepository } from "@/data/repositories/local-private-passages-repository";
import { MAX_PRIVATE_PASSAGES, normalizePrivatePassageDraft, normalizePrivatePassageText, PRIVATE_PASSAGE_TITLE_LIMIT, privatePassageFileError, type PrivatePassage } from "@/domain/training/private-passage-library";
import { TYPING_LAYOUT_PROFILES, type ReadyTypingLayoutId } from "@/domain/typing/typing-profiles";
import { passageSearchExcerpt, searchPassages } from "@/domain/training/passage-search";
import { SearchHighlights } from "./SearchHighlights";
import "./private-passage-library.css";
import "./passage-search.css";

export interface PrivatePassageSelection {
  readonly id: string;
  readonly title: string;
  readonly text: string;
  readonly layoutId: ReadyTypingLayoutId;
}

interface PrivatePassageLibraryProps {
  readonly currentLayout: ReadyTypingLayoutId;
  readonly onUse: (passage: PrivatePassageSelection) => void;
  readonly sessionReference?: { readonly title: string; readonly text: string };
}

export function PrivatePassageLibrary(props: PrivatePassageLibraryProps) {
  return <PrivatePassageLibrarySession key={props.currentLayout} {...props} />;
}

function PrivatePassageLibrarySession({ currentLayout, onUse, sessionReference }: PrivatePassageLibraryProps) {
  const repository = useMemo(() => new LocalPrivatePassagesRepository(), []);
  const [collection, setCollection] = useState(() => repository.list());
  const [editingId, setEditingId] = useState<string | null | undefined>();
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [editorBaseline, setEditorBaseline] = useState({ title: "", text: "" });
  const [query, setQuery] = useState("");
  const [pendingDelete, setPendingDelete] = useState<PrivatePassage | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [importing, setImporting] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const searchResults = useRef<HTMLDivElement>(null);
  const deleteCancel = useRef<HTMLButtonElement>(null);
  const importEpoch = useRef(0);
  const browserWarning = useSyncExternalStore(subscribeStorageWarning, getBrowserStorageWarning, () => null);
  const layoutName = TYPING_LAYOUT_PROFILES.find(layout => layout.id === currentLayout)?.name ?? currentLayout;
  const currentPassages = collection.passages.filter(passage => passage.layoutId === currentLayout);
  const visible = searchPassages(currentPassages.map(passage => ({ value: passage, title: passage.title, text: passage.text })), query).map(match => match.value);
  const editorOpen = editingId !== undefined;
  const dirty = editorOpen && (title !== editorBaseline.title || text !== editorBaseline.text);
  const hasSessionReference = Boolean(sessionReference?.text.trim());

  useEffect(() => () => { importEpoch.current++; }, []);
  useEffect(() => { if (pendingDelete) deleteCancel.current?.focus(); }, [pendingDelete]);

  function openEditor(passage?: PrivatePassage) {
    importEpoch.current++;
    setImporting(false); setError(""); setMessage("");
    setEditingId(passage?.id ?? null); setTitle(passage?.title ?? ""); setText(passage?.text ?? "");
    setEditorBaseline({ title: passage?.title ?? "", text: passage?.text ?? "" });
    window.requestAnimationFrame(() => titleInput.current?.focus());
  }

  function closeEditor() {
    importEpoch.current++;
    setEditingId(undefined); setTitle(""); setText(""); setError(""); setImporting(false);
    setEditorBaseline({ title: "", text: "" });
  }

  function save() {
    setError(""); setMessage("");
    try {
      const draft = normalizePrivatePassageDraft({ title, text, layoutId: currentLayout });
      const previousIds = new Set(collection.passages.map(passage => passage.id));
      const next = editingId ? repository.update(editingId, draft) : repository.create(draft);
      setCollection(next); setTitle(draft.title); setText(draft.text);
      setEditorBaseline({ title: draft.title, text: draft.text });
      setEditingId(editingId ?? next.passages.find(passage => !previousIds.has(passage.id))?.id ?? null);
      if (next.persisted) setMessage("Saved locally for this layout. You can reopen it from this library.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "The passage could not be saved. Your draft is still here."); }
  }

  function copySessionReference() {
    if (!sessionReference?.text.trim() || dirty || importing) return;
    try {
      const copied = normalizePrivatePassageDraft({
        title: boundWorkspaceText(sessionReference.title.trim(), PRIVATE_PASSAGE_TITLE_LIMIT) || "Session practice",
        text: boundWorkspaceText(sessionReference.text, CUSTOM_PASSAGE_LIMIT),
        layoutId: currentLayout,
      });
      openEditor();
      setTitle(copied.title); setText(copied.text);
      setMessage(sessionReference.text.length > CUSTOM_PASSAGE_LIMIT
        ? `The first ${CUSTOM_PASSAGE_LIMIT.toLocaleString()} characters were copied into a new unsaved draft. Review and save explicitly to keep it.`
        : "Session reference copied into a new unsaved draft. Review and save explicitly to keep it.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "This reference could not be copied. Your existing draft is unchanged."); }
  }

  function useDraft() {
    setError("");
    try {
      const draft = normalizePrivatePassageDraft({ title, text, layoutId: currentLayout });
      onUse({ ...draft, id: editingId ?? "unsaved-private-passage" });
      setMessage("Private practice draft loaded. This is diagnostic practice, not an official paper.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Check the passage before using it."); }
  }

  async function importFile(file: File | undefined) {
    if (!file) return;
    const issue = privatePassageFileError(file);
    if (issue) { setError(issue); return; }
    const epoch = ++importEpoch.current;
    setImporting(true); setError(""); setMessage("");
    try {
      const bytes = await file.arrayBuffer();
      if (epoch !== importEpoch.current) return;
      const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      const passage = normalizePrivatePassageText(decoded);
      const importedTitle = boundWorkspaceText(file.name.replace(/\.txt$/iu, "").replace(/[\p{Cc}\u202A-\u202E\u2066-\u2069]/gu, "").trim(), PRIVATE_PASSAGE_TITLE_LIMIT) || "Imported passage";
      setText(passage); if (!title.trim()) setTitle(importedTitle);
      setMessage("Text imported into this draft only. Review it, then choose Save or Use draft.");
    } catch {
      if (epoch === importEpoch.current) setError(`The file must contain valid UTF-8 text with 1–${CUSTOM_PASSAGE_LIMIT.toLocaleString()} characters and no unsafe control characters. Your previous draft is unchanged.`);
    } finally { if (epoch === importEpoch.current) setImporting(false); }
  }

  function remove() {
    if (!pendingDelete) return;
    try {
      const next = repository.remove(pendingDelete.id);
      setCollection(next);
      if (editingId === pendingDelete.id) closeEditor();
      setPendingDelete(null); setError("");
      setMessage(next.persisted ? "Passage removed from this local library." : "Passage removed for this tab only; saved storage could not be updated.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "The passage could not be removed."); }
  }

  return <section className="private-passage-library" aria-labelledby="private-library-title">
    <header className="private-library-heading"><div><span className="private-library-eyebrow">Your own material</span><h2 id="private-library-title">Private passage library</h2><p>Save only the text you choose. Passages stay in this browser’s selected account and are included in your manual user-data backup.</p></div><Button variant="outline" size="sm" onClick={() => openEditor()} disabled={importing}><Plus aria-hidden="true" /> Add passage</Button></header>
    <p className="private-library-layout">{layoutName} · {currentPassages.length} saved for this layout · {collection.passages.length}/{MAX_PRIVATE_PASSAGES} total</p>
    {hasSessionReference && <div className="private-library-session-copy"><Button variant="outline" size="sm" onClick={copySessionReference} disabled={dirty || importing} aria-describedby={dirty ? "private-draft-copy-help" : undefined}><Plus aria-hidden="true" /> Copy session reference to new draft</Button>{dirty && <p id="private-draft-copy-help">Save or cancel the open draft before copying the session reference.</p>}</div>}
    {(collection.issue || browserWarning) && <p className="private-library-warning" role="alert">{collection.issue ?? browserWarning}</p>}
    {error && <p className="private-library-warning" role="alert">{error}</p>}
    {message && <p className="private-library-status" role="status">{message}</p>}
    {editorOpen && <div className="private-library-editor">
      <div className="private-library-editor-heading"><h3>{editingId ? "Edit your passage" : "New private passage"}</h3><Button variant="ghost" size="sm" onClick={closeEditor} aria-label="Close private passage editor"><X aria-hidden="true" /></Button></div>
      <label>Passage title<input ref={titleInput} value={title} disabled={importing} maxLength={PRIVATE_PASSAGE_TITLE_LIMIT * 2} onChange={event => setTitle(event.target.value)} placeholder="A title you will recognise" /></label>
      <label>Unicode passage<textarea value={text} disabled={importing} maxLength={CUSTOM_PASSAGE_LIMIT} rows={7} onChange={event => setText(boundWorkspaceText(event.target.value, CUSTOM_PASSAGE_LIMIT))} spellCheck={false} placeholder="Type or import your own text. Nothing saves automatically." /></label>
      <p className="private-library-meta">{Array.from(text).length.toLocaleString()} / {CUSTOM_PASSAGE_LIMIT.toLocaleString()} characters · Private diagnostic practice</p>
      <input ref={fileInput} className="private-library-file" type="file" accept=".txt,text/plain" aria-label="Import a private text passage" onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; void importFile(file); }} />
      <div className="private-library-actions"><Button variant="outline" size="sm" disabled={importing} onClick={() => fileInput.current?.click()}><FileUp aria-hidden="true" />{importing ? "Reading file…" : "Import .txt"}</Button><Button size="sm" disabled={importing} onClick={save}><Save aria-hidden="true" />{editingId ? "Save changes" : "Save passage"}</Button><Button variant="outline" size="sm" disabled={importing} onClick={useDraft}><BookOpen aria-hidden="true" /> Use draft</Button><Button variant="ghost" size="sm" onClick={closeEditor}>Cancel draft</Button></div>
    </div>}
    {currentPassages.length > 0 && <div className="passage-search-field">
      <label htmlFor="private-passage-query">Find a saved passage</label>
      <div className="passage-search-input"><Search aria-hidden="true" /><input ref={searchInput} id="private-passage-query" type="search" value={query} maxLength={256} aria-controls="private-search-results" aria-describedby="private-search-help" onChange={event => setQuery(event.target.value)} onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === "Escape") { event.preventDefault(); setQuery(""); }
        else if (event.key === "ArrowDown" && visible.length) { event.preventDefault(); searchResults.current?.querySelector<HTMLButtonElement>("button")?.focus(); }
      }} placeholder="Search saved titles or words in your passages…" />{query && <button type="button" aria-label="Clear private passage search" onClick={() => { setQuery(""); searchInput.current?.focus(); }}><X aria-hidden="true" /></button>}</div>
      <p id="private-search-help">Search stays in this tab. Up to 16 words; all must match · ↓ moves to results · Esc clears search.</p>
      <p className="passage-search-summary" role="status" aria-live="polite" aria-atomic="true">{visible.length} of {currentPassages.length} saved passages{query.trim() ? ` matching “${query.trim()}”` : " for this layout"}</p>
    </div>}
    <div ref={searchResults} id="private-search-results" className="private-library-list" onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); searchInput.current?.focus(); } }}>{visible.map(passage => <article className="private-library-item" key={passage.id}><div><h3><SearchHighlights text={passage.title} query={query} /></h3><p>{passage.text.trim().split(/\s+/u).length} words · {Array.from(passage.text).length.toLocaleString()} characters</p>{query.trim() && <p className="passage-search-excerpt"><SearchHighlights text={passageSearchExcerpt(passage.text, query)} query={query} /></p>}</div><div className="private-library-actions"><Button variant="outline" size="sm" onClick={() => { onUse(passage); setMessage("Saved passage loaded for private diagnostic practice."); }} aria-label={`Use ${passage.title}`}><BookOpen aria-hidden="true" /> Use</Button><Button variant="ghost" size="sm" onClick={() => openEditor(passage)} aria-label={`Edit ${passage.title}`}><Pencil aria-hidden="true" /> Edit</Button><Button variant="ghost" size="sm" onClick={() => setPendingDelete(passage)} aria-label={`Remove ${passage.title}`}><Trash2 aria-hidden="true" /> Remove</Button></div></article>)}</div>
    {!currentPassages.length && <p className="private-library-empty">No saved passages for this layout. Add your own text for a focused practice run.</p>}
    {currentPassages.length > 0 && !visible.length && <div className="passage-search-empty"><strong>No saved passages match</strong><p>Try fewer words. Only passages saved for {layoutName} are searched.</p><Button variant="outline" size="sm" onClick={() => { setQuery(""); searchInput.current?.focus(); }}>Clear search</Button></div>}
    {pendingDelete && <div className="private-library-confirm" role="group" aria-label="Remove saved passage confirmation" onKeyDown={event => { if (event.key === "Escape") setPendingDelete(null); }}><p>Remove “{pendingDelete.title}” from this local library? This does not delete your result summaries.</p><div className="private-library-actions"><Button ref={deleteCancel} variant="outline" size="sm" onClick={() => setPendingDelete(null)}>Keep passage</Button><Button variant="danger" size="sm" onClick={remove}>Confirm remove</Button></div></div>}
  </section>;
}
