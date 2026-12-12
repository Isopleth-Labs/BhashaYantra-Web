import { CORPUS_VERSION, languagePacks, type PackMetadata } from './catalogue';
export { CORPUS_VERSION, languagePacks, searchLanguagePacks } from './catalogue';

export interface LexicalEntry {
  id: string;
  form: string;
  graphemes: number;
  count: number;
  rank: number | null;
  band: number;
  categories: string[];
}
export const CORPUS_FREQUENCIES = [100, 500, 1_000, 5_000, 10_000] as const;

const sourceNotices = {
  'XorQA-IN': { license: 'MIT', formOrigin: 'Question corpus' },
  'LibreOffice UI': { license: 'MPL-2.0', formOrigin: 'Localised interface messages' },
} as const;

type CorpusSource = keyof typeof sourceNotices;
const attribution = '/arena-corpus/v1/NOTICE.txt';

// Source-attested forms with project annotations. These are selected practice
// examples, so the category does not imply a complete morphological inventory.
const curatedTags: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  'hi-Deva': {
    'क्रिया रूप · Verb forms': ['लिखा', 'लिखी'],
    'समास · Compounds': ['प्रधानमंत्री', 'विद्यालय', 'पुस्तकालय', 'क्षेत्रफल'],
  },
  'sa-Deva': {
    'समास · Compounds': ['विद्यालयः', 'विश्वविद्यालयः', 'विश्वविद्यालयस्य', 'विश्वविद्यालयाः', 'पद्मभूषणपुरस्कारं'],
  },
};

export interface LanguagePack {
  meta: PackMetadata;
  entries: LexicalEntry[];
  sentences: string[];
  categories: string[];
  frequencies: readonly number[];
  provenance: Readonly<{ source: CorpusSource; license: 'MIT' | 'MPL-2.0'; formOrigin: string; attribution: string }>;
}
type RawRow = [string, number, number, number, string[]];
interface PackData {
  id: string;
  version: string;
  source: CorpusSource;
  license: 'MIT' | 'MPL-2.0';
  attribution: string;
  sentences: string[];
  words: RawRow[];
}

function isCorpusSentence(text: unknown): text is string {
  return typeof text === 'string' && text.length > 0 && text.length <= 600 &&
    text === text.normalize('NFC') && !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(text);
}

export function decodeLanguagePack(meta: PackMetadata, raw: unknown): LanguagePack {
  const data = raw as Partial<PackData> | null;
  if (!data || data.id !== meta.id || data.version !== CORPUS_VERSION || !Array.isArray(data.words) ||
      !data.words.length || data.words.length > 20000 || !Array.isArray(data.sentences) ||
      !data.sentences.length || !data.sentences.every(isCorpusSentence))
    throw new TypeError('Invalid language pack');
  const source = data.source;
  if (typeof source !== 'string' || !Object.hasOwn(sourceNotices, source) ||
      sourceNotices[source].license !== data.license || data.attribution !== attribution)
    throw new TypeError('Unrecognised corpus provenance');
  const provenance = { source, ...sourceNotices[source], attribution };
  const categories = new Set<string>();
  const forms = new Set<string>();
  let observed = 0;
  const entries = data.words.map(row => {
    if (!Array.isArray(row) || row.length !== 5) throw new TypeError('Invalid lexical entry');
    const [form,count,graphemes,band,tags] = row;
    if (typeof form !== 'string' || !form || form.length > 100 || form !== form.normalize('NFC') || forms.has(form) ||
        !Number.isSafeInteger(count) || count < 0 || !Number.isInteger(graphemes) || graphemes < 1 ||
        !Number.isInteger(band) || band < 1 || band > 7 || !Array.isArray(tags) || !tags.every(s => typeof s === 'string' && s.length > 0))
      throw new TypeError('Invalid lexical metadata');
    forms.add(form);
    const categoriesForForm = [...tags];
    for (const [tag, examples] of Object.entries(curatedTags[meta.id] ?? {})) {
      if (examples.includes(form) && !categoriesForForm.includes(tag)) categoriesForForm.push(tag);
    }
    for (const tag of categoriesForForm) categories.add(tag);
    return {id: meta.id + '/' + form, form, graphemes, count, rank: count ? ++observed : null, band, categories:categoriesForForm};
  });
  return {
    meta, entries, sentences: data.sentences, categories: [...categories].sort(), provenance,
    frequencies: CORPUS_FREQUENCIES.filter(bound => observed >= bound),
  };
}

