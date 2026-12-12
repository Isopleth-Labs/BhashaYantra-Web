// Only language/script pairs with distributed source-backed content belong here.
const languageRows = [
  ['as-Beng','Assamese'], ['bn-Beng','Bengali'], ['brx-Deva','Bodo'], ['doi-Deva','Dogri'],
  ['en-Latn','English'], ['gu-Gujr','Gujarati'], ['hi-Deva','Hindi'], ['kn-Knda','Kannada'],
  ['ks-Arab','Kashmiri'], ['gom-Deva','Konkani (Goan)'], ['mai-Deva','Maithili'],
  ['ml-Mlym','Malayalam'], ['mni-Beng','Manipuri'], ['mr-Deva','Marathi'], ['ne-Deva','Nepali'],
  ['or-Orya','Odia'], ['pa-Guru','Punjabi'], ['sa-Deva','Sanskrit'], ['sat-Olck','Santali'], ['sat-Deva','Santali'],
  ['sd-Arab','Sindhi'], ['ta-Taml','Tamil'], ['te-Telu','Telugu'], ['ur-Arab','Urdu'],
  ['bho-Deva','Bhojpuri'],
] as const;

const scriptFamilies = {
  Arab: ['Arabic', '"Noto Naskh Arabic", "Nirmala UI", serif'],
  Beng: ['Bengali', '"Noto Sans Bengali", "Nirmala UI", sans-serif'],
  Deva: ['Devanagari', '"Noto Sans Devanagari", "Nirmala UI", sans-serif'],
  Gujr: ['Gujarati', '"Noto Sans Gujarati", "Nirmala UI", sans-serif'],
  Guru: ['Gurmukhi', '"Noto Sans Gurmukhi", "Nirmala UI", sans-serif'],
  Knda: ['Kannada', '"Noto Sans Kannada", "Nirmala UI", sans-serif'],
  Latn: ['Latin', '"Source Sans 3", system-ui, sans-serif'],
  Mlym: ['Malayalam', '"Noto Sans Malayalam", "Nirmala UI", sans-serif'],
  Mtei: ['Meetei Mayek', '"Noto Sans Meetei Mayek", "Nirmala UI", sans-serif'],
  Olck: ['Ol Chiki', '"Noto Sans Ol Chiki", "Nirmala UI", sans-serif'],
  Orya: ['Odia', '"Noto Sans Oriya", "Nirmala UI", sans-serif'],
  Taml: ['Tamil', '"Noto Sans Tamil", "Nirmala UI", sans-serif'],
  Telu: ['Telugu', '"Noto Sans Telugu", "Nirmala UI", sans-serif'],
} as const;

export const CORPUS_VERSION = 'singularity-corpus-1';
export const languagePacks = languageRows.map(([id, label]) => {
  const [language, scriptCode] = id.split('-');
  const [script, fontFamily] = scriptFamilies[scriptCode as keyof typeof scriptFamilies];
  return {id, label, language, script, locale: id, fontFamily,
    direction: scriptCode === 'Arab' ? 'rtl' as const : 'ltr' as const};
});
export type PackMetadata = typeof languagePacks[number];

let languageSearchLabels: string[] | undefined;

// Keyboard search describes supported input methods. The system keyboard
// includes the user's installed layouts and IMEs.
export function searchLanguagePacks(query: string): readonly PackMetadata[] {
  const words = query.normalize('NFC').trim().toLowerCase().split(/\s+/u).filter(Boolean);
  if (!words.length) return languagePacks;
  const labels = languageSearchLabels ??= languagePacks.map(meta => {
    let native = '';
    try {
      native = new Intl.DisplayNames([meta.locale], { type: 'language' }).of(meta.language) ?? '';
    } catch { /* English labels and stable locale identifiers remain available. */ }
    return [meta.label, meta.script, meta.id, native, 'System keyboard', meta.id === 'hi-Deva' ? 'InScript' : '']
      .join(' ').toLowerCase();
  });
  return languagePacks.filter((_, index) => words.every(word => labels[index].includes(word)));
}
