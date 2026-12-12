import { alignWords, isStandardSpace, type SoloInputRules } from './word-editing.ts';

/**
 * Local practice policy, v1. No DOM, clock, network, storage or physical-key assumptions.
 * A word-equivalent is five NFC-normalized graphemes (spaces included). Hindi speed
 * is a practice equivalent, not an official exam or legacy-keyboard character count.
 * Net speed describes the current correct buffer; raw speed and accuracy describe
 * insertion attempts, including replaced/retyped characters. Deletion is not an attempt.
 */
export const metricsPolicy = 'local-grapheme-v1' as const;
export const wordMetricsPolicy = 'local-word-grapheme-v2' as const;
export const typingModes = Object.freeze(['time', 'words', 'quote', 'zen', 'custom'] as const);
export const typingLanguages = Object.freeze(['english', 'hindi'] as const);
export const timePresets = Object.freeze([15, 30, 60, 120] as const);
export const wordPresets = Object.freeze([10, 25, 50, 100] as const);
export const typingLimits = Object.freeze({
  minDurationSeconds: 1, maxDurationSeconds: 600,
  minWordCount: 1, maxWordCount: 1000,
  customText: 5000, zenText: 10000, inputText: 60000,
  timelineSeconds: 3600,
});
export const MAX_INPUT_LENGTH = typingLimits.inputText;

export type TypingMode = typeof typingModes[number];
export type TypingLanguage = typeof typingLanguages[number];
export type SessionStatus = 'ready' | 'running' | 'finished' | 'aborted';
export type InputSource = 'keyboard' | 'composition' | 'paste' | 'replacement' | 'other';
export type InvalidReason = 'paste' | 'assisted-input' | 'input-truncated' | 'segmentation-fallback' | 'interrupted' | 'mapped-key-edits';
export type FinishReason = 'deadline' | 'completed' | 'manual' | 'failed';
export type TypingDifficulty = 'normal' | 'expert' | 'master';
export type StopOnError = 'off' | 'letter' | 'word';
export type TypingConfig = Readonly<{
  mode: TypingMode;
  language: TypingLanguage;
  durationSeconds: number;
  wordCount: number;
  punctuation: boolean;
  numbers: boolean;
  customText: string;
  quoteIndex: number;
  difficulty: TypingDifficulty;
  stopOnError: StopOnError;
  quickEnd: boolean;
}>;

export type QuoteLength = 'short' | 'medium' | 'long';
export type PracticeQuote = Readonly<{ id: string; language: TypingLanguage; text: string; source: string; length: QuoteLength }>;
// Written for this project. No reference-site corpus, quotation or AGPL code is imported.
export const practiceQuotes: readonly PracticeQuote[] = Object.freeze([
  { id: 'en-path', language: 'english', text: 'A small step taken with care can make a difficult path easier to follow. Practice patiently, notice the details, and let steady work become a quiet habit.', source: 'Original BhashaYantra practice passage' },
  { id: 'en-window', language: 'english', text: 'Morning light enters the open window. A notebook waits on the table, ready for a new thought. We begin with one clear sentence and give every word enough space.', source: 'Original BhashaYantra practice passage' },
  { id: 'en-river', language: 'english', text: 'The river carries no list of yesterday\'s turns. It meets the next bend with the same patient movement. We can learn, correct a mistake, and continue without rushing.', source: 'Original BhashaYantra practice passage' },
  { id: 'en-line', language: 'english', text: 'One careful line is a useful beginning. Keep your pace steady and give each word your attention.', source: 'Original BhashaYantra practice passage' },
  { id: 'en-library', language: 'english', text: 'A quiet library holds many possible journeys. Some pages explain how a bridge carries its weight; others describe a garden after rain. We do not need to understand everything at once. Reading one paragraph with attention, asking a useful question, and returning tomorrow can turn a distant subject into familiar ground.', source: 'Original BhashaYantra practice passage' },
  { id: 'hi-practice', language: 'hindi', text: 'हर दिन का थोड़ा अभ्यास हमें आगे बढ़ाता है। शब्दों को ध्यान से पढ़ें, सहज गति से लिखें और गलती होने पर उसे सुधारें। नियमित प्रयास से आत्मविश्वास और स्पष्टता दोनों बढ़ते हैं।', source: 'मौलिक भाषा यंत्र अभ्यास अनुच्छेद' },
  { id: 'hi-morning', language: 'hindi', text: 'सुबह की हल्की धूप खिड़की से कमरे में आती है। मेज पर रखी पुस्तक नए विचारों का स्वागत करती है। हम एक सरल वाक्य से शुरुआत करते हैं और हर शब्द को पूरा ध्यान देते हैं।', source: 'मौलिक भाषा यंत्र अभ्यास अनुच्छेद' },
  { id: 'hi-path', language: 'hindi', text: 'रास्ता लंबा हो तो भी पहला कदम छोटा हो सकता है। धैर्य के साथ चलना हमें आसपास की सुंदरता देखने का समय देता है। सीखने की यात्रा में जिज्ञासा हमारी अच्छी साथी है।', source: 'मौलिक भाषा यंत्र अभ्यास अनुच्छेद' },
  { id: 'hi-line', language: 'hindi', text: 'शब्दों को ध्यान से पढ़ें और सहज गति से लिखें। हर दिन थोड़ा अभ्यास करें।', source: 'मौलिक भाषा यंत्र अभ्यास अनुच्छेद' },
  { id: 'hi-library', language: 'hindi', text: 'एक शांत पुस्तकालय में अनेक यात्राएँ हमारा इंतजार करती हैं। कोई पुस्तक पुल बनाने की विधि समझाती है तो कोई बारिश के बाद बगीचे की कहानी कहती है। हमें सब कुछ एक साथ सीखने की जरूरत नहीं है। एक अनुच्छेद ध्यान से पढ़ना, एक अच्छा प्रश्न पूछना और अगले दिन फिर लौटना किसी अनजान विषय को धीरे धीरे परिचित बना देता है।', source: 'मौलिक भाषा यंत्र अभ्यास अनुच्छेद' },
].map(quote => Object.freeze({ ...quote, length: quote.text.length < 100 ? 'short' : quote.text.length <= 220 ? 'medium' : 'long' } as PracticeQuote)));

