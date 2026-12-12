import type { ReadyTypingLayoutId, TypingLanguageCode } from "@/domain/typing/typing-profiles";
import type { PracticeLevel } from "./titan-practice";

interface VocabularySource {
  readonly layoutOrder: readonly string[];
  readonly levels: Record<PracticeLevel, readonly number[]>;
  readonly words: readonly (readonly (string | number)[])[];
}

export async function loadVocabulary(language: TypingLanguageCode): Promise<VocabularySource> {
  const data = language === "en" ? await import("./apex-vocabulary/en.json") : await import("./apex-vocabulary/hi.json");
  return data.default;
}

export function vocabularyFor(source: VocabularySource, level: PracticeLevel, method: ReadyTypingLayoutId | "native-hi") {
  const [start, end] = source.levels[level];
  const layoutIndex = source.layoutOrder.indexOf(method);
  const layoutBit = layoutIndex < 0 ? 0 : 1 << layoutIndex;
  return source.words.slice(start, end).flatMap(([word, mask]) =>
    typeof word === "string" && (!layoutBit || (typeof mask === "number" && (mask & layoutBit) !== 0)) ? [word] : []);
}
