import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StenographyWorkspace } from "./StenographyWorkspace";

beforeEach(() => { vi.stubGlobal("localStorage", { getItem: () => null }); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("stenography presentation preserves real readiness", () => {
  it("has a named studio, semantic phases and a visible live phase status", () => {
    const html = renderToStaticMarkup(createElement(StenographyWorkspace, { defaultLanguage: "hi" }));
    expect(html).toContain("Stenography studio");
    expect(html).toContain('data-phase="setup"');
    expect(html).toContain('aria-label="Session phases"');
    expect(html).toContain('aria-current="step"');
    expect(html).toContain('role="status"');
    expect(html).toContain("Audio setup needed");
    expect(html).not.toContain("Ready to begin");
  });

  it("does not unlock Start or transcript before local audio is ready", () => {
    const html = renderToStaticMarkup(createElement(StenographyWorkspace, { defaultLanguage: "hi" }));
    const start = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/gu)?.find(button => button.includes("Start session"));
    expect(start).toContain('disabled=""');
    const begin = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/gu)?.find(button => button.includes("Begin session"));
    expect(begin).toContain('disabled=""');
    expect(html).toContain("Test local voice");
    const transcript = html.match(/<textarea\b[^>]*aria-label="Stenography transcript"[^>]*>/u)?.[0];
    expect(transcript).toContain('disabled=""');
    expect(html).toContain("Synthetic system narration is not an official exam recording");
    expect(html).toContain("No official or competitor recording is bundled");
  });

  it("keeps the file input out of the tab order while labelled import actions remain", () => {
    const html = renderToStaticMarkup(createElement(StenographyWorkspace, { defaultLanguage: "en" }));
    expect(html).toMatch(/<input\b[^>]*hidden=""[^>]*tabindex="-1"[^>]*type="file"/u);
    expect(html).toContain("Import human audio");
    expect(html).toContain("Import audio");
    expect(html).toContain("Record human voice");
    expect(html).toContain("Court EN 80");
  });

  it("preserves the separate listen-type mode without enabling audio or editing by presentation", () => {
    vi.stubGlobal("localStorage", { getItem: (key: string) => key === "bhashayantra:steno:mode-v1" ? "listen-type" : null });
    const html = renderToStaticMarkup(createElement(StenographyWorkspace, { defaultLanguage: "hi" }));
    expect(html).toContain("Live typing pad");
    expect(html).toContain("Ready for live typing");
    expect(html).toContain("receives focus automatically when the audio begins");
    expect(html).toContain('data-phase="setup"');
  });
});