export function getQuoteOptions(language: TypingLanguage): readonly (PracticeQuote & Readonly<{ index: number }>)[] {
  return Object.freeze(practiceQuotes.filter(quote => quote.language === language).map((quote, index) => Object.freeze({ ...quote, index })));
}

// Independently selected common vocabulary; these are Unicode text, not keyboard mappings.
const englishWords = Object.freeze([
  'the', 'way', 'make', 'time', 'work', 'good', 'day', 'look', 'home', 'take',
  'come', 'give', 'find', 'think', 'know', 'new', 'small', 'long', 'right', 'place',
  'world', 'hand', 'read', 'write', 'learn', 'help', 'move', 'keep', 'start', 'open',
  'close', 'turn', 'light', 'water', 'paper', 'word', 'line', 'book', 'page', 'story',
  'friend', 'family', 'people', 'city', 'road', 'house', 'room', 'door', 'window', 'table',
  'school', 'garden', 'tree', 'green', 'warm', 'clear', 'quiet', 'bright', 'early', 'today',
  'night', 'morning', 'sun', 'moon', 'rain', 'wind', 'sky', 'cloud', 'walk', 'stand',
  'talk', 'listen', 'watch', 'feel', 'bring', 'leave', 'build', 'change', 'share', 'grow',
  'care', 'hope', 'kind', 'happy', 'easy', 'simple', 'little', 'great', 'first', 'next',
  'last', 'again', 'still', 'always', 'often', 'every', 'other', 'more', 'many', 'some',
  'each', 'only', 'both', 'with', 'from', 'into', 'over', 'under', 'after', 'before',
  'around', 'near', 'here', 'there', 'where', 'when', 'why', 'how', 'practice', 'steady',
]);
const hindiWords = Object.freeze([
  'घर', 'समय', 'काम', 'दिन', 'रात', 'सुबह', 'शाम', 'पानी', 'हवा', 'धरती',
  'आकाश', 'सूरज', 'चाँद', 'पेड़', 'फूल', 'बाग', 'नदी', 'पहाड़', 'रास्ता', 'गाँव',
  'शहर', 'देश', 'भाषा', 'शब्द', 'वाक्य', 'अक्षर', 'पुस्तक', 'पन्ना', 'कहानी', 'विचार',
  'सीख', 'अभ्यास', 'प्रयास', 'ध्यान', 'धैर्य', 'गति', 'ज्ञान', 'प्रश्न', 'उत्तर', 'समझ',
  'साथ', 'मित्र', 'परिवार', 'लोग', 'बच्चा', 'शिक्षक', 'विद्यालय', 'कक्षा', 'खेल', 'गीत',
  'खुशी', 'आशा', 'विश्वास', 'शांति', 'प्रकाश', 'रंग', 'चित्र', 'कला', 'संगीत', 'आवाज',
  'हाथ', 'आँख', 'मन', 'दिल', 'दुनिया', 'खिड़की', 'दरवाजा', 'मेज', 'कुर्सी', 'कमरा',
  'आज', 'कल', 'अभी', 'फिर', 'आगे', 'पीछे', 'ऊपर', 'नीचे', 'पास', 'दूर',
  'सरल', 'सुंदर', 'नया', 'पुराना', 'अच्छा', 'साफ', 'शांत', 'तेज', 'छोटा', 'बड़ा',
  'पढ़ना', 'लिखना', 'सुनना', 'बोलना', 'देखना', 'चलना', 'बनाना', 'सोचना', 'समय', 'सहयोग',
]);

const segmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter('hi', { granularity: 'grapheme' }) : null;
export const supportsGraphemeSegmentation = segmenter !== null;

