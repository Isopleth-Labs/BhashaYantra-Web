import { getExamPaperSourceInventory } from "@/domain/training/exam-paper-sources";

export function ExamPaperSources({ profileId }: { readonly profileId: string }) {
  const inventory = getExamPaperSourceInventory(profileId);
  if (!inventory) return null;
  return <section className="exam-paper-sources" aria-labelledby="exam-paper-sources-heading">
    <h3 id="exam-paper-sources-heading">Official sources and paper availability</h3>
    <p><strong>Authenticated typing-paper PDFs: {inventory.authenticPaperCount} located.</strong> Original local passages below are not past examination papers.</p>
    <p>{inventory.limitation}</p>
    <ul>{inventory.sources.map(source => <li key={source.id}>
      <a href={source.url} target="_blank" rel="noreferrer">{source.title} ↗</a>
      <small>{source.kind.replaceAll("-", " ")} · {source.availability} · {source.recruitmentCycle}</small>
      <p>{source.note}</p>
    </li>)}</ul>
  </section>;
}
