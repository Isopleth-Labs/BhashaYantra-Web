import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { I18nProvider } from "@/i18n/I18nProvider";
import { WorkspaceTopBar, type WorkspaceTopBarProps } from "./WorkspaceTopBar";

const base: WorkspaceTopBarProps = {
  theme: "light", typingLanguage: "hi", typingLayout: "bhashayantra-smart",
  displayFont: "noto-devanagari", outputMode: "unicode",
  onThemeChange: () => {}, onTypingLanguageChange: () => {}, onTypingLayoutChange: () => {},
  onDisplayFontChange: () => {}, onOutputModeChange: () => {},
};
function render(overrides: Partial<WorkspaceTopBarProps> = {}) {
  return renderToStaticMarkup(createElement(I18nProvider, null, createElement(WorkspaceTopBar, { ...base, ...overrides })));
}
beforeEach(() => { vi.stubGlobal("localStorage", { getItem: () => null }); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("task-first native workstation toolbar", () => {
  it("returns to the website from the app's own brand without a second outer header", () => {
    expect(render()).toContain('href="/" target="_top" aria-label="BhashaYantra website"');
  });
  it("has one labelled copy of every existing control, not duplicated mobile selectors", () => {
    const html = render();
    expect(html.match(/<select\b/gu)).toHaveLength(5);
    for (const name of ["Typing language", "Layout", "Display font", "Output", "Interface"]) {
      expect(html.match(new RegExp(`aria-label="${name}"`, "gu"))).toHaveLength(1);
    }
    expect(html).toContain('aria-label="Typing configuration"');
    expect(html).toContain('aria-label="Workspace settings"');
  });

  it("retains the full Hindi layout choices and current selected mapping/font", () => {
    const html = render({ typingLayout: "remington-cbi", displayFont: "mangal" });
    expect(html).toContain('value="remington-cbi" selected=""');
    expect(html).toContain("Remington CBI (Compatibility)");
    expect(html).toContain("Devanagari INSCRIPT");
    expect(html).toContain('value="mangal" selected=""');
    expect(html).toContain("Noto Serif Devanagari");
  });

  it("keeps Legacy disabled for English without manufacturing an unsupported output mode", () => {
    const html = render({ typingLanguage: "en", typingLayout: "english-qwerty", displayFont: "segoe-ui" });
    expect(html).toContain('value="legacy" disabled=""');
    expect(html).toContain('value="unicode" selected=""');
    expect(html).toContain('value="english-qwerty" selected=""');
    expect(html).toContain("Segoe UI");
  });

  it("retains translated native-control labels and selected interface language", () => {
    vi.stubGlobal("localStorage", { getItem: () => "hi" });
    const html = render();
    expect(html).toContain('aria-label="टाइपिंग भाषा"');
    expect(html).toContain('aria-label="कीबोर्ड"');
    expect(html).not.toContain('aria-label="Typing language"');
  });

  it("uses actual help and settings disclosures instead of a dead Help action", () => {
    const html = render();
    expect(html.match(/<details\b/gu)).toHaveLength(2);
    expect(html).toContain('<summary aria-label="Help"');
    expect(html).toContain("No official human recording pack is bundled");
    expect(html).toContain("Set your layout and font before starting");
    expect(html).not.toContain('role="dialog"');
  });

  it("shows export capability as information, not fake download buttons", () => {
    const html = render();
    expect(html).toContain("Available document exports");
    expect(html).toContain("Use the export actions in the typing or conversion tool");
    const buttons = html.match(/<button\b[\s\S]*?<\/button>/gu) ?? [];
    expect(buttons.every(button => !/DOCX|XLSX|HTML/u.test(button))).toBe(true);
  });

  it("keeps a clearly labelled theme control with the correct next action", () => {
    expect(render({ theme: "light" })).toContain('aria-label="Use dark theme"');
    expect(render({ theme: "dark" })).toContain('aria-label="Use light theme"');
  });
});
