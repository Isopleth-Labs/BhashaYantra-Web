/** SSC TT/DEST error categories from the Commission's 20 June 2022 revised
 * guidelines, Annexure-I. This bounded local classifier is NOT the Commission's
 * evaluator. It deliberately does not invent an error-percentage denominator,
 * cut-off, depression count or RRB full/half policy. */
export const SSC_ERROR_CLASSIFIER_VERSION = "bhashayantra-ssc-errors-v1";
export const SSC_ERROR_LIMITS = Object.freeze({ codePoints: 60_000, words: 8_000, alignmentCells: 750_000, lookahead: 16, joinedWords: 3, punctuationPerWord: 128 });
export const SSC_AUTHORITY_ERRORS_SOURCE = Object.freeze({
  title: "SSC revised guidelines for evaluation of Typing Test/DEST scripts (English/Hindi)",
  url: "https://www.sscer.org/matter/TypeDEST_Guidelines_20062022",
  listingUrl: "https://ssc.gov.in/for-candidates/script-evaluation",
  issuedOn: "2022-06-20", reviewedOn: "2026-10-11",
  locator: "SSC Eastern Region two-page copy: page1 Nature of Mistakes, page2 Annexure-I",
  scope: "Published category definitions and candidate instructions only; local classifier and cut-offs are not authority-certified.",
});

export type SscErrorKind = "omission" | "addition" | "repetition" | "spelling-or-substitution" | "incomplete-word" | "spacing" | "capitalisation" | "punctuation" | "transposition" | "paragraph";
export interface SscAuthorityErrorInput {
  readonly expectedText: string;
  readonly actualText: string;
  readonly language: "en" | "hi";
  /** Training uses pending tail by default. A final paper/master comparison must
   * explicitly choose whether all untyped reference words count as omissions. */
  readonly tailPolicy?: "pending" | "count-as-omission";
}
export interface SscAuthorityError {
  readonly kind: SscErrorKind;
  readonly severity: "full" | "half";
  readonly count: number;
  readonly expected?: string;
  readonly actual?: string;
  readonly expectedIndex?: number;
  readonly actualIndex?: number;
}
export interface SscAuthorityErrorReport {
  readonly classifierVersion: typeof SSC_ERROR_CLASSIFIER_VERSION;
  readonly authorityCertified: false;
  readonly fullMistakes: number;
  readonly halfMistakes: number;
  readonly weightedMistakes: number;
  readonly expectedWords: number;
  readonly typedWords: number;
  readonly pendingWords: number;
  readonly tailPolicy: "pending" | "count-as-omission";
  readonly alignmentStrategy: "exact-bounded-word-alignment" | "bounded-lookahead";
  readonly details: readonly SscAuthorityError[];
  readonly notes: readonly string[];
}