/** NFC makes canonically equivalent accents compare equally; native UTF-16 text stays intact in state. */
export function segmentText(text: string): string[] {
  if (/^[\x20-\x7E]*$/u.test(text)) return text.split('');
  const normalized = text.normalize('NFC');
  return segmenter
    ? Array.from(segmenter.segment(normalized), ({ segment }) => segment)
    : Array.from(normalized);
}

export function validateCustomText(value: unknown, preserveWhitespace = false): Readonly<{ valid: boolean; text: string; error: string | null }> {
  if (typeof value !== 'string') return Object.freeze({ valid: false, text: '', error: 'Enter a practice passage.' });
  const normalized = value.replace(/\r\n?/gu, '\n').normalize('NFC');
  const text = preserveWhitespace ? normalized : normalized.trim();
  if (!text.trim()) return Object.freeze({ valid: false, text: '', error: 'Enter a practice passage.' });
  if (text.length > typingLimits.customText) {
    return Object.freeze({ valid: false, text: '', error: 'Use no more than 5,000 characters.' });
  }
  return Object.freeze({ valid: true, text, error: null });
}

function boundedInteger(value: unknown, fallback: number, minimum: number, maximum: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(maximum, Math.max(minimum, Math.floor(value))) : fallback;
}

/** Runtime validation also covers corrupt/malformed local preferences. */
export function normalizeConfig(input: unknown = {}): TypingConfig {
  const candidate = input !== null && typeof input === 'object' ? input as Record<string, unknown> : {};
  const mode = typingModes.includes(candidate.mode as TypingMode) ? candidate.mode as TypingMode : 'time';
  const language = typingLanguages.includes(candidate.language as TypingLanguage) ? candidate.language as TypingLanguage : 'english';
  return Object.freeze({
    mode, language,
    durationSeconds: boundedInteger(candidate.durationSeconds, 30, typingLimits.minDurationSeconds, typingLimits.maxDurationSeconds),
    wordCount: boundedInteger(candidate.wordCount, 25, typingLimits.minWordCount, typingLimits.maxWordCount),
    punctuation: candidate.punctuation === true, numbers: candidate.numbers === true,
    customText: validateCustomText(candidate.customText).text,
    quoteIndex: boundedInteger(candidate.quoteIndex, 0, 0, practiceQuotes.filter(quote => quote.language === language).length - 1),
    difficulty: ['normal', 'expert', 'master'].includes(candidate.difficulty as string) ? candidate.difficulty as TypingDifficulty : 'normal',
    stopOnError: ['off', 'letter', 'word'].includes(candidate.stopOnError as string) ? candidate.stopOnError as StopOnError : 'off',
    quickEnd: candidate.quickEnd !== false,
  });
}

function safeVariant(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

/** Punctuation/numbers affect generated words/time prompts; quotes/custom passages retain their original text. */
export function createTypingPrompt(configInput: unknown, variantInput: number = 0): string {
  const config = normalizeConfig(configInput);
  const variant = safeVariant(variantInput);
  if (config.mode === 'zen') return '';
  if (config.mode === 'custom') return config.customText && !config.quickEnd ? `${config.customText} ` : config.customText;
  if (config.mode === 'quote') {
    const quotes = practiceQuotes.filter(quote => quote.language === config.language);
    const text = quotes[((variant % quotes.length) + config.quoteIndex) % quotes.length].text;
    return config.quickEnd ? text : `${text} `;
  }
  const corpus = config.language === 'hindi' ? hindiWords : englishWords;
  // Time mode never completes at prompt length. This generous bounded pool also
  // avoids ending ordinary fast practice before the longest configured deadline.
  const count = config.mode === 'time' ? Math.max(1000, config.durationSeconds * 15) : config.wordCount;
  let seed = (variant % 0x100000000) >>> 0;
  const next = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed; };
  const text = Array.from({ length: count }, (_, index) => {
    let word = corpus[index === 0 ? variant % corpus.length : next() % corpus.length];
    if (config.numbers && (index % 7 === 6 || (count < 7 && index === count - 1))) word = String(10 + next() % 990);
    if (config.punctuation) {
      if (config.language === 'english' && index % 9 === 0) word = word[0].toUpperCase() + word.slice(1);
      if (index % 9 === 8 || index === count - 1) word += config.language === 'hindi' ? '।' : '.';
      else if (index % 5 === 4) word += ',';
    }
    return word;
  }).join(' ');
  // Disabling quick end makes the final separator part of the finite target.
  return config.mode === 'words' && !config.quickEnd ? `${text} ` : text;
}

