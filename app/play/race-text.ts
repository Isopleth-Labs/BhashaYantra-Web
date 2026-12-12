const graphemes = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;

function split(value: string) {
  return graphemes ? Array.from(graphemes.segment(value), item => item.segment) : Array.from(value);
}

/** Native textarea offsets use UTF-16. The race server accepts passage scalar offsets. */
export function compileRaceText(text: string) {
  const units = split(text);
  const symbols = units.map(unit => unit.normalize('NFC'));
  const utf16Ends = [0];
  const scalarEnds = [0];
  for (let index = 0; index < units.length; index++) {
    utf16Ends.push(utf16Ends[index] + symbols[index].length);
    scalarEnds.push(scalarEnds[index] + Array.from(units[index]).length);
  }
  return { normalized: symbols.join(''), ascii: /^[\x20-\x7e]*$/u.test(text), symbols, utf16Ends, scalarEnds };
}

type Compiled = ReturnType<typeof compileRaceText>;

function completeUnits(ends: number[], offset: number) {
  let low = 0;
  let high = ends.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (ends[mid] <= offset) low = mid;
    else high = mid - 1;
  }
  return low;
}

export function correctRacePrefix(prompt: Compiled, input: string) {
  if (prompt.ascii && /^[\x20-\x7e]*$/u.test(input)) {
    let cursor = 0;
    const bound = Math.min(input.length, prompt.normalized.length);
    while (cursor < bound && input.charCodeAt(cursor) === prompt.normalized.charCodeAt(cursor)) cursor++;
    return cursor;
  }
  const normalized = input.normalize('NFC');
  if (prompt.normalized.startsWith(normalized)) {
    return prompt.scalarEnds[completeUnits(prompt.utf16Ends, normalized.length)];
  }
  const typed = split(normalized);
  let index = 0;
  while (index < prompt.symbols.length && prompt.symbols[index] === typed[index]) index++;
  return prompt.scalarEnds[index];
}

export function raceGraphemesAt(prompt: Compiled, scalarOffset: number) {
  return completeUnits(prompt.scalarEnds, scalarOffset);
}
