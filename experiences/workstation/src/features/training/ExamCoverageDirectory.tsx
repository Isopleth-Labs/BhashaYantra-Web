import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { EXAM_COVERAGE, getExamCoverageSummary } from "@/domain/training/exam-coverage";
import { EXAM_PROFILES } from "@/domain/training/exam-profiles";

const labels = {
  "source-linked-partial": "Source-linked partial practice",
  "needs-primary-review": "More primary evidence needed",
  "native-module-unavailable": "Native / complete module unavailable",
  "local-practice": "Local diagnostic",
} as const;

export function ExamCoverageDirectory({ language, onSelect }: {
  readonly language: "en" | "hi";
  readonly onSelect: (profileId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const summary = getExamCoverageSummary();
  const entries = useMemo(() => EXAM_COVERAGE.filter(entry => `${entry.title} ${entry.category}`.toLocaleLowerCase("en").includes(query.trim().toLocaleLowerCase("en"))), [query]);
  return <details className="exam-coverage-directory">
    <summary>Exam coverage · {summary.mappedProfileCount} local profiles · {summary.vendorGuideCount} guide families</summary>
    <p>{summary.notice}</p>
    <label>Find an exam family<input type="search" value={query} maxLength={120} onChange={event => setQuery(event.target.value)} placeholder="SSC, railway, court, state…" /></label>
    <div className="exam-coverage-list">{entries.map(entry => {
      const options = EXAM_PROFILES.filter(profile => profile.language === language && entry.implementedProfileIds.includes(profile.id));
      return <article key={entry.id}>
        <div><h3>{entry.title}</h3><span>{labels[entry.coverageStatus]}</span></div>
        <p>{entry.limitation}</p>
        <div>{options.map(profile => <Button key={profile.id} size="sm" variant="outline" onClick={() => onSelect(profile.id)}>{profile.shortName}</Button>)}</div>
        {!options.length && <small>No configured {language === "en" ? "English" : "Hindi"} exam paper for this family.</small>}
        {entry.vendorGuideUrl && <a href={entry.vendorGuideUrl} target="_blank" rel="noreferrer">Third-party discovery guide — not an official rule source ↗</a>}
      </article>;
    })}</div>
  </details>;
}