export type CharacterCounts = Readonly<{ correct: number; incorrect: number; extra: number; missed: number }>;
export type TimelinePoint = Readonly<{ second: number; wpm: number; rawWpm: number; errors: number }>;
export type LiveTypingMetrics = Readonly<{
  elapsedMs: number;
  wpm: number | null;
  rawWpm: number;
  accuracy: number | null;
  insertionAttempts: number;
  correctInsertionAttempts: number;
  characters: CharacterCounts;
  typedGraphemes: number;
  remainingSeconds: number | null;
}>;
export type TypingMetrics = LiveTypingMetrics & Readonly<{
  consistency: number | null;
  timeline: readonly TimelinePoint[];
}>;
export type PracticeLanguage = TypingLanguage | `${string}-${string}`;
export function isPackLanguage(value: unknown): value is `${string}-${string}` {
  return typeof value === 'string' && /^[a-z]{2,3}-[A-Z][a-z]{3}$/u.test(value);
}
export type ChallengeSpec = Readonly<{
  pack: `${string}-${string}`; title: string; direction: 'rtl' | 'ltr'; fontFamily?: string;
  kind: 'words' | 'sentences' | 'transcription'; contentVersion: string;
  corpus: string; category: string; band?: number; frequency?: number; seed: number; count: number;
  layout: 'system' | 'inscript'; durationSeconds?: number;
  stopOnError?: 'word';
  corpusFilters?: Readonly<{
    frequencyScope?: 'tail' | 'unobserved'; sentenceLength?: 'short' | 'long';
    punctuation?: boolean; numbers?: boolean; symbols?: boolean;
  }>;
  scoring: typeof metricsPolicy; competitive: false;
}>;

export type TypingResult = TypingMetrics & Readonly<{
  policy: typeof metricsPolicy | typeof wordMetricsPolicy;
  soloRules?: SoloInputRules;
  mode: TypingMode;
  language: PracticeLanguage;
  reason: FinishReason;
  finishedAtMs: number;
  measuredValid: boolean;
  invalidReasons: readonly InvalidReason[];
}>;
type AttemptSample = Readonly<{ second: number; attempts: number; correctAttempts: number }>;
export type TypingSession = Readonly<{
  config: TypingConfig;
  variant: number;
  prompt: string;
  finishOnExactMatch: boolean;
  challenge?: ChallengeSpec;
  soloRules?: SoloInputRules;
  exactCustom?: boolean;
  promptGraphemes: readonly string[];
  text: string;
  status: SessionStatus;
  startedAtMs: number | null;
  lastNowMs: number;
  elapsedMs: number;
  insertionAttempts: number;
  correctInsertionAttempts: number;
  samples: readonly AttemptSample[];
  invalidReasons: readonly InvalidReason[];
  result: TypingResult | null;
}>;

type BufferIndex = Readonly<{
  text: string;
  symbols: readonly string[];
  ends: readonly number[];
  correct: number;
  // On append, only the former trailing cluster can change.
  retainedPrefix: number;
}>;
const bufferIndexes = new WeakMap<readonly string[], BufferIndex>();

/** One committed buffer per prompt. Re-segment the trailing cluster on append so
 * a matra, joining character, RI or combining mark can extend it. Replacements,
 * selections and deletes take the full segmentation path. Offsets index native text. */
function indexBuffer(prompt: readonly string[], text: string): BufferIndex {
  const prior = bufferIndexes.get(prompt);
  if (prior?.text === text) return prior;
  const append = !!segmenter && prior && text.startsWith(prior.text) && prior.ends.length > 0;
  const from = append ? prior.ends.at(-2) ?? 0 : 0;
  const retainedPrefix = append ? prior.symbols.length - 1 : 0;
  const symbols = append ? prior.symbols.slice(0, retainedPrefix) : [];
  const ends = append ? prior.ends.slice(0, -1) : [];
  const tail = text.slice(from);
  if (/^[\x20-\x7E]*$/u.test(tail)) {
    for (let i = 0; i < tail.length; i++) { symbols.push(tail[i]); ends.push(from + i + 1); }
  } else if (segmenter) {
    for (const part of segmenter.segment(tail)) {
      symbols.push(part.segment.normalize('NFC'));
      ends.push(from + part.index + part.segment.length);
    }
  } else {
    let end = 0;
    for (const symbol of text) { symbols.push(symbol.normalize('NFC')); end += symbol.length; ends.push(end); }
  }
  const indexedSymbols = segmenter ? symbols : segmentText(text);
  // The removed trailing cluster may have been correct before it was extended.
  let correct = append ? prior.correct - Number(prior.symbols[retainedPrefix] === prompt[retainedPrefix]) : 0;
  for (let index = retainedPrefix; index < indexedSymbols.length; index += 1) {
    if (indexedSymbols[index] === prompt[index]) correct += 1;
  }
  const result = { text, symbols: indexedSymbols, ends, correct, retainedPrefix };
  bufferIndexes.set(prompt, result);
  return result;
}

export function sessionBuffer(session: TypingSession): BufferIndex {
  return indexBuffer(session.promptGraphemes, session.text);
}

const alignments = new WeakMap<BufferIndex, ReturnType<typeof alignWords>>();

function alignedBuffer(target: readonly string[], buffer: BufferIndex) {
  const cached = alignments.get(buffer);
  if (cached) return cached;
  const aligned = alignWords(target, buffer.symbols);
  alignments.set(buffer, aligned);
  return aligned;
}