interface Token { text: string; core: string; start: number; end: number; }
interface Operation { kind: "pair" | "omit" | "add" | "join" | "split" | "transpose"; reference: number; typed: number; referenceCount: number; typedCount: number; }
const punctuation = /\p{P}/gu;
const lexicalCore = (text: string) => text.replace(punctuation, "").toLocaleLowerCase("en");
function validate(text: string) {
  if (typeof text !== "string" || text.length > SSC_ERROR_LIMITS.codePoints * 2 || Array.from(text).length > SSC_ERROR_LIMITS.codePoints
    || /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(text)) throw new RangeError("Invalid SSC classification input.");
}
function tokenize(text: string): Token[] {
  const result: Token[] = [];
  for (const match of text.matchAll(/\S+/gu)) {
    result.push({ text: match[0], core: lexicalCore(match[0]), start: match.index, end: match.index + match[0].length });
    if (result.length > SSC_ERROR_LIMITS.words) throw new RangeError("SSC classification word budget exceeded.");
  }
  return result;
}
function joinedCore(tokens: readonly Token[], start: number, count: number) { return tokens.slice(start, start + count).map((token) => token.core).join(""); }
function canJoin(left: readonly Token[], right: readonly Token[], reference: number, typed: number, count: number, split: boolean) {
  const target = split ? left[reference]?.core : right[typed]?.core;
  const source = split ? right : left;
  const start = split ? typed : reference;
  return Boolean(target && source[start + count - 1] && joinedCore(source, start, count) === target);
}
function canTranspose(left: readonly Token[], right: readonly Token[], reference: number, typed: number) {
  return Boolean(left[reference + 1] && right[typed + 1] && left[reference].core && left[reference + 1].core
    && left[reference].core !== left[reference + 1].core
    && left[reference].core === right[typed + 1].core && left[reference + 1].core === right[typed].core);
}
function alignLookahead(left: readonly Token[], right: readonly Token[]) {
  const operations: Operation[] = [];
  let reference = 0; let typed = 0;
  const append = (kind: Operation["kind"], referenceCount: number, typedCount: number) => {
    operations.push({ kind, reference, typed, referenceCount, typedCount }); reference += referenceCount; typed += typedCount;
  };
  while (reference < left.length && typed < right.length) {
    if (left[reference].core === right[typed].core) { append("pair", 1, 1); continue; }
    if (canTranspose(left, right, reference, typed)) { append("transpose", 2, 2); continue; }
    let structureFound = false;
    for (let count = 2; count <= SSC_ERROR_LIMITS.joinedWords; count += 1) {
      if (canJoin(left, right, reference, typed, count, false)) { append("join", count, 1); structureFound = true; break; }
      if (canJoin(left, right, reference, typed, count, true)) { append("split", 1, count); structureFound = true; break; }
    }
    if (structureFound) continue;
    let omitted = 0; let added = 0;
    for (let offset = 1; offset <= SSC_ERROR_LIMITS.lookahead; offset += 1) {
      if (!omitted && left[reference + offset]?.core === right[typed].core) omitted = offset;
      if (!added && right[typed + offset]?.core === left[reference].core) added = offset;
    }
    if (omitted && (!added || omitted <= added)) append("omit", omitted, 0);
    else if (added) append("add", 0, added);
    else append("pair", 1, 1);
  }
  if (typed < right.length) append("add", 0, right.length - typed);
  return { operations, attemptedEnd: reference };
}
/** Alignment chooses lexical identity before formatting severity. Otherwise
 * several half-errors could be incorrectly collapsed into a cheaper full error. */
function align(left: readonly Token[], right: readonly Token[], countTail: boolean) {
  const width = right.length + 1; const cells = (left.length + 1) * width;
  if (cells > SSC_ERROR_LIMITS.alignmentCells) return { ...alignLookahead(left, right), strategy: "bounded-lookahead" as const };
  const scores = new Int32Array(cells); const steps = new Uint8Array(cells);
  for (let row = 1; row <= left.length; row += 1) { scores[row * width] = row * 10; steps[row * width] = 2; }
  for (let column = 1; column <= right.length; column += 1) { scores[column] = column * 10; steps[column] = 3; }
  for (let row = 1; row <= left.length; row += 1) {
    for (let column = 1; column <= right.length; column += 1) {
      const position = row * width + column;
      let best = scores[position - width - 1] + (left[row - 1].core === right[column - 1].core ? 0 : 10); let step = 1;
      if (scores[position - width] + 10 < best) { best = scores[position - width] + 10; step = 2; }
      if (scores[position - 1] + 10 < best) { best = scores[position - 1] + 10; step = 3; }
      if (row >= 2 && column >= 2 && canTranspose(left, right, row - 2, column - 2) && scores[position - 2 * width - 2] + 1 < best) {
        best = scores[position - 2 * width - 2] + 1; step = 4;
      }
      for (let count = 2; count <= SSC_ERROR_LIMITS.joinedWords; count += 1) {
        if (row >= count && canJoin(left, right, row - count, column - 1, count, false) && scores[position - count * width - 1] + count - 1 < best) {
          best = scores[position - count * width - 1] + count - 1; step = count === 2 ? 5 : 6;
        }
        if (column >= count && canJoin(left, right, row - 1, column - count, count, true) && scores[position - width - count] + count - 1 < best) {
          best = scores[position - width - count] + count - 1; step = count === 2 ? 7 : 8;
        }
      }
      scores[position] = best; steps[position] = step;
    }
  }
  let row = left.length; let column = right.length;
  if (!countTail) {
    row = 0;
    for (let candidate = 1; candidate <= left.length; candidate += 1) if (scores[candidate * width + column] <= scores[row * width + column]) row = candidate;
    // A completed last word matching a nearby later reference word is evidence
    // of intervening omissions, not a cheaper substitution plus invented tail.
    // The finite anchor window prevents a common word far down the paper from
    // causing a large speculative omission block in prefix-practice feedback.
    if (column && left[row - 1]?.core !== right[column - 1].core) {
      const initialRow = row; let anchoredRow = -1;
      for (let candidate = Math.max(1, initialRow); candidate <= Math.min(left.length, initialRow + SSC_ERROR_LIMITS.lookahead); candidate += 1) {
        if (left[candidate - 1].core === right[column - 1].core && (anchoredRow < 0 || scores[candidate * width + column] < scores[anchoredRow * width + column])) anchoredRow = candidate;
      }
      if (anchoredRow >= 0) row = anchoredRow;
    }
  }
  const attemptedEnd = row; const operations: Operation[] = [];
  while (row || column) {
    const step = steps[row * width + column];
    let kind: Operation["kind"] = "pair"; let referenceCount = 1; let typedCount = 1;
    if (step === 2) { kind = "omit"; typedCount = 0; }
    else if (step === 3) { kind = "add"; referenceCount = 0; }
    else if (step === 4) { kind = "transpose"; referenceCount = 2; typedCount = 2; }
    else if (step === 5 || step === 6) { kind = "join"; referenceCount = step === 5 ? 2 : 3; }
    else if (step === 7 || step === 8) { kind = "split"; typedCount = step === 7 ? 2 : 3; }
    row -= referenceCount; column -= typedCount;
    operations.push({ kind, reference: row, typed: column, referenceCount, typedCount });
  }
  return { operations: operations.reverse(), attemptedEnd, strategy: "exact-bounded-word-alignment" as const };
}
function punctuationSignature(text: string) {
  const result: string[] = []; let lexicalOffset = 0;
  for (const character of text) {
    if (/\p{P}/u.test(character)) result.push(`${character}@${lexicalOffset}`);
    else lexicalOffset += 1;
  }
  return result;
}
function punctuationEdits(expected: string, actual: string) {
  const left = punctuationSignature(expected); const right = punctuationSignature(actual);
  if (left.length > SSC_ERROR_LIMITS.punctuationPerWord || right.length > SSC_ERROR_LIMITS.punctuationPerWord) return { count: Math.max(left.length, right.length), bounded: true };
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row += 1) {
    const current = [row];
    for (let column = 1; column <= right.length; column += 1) current[column] = Math.min(previous[column] + 1, current[column - 1] + 1, previous[column - 1] + (left[row - 1] === right[column - 1] ? 0 : 1));
    previous = current;
  }
  return { count: previous[right.length], bounded: false };
}
function initialParagraphPrefix(text: string, token?: Token) { return token ? text.slice(0, token.start) : ""; }
function paragraphPrefix(separator: string) { return separator.slice(Math.max(separator.lastIndexOf("\n"), separator.lastIndexOf("\r")) + 1); }

