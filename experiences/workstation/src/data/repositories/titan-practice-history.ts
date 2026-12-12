import { getAccountStorage, getAccountStorageScope, isStorageWritePending } from "@/data/browser-storage";
import type { PracticeArea } from "@/domain/training/titan-practice";
import type { TypingLanguageCode } from "@/domain/typing/typing-profiles";

export const TITAN_HISTORY_KEY = "bhashayantra:training:titan-history-v1";
export const TITAN_HISTORY_LIMIT = 100;

export interface PracticeHistoryEntry {
  readonly id: string;
  readonly at: number;
  readonly area: PracticeArea;
  readonly language: TypingLanguageCode;
  readonly layout: string;
  readonly title: string;
  readonly elapsedMs: number;
  readonly correctWpm: number | null;
  readonly accuracy: number | null;
  readonly papers: readonly string[];
  readonly sourceTopics?: readonly string[];
  readonly policy?: string;
  readonly estimated?: boolean;
  readonly purpose?: "transfer" | "repeat-transfer" | "repeat-words";
  readonly missed: readonly string[];
  readonly recovered: readonly string[];
}

function boundedString(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max;
}

function boundedNumber(value: unknown, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max;
}

function strings(value: unknown, count: number, length: number): value is string[] {
  return Array.isArray(value) && value.length <= count && value.every(item => boundedString(item, length));
}

function validEntry(value: unknown): value is PracticeHistoryEntry {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<PracticeHistoryEntry>;
  return boundedString(row.id, 80) && boundedNumber(row.at, 8.64e15)
    && (row.area === "test" || row.area === "words" || row.area === "paragraphs")
    && (row.language === "en" || row.language === "hi") && boundedString(row.layout, 40) && boundedString(row.title, 120)
    && boundedNumber(row.elapsedMs, Number.MAX_SAFE_INTEGER)
    && (row.correctWpm === null || boundedNumber(row.correctWpm, 200_000))
    && (row.accuracy === null || boundedNumber(row.accuracy, 100))
    && strings(row.papers, 12, 72) && (row.sourceTopics === undefined || strings(row.sourceTopics, 8, 40))
    && (row.policy === undefined || boundedString(row.policy, 60)) && (row.estimated === undefined || typeof row.estimated === "boolean")
    && (row.purpose === undefined || row.purpose === "transfer" || row.purpose === "repeat-transfer" || row.purpose === "repeat-words")
    && strings(row.missed, 40, 120) && strings(row.recovered, 40, 120);
}

export function readTitanHistory(storage: Pick<Storage, "getItem"> = getAccountStorage()) {
  try {
    const raw = storage.getItem(TITAN_HISTORY_KEY);
    if (!raw || raw.length > 2_000_000) return [];
    const rows: unknown = JSON.parse(raw);
    return Array.isArray(rows) ? rows.slice(0, TITAN_HISTORY_LIMIT).filter(validEntry) : [];
  } catch { return []; }
}

export function saveTitanHistory(entry: PracticeHistoryEntry, scope: string) {
  if (getAccountStorageScope() !== scope || !validEntry(entry)) return null;
  const storage = getAccountStorage();
  const history = [entry, ...readTitanHistory(storage).filter(row => row.id !== entry.id)].slice(0, TITAN_HISTORY_LIMIT);
  try {
    storage.setItem(TITAN_HISTORY_KEY, JSON.stringify(history));
    return { history, persisted: !isStorageWritePending(storage, TITAN_HISTORY_KEY) };
  } catch { return { history, persisted: false }; }
}

export function clearTitanHistory(scope: string, language: TypingLanguageCode, layout: string) {
  if (getAccountStorageScope() !== scope) return false;
  const storage = getAccountStorage();
  const history = readTitanHistory(storage);
  const remaining = history.filter(row => row.language !== language || row.layout !== layout);
  if (remaining.length === history.length) return true;
  try {
    if (remaining.length) storage.setItem(TITAN_HISTORY_KEY, JSON.stringify(remaining));
    else storage.removeItem(TITAN_HISTORY_KEY);
    return !isStorageWritePending(storage, TITAN_HISTORY_KEY);
  } catch { return false; }
}

export function practiceMastery(history: readonly PracticeHistoryEntry[], language: TypingLanguageCode, layout: string) {
  const records = new Map<string, { misses: number; correct: number; last: "missed" | "correct"; lastMissAt?: number; delayedRepeat: boolean }>();
  for (const row of [...history].reverse()) {
    if (row.language !== language || row.layout !== layout || row.estimated) continue;
    for (const [field, status] of [["missed", "missed"], ["recovered", "correct"]] as const) {
      for (const word of row[field]) {
        const previous = records.get(word);
        records.set(word, {
          misses: (previous?.misses ?? 0) + Number(status === "missed"),
          correct: (previous?.correct ?? 0) + Number(status === "correct"), last: status,
          lastMissAt: status === "missed" ? row.at : previous?.lastMissAt,
          delayedRepeat: Boolean(previous?.delayedRepeat || (status === "correct" && previous?.lastMissAt !== undefined && row.at - previous.lastMissAt >= 24 * 60 * 60 * 1000)),
        });
      }
    }
  }
  return [...records].sort((a, b) => b[1].misses - a[1].misses).map(([word, { misses, correct, last, delayedRepeat }]) =>
    ({ word, misses, correct, last, ...(delayedRepeat ? { delayedRepeat } : {}) }));
}