export function sessionWords(session: TypingSession) {
  return session.soloRules && session.soloRules.space !== 'exact'
    ? alignedBuffer(session.promptGraphemes, sessionBuffer(session)) : null;
}

export function createSession(configInput: unknown = {}, variantInput: number = 0, soloRules?: SoloInputRules): TypingSession {
  let config = normalizeConfig(configInput);
  if (soloRules && config.mode === 'custom' && typeof configInput === 'object' && configInput !== null && 'customText' in configInput) {
    config = Object.freeze({ ...config, customText: validateCustomText(configInput.customText, true).text });
  }
  const variant = safeVariant(variantInput);
  const prompt = soloRules && config.mode === 'custom' ? config.customText : createTypingPrompt(config, variant);
  return sessionFor(config, variant, prompt, false, config.mode === 'time' || config.mode === 'words' ? soloRules : undefined,
    !!soloRules && config.mode === 'custom');
}

export function createChallengeSession(spec: ChallengeSpec, passage: string, soloRules?: SoloInputRules): TypingSession {
  const checked = validateCustomText(passage);
  if (!checked.valid || !isPackLanguage(spec.pack) || (spec.layout === 'inscript' && spec.pack !== 'hi-Deva'))
    throw new RangeError('Unsupported challenge text, language or layout');
  const config = normalizeConfig({ mode: spec.durationSeconds ? 'time' : 'custom',
    durationSeconds: spec.durationSeconds, language: spec.pack === 'hi-Deva' ? 'hindi' : 'english',
    stopOnError: spec.stopOnError === 'word' ? 'word' : 'off' });
  return Object.freeze({ ...sessionFor(config, spec.seed, checked.text, !!spec.durationSeconds, spec.kind === 'words' ? soloRules : undefined), challenge: Object.freeze({ ...spec, ...(spec.corpusFilters && { corpusFilters: Object.freeze({ ...spec.corpusFilters }) }) }) });
}

/** A finite English practice passage with the same monotonic clock as generated time mode. */
export function createTimedPassageSession(text: string, durationSeconds: number): TypingSession {
  const config = normalizeConfig({ mode: 'time', language: 'english', durationSeconds });
  const normalized = text.replace(/\r\n?/g, '\n').normalize('NFC');
  const prompt = normalized.length <= typingLimits.customText && normalized.trim() ? normalized : '';
  return sessionFor(config, 0, prompt, true);
}

function sessionFor(config: TypingConfig, variant: number, prompt: string, finishOnExactMatch: boolean, soloRules?: SoloInputRules, exactCustom = false): TypingSession {
  return Object.freeze({
    config, variant, prompt, finishOnExactMatch, ...(soloRules && { soloRules }), ...(exactCustom && { exactCustom }), promptGraphemes: Object.freeze(segmentText(prompt)), text: '', status: 'ready',
    startedAtMs: null, lastNowMs: 0, elapsedMs: 0, insertionAttempts: 0, correctInsertionAttempts: 0,
    samples: Object.freeze([]), invalidReasons: Object.freeze(supportsGraphemeSegmentation ? [] : ['segmentation-fallback'] as InvalidReason[]), result: null,
  });
}

function monotonicNow(session: TypingSession, suppliedNow: number): number {
  const now = typeof suppliedNow === 'number' && Number.isFinite(suppliedNow)
    ? Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, suppliedNow)) : session.lastNowMs;
  return Math.max(session.lastNowMs, now);
}

function elapsedAt(session: TypingSession, suppliedNow: number): number {
  if (session.startedAtMs === null) return 0;
  const elapsed = Math.max(0, monotonicNow(session, suppliedNow) - session.startedAtMs);
  return session.config.mode === 'time' ? Math.min(session.config.durationSeconds * 1000, elapsed) : elapsed;
}

function countCharacters(session: TypingSession, buffer: BufferIndex): CharacterCounts {
  if (session.config.mode === 'zen') return Object.freeze({ correct: 0, incorrect: 0, extra: 0, missed: 0 });
  if (session.soloRules && session.soloRules.space !== 'exact') {
    const words = alignedBuffer(session.promptGraphemes, buffer);
    return Object.freeze({ correct: words.correct, incorrect: words.incorrect, extra: words.extra,
      missed: session.config.mode === 'time' ? words.missed : words.missedAtFinish() });
  }
  const length = buffer.symbols.length;
  const targetLength = session.promptGraphemes.length;
  return Object.freeze({
    correct: buffer.correct, incorrect: Math.min(targetLength, length) - buffer.correct,
    extra: Math.max(0, length - targetLength),
    // An unused time pool is not a set of missed characters.
    missed: session.config.mode === 'time' ? 0 : Math.max(0, targetLength - length),
  });
}

function speed(count: number, elapsedMs: number): number { return elapsedMs > 0 ? count * 12000 / elapsedMs : 0; }

