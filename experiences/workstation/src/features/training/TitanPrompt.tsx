import { memo, useEffect, useRef } from "react";
import { splitPracticeGraphemes } from "@/domain/training/titan-practice";

const sectionSize = 64;

export function preparePracticePrompt(text: string) {
  const units = splitPracticeGraphemes(text.normalize("NFC"));
  const sections: string[][] = [];
  for (let offset = 0; offset < units.length; offset += sectionSize) sections.push(units.slice(offset, offset + sectionSize));
  return sections;
}

const PromptSection = memo(function PromptSection({ units, feedback, caret }: {
  readonly units: readonly string[]; readonly feedback: string; readonly caret: number;
}) {
  const runs = [];
  let start = 0;
  while (start < units.length) {
    const mark = start === caret;
    const state = feedback[start];
    let end = start + 1;
    while (!mark && end < units.length && end !== caret && feedback[end] === state) end += 1;
    runs.push(<span key={start} data-titan-caret={mark ? "true" : undefined}
      data-state={state === "+" ? "correct" : state === "-" ? "incorrect" : "pending"}>{units.slice(start, end).join("")}</span>);
    start = end;
  }
  return <span>{runs}</span>;
});

const PendingReference = memo(function PendingReference({ sections, from, to }: {
  readonly sections: readonly (readonly string[])[]; readonly from: number; readonly to: number;
}) {
  if (from >= to) return null;
  return <span data-state="pending">{sections.slice(from, to).map(units => units.join("")).join("")}</span>;
});

export const TitanPrompt = memo(function TitanPrompt({ sections, typed, caret, active }: {
  readonly sections: readonly (readonly string[])[]; readonly typed: string | readonly string[]; readonly caret: number; readonly active: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const center = Math.min(sections.length - 1, Math.floor(caret / sectionSize));
  const start = Math.max(0, center - 2);
  const end = Math.min(sections.length, center + 8);
  const feedbackEnd = Math.min(end, Math.max(center + 1, Math.ceil(typed.length / sectionSize)));
  useEffect(() => {
    if (!active) return;
    const frame = window.requestAnimationFrame(() => {
      const scroller = panel.current;
      const mark = scroller?.querySelector<HTMLElement>("[data-titan-caret=true]");
      if (!scroller || !mark) return;
      const position = mark.getBoundingClientRect();
      const top = scroller.getBoundingClientRect().top + scroller.clientTop;
      const bottom = top + scroller.clientHeight;
      if (position.top < top + 8) scroller.scrollTop += position.top - top - 8;
      else if (position.bottom > bottom - 8) scroller.scrollTop += position.bottom - bottom + 8;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [active, caret, end, start]);

  const finalSection = end === sections.length;
  const typedPastReference = finalSection && caret >= (sections.length - 1) * sectionSize + (sections.at(-1)?.length ?? 0);
  return <div className="titan-prompt" ref={panel} role="region" aria-label="Reference passage" tabIndex={0}>
    {start > 0 && <span className="titan-continuation" aria-label="Earlier text">… </span>}
    {sections.slice(start, feedbackEnd).map((units, index) => {
      const offset = (start + index) * sectionSize;
      let feedback = "";
      for (let at = 0; at < units.length; at += 1) {
        const actual = typed[offset + at];
        feedback += actual === undefined ? "." : actual === units[at] ? "+" : "-";
      }
      const localCaret = caret >= offset && caret < offset + units.length ? caret - offset : -1;
      return <PromptSection key={offset} units={units} feedback={feedback} caret={localCaret} />;
    })}
    <PendingReference sections={sections} from={feedbackEnd} to={end} />
    {!finalSection && <span className="titan-continuation" aria-label="More text"> …</span>}
    {typedPastReference && <span className="titan-end-caret" data-titan-caret="true" aria-hidden="true" />}
  </div>;
});