// A selection change fetches just one asset. Keep up to three recently used packs.
const recent = new Map<string, LanguagePack>();
export async function loadLanguagePack(id: string): Promise<LanguagePack> {
  const meta = languagePacks.find(item => item.id === id);
  if (!meta) throw new RangeError('Unknown language and script');
  const saved = recent.get(id);
  if (saved) {
    recent.delete(id);
    recent.set(id,saved);
    return saved;
  }
  const response = await fetch('/arena-corpus/v1/' + meta.id + '.json');
  if (!response.ok) throw new Error('Language asset unavailable');
  const pack = decodeLanguagePack(meta, await response.json());
  if (recent.size >= 3) recent.delete(recent.keys().next().value!);
  recent.set(id,pack);
  return pack;
}

export function searchLexicon(pack: LanguagePack, query: string, limit = 20): LexicalEntry[] {
  const prefix = query.trim().normalize('NFC').toLocaleLowerCase(pack.meta.locale);
  if (!prefix || !Number.isFinite(limit) || limit < 1) return [];
  const matches = [];
  for (const entry of pack.entries) {
    if (entry.form.toLocaleLowerCase(pack.meta.locale).startsWith(prefix)) matches.push(entry);
    if (matches.length >= Math.min(100, Math.floor(limit))) break;
  }
  return matches;
}

export const HINDI_INSCRIPT_COLLECTION = 'hindi-inscript-passages-1';

// Original transcription passages written for Arena's base and Shift layers.
const hindiInScriptPassages = [
  'आज विद्यालय में बच्चों ने पुस्तकालय का नया समय जाना।',
  'समिति ने बैठक में सभी सुझाव दर्ज किए और अगली बैठक की तारीख तय की।',
  'बारिश के बाद किसान खेत की मेड़ पर गया और उसने पानी का बहाव देखा।',
  'कक्षा में शिक्षक ने वृत्त बनाकर उसका केंद्र और त्रिज्या समझाई।',
  'कर्मचारी ने 24 आवेदन गिने और रजिस्टर में उनकी संख्या लिखी।',
  'रेलवे स्टेशन पर समय बदलने की सूचना साफ शब्दों में लिखी गई।',
  'नगर की पुरानी सड़क के किनारे लगे वृक्ष गर्मी में यात्रियों को छाया देते हैं।',
  'प्रयोग शुरू करने से पहले छात्रों ने खाली पात्र का भार मापा।',
  'दोपहर में बाजार बंद था, इसलिए हम पुस्तकालय की ओर चले गए।',
  'स्वास्थ्य केंद्र में नए पंजीकरण के लिए सुबह 9 बजे से कक्ष खुला रहेगा।',
  'यदि नदी का जल बढ़े, तो पुल के पास लगे निर्देशों का पालन करें।',
  'बैठक समाप्त होने पर सचिव ने निर्णयों की प्रति सभी सदस्यों को भेजी।',
].map(passage => passage.normalize('NFC'));

export type FrequencyScope = 'tail' | 'unobserved';
export type SentenceLength = 'short' | 'long';
export interface PackFilters {
  kind: 'words' | 'sentences';
  category?: string;
  band?: number;
  frequency?: number;
  frequencyScope?: FrequencyScope;
  sentenceLength?: SentenceLength;
  passageSource?: typeof HINDI_INSCRIPT_COLLECTION;
  punctuation?: boolean;
  numbers?: boolean;
  symbols?: boolean;
  inputAlphabet?: ReadonlySet<string>;
}
export interface PackPromptOptions extends PackFilters {
  count: number;
  seed: number;
}

export function directInputAlphabet(keys: Readonly<Record<string, string>>): ReadonlySet<string> {
  const ascii = Array.from({length:95}, (_, index) => String.fromCodePoint(0x20 + index));
  return new Set([...Object.values(keys), ...ascii.filter(key => !Object.hasOwn(keys,key))]
    .flatMap(output => [...output.normalize('NFD')]));
}

function acceptsInput(text: string, alphabet: ReadonlySet<string> | undefined) {
  return !alphabet || [...text.normalize('NFD')].every(character => alphabet.has(character));
}

const punctuation = /[\p{P}]/u;
const numbers = /[\p{Nd}]/u;
const symbols = /[%\p{Sm}]/u;
const endMarks: Record<string, string> = { Arab: '۔', Beng: '।', Deva: '।', Olck: '᱾' };

function matchesFrequency(entry: LexicalEntry, options: PackFilters) {
  if (options.frequency !== undefined) return entry.rank !== null && entry.rank <= options.frequency;
  if (options.frequencyScope === 'unobserved') return entry.rank === null;
  // The source counts distinct accepted lines. A once-observed spelling is
  // only a source singleton. It does not establish general language rarity.
  return options.frequencyScope !== 'tail' || entry.count === 1;
}

