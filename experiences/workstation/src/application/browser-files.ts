export const MAX_TEXT_IMPORT_BYTES = 256 * 1024;
export const MAX_TEXT_CHARACTERS = 60000;

/** File-input hints are not validation: bound and validate the file before reading it. */
export async function readBrowserTextFile(file: Pick<File, 'name' | 'type' | 'size' | 'arrayBuffer'>): Promise<string> {
  if (!/\.txt$/iu.test(file.name) || (file.type && file.type !== 'text/plain')) {
    throw new Error('Choose a plain-text .txt file.');
  }
  if (!Number.isSafeInteger(file.size) || file.size < 0 || file.size > MAX_TEXT_IMPORT_BYTES) {
    throw new Error('Choose a TXT file no larger than 256 KB.');
  }
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength !== file.size) throw new Error('The TXT file could not be read completely.');
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('Choose a plain-text file encoded as UTF-8.');
  }
  if (text.length > MAX_TEXT_CHARACTERS) throw new Error('Use no more than 60,000 text characters.');
  // Preserve tabs, line endings, and Unicode script controls used by Indic and RTL text.
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code < 32 && code !== 9 && code !== 10 && code !== 13) {
      throw new Error('This file contains binary data. Choose a plain-text file.');
    }
  }
  return text;
}

/** A download request is not proof that the user saved a file to disk. */
export function downloadBrowserBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename.replace(/[<>:"/\\|?*\u0000-\u001F]/gu, '-');
  anchor.hidden = true;
  document.body.append(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}