function samplesFor(session: TypingSession, elapsedMs: number): Readonly<{ timeline: readonly TimelinePoint[]; consistency: number | null }> {
  const completedSeconds = Math.floor(elapsedMs / 1000);
  const firstSecond = Math.max(0, completedSeconds - typingLimits.timelineSeconds);
  const bySecond = new Map(session.samples.map(sample => [sample.second, sample]));
  const rawCounts: number[] = [];
  const timeline: TimelinePoint[] = [];
  for (let second = firstSecond; second < completedSeconds; second += 1) {
    const sample = bySecond.get(second);
    const attempts = sample?.attempts ?? 0;
    const correct = sample?.correctAttempts ?? 0;
    rawCounts.push(attempts);
    timeline.push(Object.freeze({ second: second + 1, rawWpm: speed(attempts, 1000), wpm: speed(session.config.mode === 'zen' ? attempts : correct, 1000), errors: session.config.mode === 'zen' ? 0 : attempts - correct }));
  }
  const partialMs = elapsedMs % 1000;
  if (partialMs > 0) {
    const sample = bySecond.get(completedSeconds);
    const attempts = sample?.attempts ?? 0;
    const correct = sample?.correctAttempts ?? 0;
    timeline.push(Object.freeze({ second: elapsedMs / 1000, rawWpm: speed(attempts, partialMs), wpm: speed(session.config.mode === 'zen' ? attempts : correct, partialMs), errors: session.config.mode === 'zen' ? 0 : attempts - correct }));
  }
  let consistency: number | null = null;
  if (rawCounts.length >= 5) {
    const mean = rawCounts.reduce((sum, count) => sum + count, 0) / rawCounts.length;
    const variance = rawCounts.reduce((sum, count) => sum + (count - mean) ** 2, 0) / rawCounts.length;
    // 100 * (1 - population coefficient of variation), clamped to 0..100.
    // Idle complete seconds count. The chart/consistency window is the most recent hour.
    consistency = mean > 0 ? Math.max(0, Math.min(100, 100 * (1 - Math.sqrt(variance) / mean))) : 0;
  }
  return Object.freeze({ timeline: Object.freeze(timeline), consistency });
}

export function getLiveSessionMetrics(session: TypingSession, nowMs: number = session.lastNowMs): LiveTypingMetrics {
  if (session.result) return session.result;
  const elapsedMs = session.status === 'running' ? elapsedAt(session, nowMs) : session.elapsedMs;
  const buffer = sessionBuffer(session);
  const characters = countCharacters(session, buffer);
  return Object.freeze({
    elapsedMs, wpm: session.config.mode === 'zen' ? null : speed(characters.correct, elapsedMs),
    rawWpm: speed(session.insertionAttempts, elapsedMs),
    accuracy: session.config.mode === 'zen' || session.insertionAttempts === 0 ? null : session.correctInsertionAttempts / session.insertionAttempts * 100,
    insertionAttempts: session.insertionAttempts, correctInsertionAttempts: session.correctInsertionAttempts,
    characters, typedGraphemes: buffer.symbols.length,
    remainingSeconds: session.config.mode === 'time' ? Math.max(0, Math.ceil((session.config.durationSeconds * 1000 - elapsedMs) / 1000)) : null,
  });
}

export function getSessionMetrics(session: TypingSession, nowMs: number = session.lastNowMs): TypingMetrics {
  if (session.result) return session.result;
  const live = getLiveSessionMetrics(session, nowMs);
  return Object.freeze({ ...live, ...samplesFor(session, live.elapsedMs) });
}

function finalize(session: TypingSession, nowMs: number, reason: FinishReason): TypingSession {
  const elapsedMs = elapsedAt(session, nowMs);
  const finished = Object.freeze({ ...session, status: 'finished' as const, lastNowMs: nowMs, elapsedMs });
  const result = Object.freeze({
    ...getSessionMetrics(finished),
    policy: session.soloRules && session.soloRules.space !== 'exact' ? wordMetricsPolicy : metricsPolicy,
    ...(session.soloRules && { soloRules: session.soloRules }), mode: session.config.mode, language: session.challenge?.pack ?? session.config.language,
    reason, finishedAtMs: nowMs, measuredValid: session.invalidReasons.length === 0, invalidReasons: session.invalidReasons,
  });
  return Object.freeze({ ...finished, result });
}

/** Return the separator that commits the first positionally incorrect word. */
function incorrectWordBoundary(typed: readonly string[], target: readonly string[], finite: boolean): number | null {
  let start = 0;
  for (let index = 0; index < typed.length; index += 1) {
    if (/\s/u.test(typed[index])) {
      const actual = typed.slice(start, index).join('');
      const expected = target.slice(start, index).join('');
      if (actual !== expected || typed[index] !== target[index]) return index;
      start = index + 1;
    }
  }
  if (finite && typed.length >= target.length && typed.slice(start).join('') !== target.slice(start).join('')) return typed.length;
  return null;
}