function sentenceExtent(text: string, segmenter: Intl.Segmenter | undefined) {
  return segmenter ? [...segmenter.segment(text)].length : [...text].length;
}

const passageLengths = new WeakMap<readonly string[], { lengths: number[]; shortest: number; longest: number }>();

function passageBands(passages: readonly string[], locale: string) {
  const saved = passageLengths.get(passages);
  if (saved) return saved;
  const segmenter = typeof Intl.Segmenter === 'function' ?
    new Intl.Segmenter(locale, { granularity: 'grapheme' }) : undefined;
  const lengths = passages.map(text => sentenceExtent(text, segmenter));
  const sorted = lengths.toSorted((a,b) => a - b);
  const measurement = {
    lengths,
    shortest: sorted[Math.floor((sorted.length - 1) / 4)],
    longest: sorted[Math.ceil((sorted.length - 1) * 3 / 4)],
  };
  passageLengths.set(passages, measurement);
  return measurement;
}

export function selectPackMaterial(pack: LanguagePack, options: PackFilters): string[] {
  const {kind, band, frequency, frequencyScope, category, sentenceLength, passageSource} = options;
  if (passageSource !== undefined && (passageSource !== HINDI_INSCRIPT_COLLECTION || kind !== 'sentences' || pack.meta.id !== 'hi-Deva')) {
    throw new RangeError('This passage collection is available in Hindi transcription');
  }
  if (band !== undefined && (!Number.isInteger(band) || band < 1 || band > 7))
    throw new RangeError('Invalid complexity band');
  if (frequency !== undefined && (!pack.frequencies.includes(frequency) || frequencyScope !== undefined))
    throw new RangeError('Frequency set unavailable');
  if (frequencyScope !== undefined && frequencyScope !== 'tail' && frequencyScope !== 'unobserved')
    throw new RangeError('Unknown frequency scope');

  if (kind === 'words') {
    if (sentenceLength !== undefined) throw new RangeError('Passage length applies to passages');
    return pack.entries.filter(entry => (!band || entry.band === band) && matchesFrequency(entry, options) &&
      (!category || category === 'All' || entry.categories.includes(category)) &&
      acceptsInput(entry.form, options.inputAlphabet)).map(entry => entry.form);
  }
  if (kind !== 'sentences') throw new RangeError('Invalid material');
  if (band !== undefined || frequency !== undefined || frequencyScope !== undefined || (category && category !== 'All'))
    throw new RangeError('Word filters apply to vocabulary');
  if (sentenceLength !== undefined && sentenceLength !== 'short' && sentenceLength !== 'long')
    throw new RangeError('Unknown passage length');
  const passages = passageSource ? hindiInScriptPassages : pack.sentences;
  const bands = sentenceLength ? passageBands(passages, pack.meta.locale) : undefined;
  return passages.filter((line, index) => {
    if ((options.punctuation && !punctuation.test(line)) || (options.numbers && !numbers.test(line)) ||
        (options.symbols && !symbols.test(line)) || !acceptsInput(line, options.inputAlphabet)) return false;
    if (!bands) return true;
    const length = bands.lengths[index];
    return sentenceLength === 'short' ? length <= bands.shortest : length >= bands.longest;
  });
}

export function composePackPrompt(pack: LanguagePack, options: PackPromptOptions): string {
  if (!Number.isInteger(options.count) || options.count < 1 || options.count > 100 ||
      !Number.isSafeInteger(options.seed) || options.seed < 0 || options.seed > 0xffffffff)
    throw new RangeError('Invalid corpus selection');
  const pool = selectPackMaterial(pack, options);
  if (!pool.length) throw new RangeError('No matching material');
  let state = options.seed >>> 0;
  const nextRandom = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state;
  };
  const result: string[] = [];
  for (let i = 0; i < options.count; i++) {
    const start = i % pool.length;
    const pick = start + Math.floor(nextRandom() / 0x100000000 * (pool.length - start));
    [pool[start], pool[pick]] = [pool[pick], pool[start]];
    result.push(pool[start]);
  }
  if (options.kind === 'words') {
    if (options.numbers) result.push(String(10 + nextRandom() % 990));
    if (options.symbols) result.push('+#');
    if (options.punctuation) {
      if (result.length > 2) result[1] += pack.meta.direction === 'rtl' ? '،' : ',';
      result[result.length - 1] += endMarks[pack.meta.id.split('-')[1]] ?? '.';
    }
  }
  const text = result.join(' ');
  if (!acceptsInput(text, options.inputAlphabet)) throw new RangeError('Practice rules add characters outside this keyboard layer');
  return text;
}
