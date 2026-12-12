import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import { INSCRIPT_KEY_MAP } from '../experiences/workstation/src/domain/typing/direct-layout-engine.ts';

async function compile(name, replace = source => source) {
  const file = new URL('../app/play/linguistics/' + name + '.ts', import.meta.url);
  const { outputText } = ts.transpileModule(replace(await readFile(file, 'utf8')), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return 'data:text/javascript;base64,' + Buffer.from(outputText).toString('base64');
}

const catalogue = await compile('catalogue');
const runtime = await compile('registry', source => source.replaceAll("'./catalogue'", JSON.stringify(catalogue)));
const { HINDI_INSCRIPT_COLLECTION, languagePacks, decodeLanguagePack, directInputAlphabet, selectPackMaterial } = await import(runtime);

const inputAlphabet = directInputAlphabet(INSCRIPT_KEY_MAP);
const domains = new Set(['Academic', 'Administrative', 'Legal', 'Mathematical', 'Medical', 'Scientific']);
const rows = [];
for (const meta of languagePacks.toSorted((a, b) => a.id.localeCompare(b.id))) {
  const asset = new URL('../public/arena-corpus/v1/' + meta.id + '.json', import.meta.url);
  const bytes = await readFile(asset);
  const pack = decodeLanguagePack(meta, JSON.parse(bytes.toString('utf8')));
  const counts = new Map();
  const bands = Array(7).fill(0);
  let observed = 0;
  let once = 0;
  for (const entry of pack.entries) {
    observed += Number(entry.count > 0);
    once += Number(entry.count === 1);
    bands[entry.band - 1]++;
    for (const category of entry.categories) {
      if (!category.startsWith('Corpus top ')) counts.set(category, (counts.get(category) ?? 0) + 1);
    }
  }
  const exactForms = new Set(pack.entries.map(entry => entry.form)).size;
  const foldedForms = new Set(pack.entries.map(entry => entry.form.toLocaleLowerCase(meta.locale))).size;
  const distinctPassages = new Set(pack.sentences).size;
  const sentenceSegmenter = new Intl.Segmenter(meta.locale, { granularity: 'sentence' });
  const sentences = pack.sentences.reduce((sum, passage) => sum + [...sentenceSegmenter.segment(passage)].length, 0);
  if (exactForms !== pack.entries.length || distinctPassages !== pack.sentences.length) {
    throw new Error('Duplicate normalized material in ' + meta.id);
  }
  const practiceTags = [...counts].sort(([a], [b]) => a.localeCompare(b));
  rows.push({
    id: meta.id, label: meta.label, language: meta.language, script: meta.script, scriptCode: meta.id.split('-')[1], direction: meta.direction,
    source: pack.provenance.source, assetSha256: createHash('sha256').update(bytes).digest('hex'),
    redistributionNotice: pack.provenance.attribution, keyboard: meta.id === 'hi-Deva' ? ['system', 'inscript'] : ['system'],
    frequencyMeaning: 'Occurrences in distinct accepted source lines. Population frequency is unavailable.', sentences,
    licence: pack.provenance.license, exactForms, foldedForms, observed, once, unattested: exactForms - observed,
    passages: distinctPassages, bands, tiers: pack.frequencies, lemmas: null,
    fullInflectionInventory: null, nativeSpeakerReviewed: null, editorialStatus: 'source-decoded; editorial review unverified',
    shortPassages: selectPackMaterial(pack, { kind: 'sentences', sentenceLength: 'short' }).length,
    longPassages: selectPackMaterial(pack, { kind: 'sentences', sentenceLength: 'long' }).length,
    punctuationPassages: selectPackMaterial(pack, { kind: 'sentences', punctuation: true }).length,
    ...(meta.id === 'hi-Deva' && {
      inScriptForms: selectPackMaterial(pack, {kind:'words', inputAlphabet}).length,
      inScriptPassages: selectPackMaterial(pack, {kind:'sentences', inputAlphabet}).length,
      originalInScriptPassages: selectPackMaterial(pack, {kind:'sentences', inputAlphabet, passageSource:HINDI_INSCRIPT_COLLECTION}).length,
    }),
    domainTags: Object.fromEntries(practiceTags.filter(([tag]) => domains.has(tag))),
    categoryTags: Object.fromEntries(practiceTags.filter(([tag]) => !domains.has(tag))),
  });
}

const total = rows.reduce((sum, row) => ({
  forms: sum.forms + row.exactForms,
  observed: sum.observed + row.observed,
  passages: sum.passages + row.passages,
}), { forms: 0, observed: 0, passages: 0 });

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ packs: rows, total }, null, 2));
} else {
  const output = [
    '# Arena Zenith language-pack audit',
    '',
    'Reproduce this inventory offline with `node scripts/arena-corpus-audit.mjs`. The `--json` form includes every practice tag and short, long and punctuated passage count. The audit reads all shipped JSON assets through the same decoder as Language Lab.',
    '',
    '## Sources and counts',
    '',
    `The ${rows.length} packs contain ${total.forms.toLocaleString('en-US')} distinct NFC surface forms and ${total.passages.toLocaleString('en-US')} distinct passages summed across packs. ${total.observed.toLocaleString('en-US')} forms have a positive source count. “Folded” lowercases forms using the pack locale. Counts describe the fixture, including source spellings and names. These are lexical forms, so a tagged phrase counts as one entry. Lexical or editorial validation requires a qualified reviewer for each language.`,
    '',
    '| Pack | Source and terms | Forms | Folded | Observed | Once | Project examples absent from source | Passages | Bands 1–7 | Observed tiers |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |',
    ...rows.map(row => `| ${row.id} | ${row.source} · ${row.licence} | ${row.exactForms} | ${row.foldedForms} | ${row.observed} | ${row.once} | ${row.unattested} | ${row.passages} | ${row.bands.join(' / ')} | ${row.tiers.join(' / ')} |`),
    '',
    'Source counts include accepted unique upstream lines, while only a bounded subset of passages is distributed. Frequency tiers describe source ranks. An observed-once form can be common outside this dataset. Corpus rows carry surface forms without comprehensive lemma, inflection paradigms or native-speaker editorial review. Those measures remain unavailable for all 25 packs.',
    '',
    'XorQA-IN uses translated question data under MIT terms. Five packs use pinned LibreOffice UI translations under MPL-2.0. The checked-in notice records the per-source licence, transformations and links. The source digest list identifies the exact input revisions. [Attribution and licence](../public/arena-corpus/v1/NOTICE.txt) · [Pinned source inputs](../public/arena-corpus/v1/sources.json)',
    '',
    '## Explicit practice labels',
    '',
    'English and Hindi have selected project-authored grammatical and domain examples. Sanskrit has a small project-labelled compound drill over attested forms. Mechanical tags, such as combining marks and long forms, describe the string and do not establish morphology. The remaining packs have source-ranked and structural material with no tagged domain examples.',
    '',
    ...rows.filter(row => Object.keys(row.domainTags).length || Object.keys(row.categoryTags).length > 2).map(row => {
      const labels = { ...row.domainTags, ...row.categoryTags };
      return `- ${row.id} · ${Object.entries(labels).map(([name, count]) => name + ' (' + count + ')').join(', ')}`;
    }),
    '',
    '## Challenge policy',
    '',
    'The builder composes the selected pack, word category, structural band and observed-frequency scope with a reproducible seed. Passage filters select source passages by within-pack grapheme-length quartile and attested punctuation, numbers or symbols. Vocabulary drills can add practice marks, numbers and symbols after sampling. Empty combinations disable Start. A small matching pool repeats only after a full pass and the interface reports repeats. The correction-before-advance gate acts on word boundaries so interim IME composition remains native.',
    '',
    `The HTML InScript layer can produce ${rows.find(row => row.id === 'hi-Deva').inScriptForms} Hindi forms and ${rows.find(row => row.id === 'hi-Deva').inScriptPassages} Hindi source passages using the shipped key outputs. The system keyboard can use its own installed input method for other characters.`,
    '',
    'The seven bands use within-pack quantiles of a fixed length, combining-mark and source-count heuristic. Equal feature scores remain in the same band. The bands generate different material. Cross-script difficulty, motor costs and mastery require calibrated learner data. [Unicode text segmentation](https://www.unicode.org/reports/tr29/)',
  ];
  console.log(output.join('\n'));
}