export function classifySscAuthorityErrors(input: SscAuthorityErrorInput): SscAuthorityErrorReport {
  validate(input.expectedText); validate(input.actualText);
  if (input.language !== "en" && input.language !== "hi") throw new RangeError("Invalid SSC classification language.");
  const tailPolicy = input.tailPolicy ?? "pending";
  if (tailPolicy !== "pending" && tailPolicy !== "count-as-omission") throw new RangeError("Invalid SSC classification tail policy.");
  const left = tokenize(input.expectedText); const right = tokenize(input.actualText);
  const alignment = align(left, right, tailPolicy === "count-as-omission");
  const details: SscAuthorityError[] = [];
  const notes = ["Local interpretation of SSC TT/DEST categories, not an official evaluator or an RRB classifier.", "No qualification cut-off, percentage denominator, typing-speed deduction or physical depression count is inferred.", "Spacing and capitalisation count once per offending boundary/word; punctuation counts individual aligned mark edits. Compound lexical-and-formatting errors count as one full word error.", "Transposition detection covers adjacent words; joins/splits cover up to three words. Paragraph checks use explicit newlines/tabs in the reference, not wrapped visual lines or trailing blank separators.", "Pending-tail training alignment may anchor the last typed word within a sixteen-word reference window; repeated or ambiguous text can differ from manual evaluation."];
  const add = (kind: SscErrorKind, severity: "full" | "half", count: number, reference?: number, typed?: number, expected?: string, actual?: string) => {
    if (count) details.push(Object.freeze({ kind, severity, count, expected, actual, expectedIndex: reference, actualIndex: typed }));
  };
  let punctuationBounded = false;
  let previousPair: { reference: number; typed: number } | undefined;
  const checkFormatting = (expected: string, actual: string, reference: number, typed: number) => {
    if (input.language === "en" && expected.replace(punctuation, "") !== actual.replace(punctuation, "")) add("capitalisation", "half", 1, reference, typed, expected, actual);
    const marks = punctuationEdits(expected, actual); punctuationBounded ||= marks.bounded;
    add("punctuation", "half", marks.count, reference, typed, expected, actual);
  };
  const checkParagraph = (expectedPrefix: string, actualPrefix: string, reference: number, typed: number) => {
    if ((/^[ ]+/u.test(actualPrefix) && !actualPrefix.includes("\t")) || (expectedPrefix.includes("\t") && expectedPrefix !== actualPrefix)) add("paragraph", "half", 1, reference, typed);
  };
  if (right.length) checkParagraph(initialParagraphPrefix(input.expectedText, left[0]), initialParagraphPrefix(input.actualText, right[0]), 0, 0);
  for (const operation of alignment.operations) {
    const { kind, reference, typed, referenceCount, typedCount } = operation;
    if (kind === "omit") { add("omission", "full", referenceCount, reference, typed, left.slice(reference, reference + referenceCount).map((token) => token.text).join(" ")); previousPair = undefined; continue; }
    if (kind === "add") {
      for (let index = typed; index < typed + typedCount; index += 1) add((index > 0 && right[index].core === right[index - 1].core) || right[index].core === right[index + 1]?.core ? "repetition" : "addition", "full", 1, reference, index, undefined, right[index].text);
      previousPair = undefined; continue;
    }
    if (kind === "join" || kind === "split") {
      const expectedTokens = left.slice(reference, reference + referenceCount).map((token) => token.text);
      const actualTokens = right.slice(typed, typed + typedCount).map((token) => token.text);
      add("spacing", "half", Math.max(referenceCount, typedCount) - 1, reference, typed, expectedTokens.join(" "), actualTokens.join(" "));
      checkFormatting(expectedTokens.join(""), actualTokens.join(""), reference, typed);
      previousPair = undefined; continue;
    }
    if (kind === "transpose") {
      add("transposition", "half", 1, reference, typed, left.slice(reference, reference + 2).map((token) => token.text).join(" "), right.slice(typed, typed + 2).map((token) => token.text).join(" "));
      checkFormatting(left[reference].text, right[typed + 1].text, reference, typed + 1);
      checkFormatting(left[reference + 1].text, right[typed].text, reference + 1, typed);
      previousPair = undefined; continue;
    }
    const expected = left[reference]; const actual = right[typed];
    if (expected.core !== actual.core) add(actual.core && expected.core.startsWith(actual.core) && typed === right.length - 1 ? "incomplete-word" : "spelling-or-substitution", "full", 1, reference, typed, expected.text, actual.text);
    else checkFormatting(expected.text, actual.text, reference, typed);
    if (previousPair && previousPair.reference + 1 === reference && previousPair.typed + 1 === typed) {
      const expectedSeparator = input.expectedText.slice(left[reference - 1].end, expected.start);
      const actualSeparator = input.actualText.slice(right[typed - 1].end, actual.start);
      const expectedParagraph = /[\r\n]/u.test(expectedSeparator); const actualParagraph = /[\r\n]/u.test(actualSeparator);
      if (expectedParagraph !== actualParagraph) add("paragraph", "half", 1, reference, typed);
      else if (actualParagraph) checkParagraph(paragraphPrefix(expectedSeparator), paragraphPrefix(actualSeparator), reference, typed);
      else if (expectedSeparator !== actualSeparator) add("spacing", "half", 1, reference, typed);
    }
    previousPair = { reference, typed };
  }
  const unattempted = left.length - alignment.attemptedEnd;
  if (tailPolicy === "count-as-omission" && unattempted) add("omission", "full", unattempted, alignment.attemptedEnd, right.length);
  if (alignment.strategy === "bounded-lookahead") notes.push("The exact-alignment cell budget was exceeded; this result is approximate and must not certify qualification.");
  if (punctuationBounded) notes.push("An unusually long punctuation-only token exceeded the exact punctuation budget; punctuation counts are approximate.");
  const fullMistakes = details.filter((detail) => detail.severity === "full").reduce((sum, detail) => sum + detail.count, 0);
  const halfMistakes = details.filter((detail) => detail.severity === "half").reduce((sum, detail) => sum + detail.count, 0);
  return Object.freeze({ classifierVersion: SSC_ERROR_CLASSIFIER_VERSION, authorityCertified: false, fullMistakes, halfMistakes, weightedMistakes: fullMistakes + halfMistakes / 2,
    expectedWords: left.length, typedWords: right.length, pendingWords: tailPolicy === "pending" ? unattempted : 0, tailPolicy,
    alignmentStrategy: alignment.strategy, details: Object.freeze(details), notes: Object.freeze(notes) });
}
