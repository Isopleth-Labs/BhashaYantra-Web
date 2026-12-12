import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  Clipboard,
  Cloud,
  CloudOff,
  Copy,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FileType2,
  FolderOpen,
  Globe2,
  Languages,
  LoaderCircle,
  Server,
  SpellCheck2,
  Trash2,
  Wifi,
} from "lucide-react";

import { saveProductivityExport, type ProductivityExportFormat } from "@/application/document-export";
import { downloadBrowserBlob, MAX_TEXT_CHARACTERS, readBrowserTextFile } from "@/application/browser-files";
import {
  TRANSLATION_LANGUAGES,
  TRANSLATION_PROVIDERS,
  loadTranslationProviderSettings,
  saveTranslationProviderSettings,
  testTranslationProvider,
  translateText as translateLanguage,
  type TranslationLanguageId,
  type TranslationProviderId,
} from "@/application/translation-service";
import { convertText } from "@/application/use-cases/convert-text";
import { Button } from "@/components/ui/button";
import { isSupabaseConfigured } from "@/data/supabase/client";
import type { ConversionDirection } from "@/domain/conversion/types";
import { typingSourceToUnicode } from "@/domain/typing/typing-engine";
import {
  getDisplayFont,
  LEGACY_ENCODING_PROFILES,
  READY_LEGACY_ENCODING_PROFILES,
  UNICODE_DISPLAY_FONTS,
  type LegacyEncodingId,
  type UnicodeDisplayFontId,
} from "@/domain/typing/typing-profiles";
import { useI18n } from "@/i18n/I18nProvider";

const INITIAL_LEGACY = 'esjk uke Hkk"kk ;a= gS';
const INITIAL_UNICODE = "मेरा नाम भाषा यंत्र है";

type ConverterTool = "legacy" | "roman-hindi" | "translation";
type RomanOutputFormat = "unicode" | "krutidev";

