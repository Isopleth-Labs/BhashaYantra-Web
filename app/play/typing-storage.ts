import {
  isPackLanguage, metricsPolicy, wordMetricsPolicy, normalizeConfig, practiceQuotes, typingLanguages, typingLimits, typingModes,
  type TypingConfig, type TypingResult,
} from './typing-engine';
import { correctionPolicies, spacePolicies, typoDisplays, type CorrectionPolicy, type SoloInputRules,
  type SpacePolicy, type TypoDisplay } from './word-editing.ts';

/** Only this injected port touches storage; importing the module never accesses a browser. */
export type StoragePort = Readonly<{
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}>;

export const arenaThemes = ['dark', 'light', 'system', 'graphite', 'midnight', 'forest', 'terminal', 'contrast', 'custom'] as const;
export const arenaFonts = ['interface', 'mono', 'roboto-mono', 'serif'] as const;
export const arenaLineHeights = [1.4, 1.65, 1.9] as const;

export const caretMotions = ['instant', 'short-8', 'short-16', 'adaptive'] as const;
export type CaretMotion = typeof caretMotions[number];

export type TypingUIConfig = Readonly<{
  theme: typeof arenaThemes[number];
  fontSize: 22 | 28 | 34;
  caretStyle: 'line' | 'block' | 'underline';
  smoothCaret: boolean;
  caretMotion?: CaretMotion;
  correction?: CorrectionPolicy;
  spaceHandling?: SpacePolicy;
  typoDisplay?: TypoDisplay;
  liveStats: boolean;
  sound: boolean;
  soundVolume: number;
  blind: boolean;
  showInput: boolean;
  fontFamily?: typeof arenaFonts[number];
  lineHeight?: typeof arenaLineHeights[number];
  showTimer?: boolean;
  showWpm?: boolean;
  showAccuracy?: boolean;
  reduceMotion?: boolean;
  focusMode?: boolean;
  correctColor?: string;
  incorrectColor?: string;
  hindiInput?: 'system' | 'inscript';
}>;

export type StoredTypingConfig = Readonly<Omit<TypingConfig, 'customText'>>;

export type TypingPreferences = Readonly<{ config: StoredTypingConfig; ui: TypingUIConfig }>;
export type StorageOutcome<T> = Readonly<{ value: T; warning: string | null }>;

/** Summary only: no custom passage, prompt, input buffer, word review or replay timeline. */
export type HistoryRecord = Readonly<{
  id: string;
  dateISO: string;
  config?: StoredTypingConfig;
  policy: TypingResult['policy'];
  soloRules?: SoloInputRules;
  mode: TypingResult['mode'];
  language: TypingResult['language'];
  reason: TypingResult['reason'];
  measuredValid: boolean;
  invalidReasons: TypingResult['invalidReasons'];
  elapsedMs: number;
  wpm: number | null;
  rawWpm: number;
  accuracy: number | null;
  consistency: number | null;
  insertionAttempts: number;
  correctInsertionAttempts: number;
  characters: TypingResult['characters'];
}>;

export const STORAGE_SCHEMA_VERSION = 1;
const PREFERENCES_SCHEMA_VERSION = 2;
export const PREFERENCES_STORAGE_KEY = 'bhashayantra:typing:preferences:v1';
export const HISTORY_STORAGE_KEY = 'bhashayantra:typing:history:v1';
const GHOST_STORAGE_KEY = 'bhashayantra:typing:ghost:v1';
export type GhostPoint = Readonly<{ elapsedMs: number; correct: number }>;
export type WordGhost = Readonly<{ config: StoredTypingConfig; variant: number; soloRules?: SoloInputRules; points: readonly GhostPoint[] }>;
export const MAX_HISTORY_ENTRIES = 100;

// These bounds prevent large/corrupt imports while allowing ordinary local practice.
export const storageLimits = Object.freeze({
  preferencesCharacters: 8_192,
  historyCharacters: 262_144,
  elapsedMs: 86_400_000,
  count: 100_000_000,
  speed: 1_000_000_000,
  wallTimestampMs: 253_402_300_799_999, // Last millisecond in year 9999.
});

