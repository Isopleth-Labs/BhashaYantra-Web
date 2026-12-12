import { passageSearchParts } from "@/domain/training/passage-search";

/** Render only React text nodes; passage/query text must never become HTML. */
export function SearchHighlights({ text, query }: { readonly text: string; readonly query: string }) {
  return <>{passageSearchParts(text, query).map((part, index) => part.match
    ? <mark className="passage-search-match" key={index}>{part.text}</mark>
    : <span key={index}>{part.text}</span>)}</>;
}
