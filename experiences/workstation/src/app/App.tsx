import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { websitePlan } from "@/features/billing/website-plan";
import "@/styles/workspace-chrome.css";
import "@/styles/workspace-tools.css";
import "@/styles/mobile-workstation.css";
import {
  BookOpen,
  BrainCircuit,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  Gauge,
  Home,
  Mic2,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  TerminalSquare,
  Trash2,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { SelectionGroup, SelectionSurface } from "@/components/ui/selection-surface";
import { WorkspaceTopBar } from "@/components/WorkspaceTopBar";
import { WorkspaceToolBoundary } from "@/components/WorkspaceToolBoundary";
import { ProductivityRail } from "@/components/ProductivityRail";
import {
  DEFAULT_SHORTCUTS,
  formatShortcut,
  unicodeToTypingSource,
  type CustomKeyMapping,
  type ReadyTypingLayoutId,
  type ShortcutDefinition,
  type TypingMode,
  type TypingOutputMode,
} from "@/domain/typing/typing-engine";
import {
  isReadyTypingLayout,
  type TypingLayoutId,
  type TypingLanguageCode,
  type UnicodeDisplayFontId,
} from "@/domain/typing/typing-profiles";
import type { OfficeStart } from "@/features/office/OfficeEfficiencyWorkspace";
import { LearningPath, type LearningDestination } from "@/features/training/LearningPath";
import { TypingWorkspace } from "@/features/typing/TypingWorkspace";
import { useI18n } from "@/i18n/I18nProvider";

const ExchangeConverter = lazy(() => import("@/features/converter/ExchangeConverter").then(module => ({ default: module.ExchangeConverter })));
const PricingWorkspace = lazy(() => import("@/features/billing/PricingWorkspace").then(module => ({ default: module.PricingWorkspace })));
const OfficeEfficiencyWorkspace = lazy(() => import("@/features/office/OfficeEfficiencyWorkspace").then(module => ({ default: module.OfficeEfficiencyWorkspace })));
const SettingsWorkspace = lazy(() => import("@/features/settings/SettingsWorkspace").then(module => ({ default: module.SettingsWorkspace })));
const StenographyWorkspace = lazy(() => import("@/features/stenography/StenographyWorkspace").then(module => ({ default: module.StenographyWorkspace })));
const TypingMockExam = lazy(() => import("@/features/training/TypingMockExam").then(module => ({ default: module.TypingMockExam })));
const TypingTraining = lazy(() => import("@/features/training/TypingTraining").then(module => ({ default: module.TypingTraining })));
const TitanPracticeWorkspace = lazy(() => import("@/features/training/TitanPracticeWorkspace").then(module => ({ default: module.TitanPracticeWorkspace })));
const KeyboardIQQuiz = lazy(() => import("@/features/training/KeyboardIQQuiz").then(module => ({ default: module.KeyboardIQQuiz })));

const navItems = [
  { id: "start", labelKey: "startTyping", icon: Home },
  { id: "documents", labelKey: "convertDocument", icon: FileText },
  { id: "practice", labelKey: "typingPractice", icon: BookOpen },
  { id: "test", labelKey: "typingTest", icon: Gauge },
  { id: "quiz", labelKey: "keyboardQuiz", icon: BrainCircuit },
  { id: "stenography", labelKey: "stenography", icon: Mic2 },
] as const;

const characterGroups = {
  स्वर: [
    ["अ", "a"], ["आ", "aa"], ["इ", "i"], ["ई", "ee"], ["उ", "u"], ["ऊ", "oo"], ["ऋ", "ri"],
    ["ए", "e"], ["ऐ", "ai"], ["ओ", "o"], ["औ", "au"], ["अं", "am"], ["अः", "ah"],
  ],
  व्यंजन: [
    ["क", "k"], ["ख", "kh"], ["ग", "g"], ["घ", "gh"], ["ङ", "nga"], ["च", "ch"], ["छ", "chh"],
    ["ज", "j"], ["झ", "jh"], ["ञ", "nya"], ["ट", "t"], ["ठ", "th"], ["ड", "d"], ["ढ", "dh"],
    ["ण", "n"], ["त", "ta"], ["थ", "tha"], ["द", "da"], ["ध", "dha"], ["न", "na"], ["प", "pa"],
    ["फ", "pha"], ["ब", "ba"], ["भ", "bha"], ["म", "ma"], ["य", "ya"], ["र", "ra"], ["ल", "la"],
    ["व", "va"], ["श", "sha"], ["ष", "ssa"], ["स", "sa"], ["ह", "ha"],
  ],
  मात्राएँ: [
    ["ा", "aa"], ["ि", "i"], ["ी", "ee"], ["ु", "u"], ["ू", "oo"], ["ृ", "ri"], ["े", "e"],
    ["ै", "ai"], ["ो", "o"], ["ौ", "au"], ["ं", "am"], ["ँ", "an"], ["ः", "ah"], ["ॅ", "candra-e"],
  ],
  "संयुक्त अक्षर": [
    ["क्ष", "ksh"], ["त्र", "tra"], ["ज्ञ", "gya"], ["श्र", "shra"], ["त्त", "tta"], ["द्ध", "ddha"], ["द्व", "dva"],
    ["प्र", "pra"], ["क्र", "kra"], ["ग्र", "gra"], ["स्त्र", "stra"], ["न्द्र", "ndra"], ["द्य", "dya"],
    ["क्त", "kta"], ["प्त", "pta"], ["स्त", "sta"], ["स्व", "sva"], ["ह्न", "hna"], ["ह्म", "hma"],
  ],
  "विशेष चिन्ह": [
    ["।", "danda"], ["॥", "double"], ["॰", "abbr"], ["ॐ", "om"], ["ऽ", "avagraha"], ["़", "nukta"], ["्", "halant"],
    ["०", "0"], ["१", "1"], ["२", "2"], ["३", "3"], ["४", "4"], ["५", "5"], ["६", "6"],
    ["७", "7"], ["८", "8"], ["९", "9"],
  ],
} as const;

type Theme = "light" | "dark";
type CharacterTab = keyof typeof characterGroups;
type NavId = (typeof navItems)[number]["id"] | "office" | "settings" | "pricing";

function isStoredShortcut(value: unknown): value is ShortcutDefinition {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<ShortcutDefinition>;
  return (
    typeof item.id === "string" && typeof item.character === "string" &&
    typeof item.key === "string" && item.key.length === 1 &&
    typeof item.ctrl === "boolean" && typeof item.alt === "boolean" && typeof item.shift === "boolean" &&
    (item.layoutId === undefined || (typeof item.layoutId === "string" && isReadyTypingLayout(item.layoutId as TypingLayoutId)))
  );
}

function isStoredMapping(value: unknown): value is CustomKeyMapping {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<CustomKeyMapping>;
  return typeof item.id === "string" && typeof item.key === "string" && item.key.length === 1 && typeof item.output === "string" && item.output.length > 0 &&
    (item.layoutId === undefined || (typeof item.layoutId === "string" && isReadyTypingLayout(item.layoutId as TypingLayoutId)));
}

function loadJsonArray<T>(key: string, validator: (value: unknown) => value is T): readonly T[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter(validator) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const { t } = useI18n();
  const [theme, setTheme] = useState<Theme>(() => localStorage.getItem("bhashayantra-theme") === "dark" ? "dark" : "light");
  const [typingLanguage, setTypingLanguage] = useState<TypingLanguageCode>(() => localStorage.getItem("bhashayantra-typing-layout") === "english-qwerty" ? "en" : "hi");
  const [typingLayout, setTypingLayout] = useState<ReadyTypingLayoutId>(() => {
    const stored = localStorage.getItem("bhashayantra-typing-layout");
    return stored && isReadyTypingLayout(stored as Parameters<typeof isReadyTypingLayout>[0])
      ? stored as ReadyTypingLayoutId
      : "bhashayantra-smart";
  });
  const [typingMode, setTypingMode] = useState<TypingMode>(() => {
    const stored = localStorage.getItem("bhashayantra-typing-layout");
    return stored && stored !== "bhashayantra-smart" && stored !== "english-qwerty" ? "advanced" : "simple";
  });
  const [displayFont, setDisplayFont] = useState<UnicodeDisplayFontId>(() => {
    if (localStorage.getItem("bhashayantra-typing-layout") === "english-qwerty") return "segoe-ui";
    const stored = localStorage.getItem("bhashayantra-display-font");
    return stored === "mangal" || stored === "nirmala-ui" ? stored : "noto-devanagari";
  });
  const [outputMode, setOutputMode] = useState<TypingOutputMode>(() => localStorage.getItem("bhashayantra-typing-layout") !== "english-qwerty" && localStorage.getItem("bhashayantra-output-mode") === "legacy" ? "legacy" : "unicode");
  const [activeNav, setActiveNav] = useState<NavId>(() => websitePlan() ? "pricing" : "start");
  const [practiceTool, setPracticeTool] = useState<"academy" | "words" | "paragraphs">("academy");
  const [testTool, setTestTool] = useState<"exam" | "test">("exam");
  const [officeStart, setOfficeStart] = useState<OfficeStart>();
  const [characterTab, setCharacterTab] = useState<CharacterTab>("स्वर");
  const [typingDrafts, setTypingDrafts] = useState<Record<ReadyTypingLayoutId, string>>(() => ({
    "bhashayantra-smart": localStorage.getItem("bhashayantra-smart-draft") ?? "",
    "classic-hindi": localStorage.getItem("bhashayantra-classic-draft") ?? localStorage.getItem("bhashayantra-typing-draft") ?? "",
    inscript: localStorage.getItem("bhashayantra-inscript-draft") ?? "",
    "remington-gail": localStorage.getItem("bhashayantra-remington-gail-draft") ?? "",
    "remington-cbi": localStorage.getItem("bhashayantra-remington-cbi-draft") ?? "",
    "english-qwerty": localStorage.getItem("bhashayantra-english-draft") ?? "",
  }));
  const {
    "bhashayantra-smart": smartDraft,
    "classic-hindi": classicDraft,
    inscript: inscriptDraft,
    "remington-gail": gailDraft,
    "remington-cbi": cbiDraft,
    "english-qwerty": englishDraft,
  } = typingDrafts;
  const [customShortcuts, setCustomShortcuts] = useState<readonly ShortcutDefinition[]>(() => loadJsonArray("bhashayantra-custom-shortcuts", isStoredShortcut));
  const [customMappings, setCustomMappings] = useState<readonly CustomKeyMapping[]>(() => loadJsonArray("bhashayantra-custom-mappings", isStoredMapping));
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [characterLibraryOpen, setCharacterLibraryOpen] = useState(false);
  const [shortcutLibraryOpen, setShortcutLibraryOpen] = useState(false);
  const navigationRef = useRef<HTMLElement>(null);
  const practiceNavigation = useRef<HTMLElement>(null);
  const focusExamOnOpen = useRef(false);

  useEffect(() => {
    const nav = navigationRef.current;
    const selected = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !selected) return;
    let frame = 0;
    const keepSelectionVisible = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (nav.scrollWidth <= nav.clientWidth) return;
        const area = nav.getBoundingClientRect();
        const item = selected.getBoundingClientRect();
        const delta = item.left < area.left ? item.left - area.left : item.right > area.right ? item.right - area.right : 0;
        if (Math.abs(delta) > 1) nav.scrollBy({ left: delta, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? "auto" : "smooth" });
      });
    };
    // Keep the current tool visible when the desktop sidebar becomes a phone
    // strip. Only the navigation region moves; the editor/page never scrolls.
    const resize = new ResizeObserver(keepSelectionVisible);
    resize.observe(nav);
    resize.observe(selected);
    keepSelectionVisible();
    return () => { cancelAnimationFrame(frame); resize.disconnect(); };
  }, [activeNav]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("bhashayantra-theme", theme);
  }, [theme]);
  useEffect(() => localStorage.setItem("bhashayantra-typing-mode", typingMode), [typingMode]);
  useEffect(() => localStorage.setItem("bhashayantra-typing-language", typingLanguage), [typingLanguage]);
  useEffect(() => localStorage.setItem("bhashayantra-typing-layout", typingLayout), [typingLayout]);
  useEffect(() => localStorage.setItem("bhashayantra-display-font", displayFont), [displayFont]);
  useEffect(() => localStorage.setItem("bhashayantra-output-mode", outputMode), [outputMode]);
  useEffect(() => localStorage.setItem("bhashayantra-smart-draft", smartDraft), [smartDraft]);
  useEffect(() => localStorage.setItem("bhashayantra-classic-draft", classicDraft), [classicDraft]);
  useEffect(() => localStorage.setItem("bhashayantra-inscript-draft", inscriptDraft), [inscriptDraft]);
  useEffect(() => localStorage.setItem("bhashayantra-remington-gail-draft", gailDraft), [gailDraft]);
  useEffect(() => localStorage.setItem("bhashayantra-remington-cbi-draft", cbiDraft), [cbiDraft]);
  useEffect(() => localStorage.setItem("bhashayantra-english-draft", englishDraft), [englishDraft]);
  useEffect(() => localStorage.setItem("bhashayantra-custom-shortcuts", JSON.stringify(customShortcuts)), [customShortcuts]);
  useEffect(() => localStorage.setItem("bhashayantra-custom-mappings", JSON.stringify(customMappings)), [customMappings]);
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [activeNav]);
  const activeCustomShortcuts = useMemo(
    () => customShortcuts.filter((shortcut) => (shortcut.layoutId ?? "classic-hindi") === typingLayout),
    [customShortcuts, typingLayout],
  );
  const activeCustomMappings = useMemo(
    () => customMappings.filter((mapping) => (mapping.layoutId ?? "classic-hindi") === typingLayout),
    [customMappings, typingLayout],
  );
  const shortcuts = useMemo(
    () => typingLanguage === "hi" ? [...DEFAULT_SHORTCUTS, ...activeCustomShortcuts] : activeCustomShortcuts,
    [activeCustomShortcuts, typingLanguage],
  );
  const typingSource = typingDrafts[typingLayout];
  function insertCharacter(character: string) {
    setTypingDrafts((current) => ({
      ...current,
      [typingLayout]: `${current[typingLayout]}${unicodeToTypingSource(character, typingLayout).output}`,
    }));
    setActiveNav("start");
  }

  function scrollToAdvancedManager() {
    window.setTimeout(() => document.getElementById("advanced-manager-title")?.scrollIntoView({ behavior: "smooth", block: "center" }), 120);
  }

  function chooseTypingMode(mode: TypingMode) {
    setTypingLanguage("hi");
    setTypingMode(mode);
    setTypingLayout(mode === "simple" ? "bhashayantra-smart" : "classic-hindi");
    setDisplayFont((current) => current === "segoe-ui" ? "noto-devanagari" : current);
    if (mode === "advanced") {
      setAdvancedOpen(true);
      scrollToAdvancedManager();
    } else {
      setAdvancedOpen(false);
    }
  }

  function chooseTypingLayout(layout: ReadyTypingLayoutId) {
    setTypingLayout(layout);
    const language = layout === "english-qwerty" ? "en" : "hi";
    setTypingLanguage(language);
    setTypingMode(layout === "bhashayantra-smart" || layout === "english-qwerty" ? "simple" : "advanced");
    setDisplayFont((current) => {
      if (language === "en") return "segoe-ui";
      return current === "segoe-ui" ? "noto-devanagari" : current;
    });
    if (language === "en") setOutputMode("unicode");
    setAdvancedOpen(false);
  }

  function chooseTypingLanguage(language: TypingLanguageCode) {
    setTypingLanguage(language);
    if (language === "en") {
      setTypingLayout("english-qwerty");
      setTypingMode("simple");
      setOutputMode("unicode");
      setDisplayFont("segoe-ui");
    } else {
      setTypingLayout("bhashayantra-smart");
      setTypingMode("simple");
      setDisplayFont("noto-devanagari");
    }
    setActiveNav("start");
    setAdvancedOpen(false);
  }

  function updateTypingSource(value: string) {
    setTypingDrafts((current) => ({ ...current, [typingLayout]: value }));
  }

  function replaceActiveCustomShortcuts(next: readonly ShortcutDefinition[]) {
    const inactive = customShortcuts.filter((shortcut) => (shortcut.layoutId ?? "classic-hindi") !== typingLayout);
    setCustomShortcuts([...inactive, ...next.map((shortcut) => ({ ...shortcut, layoutId: typingLayout }))]);
  }

  function replaceActiveCustomMappings(next: readonly CustomKeyMapping[]) {
    const inactive = customMappings.filter((mapping) => (mapping.layoutId ?? "classic-hindi") !== typingLayout);
    setCustomMappings([...inactive, ...next.map((mapping) => ({ ...mapping, layoutId: typingLayout }))]);
  }

  function openAdvancedManager() {
    setShortcutLibraryOpen(false);
    setActiveNav("start");
    setTypingMode("advanced");
    setTypingLayout("classic-hindi");
    setAdvancedOpen(true);
    scrollToAdvancedManager();
  }

  function resetPreferences() {
    setTheme("light");
    setTypingLanguage("hi");
    setTypingLayout("bhashayantra-smart");
    setTypingMode("simple");
    setDisplayFont("noto-devanagari");
    setOutputMode("unicode");
    setAdvancedOpen(false);
  }

  const showProductivityRail = activeNav === "start" || activeNav === "documents";

  function chooseNavigation(id: NavId) {
    if (id === "office") setOfficeStart(undefined);
    setActiveNav(id);
  }

  function openLearningDestination(destination: LearningDestination) {
    if (destination.tool === "office") {
      setOfficeStart({ track: destination.track, catalog: destination.catalog });
      setActiveNav("office");
    } else if (destination.tool === "exam") {
      focusExamOnOpen.current = true;
      setTestTool("exam");
      setActiveNav("test");
    } else {
      setPracticeTool(destination.tool);
      window.requestAnimationFrame(() => {
        practiceNavigation.current?.querySelector<HTMLButtonElement>(`[data-practice-tool="${destination.tool}"]`)?.focus();
      });
    }
  }

  return (
    <main className="app-frame" data-workspace-tool={activeNav}>
      <WorkspaceTopBar
        theme={theme} onThemeChange={setTheme}
        typingLanguage={typingLanguage} onTypingLanguageChange={chooseTypingLanguage}
        typingLayout={typingLayout} onTypingLayoutChange={chooseTypingLayout}
        displayFont={displayFont} onDisplayFontChange={setDisplayFont}
        outputMode={outputMode} onOutputModeChange={setOutputMode}
      />

      <div className={`${activeNav === "test" || activeNav === "practice" ? "app-body exam-active" : "app-body"}${showProductivityRail ? " with-rail" : ""}`}>
        <aside className="sidebar" aria-label={t("menu")}>
          <SelectionGroup><motion.nav ref={navigationRef} layoutScroll>
            {navItems.map(({ id, labelKey, icon: Icon }) => (
              <button type="button" key={id} aria-label={t(labelKey)} aria-current={activeNav === id ? "page" : undefined} className={activeNav === id ? "nav-item active" : "nav-item"} onClick={() => chooseNavigation(id)}>
                {activeNav === id && <SelectionSurface id="tool" className="nav-selection" />}<Icon aria-hidden="true" /><span>{t(labelKey)}</span>
              </button>
            ))}
            <button type="button" aria-current={activeNav === "office" ? "page" : undefined} className={activeNav === "office" ? "nav-item active" : "nav-item"} onClick={() => chooseNavigation("office")}>
              {activeNav === "office" && <SelectionSurface id="tool" className="nav-selection" />}<FileSpreadsheet aria-hidden="true" /><span>Office Skills</span>
            </button>
            <div className="nav-separator" />
            <button type="button" aria-label={t("settings")} aria-current={activeNav === "settings" ? "page" : undefined} className={activeNav === "settings" ? "nav-item active" : "nav-item"} onClick={() => chooseNavigation("settings")}>
              {activeNav === "settings" && <SelectionSurface id="tool" className="nav-selection" />}<Settings aria-hidden="true" /><span>{t("settings")}</span>
            </button>
          </motion.nav></SelectionGroup>
          <section className="pro-card" aria-label="BhashaYantra Pro">
            <div className="pro-title"><ShieldCheck aria-hidden="true" /><span>BhashaYantra Pro</span></div>
            <p>Type and practise in this browser. Compare individual Workstation plans.</p>
            <button type="button" onClick={() => setActiveNav("pricing")}>Workstation plans <ChevronRight aria-hidden="true" /></button>
          </section>
        </aside>

        <section className="workspace" key={activeNav}>
          <WorkspaceToolBoundary onReturnToTyping={activeNav === "start" ? undefined : () => setActiveNav("start")}>
          <Suspense fallback={<p role="status">Opening workspace tool…</p>}>
          {activeNav === "start" && typingLanguage === "hi" && (
            <div className="mode-switch" role="group" aria-label={t("advancedMode")}>
              <button type="button" className={typingMode === "simple" ? "mode-card active" : "mode-card"} onClick={() => chooseTypingMode("simple")}>
                <Sparkles aria-hidden="true" /><span><strong>{t("simpleMode")}</strong><small>{t("simpleModeDescription")}</small></span>
              </button>
              <button type="button" className={typingMode === "advanced" ? "mode-card active" : "mode-card"} onClick={() => chooseTypingMode("advanced")}>
                <TerminalSquare aria-hidden="true" /><span><strong>{t("advancedMode")}</strong><small>{t("advancedModeDescription")}</small></span>
              </button>
            </div>
          )}

          {activeNav === "start" ? (
            <>
              <TypingWorkspace
                mode={typingMode} layout={typingLayout} displayFont={displayFont} outputMode={outputMode} source={typingSource} onSourceChange={updateTypingSource}
                shortcuts={shortcuts} customShortcuts={activeCustomShortcuts} onCustomShortcutsChange={replaceActiveCustomShortcuts}
                customMappings={activeCustomMappings} onCustomMappingsChange={replaceActiveCustomMappings}
                advancedOpen={advancedOpen} onAdvancedOpenChange={setAdvancedOpen}
                onUseSmartMode={() => chooseTypingMode("simple")}
                onUseEnglishMode={() => chooseTypingLanguage("en")}
                onOpenConverter={() => setActiveNav("documents")}
                onOpenShortcutLibrary={() => setShortcutLibraryOpen(true)}
              />
              {typingLanguage === "hi" && <CharacterBrowser activeTab={characterTab} onTabChange={setCharacterTab} onInsertCharacter={insertCharacter} onOpenAll={() => setCharacterLibraryOpen(true)} />}
            </>
          ) : activeNav === "documents" ? (
            <ExchangeConverter />
          ) : activeNav === "practice" ? (
            <div className="training-tools-shell">
              <nav className="training-tools-switch" aria-label="Practice tools" ref={practiceNavigation}>
                <button type="button" data-practice-tool="academy" aria-pressed={practiceTool === "academy"} onClick={() => setPracticeTool("academy")}>Keyboard Academy</button>
                <button type="button" data-practice-tool="words" aria-pressed={practiceTool === "words"} onClick={() => setPracticeTool("words")}>Word Practice</button>
                <button type="button" data-practice-tool="paragraphs" aria-pressed={practiceTool === "paragraphs"} onClick={() => setPracticeTool("paragraphs")}>Paragraph Practice</button>
                <LearningPath onOpen={openLearningDestination} />
              </nav>
              <Suspense fallback={<p role="status">Opening practice tool…</p>}>
                {practiceTool === "academy" ? <TypingTraining kind="practice" layout={typingLayout} displayFont={displayFont} />
                  : <TitanPracticeWorkspace area={practiceTool} layout={typingLayout} displayFont={displayFont} />}
              </Suspense>
            </div>
          ) : activeNav === "test" ? (
            <div className="training-tools-shell">
              <nav className="training-tools-switch" aria-label="Typing test tools">
                <button type="button" aria-pressed={testTool === "test"} onClick={() => setTestTool("test")}>Typing tests</button>
                <button type="button" aria-pressed={testTool === "exam"} onClick={() => setTestTool("exam")} ref={node => {
                  if (node && focusExamOnOpen.current) {
                    focusExamOnOpen.current = false;
                    node.focus();
                  }
                }}>Exam Practice</button>
              </nav>
              {testTool === "exam" ? <TypingMockExam layout={typingLayout} displayFont={displayFont} onLayoutChange={chooseTypingLayout} onExit={() => setActiveNav("start")} />
                : <TitanPracticeWorkspace area="test" layout={typingLayout} displayFont={displayFont} />}
            </div>
          ) : activeNav === "quiz" ? (
            <KeyboardIQQuiz />
          ) : activeNav === "stenography" ? (
            <StenographyWorkspace defaultLanguage={typingLanguage} />
          ) : activeNav === "office" ? (
            <OfficeEfficiencyWorkspace displayFont={displayFont} layout={typingLayout} initial={officeStart} />
          ) : activeNav === "settings" ? (
            <SettingsWorkspace
              theme={theme} onThemeChange={setTheme}
              typingLanguage={typingLanguage} onTypingLanguageChange={chooseTypingLanguage}
              typingLayout={typingLayout} onTypingLayoutChange={chooseTypingLayout}
              displayFont={displayFont} onDisplayFontChange={setDisplayFont}
              outputMode={outputMode} onOutputModeChange={setOutputMode}
              onOpenPricing={() => setActiveNav("pricing")}
              onResetPreferences={resetPreferences}
            />
          ) : (
            <PricingWorkspace deviceVerified onBack={() => setActiveNav("settings")} />
          )}
          </Suspense>
          </WorkspaceToolBoundary>
        </section>

        {showProductivityRail && (
          <ProductivityRail
            layoutId={typingLayout}
            shortcuts={shortcuts}
            onInsertShortcut={insertCharacter}
            onOpenShortcutLibrary={() => setShortcutLibraryOpen(true)}
            onOpenDocuments={() => setActiveNav("documents")}
            onOpenHistory={() => setActiveNav("test")}
          />
        )}

      </div>

      {characterLibraryOpen && <CharacterLibraryModal onClose={() => setCharacterLibraryOpen(false)} onInsert={insertCharacter} />}
      {shortcutLibraryOpen && (
        <ShortcutLibraryModal
          shortcuts={shortcuts} customShortcuts={activeCustomShortcuts}
          onCustomShortcutsChange={replaceActiveCustomShortcuts} onInsert={insertCharacter}
          onManage={openAdvancedManager} onClose={() => setShortcutLibraryOpen(false)}
        />
      )}
    </main>
  );
}

