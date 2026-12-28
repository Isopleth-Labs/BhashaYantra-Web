export const WORKSPACE_TEXT_LIMIT = 12_000;
export const CUSTOM_PASSAGE_LIMIT = 5_000;
export const OFFICE_CELL_LIMIT = 500;
export const AUDIO_FILE_LIMIT = 25 * 1024 * 1024;
export const RECORDING_DURATION_LIMIT_MS = 10 * 60 * 1000;

/** Size limit only. Existing engines still grade code points, not grapheme clusters. */
export function boundWorkspaceText(value: string, maximum = WORKSPACE_TEXT_LIMIT) {
  const limit = Number.isFinite(maximum) ? Math.max(0, Math.floor(maximum)) : WORKSPACE_TEXT_LIMIT;
  let text = value.slice(0, limit);
  if (text.length < value.length && /[\uD800-\uDBFF]$/u.test(text)) text = text.slice(0, -1);
  return text;
}

// Accept only a browser blob URL that round-trips as one local media identifier.
export function localAudioUrl(url: string, origin: string): string | null {
  const prefix = "blob:" + origin + "/";
  const id = url.slice(prefix.length);
  if (!/^[a-z0-9-]+$/iu.test(id)) return null;
  const local = prefix + encodeURIComponent(id);
  return local === url ? local : null;
}

const audioExtensions = new Map([
  ["mp3", "audio/mpeg"], ["wav", "audio/wav"], ["ogg", "audio/ogg"], ["webm", "audio/webm"],
  ["m4a", "audio/mp4"], ["aac", "audio/aac"], ["flac", "audio/flac"],
]);

// Preserve audio subtypes, discarding parameters. Only infer a type when the OS supplied none.
export function audioMediaType(file: Pick<File, "type" | "name">): string {
  if (!file.type) {
    const extension = /\.([a-z0-9]+)$/iu.exec(file.name)?.[1].toLowerCase();
    return extension ? audioExtensions.get(extension) ?? "" : "";
  }
  const mime = file.type.split(";", 1)[0].trim().toLowerCase();
  return /^audio\/[a-z0-9][a-z0-9!#$&^_.+-]*$/u.test(mime) ? mime : "";
}

export function audioFileError(file: Pick<File, "size" | "type" | "name">): string | null {
  if (!Number.isFinite(file.size) || file.size <= 0) return "Choose a non-empty audio file.";
  if (file.size > AUDIO_FILE_LIMIT) return "Choose an audio file no larger than 25 MB.";
  if (!audioMediaType(file)) {
    return "Choose a supported audio recording (MP3, WAV, OGG, WebM, M4A, AAC or FLAC).";
  }
  return null;
}

/** selectionStart is a UTF-16 offset; the existing feedback stream is code-point based. */
export function codePointCaret(text: string, utf16Offset: number) {
  return Array.from(text.slice(0, Math.max(0, utf16Offset))).length;
}
