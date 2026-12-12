export const keyboardTasks = [
  { id: 'select', title: 'Select a word', initial: 'Read the amber label.', instruction: 'Use Shift with the arrow keys to select just “amber”.' },
  { id: 'replace', title: 'Replace a phrase', initial: 'Store the warm lamp here.', instruction: 'Select “warm lamp” and replace it with “desk lamp”.' },
  { id: 'end', title: 'Line boundary', initial: 'Field notes\nNext sample', instruction: 'On the first line, move to its end with End or Command+Right.' },
  { id: 'home', title: 'Line beginning', initial: 'Field notes\nNext sample', instruction: 'Move to the start of the second line with Home or Command+Left.' },
  { id: 'replace-line', title: 'Replace one line', initial: 'Gate A\nStatus: draft.\nGate B', instruction: 'Move to the start of the middle line with Home or Command+Left. Select only that line using Shift and arrow keys, then replace it with “Status: ready.”.' },
  { id: 'delete-forward', title: 'Forward deletion', initial: 'Meet at ggate B.', instruction: 'Place the cursor immediately before the first “g”. Press Delete to remove it without moving the cursor first.' },
  { id: 'correct', title: 'Correct an error', initial: 'The door is oopen.', instruction: 'Use Backspace or Delete to correct the doubled “o”.' },
  { id: 'shift', title: 'Shift and symbols', initial: '', instruction: 'Type “A + 7 = B” using Shift for at least one letter or symbol.' },
  { id: 'digit-row', title: 'Number row keys', initial: '', instruction: 'Enter 2048 with the top number row on a keyboard that reports physical key codes.' },
  { id: 'numpad', title: 'Numeric keypad', initial: '', instruction: 'Enter 2048 with the numeric keypad. This task needs a keyboard that reports keypad locations.' },
  { id: 'select-all', title: 'Select all', initial: 'Sample 03', instruction: 'Use Control+A or Command+A to select the entire sample.' },
  { id: 'undo', title: 'Undo an edit', initial: 'Draft', instruction: 'Type one or more characters, then use your native Undo shortcut to restore “Draft”.' },
  { id: 'redo', title: 'Redo an edit', initial: 'Draft', instruction: 'Append “ A”, undo the edit, then use your native Redo shortcut to restore “Draft A”.' },
  { id: 'edit-restore', title: 'Select, replace, undo and redo', initial: 'Status: draft.', instruction: 'Use Shift and arrows to select “draft”. Replace it with “ready”, undo the replacement, then redo it.' },
] as const;
export type KeyboardTask = typeof keyboardTasks[number];
export interface KeyEvidence {
  text: string;
  start: number;
  end: number;
  shiftArrow: boolean;
  shiftEntry: boolean;
  corrected: boolean;
  forwardDeleted: boolean;
  selectedPhrase: boolean;
  lineStart: boolean;
  lineEnd: boolean;
  selectAll: boolean;
  edits: number;
  undo: boolean;
  redo: boolean;
  padDigits: string;
  rowDigits: string;
  restorePhase: 0 | 1 | 2 | 3;
}
export function newEvidence(text: string): KeyEvidence {
  return { text, start: 0, end: 0, shiftArrow: false, shiftEntry: false, corrected: false, forwardDeleted: false,
    selectedPhrase: false, lineStart: false, lineEnd: false, selectAll: false, edits: 0,
    undo: false, redo: false, padDigits: '', rowDigits: '', restorePhase: 0 };
}

/** Advance only when the native edit event produced the expected editor state. */
export function observeEditorEdit(task: KeyboardTask, seen: KeyEvidence, inputType: string, text: string) {
  if (task.id === 'delete-forward' && inputType === 'deleteContentForward' &&
      seen.text === task.initial && seen.start === 8 && seen.end === 8 && text === 'Meet at gate B.') {
    seen.forwardDeleted = true;
  }
  if (task.id === 'edit-restore') {
    if (seen.restorePhase === 0 && (inputType === 'insertText' || inputType === 'insertCompositionText') &&
        seen.shiftArrow && seen.selectedPhrase && text === 'Status: ready.') seen.restorePhase = 1;
    else if (seen.restorePhase === 1 && inputType === 'historyUndo' && text === task.initial) seen.restorePhase = 2;
    else if (seen.restorePhase === 2 && inputType === 'historyRedo' && text === 'Status: ready.') seen.restorePhase = 3;
  }
  if (inputType === 'historyUndo') seen.undo = true;
  else if (inputType === 'historyRedo') seen.redo = true;
  else seen.edits++;
}