function CharacterBrowser({ activeTab, onTabChange, onInsertCharacter, onOpenAll }: {
  readonly activeTab: CharacterTab; readonly onTabChange: (tab: CharacterTab) => void;
  readonly onInsertCharacter: (character: string) => void; readonly onOpenAll: () => void;
}) {
  const { t } = useI18n();
  const tabs = Object.keys(characterGroups) as CharacterTab[];
  return (
    <section className="character-browser" aria-label={t("characterBrowser")}>
      <div className="character-tabs" role="tablist">{tabs.map((tab) => <button type="button" role="tab" aria-selected={activeTab === tab} key={tab} onClick={() => onTabChange(tab)}>{tab}</button>)}</div>
      <div className="character-grid">{characterGroups[activeTab].slice(0, 13).map(([character, roman]) => <button type="button" key={character} onClick={() => onInsertCharacter(character)} title={`${t("insert")} ${character}`}><strong>{character}</strong><small>{roman}</small></button>)}</div>
      <Button variant="outline" size="sm" onClick={onOpenAll}>{t("viewAllCharacters")} <ChevronRight aria-hidden="true" /></Button>
      <span className="character-help">{t("insertCharacterHelp")}</span>
    </section>
  );
}

function CharacterLibraryModal({ onClose, onInsert }: { readonly onClose: () => void; readonly onInsert: (character: string) => void }) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<CharacterTab | "all">("all");
  const entries = (Object.entries(characterGroups) as [CharacterTab, readonly (readonly [string, string])[]][])
    .filter(([name]) => group === "all" || group === name)
    .flatMap(([name, characters]) => characters.map(([character, roman]) => ({ name, character, roman })))
    .filter(({ character, roman }) => `${character} ${roman}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="library-modal" role="dialog" aria-modal="true" aria-labelledby="character-library-title">
        <div className="library-modal-heading"><div><h2 id="character-library-title">{t("allCharacters")}</h2><p>{t("allCharactersDescription")}</p></div><button type="button" onClick={onClose} aria-label={t("close")}><X aria-hidden="true" /></button></div>
        <label className="library-search"><Search aria-hidden="true" /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("searchCharacters")} /></label>
        <div className="library-filters"><button type="button" className={group === "all" ? "active" : ""} onClick={() => setGroup("all")}>{t("allGroups")}</button>{(Object.keys(characterGroups) as CharacterTab[]).map((name) => <button type="button" className={group === name ? "active" : ""} key={name} onClick={() => setGroup(name)}>{name}</button>)}</div>
        <div className="full-character-grid">{entries.map(({ name, character, roman }) => <button type="button" key={`${name}-${character}`} onClick={() => { onInsert(character); onClose(); }} title={`${t("insert")} ${character}`}><strong>{character}</strong><small>{roman}</small><span>{name}</span></button>)}</div>
        {entries.length === 0 && <p className="library-empty">{t("noMatchingShortcut")}</p>}
      </section>
    </div>
  );
}

function ShortcutLibraryModal({ shortcuts, customShortcuts, onCustomShortcutsChange, onInsert, onManage, onClose }: {
  readonly shortcuts: readonly ShortcutDefinition[]; readonly customShortcuts: readonly ShortcutDefinition[];
  readonly onCustomShortcutsChange: (value: readonly ShortcutDefinition[]) => void; readonly onInsert: (character: string) => void;
  readonly onManage: () => void; readonly onClose: () => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const visible = shortcuts.filter((shortcut) => `${shortcut.character} ${formatShortcut(shortcut)}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="library-modal shortcut-library-modal" role="dialog" aria-modal="true" aria-labelledby="shortcut-library-title">
        <div className="library-modal-heading"><div><h2 id="shortcut-library-title">{t("completeShortcutLibrary")}</h2><p>{t("completeShortcutDescription")}</p></div><button type="button" onClick={onClose} aria-label={t("close")}><X aria-hidden="true" /></button></div>
        <label className="library-search"><Search aria-hidden="true" /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("searchShortcut")} /></label>
        <div className="full-shortcut-list" role="table">
          <div className="full-shortcut-row full-shortcut-header" role="row"><span>{t("character")}</span><span>{t("shortcut")}</span><span>{t("source")}</span><span /></div>
          {visible.map((shortcut) => (
            <div className="full-shortcut-row" role="row" key={shortcut.id}>
              <button type="button" className="shortcut-character-button" onClick={() => { onInsert(shortcut.character); onClose(); }} title={t("insertCharacter")}><strong>{shortcut.character}</strong></button>
              <span>{formatShortcut(shortcut)}</span><span className={shortcut.builtIn ? "rule-badge" : "rule-badge custom"}>{shortcut.builtIn ? t("builtIn") : t("custom")}</span>
              {shortcut.builtIn ? <span /> : <button type="button" className="delete-rule-button" aria-label={`${t("clear")} ${shortcut.character}`} onClick={() => onCustomShortcutsChange(customShortcuts.filter((item) => item.id !== shortcut.id))}><Trash2 aria-hidden="true" /></button>}
            </div>
          ))}
        </div>
        {visible.length === 0 && <p className="library-empty">{t("noMatchingShortcut")}</p>}
        <div className="library-modal-actions"><Button variant="outline" onClick={onClose}>{t("close")}</Button><Button onClick={onManage}><Settings aria-hidden="true" /> {t("manageCustomShortcuts")}</Button></div>
      </section>
    </div>
  );
}
