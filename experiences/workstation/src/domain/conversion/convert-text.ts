import {
  legacyToUnicodePairs,
  preferredUnicodeToLegacyPairs,
} from "./krutidev-map";
import type {
  ConversionDirection,
  ConversionResult,
  ConversionWarning,
} from "./types";

const I_MATRA_MARKER = "\uFFF0";
const REPH_MARKER = "\uFFF1";

function characterCount(value: string) {
  return Array.from(value).length;
}

function isPassThrough(value: string) {
  return /[\s.,!?;:()\-–—/]/u.test(value);
}

type MappingPair = readonly [string, string];

function indexMappings(pairs: readonly MappingPair[]) {
  const buckets = new Map<string, MappingPair[]>();
  // Keep the original longest-match priority and declaration order for ties.
  for (const pair of [...pairs].sort((a, b) => b[0].length - a[0].length)) {
    const first = pair[0][0];
    const bucket = buckets.get(first);
    if (bucket) bucket.push(pair);
    else buckets.set(first, [pair]);
  }
  return buckets;
}

const legacyMappings = indexMappings(legacyToUnicodePairs);
const unicodeMappings = indexMappings(preferredUnicodeToLegacyPairs);

function tokenize(
  input: string,
  mappings: ReadonlyMap<string, readonly MappingPair[]>,
  direction: ConversionDirection,
) {
  const warnings: ConversionWarning[] = [];
  let output = "";
  let cursor = 0;
  let pendingIMatra = false;

  while (cursor < input.length) {
    if (direction === "unicode-to-legacy" && input[cursor] === I_MATRA_MARKER) {
      output += I_MATRA_MARKER;
      cursor += 1;
      continue;
    }

    if (direction === "legacy-to-unicode" && input[cursor] === "f") {
      pendingIMatra = true;
      cursor += 1;
      continue;
    }

    if (direction === "legacy-to-unicode" && input[cursor] === "Z") {
      output += REPH_MARKER;
      cursor += 1;
      continue;
    }

    const pair = mappings.get(input[cursor])?.find(([source]) => input.startsWith(source, cursor));
    if (pair) {
      output += pair[1];
      const nextCursor = cursor + pair[0].length;
      if (pendingIMatra && !pair[1].endsWith("्")) {
        const nextPair = mappings.get(input[nextCursor])?.find(([source]) => input.startsWith(source, nextCursor));
        if (!nextPair?.[1].startsWith("्")) {
          output += I_MATRA_MARKER;
          pendingIMatra = false;
        }
      }
      cursor = nextCursor;
      continue;
    }

    const value = String.fromCodePoint(input.codePointAt(cursor)!);
    output += value;
    if (!isPassThrough(value)) {
      warnings.push({
        code: "unsupported-character",
        index: cursor,
        input: value,
        message: `No ${direction} mapping is available for “${value}”.`,
      });
    }
    cursor += value.length;
  }

  if (pendingIMatra) {
    output += "ि";
    warnings.push({
      code: "lossy-sequence",
      index: Math.max(0, input.length - 1),
      input: "f",
      message: "The short-i marker had no following character.",
    });
  }

  return { output, warnings };
}

function arrangeLegacyMarkers(input: string) {
  return input
    .replaceAll(I_MATRA_MARKER, "ि")
    .replace(
      /([क-हक़-य़](?:्[क-हक़-य़])?)([ािीुूृेैोौंँःॅ]*)\uFFF1/gu,
      "र्$1$2",
    )
    .replaceAll(REPH_MARKER, "र्")
    .normalize("NFC");
}

function prepareUnicodeForLegacy(input: string) {
  return input
    .normalize("NFC")
    .replace(/([क-हक़-य़](?:्[क-हक़-य़])*)ि/gu, `${I_MATRA_MARKER}$1`);
}

function restoreLegacyIMatra(input: string) {
  return input.replaceAll(I_MATRA_MARKER, "f");
}

export function convertText(
  input: string,
  direction: ConversionDirection,
): ConversionResult {
  const normalizedInput = input.replace(/\r\n?/g, "\n");

  const converted =
    direction === "legacy-to-unicode"
      ? tokenize(normalizedInput, legacyMappings, direction)
      : tokenize(
          prepareUnicodeForLegacy(normalizedInput),
          unicodeMappings,
          direction,
        );

  const output =
    direction === "legacy-to-unicode"
      ? arrangeLegacyMarkers(converted.output)
      : restoreLegacyIMatra(converted.output);

  return {
    output,
    warnings: converted.warnings,
    inputCharacters: characterCount(normalizedInput),
    outputCharacters: characterCount(output),
  };
}
