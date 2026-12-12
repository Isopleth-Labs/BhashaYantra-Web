import { CUSTOM_PASSAGE_LIMIT, WORKSPACE_TEXT_LIMIT } from "@/application/workspace-input";
import type { ReadyTypingLayoutId, TypingLanguageCode } from "@/domain/typing/typing-profiles";
import { typingSourceToUnicode, unicodeToTypingSource } from "@/domain/typing/typing-engine";
import type { ExamPaper } from "./exam-paper-catalog";
import { practiceReferenceError } from "./practice-tools";
import { analyzeTypingWords } from "./titan-word-analysis";

export const practiceDurations = [30, 60, 120, 180, 300, 600, 900] as const;
export const practiceWordCounts = [10, 25, 50, 100] as const;
export const practiceLevels = ["foundation", "standard", "advanced"] as const;
export type PracticeLevel = typeof practiceLevels[number];
export type TestMode = "timed" | "word-count" | "paragraph" | "custom" | "accuracy";
export type PracticeArea = "test" | "words" | "paragraphs";
export const practiceScoringPolicy = "titan-word-practice-v2";

export const wordCollections = {
  common: "Common words", short: "Beginner words", long: "Long words", difficult: "Difficult words",
  examination: "Exam vocabulary", office: "Office vocabulary", numbers: "Numbers", punctuation: "Punctuation",
  combinations: "Difficult letter combinations", confusions: "Frequently confused spellings",
  layout: "Layout-specific words", vocabulary: "Extended vocabulary", custom: "Custom words",
  mistakes: "Previously mistyped words", "mistake-combinations": "Letter pairs from missed words",
} as const;
export type WordCollection = keyof typeof wordCollections;
type BuiltinCollection = Exclude<WordCollection, "custom" | "mistakes" | "mistake-combinations" | "vocabulary" | "layout">;