export const DEFAULT_UI_CONFIG: TypingUIConfig = Object.freeze({
  theme: 'dark', fontSize: 28, caretStyle: 'line', smoothCaret: true,
  liveStats: true, sound: false, soundVolume: 0.25, blind: false, showInput: false,
});

const configKeys = Object.freeze([
  'mode', 'language', 'durationSeconds', 'wordCount', 'punctuation', 'numbers',
  'quoteIndex', 'difficulty', 'stopOnError', 'quickEnd',
] as const);
const uiKeys = Object.freeze([
  'theme', 'fontSize', 'caretStyle', 'smoothCaret', 'liveStats', 'sound', 'soundVolume', 'blind', 'showInput',
] as const);
const displayToggleKeys = ['showTimer', 'showWpm', 'showAccuracy', 'reduceMotion', 'focusMode'] as const;
const appearanceKeys = ['fontFamily', 'lineHeight', 'correctColor', 'incorrectColor', 'hindiInput', 'caretMotion', 'correction', 'spaceHandling', 'typoDisplay', ...displayToggleKeys] as const;
const difficulties = Object.freeze(['normal', 'expert', 'master'] as const);
const stopPolicies = Object.freeze(['off', 'letter', 'word'] as const);
const finishReasons = Object.freeze(['deadline', 'completed', 'manual', 'failed'] as const);
const invalidReasons = Object.freeze([
  'paste', 'assisted-input', 'input-truncated', 'segmentation-fallback', 'interrupted', 'mapped-key-edits',
] as const);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Ignore inherited fields and accessors as well as unknown fields. Never spread untrusted input. */
function own(value: unknown, key: string): unknown {
  if (!isRecord(value)) return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor && 'value' in descriptor ? descriptor.value : undefined;
}

function oneOf<T extends string | number>(value: unknown, choices: readonly T[]): value is T {
  return choices.some(choice => choice === value);
}

function finiteNumber(value: unknown, maximum: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= maximum;
}

function integer(value: unknown, minimum: number, maximum: number): value is number {
  return finiteNumber(value, maximum) && Number.isSafeInteger(value) && value >= minimum;
}

function nullableNumber(value: unknown, maximum: number): value is number | null {
  return value === null || finiteNumber(value, maximum);
}

function publicConfig(input: unknown): StoredTypingConfig {
  const safeInput: Record<string, unknown> = { customText: '' };
  for (const key of configKeys) safeInput[key] = own(input, key);
  const normalized = normalizeConfig(safeInput);
  return Object.freeze({
    mode: normalized.mode, language: normalized.language,
    durationSeconds: normalized.durationSeconds, wordCount: normalized.wordCount,
    punctuation: normalized.punctuation, numbers: normalized.numbers, quoteIndex: normalized.quoteIndex,
    difficulty: normalized.difficulty, stopOnError: normalized.stopOnError, quickEnd: normalized.quickEnd,
  });
}

export const DEFAULT_PREFERENCES: TypingPreferences = Object.freeze({
  config: publicConfig({}), ui: DEFAULT_UI_CONFIG,
});

export const customArenaSurface = '#171411';