export function ExchangeConverter() {
  const { t } = useI18n();
  const [tool, setTool] = useState<ConverterTool>("roman-hindi");
  const [legacyText, setLegacyText] = useState(INITIAL_LEGACY);
  const [unicodeText, setUnicodeText] = useState(INITIAL_UNICODE);
  const [legacyOutputOverride, setLegacyOutputOverride] = useState<{
    input: string;
    direction: ConversionDirection;
    profile: LegacyEncodingId;
    output: string;
  }>();
  const [direction, setDirection] = useState<ConversionDirection>("legacy-to-unicode");
  const [legacyProfile, setLegacyProfile] = useState<LegacyEncodingId>("krutidev-010");
  const [unicodeFont, setUnicodeFont] = useState<UnicodeDisplayFontId>("noto-devanagari");
  const [romanText, setRomanText] = useState("mera naam bhasha yantra hai");
  const [romanOutputFormat, setRomanOutputFormat] = useState<RomanOutputFormat>("unicode");
  const [translationSource, setTranslationSource] = useState("Good morning. Welcome to BhashaYantra.");
  const [translationOutput, setTranslationOutput] = useState("");
  const [sourceLanguage, setSourceLanguage] = useState<TranslationLanguageId>("en");
  const [targetLanguage, setTargetLanguage] = useState<TranslationLanguageId>("hi");
  const [translationProvider, setTranslationProvider] = useState(loadTranslationProviderSettings);
  const [checkingProvider, setCheckingProvider] = useState(false);
  const [status, setStatus] = useState(() => t("transliterationLive"));
  const [exportingFormat, setExportingFormat] = useState<ProductivityExportFormat>();
  const [translating, setTranslating] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // A ref owns the request before React can render its busy state. Editing the
  // request or leaving this tool invalidates it even if a provider ignores abort.
  const pendingTranslation = useRef<{ controller: AbortController } | null>(null);

  useEffect(() => () => {
    const pending = pendingTranslation.current;
    pendingTranslation.current = null;
    pending?.controller.abort();
  }, []);

  const activeLegacyProfile = READY_LEGACY_ENCODING_PROFILES.find((profile) => profile.id === legacyProfile) ?? READY_LEGACY_ENCODING_PROFILES[0];
  const activeUnicodeFont = getDisplayFont(unicodeFont);
  const activeTranslationProvider = TRANSLATION_PROVIDERS.find((provider) => provider.id === translationProvider.provider) ?? TRANSLATION_PROVIDERS[0];
  const availableTranslationLanguages = translationProvider.provider === "libretranslate"
    ? TRANSLATION_LANGUAGES.filter((language) => ["en", "hi", "bn"].includes(language.id))
    : TRANSLATION_LANGUAGES;
  const translationProviderReady = translationProvider.provider === "libretranslate"
    ? Boolean(translationProvider.libreTranslateUrl.trim())
    : isSupabaseConfigured;
  const romanResult = useMemo(() => typingSourceToUnicode(romanText, "bhashayantra-smart"), [romanText]);
  const romanLegacyResult = useMemo(() => convertText({
    input: romanResult.output,
    direction: "unicode-to-legacy",
    profile: "krutidev-010",
  }), [romanResult.output]);
  const romanOutputText = romanOutputFormat === "krutidev" ? romanLegacyResult.output : romanResult.output;
  const sourceText = tool === "legacy"
    ? direction === "legacy-to-unicode" ? legacyText : unicodeText
    : tool === "roman-hindi" ? romanText : translationSource;
  const legacyInput = direction === "legacy-to-unicode" ? legacyText : unicodeText;
  const legacyResult = useMemo(() => convertText({
    input: legacyInput,
    direction,
    profile: legacyProfile,
  }), [direction, legacyInput, legacyProfile]);
  const legacyOutputText = legacyOutputOverride?.input === legacyInput
    && legacyOutputOverride.direction === direction && legacyOutputOverride.profile === legacyProfile
    ? legacyOutputOverride.output : legacyResult.output;
  const displayedLegacyText = tool === "legacy" && direction === "unicode-to-legacy" ? legacyOutputText : legacyText;
  const displayedUnicodeText = tool === "legacy" && direction === "legacy-to-unicode" ? legacyOutputText : unicodeText;
  const warnings = (tool === "legacy"
    ? legacyResult.warnings
    : tool === "roman-hindi"
      ? romanOutputFormat === "krutidev" ? [...romanResult.warnings, ...romanLegacyResult.warnings] : romanResult.warnings
      : []).map((warning) => warning.message);
  const outputText = tool === "legacy"
    ? legacyOutputText
    : tool === "roman-hindi" ? romanOutputText : translationOutput;
  const characterCounts = useMemo(() => ({
    legacy: Array.from(displayedLegacyText).length,
    unicode: Array.from(displayedUnicodeText).length,
    roman: Array.from(romanText).length,
    romanOutput: Array.from(romanOutputText).length,
    translationSource: Array.from(translationSource).length,
    translationOutput: Array.from(translationOutput).length,
  }), [displayedLegacyText, displayedUnicodeText, romanOutputText, romanText, translationOutput, translationSource]);

  useEffect(() => {
    saveTranslationProviderSettings(translationProvider);
  }, [translationProvider]);

  function invalidateTranslation() {
    const pending = pendingTranslation.current;
    pendingTranslation.current = null;
    pending?.controller.abort();
    setTranslating(false);
    setCheckingProvider(false);
    if (tool === "translation") setStatus(t("translationReady"));
  }

  function updateTranslationProvider(settings: Partial<typeof translationProvider>) {
    invalidateTranslation();
    setTranslationProvider((current) => ({ ...current, ...settings }));
  }

  function chooseTool(nextTool: ConverterTool) {
    invalidateTranslation();
    setTool(nextTool);
    setLegacyOutputOverride(undefined);
    setStatus(t(nextTool === "legacy" ? "converterLive" : nextTool === "roman-hindi" ? "transliterationLive" : "translationReady"));
  }

  function runLegacyConversion() {
    const result = convertText({ input: sourceText, direction, profile: legacyProfile });
    setLegacyOutputOverride(undefined);
    setStatus(result.warnings.length > 0 ? t("convertedWithWarnings", { count: result.warnings.length }) : t("converterComplete"));
  }

  async function runTranslation() {
    if (pendingTranslation.current) return;
    const pending = { controller: new AbortController() };
    pendingTranslation.current = pending;
    setTranslating(true);
    setStatus(t("translationWorking"));
    try {
      const result = await translateLanguage(
        { text: translationSource, sourceLanguage, targetLanguage },
        translationProvider,
        pending.controller.signal,
      );
      if (pendingTranslation.current !== pending || pending.controller.signal.aborted) return;
      setTranslationOutput(result.translatedText);
      setStatus(`${t("translationComplete")} — ${activeTranslationProvider.name}`);
    } catch (error) {
      if (pendingTranslation.current !== pending || pending.controller.signal.aborted) return;
      setStatus(error instanceof Error ? error.message : t("translationFailed"));
    } finally {
      if (pendingTranslation.current === pending) {
        pendingTranslation.current = null;
        setTranslating(false);
      }
    }
  }

  async function checkProviderConnection() {
    if (pendingTranslation.current) return;
    const pending = { controller: new AbortController() };
    pendingTranslation.current = pending;
    setCheckingProvider(true);
    setStatus("Checking translation provider…");
    try {
      const result = await testTranslationProvider(translationProvider, pending.controller.signal);
      if (pendingTranslation.current !== pending || pending.controller.signal.aborted) return;
      setStatus(result);
    } catch (error) {
      if (pendingTranslation.current !== pending || pending.controller.signal.aborted) return;
      setStatus(error instanceof Error ? error.message : t("translationFailed"));
    } finally {
      if (pendingTranslation.current === pending) {
        pendingTranslation.current = null;
        setCheckingProvider(false);
      }
    }
  }

  function swapDirection() {
    if (tool === "legacy") {
      if (direction === "legacy-to-unicode") setUnicodeText(legacyOutputText);
      else setLegacyText(legacyOutputText);
      setLegacyOutputOverride(undefined);
      setDirection((current) => current === "legacy-to-unicode" ? "unicode-to-legacy" : "legacy-to-unicode");
      setStatus(t("directionChanged"));
      return;
    }
    if (tool === "translation") {
      invalidateTranslation();
      setSourceLanguage(targetLanguage);
      setTargetLanguage(sourceLanguage);
      if (translationOutput.trim()) {
        setTranslationSource(translationOutput);
        setTranslationOutput(translationSource);
      }
      setStatus(t("directionChanged"));
    }
  }

  function setActiveSource(value: string) {
    if (value.length > MAX_TEXT_CHARACTERS) {
      setStatus("Use no more than 60,000 text characters.");
      return;
    }
    if (tool === "legacy") {
      if (direction === "legacy-to-unicode") setLegacyText(value);
      else setUnicodeText(value);
    } else if (tool === "roman-hindi") setRomanText(value);
    else {
      invalidateTranslation();
      setTranslationSource(value);
    }
    if (tool !== "translation") setStatus(t(tool === "legacy" ? "converterLive" : "transliterationLive"));
  }

  function editLegacyPanel(value: string, panelDirection: ConversionDirection) {
    if (direction === panelDirection) setActiveSource(value);
    else setLegacyOutputOverride({ input: legacyInput, direction, profile: legacyProfile, output: value });
  }

  async function pasteSource() {
    try {
      setActiveSource(await navigator.clipboard.readText());
      setStatus(t("clipboardPasted"));
    } catch {
      setStatus(t("clipboardUnavailable"));
    }
  }

  async function copyOutput() {
    try {
      await navigator.clipboard.writeText(outputText);
      setStatus(t("outputCopied"));
    } catch {
      setStatus(t("outputCopyFailed"));
    }
  }

  function clearSource() {
    setActiveSource("");
    if (tool === "translation") setTranslationOutput("");
    setStatus(t("sourceCleared"));
  }

  function openTextFile() {
    fileInputRef.current?.click();
  }

  async function saveOutput() {
    const defaultName = tool === "translation" ? `translation-${targetLanguage}.txt` : tool === "roman-hindi" ? `roman-hindi-${romanOutputFormat === "krutidev" ? "krutidev-010" : "unicode"}.txt` : direction === "legacy-to-unicode" ? "unicode-output.txt" : "legacy-output.txt";
    try {
      downloadBrowserBlob(new Blob([outputText], { type: "text/plain;charset=utf-8" }), defaultName);
      setStatus("TXT download prepared. Save it using your browser.");
    } catch {
      setStatus(t("exportFailed"));
    }
  }

  async function exportDocument(format: Exclude<ProductivityExportFormat, "txt">) {
    if (exportingFormat || !outputText) return;
    setExportingFormat(format);
    setStatus(t("exportingDocument"));
    try {
      await saveProductivityExport({
        text: outputText,
        format,
        displayFont: (tool === "legacy" && direction === "unicode-to-legacy") || (tool === "roman-hindi" && romanOutputFormat === "krutidev") ? activeLegacyProfile.name : activeUnicodeFont.name,
        basename: `bhashayantra-${tool}`,
      });
      setStatus(`${format.toUpperCase()} download prepared. Save it using your browser.`);
    } catch {
      setStatus(t("exportFailed"));
    } finally {
      setExportingFormat(undefined);
    }
  }

  async function handleBrowserFile(file: File | undefined) {
    if (!file) return;
    try {
      setActiveSource(await readBrowserTextFile(file));
      setStatus(`${file.name} ${t("sourceOpened")}`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : t("fileReadError"));
    }
  }

  const toolDefinitions = [
    { id: "legacy" as const, icon: FileCode2, title: t("legacyFontTool"), description: t("legacyFontToolDescription") },
    { id: "roman-hindi" as const, icon: SpellCheck2, title: t("romanHindiTool"), description: t("romanHindiToolDescription") },
    { id: "translation" as const, icon: Languages, title: t("languageTranslationTool"), description: t("languageTranslationToolDescription") },
  ];

  return (
    <section className="converter-card" aria-labelledby="converter-title">
      <div className="converter-heading">
        <div><h1 id="converter-title">{t("exchangeConverter")}</h1><p>{t(tool === "legacy" ? "converterSubtitle" : tool === "roman-hindi" ? "romanConverterSubtitle" : "translationSubtitle")}</p></div>
        <div className={`converter-status-chip${tool === "translation" && !translationProviderReady ? " pending" : ""}`}>
          {tool === "translation" && !translationProviderReady ? <CloudOff aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}
          {tool === "legacy" ? <>{activeLegacyProfile.name} <ArrowLeftRight aria-hidden="true" /> Unicode</> : tool === "roman-hindi" ? <>Roman <ArrowRight aria-hidden="true" /> {romanOutputFormat === "krutidev" ? "Kruti Dev 010" : t("hindiUnicode")}</> : activeTranslationProvider.name}
        </div>
      </div>

      <div className="converter-tool-tabs" role="tablist" aria-label={t("converterTools")}>
        {toolDefinitions.map(({ id, icon: Icon, title, description }) => (
          <button type="button" role="tab" aria-selected={tool === id} className={tool === id ? "active" : ""} key={id} onClick={() => chooseTool(id)}>
            <Icon aria-hidden="true" /><span><strong>{title}</strong><small>{description}</small></span>
          </button>
        ))}
      </div>

      {tool === "translation" && (
        <div className="translation-provider-config" aria-label="Translation provider settings">
          <div className="translation-provider-field">
            <label htmlFor="translation-provider">Provider</label>
            <select
              id="translation-provider"
              value={translationProvider.provider}
              onChange={(event) => {
                const provider = event.target.value as TranslationProviderId;
                if (provider === "libretranslate") {
                  if (!["en", "hi", "bn"].includes(sourceLanguage)) setSourceLanguage("en");
                  if (!["en", "hi", "bn"].includes(targetLanguage)) setTargetLanguage("hi");
                }
                updateTranslationProvider({ provider });
              }}
            >
              {TRANSLATION_PROVIDERS.map((provider) => <option key={provider.id} value={provider.id}>{provider.name}</option>)}
            </select>
          </div>
          {translationProvider.provider === "libretranslate" ? (
            <>
              <div className="translation-provider-field translation-provider-url">
                <label htmlFor="libretranslate-url">Server URL</label>
                <input
                  id="libretranslate-url"
                  value={translationProvider.libreTranslateUrl}
                  onChange={(event) => updateTranslationProvider({ libreTranslateUrl: event.target.value })}
                  placeholder="http://127.0.0.1:5000"
                  spellCheck={false}
                />
              </div>
              <div className="translation-provider-field">
                <label htmlFor="libretranslate-key">API key <span>optional</span></label>
                <input
                  id="libretranslate-key"
                  type="password"
                  value={translationProvider.libreTranslateApiKey}
                  onChange={(event) => updateTranslationProvider({ libreTranslateApiKey: event.target.value })}
                  placeholder="Session only"
                  autoComplete="off"
                />
              </div>
            </>
          ) : (
            <div className={`translation-provider-message${isSupabaseConfigured ? " ready" : ""}`}>
              {isSupabaseConfigured ? "Cloud connection configured. Provider availability is checked when translating." : "Connect your workspace to use cloud translation."}
            </div>
          )}
          <Button variant="outline" onClick={checkProviderConnection} disabled={checkingProvider || translating || !translationProviderReady}>
            {checkingProvider ? <LoaderCircle className="spin" aria-hidden="true" /> : <Wifi aria-hidden="true" />} Check provider
          </Button>
          <div className="translation-provider-help">
            <Server aria-hidden="true" />
            {translationProvider.provider === "cloudflare-ai"
              ? <span><strong>Cloud free tier</strong> runs through your signed-in workspace without a local server. Free-tier quotas apply; there is no automatic paid fallback.</span>
              : translationProvider.provider === "google-cloud"
                ? <span><strong>Google Cloud translation</strong> runs through your signed-in workspace. Availability and provider billing depend on the server configuration.</span>
                : <span><strong>Free open-source mode</strong> runs against your own LibreTranslate server. API keys stay session-only; translation output is rejected when its script does not match the selected language.</span>}
          </div>
        </div>
      )}

      <div className="converter-grid">
        {tool === "legacy" ? (
          <EditorPanel id="legacy-editor" tone="legacy" title={t("legacySource")} selectedOption={legacyProfile} options={READY_LEGACY_ENCODING_PROFILES.map((profile) => ({ id: profile.id, label: profile.name }))} onOptionChange={(value) => { setLegacyProfile(value as LegacyEncodingId); setStatus(t("converterLive")); }} value={displayedLegacyText} count={characterCounts.legacy} isSource={direction === "legacy-to-unicode"} onChange={(value) => editLegacyPanel(value, "legacy-to-unicode")} />
        ) : tool === "roman-hindi" ? (
          <EditorPanel id="roman-editor" tone="roman" title={t("romanHindiSource")} selectedOption="bhashayantra-smart" options={[{ id: "bhashayantra-smart", label: "BhashaYantra Smart — Roman Hindi" }]} onOptionChange={() => undefined} value={romanText} count={characterCounts.roman} isSource onChange={setActiveSource} placeholder="mera naam bhasha yantra hai" />
        ) : (
          <EditorPanel id="translation-source" tone="language" title={t("sourceLanguage")} selectedOption={sourceLanguage} options={availableTranslationLanguages.map((language) => ({ id: language.id, label: language.name }))} onOptionChange={(value) => { invalidateTranslation(); setSourceLanguage(value as TranslationLanguageId); }} value={translationSource} count={characterCounts.translationSource} isSource onChange={setActiveSource} placeholder={t("translationSourcePlaceholder")} />
        )}

        <div className="converter-middle">
          <button type="button" className="swap-button" onClick={swapDirection} disabled={tool === "roman-hindi"} aria-label={t("directionChanged")} title={tool === "roman-hindi" ? t("romanDirectionFixed") : t("directionChanged")}>
            {tool === "roman-hindi" ? <ArrowRight aria-hidden="true" /> : <ArrowLeftRight aria-hidden="true" />}
          </button>
          <span className="direction-line" aria-hidden="true" />
        </div>

        {tool === "legacy" ? (
          <EditorPanel id="unicode-editor" tone="unicode" title={t("unicode")} selectedOption={unicodeFont} options={UNICODE_DISPLAY_FONTS.filter((font) => font.language === "hi").map((font) => ({ id: font.id, label: font.name }))} onOptionChange={(value) => setUnicodeFont(value as UnicodeDisplayFontId)} fontFamily={activeUnicodeFont.cssStack} value={displayedUnicodeText} count={characterCounts.unicode} isSource={direction === "unicode-to-legacy"} onChange={(value) => editLegacyPanel(value, "unicode-to-legacy")} />
        ) : tool === "roman-hindi" ? (
          <EditorPanel
            id="roman-output"
            tone={romanOutputFormat === "krutidev" ? "legacy" : "unicode"}
            title={romanOutputFormat === "krutidev" ? "Kruti Dev 010 / Legacy" : t("hindiUnicode")}
            selectedOption={romanOutputFormat === "krutidev" ? "krutidev" : `unicode:${unicodeFont}`}
            options={[
              ...UNICODE_DISPLAY_FONTS.filter((font) => font.language === "hi").map((font) => ({ id: `unicode:${font.id}`, label: `Hindi Unicode — ${font.name}` })),
              { id: "krutidev", label: "Kruti Dev 010 — Legacy output" },
            ]}
            onOptionChange={(value) => {
              setStatus(t("transliterationLive"));
              if (value === "krutidev") {
                setRomanOutputFormat("krutidev");
              } else {
                setRomanOutputFormat("unicode");
                setUnicodeFont(value.replace("unicode:", "") as UnicodeDisplayFontId);
              }
            }}
            fontFamily={romanOutputFormat === "unicode" ? activeUnicodeFont.cssStack : undefined}
            value={romanOutputText}
            count={characterCounts.romanOutput}
            isSource={false}
            onChange={() => undefined}
            readOnly
          />
        ) : (
          <EditorPanel id="translation-output" tone="unicode" title={t("targetLanguage")} selectedOption={targetLanguage} options={availableTranslationLanguages.map((language) => ({ id: language.id, label: language.name }))} onOptionChange={(value) => { invalidateTranslation(); setTargetLanguage(value as TranslationLanguageId); }} fontFamily={targetLanguage === "en" ? undefined : activeUnicodeFont.cssStack} value={translationOutput} count={characterCounts.translationOutput} isSource={false} onChange={() => undefined} readOnly placeholder={t("translationOutputPlaceholder")} />
        )}
      </div>

      <div className="converter-actions">
        <div className="action-group">
          <Button variant="outline" onClick={openTextFile}><FolderOpen aria-hidden="true" /> {t("openFile")}</Button>
          <Button variant="outline" onClick={pasteSource}><Clipboard aria-hidden="true" /> {t("paste")}</Button>
          <Button variant="danger" onClick={clearSource}><Trash2 aria-hidden="true" /> {t("clear")}</Button>
        </div>

        <Button className="convert-button" onClick={tool === "translation" ? runTranslation : tool === "legacy" ? runLegacyConversion : () => setStatus(t("transliterationLive"))} disabled={!sourceText.trim() || translating || checkingProvider || (tool === "translation" && !translationProviderReady)}>
          {translating ? <LoaderCircle className="spin" aria-hidden="true" /> : tool === "translation" ? <Languages aria-hidden="true" /> : <ArrowLeftRight aria-hidden="true" />}
          {t(tool === "translation" ? "translate" : tool === "roman-hindi" ? "transliterate" : "convert")}
        </Button>

        <div className="action-group action-group-right">
          <Button variant="success" onClick={copyOutput} disabled={!outputText}><Copy aria-hidden="true" /> {t("copy")}</Button>
          <Button variant="outline" onClick={() => exportDocument("docx")} disabled={!outputText || Boolean(exportingFormat)}>{exportingFormat === "docx" ? <LoaderCircle className="spin" aria-hidden="true" /> : <FileType2 aria-hidden="true" />} {t("saveWord")}</Button>
          <Button variant="outline" onClick={() => exportDocument("xlsx")} disabled={!outputText || Boolean(exportingFormat)}>{exportingFormat === "xlsx" ? <LoaderCircle className="spin" aria-hidden="true" /> : <FileSpreadsheet aria-hidden="true" />} {t("saveExcel")}</Button>
          <Button variant="outline" onClick={() => exportDocument("html")} disabled={!outputText || Boolean(exportingFormat)}>{exportingFormat === "html" ? <LoaderCircle className="spin" aria-hidden="true" /> : <Globe2 aria-hidden="true" />} {t("saveBrowser")}</Button>
          <Button variant="success" onClick={saveOutput} disabled={!outputText || Boolean(exportingFormat)}><Download aria-hidden="true" /> {t("download")}</Button>
        </div>
      </div>

      <div className="converter-feedback" aria-live="polite">
        {tool === "translation" ? <Cloud aria-hidden="true" /> : <FileText aria-hidden="true" />}<span>{status}</span>
        {warnings.length > 0 && <span className="warning-summary">{warnings.slice(0, 2).join(" • ")}</span>}
      </div>

      {tool === "legacy" && (
        <div className="converter-profile-coverage" aria-label={t("profileCoverage")}>
          <strong>{t("profileCoverage")}</strong>
          {LEGACY_ENCODING_PROFILES.map((profile) => (
            <span key={profile.id} className={profile.readiness === "ready" ? "ready" : "planned"}>{profile.name}<small>{profile.coverage === "bidirectional" ? t("readyBidirectional") : profile.coverage === "variant-required" ? t("shreeLipiVariantNote") : t("devlysValidationNote")}</small></span>
          ))}
        </div>
      )}

      {tool === "translation" && (
        <div className="translation-provider-note"><Languages aria-hidden="true" /><span><strong>{t("supportedLanguages")}</strong> {availableTranslationLanguages.map((language) => language.name).join(", ")}</span><small>{activeTranslationProvider.name}</small></div>
      )}

      <input ref={fileInputRef} type="file" accept=".txt,text/plain" hidden onChange={(event) => { void handleBrowserFile(event.target.files?.[0]); event.currentTarget.value = ""; }} />
    </section>
  );
}