// Original practice selections. Space delimits tokens; attached punctuation stays with its word.
const originalWords: Record<TypingLanguageCode, Record<BuiltinCollection, string>> = {
  en: {
    common: "day work time home book water place room garden people morning writing practice careful answer review progress information together window paper letter record result travel read learn family office training",
    short: "an at by do go he if in is it me my no of on or so to up us we yet and ask end map pen run set try",
    long: "administration correspondence documentation congratulations accommodation responsibility interpretation authorization professional development organization registration collaboration communication environmental classification qualifications achievements",
    difficult: "accommodate questionnaire maintenance conscientious simultaneous miscellaneous perseverance indispensable entrepreneur occasionally pronunciation substantially extraordinary circumstances calendar privilege",
    examination: "candidate eligibility invigilator transcript registration admit evaluation accuracy proficiency attendance verification certificate instructions examination typing stenography jurisdiction assessment annexure declaration corrigendum candidature memorandum endorsement prescribed recruitment examiner acknowledgement",
    numbers: "0 17 24 35 62 96 108 231 507 729 1024 2048 31415 9.25 49.50 15% 1,250 30:00 2026-11-29",
    punctuation: "Yes, No. Ready? Begin! (draft) [record] file-name check-in user@example.test 3.5 A/B first; next: don't re-enter",
    combinations: "strength rhythm thorough swiftly through bright enough schedule switch string spreadsheet transcript wrist write twist acquire quality queue question inequality frequency sixth sphinx eighth glyph intertwine crossroads",
    office: "agenda approval attachment attendance balance briefing budget calendar circular clerical compliance correspondence dashboard deadline dispatch enquiry estimate expense filing forwarding indexing invoice ledger minutes noting observation payroll procurement receipt reconciliation reference reimbursement reminder requisition stationery submission summary template tender tracking verification",
    confusions: "accept except affect effect advice advise aisle isle altar alter complement compliment coarse course conscience conscious council counsel device devise indict indite loose lose principal principle quiet quite stationary stationery than then weather whether",
  },
  hi: {
    common: "घर जल दिन काम बात समय लोग नगर पुस्तक रास्ता सुबह पानी दोस्त भाषा पढ़ना लिखना परिवार विद्यार्थी अभ्यास उत्तर जानकारी विद्यालय पुस्तकालय कार्यालय तुम्हारा धीरे आज नया कमरा यात्रा",
    short: "अब तब इस उस कई घर जल दिन हम वन फल नाम कल कम चल दल नदी बस धन मन पर कर यह वह तक साथ सच हल",
    long: "जिम्मेदारी आवश्यकता प्रशासनिक अभ्यर्थियों प्रमाणपत्र प्रशिक्षणार्थी पुनर्निरीक्षण प्रतिलिपिकरण प्रसंस्करण पर्यावरणीय आत्मनिर्भरता विश्वसनीयता पारदर्शिता प्रामाणिकता पुनर्परीक्षा कार्यान्वयन हस्तलेखन",
    difficult: "आकांक्षा दृढ़ता कृतज्ञता अनुग्रह उत्कृष्ट स्वास्थ्य शृंखला भ्रांति प्रत्युत्तर साक्षात्कार संस्कृति व्यावहारिक अभ्यर्थी निष्कर्ष राष्ट्र सर्वेक्षण",
    examination: "प्रवेशपत्र अभ्यर्थी पात्रता परीक्षा प्रश्नपत्र उत्तरपुस्तिका पर्यवेक्षक उपस्थिति सत्यापन प्रमाणपत्र निर्देश मूल्यांकन वर्तनी अनुच्छेद टंकण आशुलिपि आवेदन अधिसूचना योग्यता शुद्धिपत्र अधिनियम चयनसूची प्रपत्र कार्यालयादेश पुनर्मूल्यांकन अनुप्रमाणन साक्ष्य",
    numbers: "० १७ २४ ३५ ६२ ९६ १०८ २३१ ५०७ ७२९ १०२४ २०४८ ३१४१५ ९.२५ १५% १,२५० ३०:०० 2026-11-29",
    punctuation: "हाँ, नहीं। तैयार? शुरू! (प्रारूप) [अभिलेख] प्रवेश-पत्र क्रमांक: पहला; फिर। कार्य-विवरण ३.५",
    combinations: "कि की क़दम क्षमा परीक्षा त्रिकोण ज्ञान श्रद्धा दृष्टि प्रशिक्षण प्रथम राष्ट्र प्रार्थना पर्यावरण व्यवस्था क्लर्क कृपा वर्षा धर्म रेखा कक्षा गर्भ ग्रह ग्रंथ वृष्टि दृष्टांत दुर्लभ जिज्ञासा श्रेणी ऋतु",
    office: "अनुमोदन अनुलग्नक आयव्यय आदेश आवक उत्तरदायित्व उद्यम उपस्थिति क्रमांक कार्यवृत्त भुगतान बही बैठक बजट बिल लेखा लेखापरीक्षा विवरण विवरणिका वेतन वाउचर शाखा शुल्क संचिका संचार संदर्भ संलग्नक संविदा संशोधन सत्यापन समयसीमा सामग्री सूचना हस्ताक्षर",
    confusions: "अन्य अन्न ओर और कल कला कुल कूल ग्रह गृह जीवन जीवनी दिन दीन दिशा दशा नीति नियति परिणाम परिमाण पुराना पुराण प्रसाद प्रासाद मूल मूल्य शासन शोषण श्रम शर्म समय सम्यक स्वजन सृजन हित हितैषी",
  },
};

const graphemes = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;

export function splitPracticeGraphemes(text: string) {
  if (/^[\x20-\x7e]*$/u.test(text)) return text.split("");
  return graphemes ? Array.from(graphemes.segment(text), entry => entry.segment) : Array.from(text);
}

export function practiceTokens(text: string) { return text.trim().split(/\s+/u).filter(Boolean); }

export function practiceReferenceMatchesLayout(text: string, layout: ReadyTypingLayoutId) {
  const encoded = unicodeToTypingSource(text, layout);
  return !encoded.warnings.length && /^[\t\n\r\x20-\x7e]+$/u.test(encoded.output)
    && typingSourceToUnicode(encoded.output, layout).output.normalize("NFC") === text;
}