export function taskComplete(task: KeyboardTask, seen: KeyEvidence) {
  switch (task.id) {
    case 'select': return seen.text === task.initial && seen.text.slice(seen.start, seen.end) === 'amber' && seen.shiftArrow;
    case 'replace': return seen.selectedPhrase && seen.text === 'Store the desk lamp here.';
    case 'end': return seen.text === task.initial && seen.start === seen.end && seen.end === task.initial.indexOf('\n') && seen.lineEnd;
    case 'home': return seen.text === task.initial && seen.start === seen.end && seen.start === task.initial.indexOf('\n') + 1 && seen.lineStart;
    case 'replace-line': return seen.selectedPhrase && seen.text === 'Gate A\nStatus: ready.\nGate B';
    case 'delete-forward': return seen.forwardDeleted && seen.text === 'Meet at gate B.';
    case 'correct': return seen.corrected && seen.text === 'The door is open.';
    case 'shift': return seen.shiftEntry && seen.text === 'A + 7 = B';
    case 'digit-row': return seen.rowDigits.endsWith('2048') && seen.text === '2048';
    case 'numpad': return seen.padDigits.endsWith('2048') && seen.text === '2048';
    case 'select-all': return seen.selectAll && seen.text === task.initial && seen.start === 0 && seen.end === seen.text.length;
    case 'undo': return seen.edits > 0 && seen.undo && seen.text === task.initial;
    case 'redo': return seen.edits > 0 && seen.undo && seen.redo && seen.text === 'Draft A';
    case 'edit-restore': return seen.restorePhase === 3 && seen.text === 'Status: ready.';
  }
}

// Keys are simulated locally because browsers and assistive tools reserve some of them.
export const simulatedKeys = ['F1','F2','F3','F4','F5','F6','F7','F8','F9','F10','F11','F12','Alt','PageUp','PageDown','Insert'] as const;

export const transitionDrills = {
  single: { title: 'Single keys', sequences: ['f', 'j', 'd', 'k', 's', 'l', 'a'] },
  bigram: { title: 'Two-key transitions', sequences: ['fj', 'dk', 'er', 'lo', 'ad', 'ju', 'we'] },
  trigram: { title: 'Three-key transitions', sequences: ['the', 'ing', 'str', 'ion', 'pro', 'que'] },
  numbers: { title: 'Number sequences', sequences: ['123', '407', '592', '861', '2048'] },
  symbols: { title: 'Symbols and Shift', sequences: ['?!', '()', '+-', '[]', '=>', '#$'] },
  'hindi-transitions': { title: 'Hindi · conjuncts and matras', sequences: ['क्ष', 'प्र', 'त्रि', 'श्रे', 'ज्ञा', 'ज्ञान', 'प्रश्न'] },
} as const;

export type TransitionKind = keyof typeof transitionDrills;

export const inputProfiles = {
  system: 'System input',
  qwerty: 'US QWERTY',
  inscript: 'Device InScript',
  phonetic: 'Device phonetic input',
} as const;

export type InputProfile = keyof typeof inputProfiles;

export function transitionProfiles(kind: TransitionKind): readonly InputProfile[] {
  return kind === 'hindi-transitions' ? ['system', 'inscript', 'phonetic'] : ['system', 'qwerty'];
}

export function transitionReviewIds(kind: TransitionKind, profile: InputProfile) {
  if (!transitionProfiles(kind).includes(profile)) throw new RangeError('Input profile does not match the exercise');
  const script = kind === 'hindi-transitions' ? 'hi-Deva' : 'en-Latn';
  return transitionDrills[kind].sequences.map((_, index) => 'keys-v1/' + script + '/' + profile + '/' + kind + '/' + index);
}

export function transitionSequence(kind: TransitionKind, index: number) {
  const options = transitionDrills[kind].sequences;
  return options[index % options.length];
}

const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;

export function transitionSymbols(text: string): string[] {
  if (/^[\x20-\x7e]*$/u.test(text)) return text.split('');
  const normalized = text.normalize('NFC');
  return segmenter ? [...segmenter.segment(normalized)].map(part => part.segment) : normalized ? [normalized] : [];
}

export function transitionProgress(text: string, expected: string) {
  const typed = transitionSymbols(text);
  const target = transitionSymbols(expected);
  let correct = 0;
  while (correct < typed.length && typed[correct] === target[correct]) correct++;
  const incompleteCluster = correct === typed.length - 1 &&
    target[correct]?.normalize('NFD').startsWith(typed[correct].normalize('NFD'));
  return { correct, complete: correct === target.length && correct === typed.length,
    mismatch: correct !== typed.length && !incompleteCluster };
}

const qwertyFingers = [
  ['Left little finger', '1qaz'], ['Left ring finger', '2wsx'], ['Left middle finger', '3edc'],
  ['Left index finger', '45rtfgvb'], ['Right index finger', '67yuhjnm'], ['Right middle finger', '8ik,'],
  ['Right ring finger', '9ol.'], ['Right little finger', '0p;/[]-'],
] as const;

export function qwertyFinger(key: string) {
  if (key.length !== 1) return undefined;
  return qwertyFingers.find(([, keys]) => keys.includes(key.toLowerCase()))?.[0];
}
