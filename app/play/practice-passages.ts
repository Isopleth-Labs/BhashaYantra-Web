import { practiceQuotes } from './typing-engine';

const passageDetails = {
  'en-line': { title: 'One careful line', category: 'Practice', difficulty: 'Foundation', words: 17, graphemes: 96, sha256: 'c8740759f89b7624ee107fe9dbc68cf182d647eb88ebd4723c45fce7f4eb9449' },
  'en-path': { title: 'A steady habit', category: 'Practice', difficulty: 'Standard', words: 27, graphemes: 154, sha256: '622c00568414fceaccd1b8544f4f2df88493da7e0a2ef4f9516e59242be005c2' },
  'en-window': { title: 'The open window', category: 'Daily life', difficulty: 'Standard', words: 29, graphemes: 160, sha256: 'b22b530efd087035ca004088ae430590c08ec6c0291fb6ce8b3396da3eebaa98' },
  'en-river': { title: 'The next bend', category: 'Nature', difficulty: 'Standard', words: 28, graphemes: 165, sha256: '3b14edb79ab79e9144581a86ca6e2650d3a1fe2586b0f60d418dc724a94546a6' },
  'en-library': { title: 'A quiet library', category: 'Reading', difficulty: 'Extended', words: 51, graphemes: 319, sha256: '971baf8861e8ec4f92e18962308ef162a31a76f5053b2c4c1cab3fbf9557e088' },
} as const;

export type FocusPassageId = keyof typeof passageDetails;
export const focusPassages = Object.freeze(Object.entries(passageDetails).map(([key, detail]) => {
  const id = key as FocusPassageId;
  const passage = practiceQuotes.find(quote => quote.id === id);
  if (!passage) throw new Error('Focus passage is absent from the original practice corpus');
  return Object.freeze({
    ...detail, id, language: 'en', text: passage.text, version: 1,
    provenance: passage.source, rights: 'BhashaYantra original', review: 'reviewed', mode: 'timed-practice',
  } as const);
}));

export function getFocusPassage(id: string) {
  return focusPassages.find(passage => passage.id === id) ?? focusPassages[0];
}