interface EditorPanelProps {
  readonly id: string;
  readonly tone: "legacy" | "unicode" | "roman" | "language";
  readonly title: string;
  readonly selectedOption: string;
  readonly options: readonly { readonly id: string; readonly label: string; readonly disabled?: boolean }[];
  readonly onOptionChange: (value: string) => void;
  readonly fontFamily?: string;
  readonly value: string;
  readonly count: number;
  readonly isSource: boolean;
  readonly onChange: (value: string) => void;
  readonly readOnly?: boolean;
  readonly placeholder?: string;
}

function EditorPanel({ id, tone, title, selectedOption, options, onOptionChange, fontFamily, value, count, isSource, onChange, readOnly = false, placeholder }: EditorPanelProps) {
  const { t } = useI18n();
  return (
    <div className={`editor-panel editor-panel-${tone}`}>
      <div className="editor-title-row"><h2>{title}</h2>{isSource && <span className="source-badge">{t("source")}</span>}</div>
      <label className="sr-only" htmlFor={`${id}-font`}>{title}</label>
      <select id={`${id}-font`} value={selectedOption} onChange={(event) => onOptionChange(event.target.value)}>
        {options.map((option) => <option key={option.id} value={option.id} disabled={option.disabled}>{option.label}{option.disabled ? ` — ${t("validationPending")}` : ""}</option>)}
      </select>
      <label className="sr-only" htmlFor={id}>{title} text</label>
      <textarea id={id} value={value} maxLength={MAX_TEXT_CHARACTERS} onChange={(event) => onChange(event.target.value)} readOnly={readOnly} placeholder={placeholder} spellCheck={false} className={tone === "unicode" ? "devanagari" : undefined} style={fontFamily ? { fontFamily } : undefined} />
      <div className="editor-meta"><span>{count} {t("characters")}</span><span>{isSource ? t("editableSource") : t("convertedOutput")}</span></div>
    </div>
  );
}
