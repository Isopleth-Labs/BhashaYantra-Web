import { CUSTOM_PASSAGE_LIMIT } from "@/application/workspace-input";
import { TYPING_LAYOUT_PROFILES, type ReadyTypingLayoutId, type TypingLanguageCode } from "@/domain/typing/typing-profiles";

export const PRIVATE_PASSAGES_STORAGE_KEY = "bhashayantra:private-passages:v1";
export const MAX_PRIVATE_PASSAGES = 30;
export const PRIVATE_PASSAGE_TITLE_LIMIT = 100;
export const PRIVATE_PASSAGE_FILE_LIMIT = CUSTOM_PASSAGE_LIMIT * 4 + 3;
const SERIALIZED_LIMIT = MAX_PRIVATE_PASSAGES * (CUSTOM_PASSAGE_LIMIT * 2 + 1_200);
const PASSAGE_KEYS = ["id", "title", "text", "layoutId", "language", "createdAt", "updatedAt"];

export interface PrivatePassageDraft {
  readonly title: string;
  readonly text: string;
  readonly layoutId: ReadyTypingLayoutId;
}

export interface PrivatePassage extends PrivatePassageDraft {
  readonly id: string;
  readonly language: TypingLanguageCode;
  readonly createdAt: string;
  readonly updatedAt: string;
}

function wellFormed(text: string) {
  return !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(text);
}

function validLayout(value: unknown): value is ReadyTypingLayoutId {
  return TYPING_LAYOUT_PROFILES.some(layout => layout.id === value && layout.readiness === "ready");
}

function canonicalDate(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 30) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === value;
}

/** The library retains Unicode text, never a claim of official paper provenance. */
export function normalizePrivatePassageText(value: string): string {
  if (typeof value !== "string" || value.length > CUSTOM_PASSAGE_LIMIT * 2 || !wellFormed(value)) {
    throw new Error(`Use valid Unicode text, up to ${CUSTOM_PASSAGE_LIMIT.toLocaleString()} characters.`);
  }
  const normalized = value.replace(/^\uFEFF/u, "").replace(/\r\n?/gu, "\n").normalize("NFC").trim();
  if (!normalized || normalized.length > CUSTOM_PASSAGE_LIMIT || Array.from(normalized).length > CUSTOM_PASSAGE_LIMIT) {
    throw new Error(`Enter a passage of 1–${CUSTOM_PASSAGE_LIMIT.toLocaleString()} characters.`);
  }
  if (/[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/u.test(normalized)) {
    throw new Error("Remove control or directional-override characters from the passage.");
  }
  return normalized;
}

export function normalizePrivatePassageDraft(draft: PrivatePassageDraft): PrivatePassageDraft {
  if (!draft || typeof draft.title !== "string" || !wellFormed(draft.title) || !validLayout(draft.layoutId)) {
    throw new Error("Choose a supported typing layout and enter a valid title.");
  }
  if (draft.title.length > PRIVATE_PASSAGE_TITLE_LIMIT * 2 || /[\p{Cc}\u202A-\u202E\u2066-\u2069]/u.test(draft.title)) {
    throw new Error("Use a single-line title without control characters.");
  }
  const title = draft.title.normalize("NFC").replace(/\s+/gu, " ").trim();
  if (!title || Array.from(title).length > PRIVATE_PASSAGE_TITLE_LIMIT) {
    throw new Error(`Enter a title of 1–${PRIVATE_PASSAGE_TITLE_LIMIT} characters.`);
  }
  return Object.freeze({ title, text: normalizePrivatePassageText(draft.text), layoutId: draft.layoutId });
}

export function createPrivatePassage(draft: PrivatePassageDraft, id: string, now: Date): PrivatePassage {
  const normalized = normalizePrivatePassageDraft(draft);
  if (!/^[a-zA-Z0-9_-]{1,100}$/u.test(id) || !Number.isFinite(now.getTime())) throw new Error("Invalid passage identity.");
  const timestamp = now.toISOString();
  return Object.freeze({ ...normalized, id, language: normalized.layoutId === "english-qwerty" ? "en" : "hi", createdAt: timestamp, updatedAt: timestamp });
}

export function updatePrivatePassage(passage: PrivatePassage, draft: PrivatePassageDraft, now: Date): PrivatePassage {
  const updated = createPrivatePassage(draft, passage.id, now);
  return Object.freeze({ ...updated, createdAt: passage.createdAt });
}

/** Fail closed on malformed backups instead of silently deleting unknown records. */
export function parsePrivatePassageLibrary(serialized: string | null): readonly PrivatePassage[] {
  if (serialized === null) return Object.freeze([]);
  if (serialized.length > SERIALIZED_LIMIT) throw new Error("The saved passage library exceeds its supported size.");
  let parsed: unknown;
  try { parsed = JSON.parse(serialized); } catch { throw new Error("The saved passage library is unreadable. Existing storage was not changed."); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || Object.keys(parsed).some(key => key !== "schemaVersion" && key !== "passages")) {
    throw new Error("The saved passage library has an unsupported format.");
  }
  const envelope = parsed as { schemaVersion?: unknown; passages?: unknown };
  if (envelope.schemaVersion !== 1 || !Array.isArray(envelope.passages) || envelope.passages.length > MAX_PRIVATE_PASSAGES) {
    throw new Error("The saved passage library has an unsupported version or record count.");
  }
  const ids = new Set<string>();
  const passages = envelope.passages.map((record: unknown) => {
    if (!record || typeof record !== "object" || Array.isArray(record) || Object.keys(record).some(key => !PASSAGE_KEYS.includes(key))) throw new Error("The saved passage library contains an invalid record.");
    const item = record as PrivatePassage;
    if (typeof item.id !== "string" || !canonicalDate(item.createdAt) || !canonicalDate(item.updatedAt) || item.updatedAt < item.createdAt || ids.has(item.id)) throw new Error("The saved passage library contains an invalid identity or date.");
    const normalized = createPrivatePassage(item, item.id, new Date(item.updatedAt));
    if (item.language !== normalized.language || item.title !== normalized.title || item.text !== normalized.text) throw new Error("The saved passage library contains an invalid language or text record.");
    ids.add(item.id);
    return Object.freeze({ ...normalized, createdAt: item.createdAt });
  });
  return Object.freeze(passages.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)));
}

export function serializePrivatePassageLibrary(passages: readonly PrivatePassage[]): string {
  const serialized = JSON.stringify({ schemaVersion: 1, passages });
  parsePrivatePassageLibrary(serialized);
  return serialized;
}

export function privatePassageFileError(file: Pick<File, "name" | "size" | "type">): string | null {
  if (!/\.txt$/iu.test(file.name) || (file.type !== "" && file.type !== "text/plain")) return "Choose a plain-text (.txt) file.";
  if (!Number.isFinite(file.size) || file.size <= 0 || file.size > PRIVATE_PASSAGE_FILE_LIMIT) return `Choose a non-empty text file no larger than ${Math.floor(PRIVATE_PASSAGE_FILE_LIMIT / 1_000)} KB.`;
  return null;
}