/** Explicit monotonic clock input; delayed callbacks finish at the deadline, exactly once. */
export function tickSession(session: TypingSession, nowMs: number): TypingSession {
  if (session.status !== 'running') return session;
  const now = monotonicNow(session, nowMs);
  if (session.config.mode === 'time' && session.startedAtMs !== null) {
    const deadline = session.startedAtMs + session.config.durationSeconds * 1000;
    if (now >= deadline) return finalize(session, deadline, 'deadline');
  }
  const elapsedMs = elapsedAt(session, now);
  return now === session.lastNowMs ? session : Object.freeze({ ...session, lastNowMs: now, elapsedMs });
}

export function invalidateSession(session: TypingSession, reason: InvalidReason): TypingSession {
  if (session.status === 'finished' || session.status === 'aborted' || session.invalidReasons.includes(reason)) return session;
  return Object.freeze({ ...session, invalidReasons: Object.freeze([...session.invalidReasons, reason]) });
}

/** Diff the complete committed buffer by common grapheme prefix and suffix. */
export function commitInput(session: TypingSession, resultingText: string, nowMs: number, source: InputSource = 'keyboard'): TypingSession {
  if (session.status === 'finished' || session.status === 'aborted' || typeof resultingText !== 'string') return session;
  let next = tickSession(session, nowMs);
  if (next.status === 'finished' || (!next.prompt && (next.config.mode === 'custom' || next.finishOnExactMatch))) return next;
  if (source === 'paste') next = invalidateSession(next, 'paste');
  if (source === 'replacement' || source === 'other') next = invalidateSession(next, 'assisted-input');
  const maximum = next.config.mode === 'zen' ? typingLimits.zenText : next.config.mode === 'custom' ? typingLimits.customText + (next.config.quickEnd ? 0 : 1) : typingLimits.inputText;
  let text = resultingText;
  if (text.length > maximum) {
    text = text.slice(0, maximum);
    // Do not create a lone high surrogate at the truncation boundary.
    if (/[\uD800-\uDBFF]$/.test(text)) text = text.slice(0, -1);
    next = invalidateSession(next, 'input-truncated');
  }
  if (text === next.text) return next;
  const previousBuffer = sessionBuffer(next);
  const before = previousBuffer.symbols;
  const edited = indexBuffer(next.promptGraphemes, text);
  const after = edited.symbols;
  if (next.status === 'ready' && after.length === 0) return next;
  const now = monotonicNow(next, nowMs);
  // Reading the previous index immediately before the edited one makes this
  // hint valid for the current edit. Arbitrary replacements still scan from zero.
  let prefix = edited.retainedPrefix;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) prefix += 1;
  let suffix = 0;
  while (suffix < before.length - prefix && suffix < after.length - prefix && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix += 1;
  const insertedEnd = after.length - suffix;
  const attempts = insertedEnd - prefix;
  const rules = next.soloRules;
  const words = rules && rules.space !== 'exact' ? alignedBuffer(next.promptGraphemes, edited) : null;
  if (rules && rules.correction !== 'free') {
    const priorWords = alignedBuffer(next.promptGraphemes, previousBuffer);
    const floor = rules.correction === 'none' ? before.length
      : rules.correction === 'current-word' ? priorWords.currentStart : priorWords.protectedThrough;
    // A native composition or combining key may extend the final grapheme.
    const extendsEnd = text.startsWith(next.text) && after.length >= before.length;
    if (prefix < floor && !extendsEnd) return next;
  }
  if (rules?.space === 'standard' && attempts === 1 && after[prefix] === ' ' &&
    !isStandardSpace(next.text, previousBuffer.ends[prefix - 1] ?? 0, previousBuffer.ends[before.length - suffix - 1] ?? 0)) return next;
  if (next.status === 'ready') next = Object.freeze({ ...next, status: 'running', startedAtMs: now, lastNowMs: now });
  let correctAttempts = 0;
  if (next.config.mode !== 'zen') {
    for (let index = prefix; index < insertedEnd; index += 1) if (words ? words.hits[index] : after[index] === next.promptGraphemes[index]) correctAttempts += 1;
  }
  const hasError = attempts > correctAttempts && next.config.mode !== 'zen';
  const needsWordBoundary = next.config.difficulty === 'expert' || next.config.stopOnError === 'word';
  const wordBoundary = needsWordBoundary && next.config.mode !== 'zen' && attempts > 0
    ? words ? words.firstRejectedSpace : incorrectWordBoundary(after, next.promptGraphemes, next.config.mode !== 'time') : null;
  const failed = (next.config.difficulty === 'master' && hasError)
    || (next.config.difficulty === 'expert' && wordBoundary !== null);
  let acceptedText = text;
  let blockedWord = false;
  if (!failed && next.config.mode !== 'zen') {
    if (next.config.stopOnError === 'letter' && hasError) acceptedText = next.text;
    if (next.config.stopOnError === 'word' && wordBoundary !== null) {
      // Keep the active incorrect word editable, but reject the advancing separator.
      acceptedText = words
        ? wordBoundary >= before.length ? text.slice(0, edited.ends[wordBoundary - 1] ?? 0) : next.text
        : after.slice(0, wordBoundary).join('');
      blockedWord = true;
    }
  }
  const elapsedMs = elapsedAt(next, now);
  const second = Math.floor(elapsedMs / 1000);
  let samples = next.samples;
  if (attempts > 0) {
    const last = samples.at(-1);
    const previous = last?.second === second ? last : undefined;
    const oldestSecond = second - typingLimits.timelineSeconds + 1;
    const first = (samples[0]?.second ?? second) < oldestSecond ? samples.findIndex(sample => sample.second >= oldestSecond) : 0;
    const updated = samples.slice(first < 0 ? samples.length : first, previous ? -1 : undefined);
    updated.push(Object.freeze({ second, attempts: (previous?.attempts ?? 0) + attempts, correctAttempts: (previous?.correctAttempts ?? 0) + correctAttempts }));
    samples = Object.freeze(updated);
  }
  next = Object.freeze({
    ...next, text: acceptedText, lastNowMs: now, elapsedMs, samples,
    insertionAttempts: next.insertionAttempts + attempts, correctInsertionAttempts: next.correctInsertionAttempts + correctAttempts,
  });
  if (failed) return finalize(next, now, 'failed');
  if (words) {
    const complete = words.committedLast || (next.config.quickEnd && words.lastWordCorrect);
    if (!blockedWord && acceptedText === text && (next.config.mode !== 'time' || next.finishOnExactMatch) && complete) {
      return finalize(next, now, 'completed');
    }
    return next;
  }
  if (next.exactCustom) {
    return acceptedText.normalize('NFC') === next.prompt ? finalize(next, now, 'completed') : next;
  }
  if (next.finishOnExactMatch
    && (acceptedText !== text || (after.length === next.promptGraphemes.length && edited.correct === after.length))
    && acceptedText.normalize('NFC') === next.prompt) return finalize(next, now, 'completed');
  if (!blockedWord && next.config.mode !== 'time' && next.config.mode !== 'zen' && (acceptedText === text ? after.length : before.length) >= next.promptGraphemes.length) return finalize(next, now, 'completed');
  return next;
}

