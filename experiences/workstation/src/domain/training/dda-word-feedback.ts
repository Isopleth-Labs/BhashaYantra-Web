import type { HighlightSegment } from "./mock-exam-engine";
import { DDA_DIRECT_POLICY_VERSION, DDA_DIRECT_SOURCE_URL } from "./dda-direct-format";

/** DDA Direct Recruitment 2025, printed page 81, typing instructions 13-16:
 * words are evaluated in their displayed position, with green/red feedback and
 * unrestricted correction. This bounded local tokenizer is not DDA's evaluator.
 * It intentionally does not use the omission-recovering generic alignment. */
export const DDA_WORD_FEEDBACK_VERSION = "bhashayantra-dda-positional-words-v1";
export const DDA_WORD_FEEDBACK_LIMITS = Object.freeze({ utf16Units: 60_000, words: 8_000 });
export const DDA_WORD_FEEDBACK_SOURCE = Object.freeze({
  policyVersion: DDA_DIRECT_POLICY_VERSION,
  url: DDA_DIRECT_SOURCE_URL,
  locator: "Printed page 81, typing instructions 13-16",
});

export interface DdaWordFeedbackOptions {
  /** Close the final token at submission/expiry. A live valid prefix remains
   * current, even when it already equals the expected word. */
  readonly final?: boolean;
}

export interface DdaWordFeedback {
  readonly classifierVersion: typeof DDA_WORD_FEEDBACK_VERSION;
  readonly segments: readonly HighlightSegment[];
  readonly correctWords: number;
  readonly incorrectWords: number;
  /** Includes a live, non-whitespace-terminated token. */
  readonly typedWords: number;
  /** Whitespace-terminated tokens, plus the trailing token when final=true. */
  readonly committedWords: number;
  /** Unclassified reference words, including the live current word. Untyped
   * tail is not invented as an incorrect typed word on final submission. */
  readonly pendingWords: number;
  /** Null in a final snapshot; may equal/exceed the reference word count when
   * the answer contains extra words (there is then no reference highlight). */
  readonly currentWordIndex: number | null;
  readonly certification: false;
  readonly notes: readonly string[];
}

const NOTES = Object.freeze([
  "Local positional-word proxy, not certified DDA scoring or official qualification.",
  "Words are non-whitespace runs using ECMAScript whitespace; case, punctuation and Unicode representation compare exactly without normalization.",
  "Reference whitespace is preserved for display; answer whitespace separates words and is not separately scored by this proxy.",
  "No omission recovery or word realignment; extra and out-of-order committed words are incorrect at their typed positions.",
  "Live active tokens are not counted correct/incorrect until whitespace or final submission; untyped reference tail stays pending.",
]);

function validateText(text: string): void {
  if (typeof text !== "string" || text.length > DDA_WORD_FEEDBACK_LIMITS.utf16Units
    || /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(text)) {
    throw new RangeError("Invalid or excessive DDA word-feedback text.");
  }
}

function words(text: string): readonly string[] {
  const result: string[] = [];
  for (const match of text.matchAll(/\S+/gu)) {
    result.push(match[0]);
    if (result.length > DDA_WORD_FEEDBACK_LIMITS.words) {
      throw new RangeError("DDA word-feedback word budget exceeded.");
    }
  }
  return result;
}

/** Recomputes from the retained answer after any Backspace/arrow edit. Runtime
 * is linear in bounded input size; there is no alignment matrix or lookahead. */
export function getDdaWordFeedback(
  expectedText: string,
  actualText: string,
  options: DdaWordFeedbackOptions = {},
): DdaWordFeedback {
  validateText(expectedText);
  validateText(actualText);
  if (options === null || typeof options !== "object" || Array.isArray(options)
    || (options.final !== undefined && typeof options.final !== "boolean")) {
    throw new RangeError("Invalid DDA word-feedback options.");
  }
  const expected = words(expectedText);
  const actual = words(actualText);
  const hasActiveWord = actual.length > 0 && !/\s$/u.test(actualText);
  const committedWords = actual.length - (hasActiveWord && !options.final ? 1 : 0);
  let correctWords = 0;
  for (let index = 0; index < committedWords; index += 1) {
    if (actual[index] === expected[index]) correctWords += 1;
  }
  const currentWordIndex = options.final ? null : committedWords;
  let wordIndex = 0;
  const segments: HighlightSegment[] = [];
  for (const match of expectedText.matchAll(/\S+|\s+/gu)) {
    const text = match[0];
    if (/^\s+$/u.test(text)) {
      segments.push(Object.freeze({ text, state: "pending", current: false }));
      continue;
    }
    const current = wordIndex === currentWordIndex;
    const state = wordIndex < committedWords
      ? (actual[wordIndex] === text ? "correct" : "error")
      : current
        ? (hasActiveWord && !text.startsWith(actual[wordIndex]) ? "error" : "current")
        : "pending";
    segments.push(Object.freeze({ text, state, current }));
    wordIndex += 1;
  }
  return Object.freeze({
    classifierVersion: DDA_WORD_FEEDBACK_VERSION,
    segments: Object.freeze(segments),
    correctWords,
    incorrectWords: committedWords - correctWords,
    typedWords: actual.length,
    committedWords,
    pendingWords: Math.max(0, expected.length - committedWords),
    currentWordIndex,
    certification: false as const,
    notes: NOTES,
  });
}
