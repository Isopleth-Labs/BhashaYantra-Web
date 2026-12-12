import { useEffect, useRef } from "react";
import { ChevronDown, CircleHelp, FileSpreadsheet, FileType2, Globe2, Keyboard, Moon, SlidersHorizontal, Sun, Type } from "lucide-react";

import { Button } from "@/components/ui/button";
import brandMedallion from "@/assets/splash/bhashayantra-medallion.webp";
import type { ReadyTypingLayoutId, TypingOutputMode } from "@/domain/typing/typing-engine";
import { displayFontsForLanguage, layoutsForLanguage, type TypingLanguageCode, type UnicodeDisplayFontId } from "@/domain/typing/typing-profiles";
import { useI18n } from "@/i18n/I18nProvider";

export interface WorkspaceTopBarProps {
  readonly theme: "light" | "dark";
  readonly onThemeChange: (theme: "light" | "dark") => void;
  readonly typingLanguage: TypingLanguageCode;
  readonly onTypingLanguageChange: (language: TypingLanguageCode) => void;
  readonly typingLayout: ReadyTypingLayoutId;
  readonly onTypingLayoutChange: (layout: ReadyTypingLayoutId) => void;
  readonly displayFont: UnicodeDisplayFontId;
  readonly onDisplayFontChange: (font: UnicodeDisplayFontId) => void;
  readonly outputMode: TypingOutputMode;
  readonly onOutputModeChange: (mode: TypingOutputMode) => void;
}

/** Task controls stay visible; secondary preferences use one native disclosure.
 * Visual references inform hierarchy/motion, not an official design-system port. */
export function WorkspaceTopBar(props: WorkspaceTopBarProps) {
  const { language, setLanguage, t } = useI18n();
  const header = useRef<HTMLElement>(null);
  const preferences = useRef<HTMLDetailsElement>(null);
  const help = useRef<HTMLDetailsElement>(null);
  const layouts = layoutsForLanguage(props.typingLanguage);
  const fonts = displayFontsForLanguage(props.typingLanguage);
  const selectedLayout = layouts.find(item => item.id === props.typingLayout);
  const selectedFont = fonts.find(item => item.id === props.displayFont);

  useEffect(() => {
    const closeOutside = (event: Event) => {
      if (event.target instanceof Node && !header.current?.contains(event.target)) {
        if (preferences.current) preferences.current.open = false;
        if (help.current) help.current.open = false;
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const open = preferences.current?.open ? preferences.current : help.current?.open ? help.current : null;
      if (open) { open.open = false; open.querySelector("summary")?.focus(); event.preventDefault(); }
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("keydown", escape);
    };
  }, []);

  return <header ref={header} className="topbar workspace-topbar" aria-label="Workstation controls">
    <a className="brand" href="/" target="_top" aria-label="BhashaYantra website">
      <span className="brand-mark" aria-hidden="true"><img src={brandMedallion} alt="" draggable={false} decoding="async" /></span>
      <span className="brand-lockup"><strong className="brand-wordmark"><span>Bhasha</span><span>Yantra</span></strong><small>Browser typing workstation</small></span>
    </a>
    <div className="workspace-toolbar" role="group" aria-label="Typing configuration">
      <label className="workspace-toolbar-field language-field"><Globe2 aria-hidden="true" /><span className="toolbar-caption">{t("typingLanguage")}</span><select value={props.typingLanguage} aria-label={t("typingLanguage")} onChange={event => props.onTypingLanguageChange(event.target.value as TypingLanguageCode)}><option value="hi">{t("hindi")}</option><option value="en">{t("english")}</option></select></label>
      <label className="workspace-toolbar-field layout-field"><Keyboard aria-hidden="true" /><span className="toolbar-caption">{t("layout")}</span><select value={props.typingLayout} aria-label={t("layout")} title={selectedLayout?.name} onChange={event => props.onTypingLayoutChange(event.target.value as ReadyTypingLayoutId)}>{layouts.map(item => <option key={item.id} value={item.id} disabled={item.readiness !== "ready"}>{item.name}</option>)}</select></label>
      <details ref={preferences} className="workspace-header-disclosure workspace-preferences" onToggle={event => { if (event.currentTarget.open && help.current) help.current.open = false; }}>
        <summary aria-label="Workspace settings" title="Font, output and interface settings"><SlidersHorizontal aria-hidden="true" /><span>Text &amp; settings</span><ChevronDown className="disclosure-chevron" aria-hidden="true" /></summary>
        <div className="workspace-header-panel" role="group" aria-label="Text and interface settings">
          <div className="toolbar-panel-heading"><Type aria-hidden="true" /><div><strong>Text &amp; interface</strong><small>Set these before a timed session.</small></div></div>
          <label><span>{t("displayFont")}</span><select value={props.displayFont} aria-label={t("displayFont")} title={selectedFont?.name} onChange={event => props.onDisplayFontChange(event.target.value as UnicodeDisplayFontId)}>{fonts.map(font => <option key={font.id} value={font.id}>{font.name}</option>)}</select></label>
          <label><span>{t("output")}</span><select value={props.outputMode} aria-label={t("output")} onChange={event => props.onOutputModeChange(event.target.value as TypingOutputMode)}><option value="unicode">{t("unicode")}</option><option value="legacy" disabled={props.typingLanguage === "en"}>{t("legacy")}</option></select></label>
          <label><span>{t("language")}</span><select value={language} aria-label={t("language")} onChange={event => setLanguage(event.target.value as "hi" | "en")}><option value="hi">{t("hindi")}</option><option value="en">{t("english")}</option></select></label>
          <div className="toolbar-format-info" aria-label="Document export formats"><span>Available document exports</span><div><span><FileType2 aria-hidden="true" />DOCX</span><span><FileSpreadsheet aria-hidden="true" />XLSX</span><span><Globe2 aria-hidden="true" />HTML</span></div><small>Use the export actions in the typing or conversion tool.</small></div>
        </div>
      </details>
    </div>
    <div className="top-actions workspace-header-actions">
      <details ref={help} className="workspace-header-disclosure workspace-help" onToggle={event => { if (event.currentTarget.open && preferences.current) preferences.current.open = false; }}>
        <summary aria-label={t("help")} title={t("help")}><CircleHelp aria-hidden="true" /></summary>
        <div className="workspace-header-panel"><strong>Workstation guide</strong><p>Choose a tool in navigation, then set its language and keyboard. Text stays local unless you explicitly use a configured cloud feature.</p><p>Timed runs have their own readiness and correction rules. Set your layout and font before starting.</p><p>Stenography needs a locally available voice or your own original/licensed audio. No official human recording pack is bundled.</p></div>
      </details>
      <Button variant="ghost" size="icon" className="workspace-theme-toggle" aria-label={props.theme === "light" ? t("useDarkTheme") : t("useLightTheme")} title={props.theme === "light" ? t("useDarkTheme") : t("useLightTheme")} onClick={() => props.onThemeChange(props.theme === "light" ? "dark" : "light")}>{props.theme === "light" ? <Moon aria-hidden="true" /> : <Sun aria-hidden="true" />}</Button>
    </div>
  </header>;
}