/** Manual finish permits partial finite prompts; zen is always finished explicitly. */
export function finishSession(session: TypingSession, nowMs: number): TypingSession {
  const next = tickSession(session, nowMs);
  return next.status === 'running' ? finalize(next, monotonicNow(next, nowMs), 'manual') : next;
}

export function abortSession(session: TypingSession, nowMs: number): TypingSession {
  if (session.status === 'finished' || session.status === 'aborted') return session;
  const now = monotonicNow(session, nowMs);
  return Object.freeze({ ...session, status: 'aborted', lastNowMs: now, elapsedMs: elapsedAt(session, now) });
}

/** A fresh session owns no previous clock, input, samples, invalidation or result. */
export function restartSession(session: TypingSession, samePrompt: boolean = false): TypingSession {
  if (session.challenge) return createChallengeSession(session.challenge, session.prompt, session.soloRules);
  if (session.finishOnExactMatch) return createTimedPassageSession(session.prompt, session.config.durationSeconds);
  return createSession(session.config, samePrompt ? session.variant : session.variant === Number.MAX_SAFE_INTEGER ? 0 : session.variant + 1, session.soloRules ?? (session.exactCustom ? { space: 'exact', correction: 'free' } : undefined));
}

export type InputAdapterState = Readonly<{ composing: boolean; compositionEndText: string | null }>;
export type TypingInputEvent = Readonly<
  { type: 'composition-start' } |
  { type: 'reset' } |
  { type: 'composition-end'; text: string; nowMs: number } |
  { type: 'input'; text: string; nowMs: number; source?: InputSource; isComposing?: boolean }
>;
export function createInputAdapterState(): InputAdapterState { return Object.freeze({ composing: false, compositionEndText: null }); }

/** Native-input adapter: ignore IME previews and deduplicate the final input event. */
export function reduceInputEvent(session: TypingSession, adapter: InputAdapterState, event: TypingInputEvent): Readonly<{ session: TypingSession; adapter: InputAdapterState }> {
  if (event.type === 'reset') return Object.freeze({ session, adapter: createInputAdapterState() });
  if (event.type === 'composition-start') return Object.freeze({ session, adapter: Object.freeze({ composing: true, compositionEndText: null }) });
  if (event.type === 'composition-end') {
    if (!adapter.composing) return Object.freeze({ session, adapter });
    return Object.freeze({ session: commitInput(session, event.text, event.nowMs, 'composition'), adapter: Object.freeze({ composing: false, compositionEndText: event.text }) });
  }
  if (adapter.composing || event.isComposing) return Object.freeze({ session: tickSession(session, event.nowMs), adapter });
  if (adapter.compositionEndText === event.text && event.source !== 'paste') {
    return Object.freeze({ session: tickSession(session, event.nowMs), adapter: createInputAdapterState() });
  }
  return Object.freeze({ session: commitInput(session, event.text, event.nowMs, event.source), adapter: createInputAdapterState() });
}
