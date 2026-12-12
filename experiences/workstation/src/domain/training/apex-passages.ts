import type { ReadyTypingLayoutId, TypingLanguageCode } from "@/domain/typing/typing-profiles";
import { apexPassageText, type ApexPassageTopic } from "./apex-passage-text";
import fingerprints from "./apex-passage-metadata.json";
import { searchPassages } from "./passage-search";
import { practiceReferenceMatchesLayout, type PracticeLevel } from "./titan-practice";

export const learningTopics: Record<ApexPassageTopic, string> = {
  general: "General knowledge", science: "Science", history: "History", geography: "Geography", polity: "Indian polity",
  office: "Office administration", computers: "Computers", education: "Education", economics: "Economics", everyday: "Everyday language",
};

export interface LearningPassage {
  readonly id: string;
  readonly version: "2026-12-03.v1";
  readonly language: TypingLanguageCode;
  readonly topic: ApexPassageTopic;
  readonly difficulty: PracticeLevel;
  readonly use: "practice" | "transfer";
  readonly title: string;
  readonly text: string;
  readonly provenance: "Original BhashaYantra passage";
  readonly rights: "BhashaYantra project use";
  readonly review: "Editorial and automated checks";
  readonly stats: { readonly sha256: string; readonly words: number; readonly codePoints: number; readonly graphemes: number };
}

function passagesFor(language: TypingLanguageCode): readonly LearningPassage[] {
  return apexPassageText.map(entry => {
    const id = `${entry.id}-${language}`;
    return { id, version: "2026-12-03.v1", language, topic: entry.topic, difficulty: entry.difficulty, use: entry.use, ...entry[language],
      provenance: "Original BhashaYantra passage", rights: "BhashaYantra project use", review: "Editorial and automated checks",
      stats: fingerprints[id as keyof typeof fingerprints] };
  });
}

const byLanguage = { en: passagesFor("en"), hi: passagesFor("hi") };

const layoutCache = new Map<string, readonly LearningPassage[]>();

export function learningPassageKey(passage: LearningPassage) {
  return `${passage.id}/${passage.version}`;
}

export function listLearningPassages(language: TypingLanguageCode, method: ReadyTypingLayoutId | "native-hi", use: LearningPassage["use"]) {
  if ((language === "en") !== (method === "english-qwerty")) return [];
  const key = `${language}/${method}/${use}`;
  const prior = layoutCache.get(key);
  if (prior) return prior;
  const result = byLanguage[language].filter(passage => {
    if (passage.use !== use) return false;
    if (method === "native-hi" || method === "english-qwerty" || method === "bhashayantra-smart") return true;
    return practiceReferenceMatchesLayout(passage.text, method);
  });
  layoutCache.set(key, result);
  return result;
}

export function searchLearningPassages(passages: readonly LearningPassage[], query: string) {
  return searchPassages(passages.map(passage => ({ value: passage, title: passage.title, text: passage.text, metadata: learningTopics[passage.topic] })), query)
    .map(({ value }) => value);
}