function luminance(hex: string) {
  const rgb = [1, 3, 5].map(index => {
    const component = Number.parseInt(hex.slice(index, index + 2), 16) / 255;
    return component <= 0.04045 ? component / 12.92 : ((component + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

export function validArenaColor(value: unknown): value is string {
  if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/iu.test(value)) return false;
  const a = luminance(value);
  const b = luminance(customArenaSurface);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5;
}

function publicUI(input: unknown): TypingUIConfig {
  const fontFamily = own(input, 'fontFamily') as TypingUIConfig['fontFamily'];
  const lineHeight = own(input, 'lineHeight') as TypingUIConfig['lineHeight'];
  const correctColor = own(input, 'correctColor');
  const incorrectColor = own(input, 'incorrectColor');
  const caretMotion = own(input, 'caretMotion');
  const correction = own(input, 'correction');
  const spaceHandling = own(input, 'spaceHandling');
  const typoDisplay = own(input, 'typoDisplay');
  const hindiInput = own(input, 'hindiInput') as TypingUIConfig['hindiInput'];
  const toggles: Partial<Record<typeof displayToggleKeys[number], boolean>> = {};
  for (const key of displayToggleKeys) {
    const value = own(input, key);
    if (typeof value === 'boolean') toggles[key] = value;
  }
  return Object.freeze({
    theme: oneOf(own(input, 'theme'), arenaThemes)
      ? own(input, 'theme') as TypingUIConfig['theme'] : DEFAULT_UI_CONFIG.theme,
    fontSize: oneOf(own(input, 'fontSize'), [22, 28, 34])
      ? own(input, 'fontSize') as TypingUIConfig['fontSize'] : DEFAULT_UI_CONFIG.fontSize,
    caretStyle: oneOf(own(input, 'caretStyle'), ['line', 'block', 'underline'])
      ? own(input, 'caretStyle') as TypingUIConfig['caretStyle'] : DEFAULT_UI_CONFIG.caretStyle,
    smoothCaret: typeof own(input, 'smoothCaret') === 'boolean'
      ? own(input, 'smoothCaret') as boolean : DEFAULT_UI_CONFIG.smoothCaret,
    liveStats: typeof own(input, 'liveStats') === 'boolean'
      ? own(input, 'liveStats') as boolean : DEFAULT_UI_CONFIG.liveStats,
    sound: typeof own(input, 'sound') === 'boolean' ? own(input, 'sound') as boolean : DEFAULT_UI_CONFIG.sound,
    soundVolume: finiteNumber(own(input, 'soundVolume'), 1)
      ? own(input, 'soundVolume') as number : DEFAULT_UI_CONFIG.soundVolume,
    blind: typeof own(input, 'blind') === 'boolean' ? own(input, 'blind') as boolean : DEFAULT_UI_CONFIG.blind,
    showInput: typeof own(input, 'showInput') === 'boolean'
      ? own(input, 'showInput') as boolean : DEFAULT_UI_CONFIG.showInput,
    ...(oneOf(fontFamily, arenaFonts) ? { fontFamily } : {}),
    ...(oneOf(lineHeight, arenaLineHeights) ? { lineHeight } : {}),
    ...(validArenaColor(correctColor) ? { correctColor } : {}),
    ...(validArenaColor(incorrectColor) ? { incorrectColor } : {}),
    ...(oneOf(caretMotion, caretMotions) ? { caretMotion } : {}),
    ...(oneOf(correction, correctionPolicies) ? { correction } : {}),
    ...(oneOf(spaceHandling, spacePolicies) ? { spaceHandling } : {}),
    ...(oneOf(typoDisplay, typoDisplays) ? { typoDisplay } : {}),
    ...(oneOf(hindiInput, ['system', 'inscript']) ? { hindiInput } : {}),
    ...toggles,
  });
}

function validConfig(input: unknown): boolean {
  const language = own(input, 'language');
  return isRecord(input)
    && oneOf(own(input, 'mode'), typingModes) && oneOf(language, typingLanguages)
    && integer(own(input, 'durationSeconds'), typingLimits.minDurationSeconds, typingLimits.maxDurationSeconds)
    && integer(own(input, 'wordCount'), typingLimits.minWordCount, typingLimits.maxWordCount)
    && typeof own(input, 'punctuation') === 'boolean' && typeof own(input, 'numbers') === 'boolean'
    && integer(own(input, 'quoteIndex'), 0, practiceQuotes.filter(quote => quote.language === language).length - 1)
    && oneOf(own(input, 'difficulty'), difficulties) && oneOf(own(input, 'stopOnError'), stopPolicies)
    && typeof own(input, 'quickEnd') === 'boolean';
}

function validUI(input: unknown): boolean {
  const normalized = publicUI(input);
  return isRecord(input) && [...uiKeys, ...appearanceKeys].every(key => own(input, key) === normalized[key]);
}

function preferencesVersion(ui: TypingUIConfig) {
  return appearanceKeys.some(key => ui[key] !== undefined) || !oneOf(ui.theme, ['dark', 'light', 'system'])
    ? PREFERENCES_SCHEMA_VERSION : STORAGE_SCHEMA_VERSION;
}

function outcome<T>(value: T, warning: string | null = null): StorageOutcome<T> {
  return Object.freeze({ value, warning });
}

function read(storage: StoragePort | null | undefined, key: string): StorageOutcome<string | null> {
  if (!storage) return outcome(null, 'Local storage is unavailable. Preferences and history remain in this tab.');
  try {
    const value = storage.getItem(key);
    return value === null || typeof value === 'string'
      ? outcome(value) : outcome(null, 'Local storage returned invalid data.');
  } catch {
    return outcome(null, 'Local storage is blocked. Preferences and history remain in this tab.');
  }
}

function write(storage: StoragePort | null | undefined, key: string, text: string): string | null {
  if (!storage) return 'Local storage is unavailable. Changes remain in this tab.';
  try {
    storage.setItem(key, text);
    return null;
  } catch {
    return 'Local storage could not save changes. It may be blocked or full; changes remain in this tab.';
  }
}

export function loadPreferences(storage: StoragePort | null | undefined): StorageOutcome<TypingPreferences> {
  const stored = read(storage, PREFERENCES_STORAGE_KEY);
  if (stored.warning || stored.value === null) return outcome(DEFAULT_PREFERENCES, stored.warning);
  if (stored.value.length > storageLimits.preferencesCharacters) {
    return outcome(DEFAULT_PREFERENCES, 'Saved typing preferences are too large. Defaults were restored.');
  }
  try {
    const parsed: unknown = JSON.parse(stored.value);
    const ui = own(parsed, 'ui');
    if (!validConfig(own(parsed, 'config')) || !validUI(ui)
      || own(parsed, 'version') !== preferencesVersion(ui as TypingUIConfig)) {
      return outcome(DEFAULT_PREFERENCES, 'Saved typing preferences are invalid or outdated. Defaults were restored.');
    }
    return outcome(Object.freeze({ config: publicConfig(own(parsed, 'config')), ui: publicUI(own(parsed, 'ui')) }));
  } catch {
    return outcome(DEFAULT_PREFERENCES, 'Saved typing preferences could not be read. Defaults were restored.');
  }
}

export function savePreferences(
  storage: StoragePort | null | undefined, config: unknown, ui: unknown,
): StorageOutcome<TypingPreferences> {
  const value = Object.freeze({ config: publicConfig(config), ui: publicUI(ui) });
  const version = preferencesVersion(value.ui);
  const warning = write(storage, PREFERENCES_STORAGE_KEY, JSON.stringify({ version, ...value }));
  return outcome(value, warning);
}

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.getTime() >= 0 && date.toISOString() === value;
}

function readSoloRules(input: unknown): SoloInputRules | undefined {
  const space = own(input, 'space');
  const correction = own(input, 'correction');
  if (oneOf(space, spacePolicies) && oneOf(correction, correctionPolicies)) return Object.freeze({ space, correction });
}

function summary(input: unknown): Omit<HistoryRecord, 'id' | 'dateISO' | 'config'> | null {
  const mode = own(input, 'mode');
  const policy = own(input, 'policy');
  const language = own(input, 'language');
  const reason = own(input, 'reason');
  const measuredValid = own(input, 'measuredValid');
  const reasons = own(input, 'invalidReasons');
  const elapsedMs = own(input, 'elapsedMs');
  const wpm = own(input, 'wpm');
  const rawWpm = own(input, 'rawWpm');
  const accuracy = own(input, 'accuracy');
  const consistency = own(input, 'consistency');
  const attempts = own(input, 'insertionAttempts');
  const correctAttempts = own(input, 'correctInsertionAttempts');
  const counts = own(input, 'characters');
  const correct = own(counts, 'correct');
  const incorrect = own(counts, 'incorrect');
  const extra = own(counts, 'extra');
  const missed = own(counts, 'missed');
  const ruleInput = own(input, 'soloRules');
  const soloRules = readSoloRules(ruleInput);
  if ((policy !== metricsPolicy && policy !== wordMetricsPolicy)
    || (ruleInput !== undefined && !soloRules)
    || (policy === wordMetricsPolicy ? !soloRules || soloRules.space === 'exact' : soloRules && soloRules.space !== 'exact')
    || !oneOf(mode, typingModes) || (!oneOf(language, typingLanguages) && !isPackLanguage(language))
    || !oneOf(reason, finishReasons) || typeof measuredValid !== 'boolean'
    || !Array.isArray(reasons) || reasons.length > invalidReasons.length
    || !Array.from({ length: reasons.length }, (_, index) => Object.getOwnPropertyDescriptor(reasons, String(index)))
      .every(descriptor => descriptor && 'value' in descriptor && oneOf(descriptor.value, invalidReasons))
    || new Set(reasons).size !== reasons.length
    || measuredValid !== (reasons.length === 0)
    || !finiteNumber(elapsedMs, storageLimits.elapsedMs)
    || !nullableNumber(wpm, storageLimits.speed) || !finiteNumber(rawWpm, storageLimits.speed)
    || !nullableNumber(accuracy, 100) || !nullableNumber(consistency, 100)
    || !integer(attempts, 0, storageLimits.count) || !integer(correctAttempts, 0, storageLimits.count)
    || correctAttempts > attempts
    || !integer(correct, 0, storageLimits.count) || !integer(incorrect, 0, storageLimits.count)
    || !integer(extra, 0, storageLimits.count) || !integer(missed, 0, storageLimits.count)
    || (mode === 'zen' ? wpm !== null || accuracy !== null : wpm === null)
    || (mode !== 'zen' && (attempts === 0 ? accuracy !== null : accuracy === null))) return null;
  return Object.freeze({
    policy, ...(soloRules && { soloRules }), mode, language, reason: reason as TypingResult['reason'], measuredValid,
    invalidReasons: Object.freeze([...reasons]) as TypingResult['invalidReasons'],
    elapsedMs, wpm, rawWpm, accuracy, consistency,
    insertionAttempts: attempts, correctInsertionAttempts: correctAttempts,
    characters: Object.freeze({ correct, incorrect, extra, missed }),
  });
}

function historyRecords(input: unknown): readonly HistoryRecord[] | null {
  if (!Array.isArray(input) || input.length > MAX_HISTORY_ENTRIES) return null;
  const ids = new Set<string>();
  const records: HistoryRecord[] = [];
  for (const candidate of input) {
    const id = own(candidate, 'id');
    const dateISO = own(candidate, 'dateISO');
    const config = own(candidate, 'config');
    const metrics = summary(candidate);
    if (typeof id !== 'string' || !/^typing-\d{1,15}-\d{1,6}$/.test(id) || ids.has(id)
      || !validDate(dateISO) || !metrics || (config !== undefined && !validConfig(config))) return null;
    ids.add(id);
    records.push(Object.freeze({ id, dateISO, ...(config === undefined ? {} : { config: publicConfig(config) }), ...metrics }));
  }
  return Object.freeze(records);
}

/** Local JSON parsing only. This function neither reads files nor writes/uploads anything. */
export function parseHistoryImport(text: string): StorageOutcome<readonly HistoryRecord[]> {
  if (typeof text !== 'string' || text.length > storageLimits.historyCharacters) {
    return outcome(Object.freeze([]), 'Typing history is too large or is not JSON text.');
  }
  try {
    const parsed: unknown = JSON.parse(text);
    const records = own(parsed, 'version') === STORAGE_SCHEMA_VERSION ? historyRecords(own(parsed, 'records')) : null;
    return records ? outcome(records) : outcome(Object.freeze([]), 'Typing history is invalid or uses an unsupported version.');
  } catch {
    return outcome(Object.freeze([]), 'Typing history could not be read as JSON.');
  }
}

export function exportHistory(history: readonly HistoryRecord[]): string {
  const records = historyRecords(history);
  if (!records) throw new TypeError('Cannot export invalid typing history.');
  return JSON.stringify({ version: STORAGE_SCHEMA_VERSION, records });
}

export function loadHistory(storage: StoragePort | null | undefined): StorageOutcome<readonly HistoryRecord[]> {
  const stored = read(storage, HISTORY_STORAGE_KEY);
  if (stored.warning || stored.value === null) return outcome(Object.freeze([]), stored.warning);
  return parseHistoryImport(stored.value);
}

/** Use wall time for the display date; engine finishedAtMs belongs to a monotonic clock. */
export function appendHistory(
  storage: StoragePort | null | undefined, result: TypingResult, wallNowMs: number = Date.now(), config?: unknown,
): StorageOutcome<readonly HistoryRecord[]> {
  const loaded = loadHistory(storage);
  const metrics = summary(result);
  if (!metrics || !integer(wallNowMs, 0, storageLimits.wallTimestampMs)) {
    return outcome(loaded.value, 'This result could not be saved because its summary or date is invalid.');
  }
  const ids = new Set(loaded.value.map(record => record.id));
  let sequence = 0;
  while (ids.has(`typing-${wallNowMs}-${sequence}`)) sequence += 1;
  const record = Object.freeze({
    id: `typing-${wallNowMs}-${sequence}`, dateISO: new Date(wallNowMs).toISOString(),
    ...(config === undefined ? {} : { config: publicConfig(config) }), ...metrics,
  });
  const value = Object.freeze([record, ...loaded.value].slice(0, MAX_HISTORY_ENTRIES));
  const warning = write(storage, HISTORY_STORAGE_KEY, exportHistory(value));
  return outcome(value, warning ?? loaded.warning);
}

export function clearHistory(storage: StoragePort | null | undefined): StorageOutcome<readonly HistoryRecord[]> {
  if (!storage) return outcome(Object.freeze([]), 'Local storage is unavailable. Saved history could not be cleared.');
  try {
    storage.removeItem(HISTORY_STORAGE_KEY);
    return outcome(Object.freeze([]));
  } catch {
    return outcome(Object.freeze([]), 'Local storage is blocked. Saved history could not be cleared.');
  }
}

/** Local replay stores generated rules and elapsed/count checkpoints, never a text buffer. */
export function loadGhost(storage: StoragePort | null | undefined): WordGhost | null {
  const stored = read(storage, GHOST_STORAGE_KEY).value;
  if (!stored || stored.length > 65_536) return null;
  try {
    const value: unknown = JSON.parse(stored);
    const config = own(value, 'config');
    const variant = own(value, 'variant');
    const points = own(value, 'points');
    const ruleInput = own(value, 'soloRules');
    const soloRules = readSoloRules(ruleInput);
    if ((own(value, 'version') !== 1 && own(value, 'version') !== 2) || (ruleInput !== undefined && !soloRules) || own(config, 'mode') !== 'words' || !validConfig(config)
      || typeof variant !== 'number' || !integer(variant, 0, Number.MAX_SAFE_INTEGER)
      || !Array.isArray(points) || points.length < 2 || points.length > 900) return null;
    let elapsed = -1;
    const clean: GhostPoint[] = [];
    for (const point of points) {
      const elapsedMs = own(point, 'elapsedMs');
      const correct = own(point, 'correct');
      if (typeof elapsedMs !== 'number' || !finiteNumber(elapsedMs, storageLimits.elapsedMs) || elapsedMs <= elapsed
        || typeof correct !== 'number' || !integer(correct, 0, typingLimits.inputText)) return null;
      clean.push({ elapsedMs, correct });
      elapsed = elapsedMs;
    }
    return { config: publicConfig(config), variant, ...(soloRules && { soloRules }), points: clean };
  } catch { return null; }
}

export function saveGhost(storage: StoragePort | null | undefined, run: WordGhost) {
  return write(storage, GHOST_STORAGE_KEY, JSON.stringify({
    version: run.soloRules ? 2 : 1, config: publicConfig(run.config), variant: run.variant,
    ...(run.soloRules && { soloRules: readSoloRules(run.soloRules) }),
    points: run.points.map(({ elapsedMs, correct }) => ({ elapsedMs, correct })),
  }));
}
