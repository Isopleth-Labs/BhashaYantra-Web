import { useRef } from "react";

import type { OfficeStart } from "@/features/office/OfficeEfficiencyWorkspace";

export type LearningDestination = { readonly tool: "academy" | "words" | "paragraphs" | "exam" }
  | ({ readonly tool: "office" } & OfficeStart);

const steps: readonly (LearningDestination & { readonly label: string })[] = [
  { label: "Keyboard fundamentals", tool: "academy" },
  { label: "English and Hindi typing", tool: "words" },
  { label: "Accuracy and speed", tool: "paragraphs" },
  { label: "Basic Word editing", tool: "office", track: "word", catalog: "academy" },
  { label: "Professional document formatting", tool: "office", track: "word", catalog: "academy" },
  { label: "Excel fundamentals", tool: "office", track: "excel", catalog: "academy" },
  { label: "Excel formulas", tool: "office", track: "excel", catalog: "academy" },
  { label: "Practical office records", tool: "office", track: "excel", catalog: "academy" },
  { label: "Data entry accuracy", tool: "office", track: "data", catalog: "academy" },
  { label: "Integrated office assignments", tool: "office", track: "word", catalog: "papers" },
  { label: "Government exam preparation", tool: "exam" },
];

export function LearningPath({ onOpen }: { readonly onOpen: (destination: LearningDestination) => void }) {
  const disclosure = useRef<HTMLDetailsElement>(null);

  return <details className="training-learning-path" ref={disclosure}>
    <summary>Learning path</summary>
    <div className="training-learning-steps">
      <p>Start anywhere. Keyboard Academy tracks mastery through clean runs. Office Skills tracks exercise attempts and scores.</p>
      <ol>
        {steps.map(step => <li key={step.label}>
          <button type="button" onClick={() => {
            if (disclosure.current) disclosure.current.open = false;
            onOpen(step);
          }}>{step.label}</button>
        </li>)}
      </ol>
    </div>
  </details>;
}