export function practiceTime(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

export function getCollectionWords(language: TypingLanguageCode, collection: BuiltinCollection, level: PracticeLevel) {
  const words = [...new Set(practiceTokens(originalWords[language][collection]))];
  if (collection === "numbers" || collection === "punctuation" || collection === "short" || collection === "long") return words;
  const byLength = words.map(word => ({ word, size: splitPracticeGraphemes(word).length })).sort((a, b) => a.size - b.size);
  const width = Math.ceil(byLength.length * .6);
  const start = Math.round(practiceLevels.indexOf(level) / 2 * (byLength.length - width));
  const selected = new Set(byLength.slice(start, start + width).map(item => item.word));
  return words.filter(word => selected.has(word));
}

/** A local seeded permutation. Use a new seed or change the source to get a new sequence. */
export function makeWordPrompt(pool: readonly string[], count: number, order: "seeded" | "sequential", seed: number) {
  const words = [...new Set(pool.map(word => word.normalize("NFC")))];
  if (order === "seeded") {
    let state = seed >>> 0;
    for (let index = words.length - 1; index > 0; index -= 1) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const chosen = state % (index + 1);
      [words[index], words[chosen]] = [words[chosen], words[index]];
    }
  }
  if (!words.length) return "";
  const prompt: string[] = [];
  let length = 0;
  for (let index = 0; index < count; index += 1) {
    const word = words[index % words.length];
    if (length + word.length + 1 > WORKSPACE_TEXT_LIMIT) break;
    prompt.push(word);
    length += word.length + 1;
  }
  return prompt.join(" ");
}

/** Identity is text-based so the same paper under two profile labels counts as attempted. */
export function practicePaperId(paper: ExamPaper) {
  let hash = 2166136261;
  for (let index = 0; index < paper.text.length; index += 1) hash = Math.imul(hash ^ paper.text.charCodeAt(index), 16777619);
  return `${paper.language}-${paper.text.length}-${(hash >>> 0).toString(16)}`;
}

export interface PracticePaperSection {
  readonly id: string;
  readonly startWord: number;
  readonly sourceTopics: readonly string[];
  readonly purpose?: "transfer";
}

export function timedPracticePaper(selected: ExamPaper, originalPapers: readonly ExamPaper[]) {
  const ordered = [selected, ...originalPapers.filter(paper => paper.length === "full")];
  const chunks: string[] = [];
  const ids = new Set<string>();
  const papers: PracticePaperSection[] = [];
  let used = 0;
  let words = 0;
  for (const paper of ordered) {
    const id = practicePaperId(paper);
    if (ids.has(id) || used + paper.text.length + 1 > WORKSPACE_TEXT_LIMIT) continue;
    ids.add(id);
    chunks.push(paper.text);
    papers.push({ id, startWord: words, sourceTopics: paper.provenance.sourceTopicIds });
    words += paper.wordCount;
    used += paper.text.length + 1;
  }
  return { reference: chunks.join("\n"), papers };
}

export function customPracticeError(text: string, words: boolean) {
  if (!text.trim()) return words ? "Enter at least one practice word." : "Enter a passage to practise.";
  if (text.length > CUSTOM_PASSAGE_LIMIT) return "Keep custom text within 5,000 characters.";
  if (words && practiceTokens(text).some(word => splitPracticeGraphemes(word).length > 64)) return "Keep each practice word within 64 graphemes.";
  return practiceReferenceError(text);
}

export function analyzePracticeResult(reference: string, typed: string, elapsedMs: number) {
  const review = analyzeTypingWords(reference, typed);
  const clusters = splitPracticeGraphemes(typed);
  const typedUnits = clusters.filter(cluster => !/^\s+$/u.test(cluster)).length;
  const matchedUnits = review.rows.reduce((sum, row) => sum + (row.kind === "correct" ? splitPracticeGraphemes(row.typed).length : 0), 0);
  const assessed = review.summary.correct + review.summary.substitution + review.summary.missing + review.summary.extra;
  const wpm = (units: number) => elapsedMs >= 1000 ? Math.round(units * 12000 / elapsedMs) : null;
  return {
    policy: practiceScoringPolicy, review, grossWpm: wpm(typedUnits), correctWpm: wpm(matchedUnits),
    accuracy: assessed ? Math.round(1000 * review.summary.correct / assessed) / 10 : null,
    graphemes: clusters.length, codePoints: Array.from(typed).length,
  };
}
