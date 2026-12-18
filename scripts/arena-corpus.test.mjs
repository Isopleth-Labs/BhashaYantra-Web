import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import { INSCRIPT_KEY_MAP } from '../experiences/workstation/src/domain/typing/direct-layout-engine.ts';
import { commitInput, createChallengeSession, metricsPolicy, restartSession, tickSession } from '../app/play/typing-engine.ts';

async function moduleURL(name, transform = value => value) {
  const path = new URL('../app/play/linguistics/' + name + '.ts', import.meta.url);
  const source = transform(await readFile(path, 'utf8'));
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return 'data:text/javascript;base64,' + Buffer.from(outputText).toString('base64');
}
const catalogue = await moduleURL('catalogue');
const { HINDI_INSCRIPT_COLLECTION, languagePacks, decodeLanguagePack, composePackPrompt, directInputAlphabet, selectPackMaterial, searchLexicon, searchLanguagePacks } =
  await import(await moduleURL('registry', source => source.replaceAll("'./catalogue'", JSON.stringify(catalogue))));

test('all announced corpus assets contain NFC lexical entries, supported scripts and deterministic practice', async () => {
  const unique = new Set();
  for (const meta of languagePacks) {
    assert.equal(unique.has(meta.id),false,meta.id);
    unique.add(meta.id);
    const source = await readFile(new URL('../public/arena-corpus/v1/' + meta.id + '.json', import.meta.url),'utf8');
    const data = JSON.parse(source);
    assert.ok(['MIT','MPL-2.0'].includes(data.license),meta.id);
    const pack = decodeLanguagePack(meta,data);
    assert.equal(pack.provenance.source, data.source, meta.id);
    assert.equal(new Set(pack.sentences).size, pack.sentences.length, meta.id);
    assert.ok(pack.entries.every((entry, index) => index === 0 || entry.count <= pack.entries[index - 1].count), meta.id);
    assert.equal(pack.provenance.license, data.license, meta.id);
    assert.equal(pack.provenance.attribution, '/arena-corpus/v1/NOTICE.txt');
    const observed = pack.entries.filter(entry => entry.count > 0);
    assert.deepEqual(pack.frequencies, [100, 500, 1000, 5000, 10000].filter(rank => observed.length >= rank));
    assert.ok(observed.every((entry,index) => entry.rank === index + 1),meta.id);
    assert.ok(pack.entries.filter(entry => !entry.count).every(entry => entry.rank === null),meta.id);
    const allowed = new RegExp('\\p{Script=' + meta.id.split('-')[1] + '}', 'u');
    assert.ok(pack.entries.length >= 100 && pack.sentences.length >= 3, meta.id);
    const segment = new Intl.Segmenter(meta.locale,{ granularity:'grapheme' });
    for (const entry of pack.entries) {
      assert.match(entry.form,allowed,meta.id);
      assert.equal([...segment.segment(entry.form)].length,entry.graphemes,meta.id);
    }
    assert.ok(pack.sentences.every(line => line.normalize() === line && allowed.test(line)), meta.id);
    const options = {kind:'words',count:10,seed:42889};
    const phrase = composePackPrompt(pack,options);
    assert.equal(phrase,composePackPrompt(pack,options),meta.id);
    assert.equal(phrase.split(' ').length,10,meta.id);
    const top = composePackPrompt(pack,{...options,frequency:100,count:100}).split(' ');
    assert.equal(new Set(top).size,100,meta.id);
    assert.ok(top.every(term => observed.slice(0,100).some(entry => entry.form === term)),meta.id);
    const missingTier = [1000,5000,10000].find(tier => !pack.frequencies.includes(tier));
    if (missingTier) assert.throws(() => composePackPrompt(pack,{...options,frequency:missingTier}),RangeError);
    const sample = pack.entries[0].form;
    assert.equal(searchLexicon(pack,sample)[0].form,sample,meta.id);
    assert.ok(pack.sentences.includes(composePackPrompt(pack,{...options,kind:'sentences',count:1})),meta.id);
    if (pack.categories.includes('Scientific')) {
      const terms = composePackPrompt(pack,{...options,category:'Scientific'});
      assert.ok(terms.split(' ').every(term=>pack.entries.some(entry=>entry.form===term&&entry.categories.includes('Scientific'))));
    }
  }
  assert.ok(unique.has('ur-Arab') && unique.has('ta-Taml') && unique.has('sat-Olck'));
});

test('library discovery matches script, language, locale and actual input method', () => {
  assert.equal(searchLanguagePacks('').length,languagePacks.length);
  assert.equal(searchLanguagePacks('System keyboard').length,languagePacks.length);
  assert.deepEqual(searchLanguagePacks('inScript').map(pack => pack.id),['hi-Deva']);
  assert.deepEqual(searchLanguagePacks('Arabic Urdu').map(pack => pack.id),['ur-Arab']);
  assert.deepEqual(searchLanguagePacks('ta-Taml').map(pack => pack.id),['ta-Taml']);
  assert.deepEqual(searchLanguagePacks('InScript Tamil'),[]);
});

test('en-Latn review pins displayed labels, corrected short prompt and provenance', async () => {
  const meta = languagePacks.find(pack => pack.id === 'en-Latn');
  assert.deepEqual([meta.label, meta.script, meta.direction, meta.locale],
    ['English', 'Latin', 'ltr', 'en-Latn']);
  assert.deepEqual(searchLanguagePacks('Latin English').map(pack => pack.id), ['en-Latn']);
  const data = JSON.parse(await readFile(new URL('../public/arena-corpus/v1/en-Latn.json', import.meta.url), 'utf8'));
  const pack = decodeLanguagePack(meta, data);
  assert.equal(pack.provenance.source, 'XorQA-IN');
  assert.equal(pack.provenance.license, 'MIT');
  assert.equal(pack.provenance.attribution, '/arena-corpus/v1/NOTICE.txt');
  assert.ok(pack.sentences.includes('Which is the oldest Indian language?'));
  assert.equal(pack.sentences.includes('Which is the oldest of Indian language?'), false);
  assert.ok(selectPackMaterial(pack, { kind: 'sentences', sentenceLength: 'short' })
    .includes('Which is the oldest Indian language?'));
  assert.equal(pack.entries.find(entry => entry.form === 'of').count, 373);
});

test('decoded corpus cannot supply unrecognised provenance or bidi overrides', async () => {
  const data = JSON.parse(await readFile(new URL('../public/arena-corpus/v1/en-Latn.json',import.meta.url),'utf8'));
  const meta = languagePacks.find(pack => pack.id === data.id);
  assert.throws(() => decodeLanguagePack(meta,{...data,license:'MPL-2.0'}),TypeError);
  assert.throws(() => decodeLanguagePack(meta,{...data,source:'toString'}),TypeError);
  assert.throws(() => decodeLanguagePack(meta,{...data,attribution:'https://example.org/'}),TypeError);
  assert.throws(() => decodeLanguagePack(meta,{...data,sentences:['i\u202edo']}),TypeError);
  assert.throws(() => composePackPrompt(decodeLanguagePack(meta,data), {
    kind:'sentences', seed:0,count:1,frequency:100,
  }), RangeError);
});

test('corpus challenge preserves script identity, layout, retry, and monotonic deadline', () => {
  const spec = { pack:'ur-Arab', direction:'rtl', kind:'sentences', title:'Sentence practice',
    corpus:'ur-Arab', category:'sentences', contentVersion:'test', durationSeconds:30, layout:'system',
    seed:6, count:1, scoring:metricsPolicy, competitive:false };
  const text = 'آج بارش ہوگی۔';
  const first = createChallengeSession(spec,text);
  const running = commitInput(first,'آ',1000);
  assert.equal(tickSession(running,32000).result.finishedAtMs,31000);
  const complete = commitInput(running,text,1500);
  assert.equal(complete.result.language,'ur-Arab');
  assert.equal(complete.result.reason,'completed');
  const retry = restartSession(complete,true);
  assert.equal(retry.prompt,text);
  assert.deepEqual(retry.challenge,spec);
  assert.throws(()=>createChallengeSession({...spec,layout:'inscript'},text),RangeError);
});


test('seeded advanced word filters use attested corpus properties and real optional characters', async () => {
  const packs = new Map();
  for (const id of ['en-Latn', 'hi-Deva', 'sa-Deva', 'ur-Arab', 'ta-Taml']) {
    const meta = languagePacks.find(row => row.id === id);
    const file = new URL('../public/arena-corpus/v1/' + id + '.json', import.meta.url);
    packs.set(id,decodeLanguagePack(meta, JSON.parse(await readFile(file, 'utf8'))));
  }
  const english = packs.get('en-Latn');
  const scientific = { kind:'words', category:'Scientific', band:7, frequencyScope:'unobserved', count:5, seed:17 };
  const set = selectPackMaterial(english, scientific);
  assert.ok(set.length > 0 && set.length < selectPackMaterial(english, { ...scientific, band:undefined }).length);
  const text = composePackPrompt(english, scientific);
  assert.ok(text.split(' ').every(word => set.includes(word)));
  assert.equal(composePackPrompt(english, scientific), text);
  assert.ok(english.entries.filter(entry => set.includes(entry.form)).every(entry => entry.band === 7 && entry.rank === null));
  assert.deepEqual(selectPackMaterial(english, { ...scientific, category:'missing' }), []);
  assert.throws(() => composePackPrompt(english, { ...scientific, category:'missing' }), RangeError);

  const hindi = packs.get('hi-Deva');
  const conjunct = { kind:'words', category:'संयुक्त व्यंजन · Conjuncts', count:5, seed:11 };
  assert.ok(composePackPrompt(hindi, conjunct).includes('्'));
  const inputAlphabet = directInputAlphabet(INSCRIPT_KEY_MAP);
  const native = selectPackMaterial(hindi, { kind:'sentences' });
  const mapped = selectPackMaterial(hindi, { kind:'sentences', inputAlphabet });
  assert.ok(native.every(line => line.includes('?')));
  assert.equal(mapped.length, 0, 'The source questions need a question mark outside the shipped InScript layer');
  assert.ok(selectPackMaterial(hindi, { kind:'words', inputAlphabet }).includes('प्रश्न'));
  assert.ok(composePackPrompt(hindi, { ...conjunct, inputAlphabet, punctuation:true, numbers:true }).endsWith('।'));
  const marked = composePackPrompt(hindi, { ...conjunct, punctuation:true, numbers:true, symbols:true });
  assert.match(marked, /,.* [0-9]+ \+#[।]$/u);
  const sanskrit = packs.get('sa-Deva');
  const compounds = selectPackMaterial(sanskrit, { kind:'words', category:'समास · Compounds', band:7 });
  assert.ok(compounds.includes('विश्वविद्यालयस्य'));
  assert.ok(compounds.every(form => sanskrit.entries.some(entry => entry.form === form && entry.count > 0)));
  const urdu = packs.get('ur-Arab');
  const longWords = { kind:'words', category:'Long forms (6+ graphemes)', count:5, seed:12 };
  assert.ok(composePackPrompt(urdu, longWords).split(' ').every(form => [...new Intl.Segmenter('ur').segment(form)].length >= 6));
  const tamil = packs.get('ta-Taml');
  const passage = composePackPrompt(tamil, { kind:'sentences', sentenceLength:'long', punctuation:true, count:1, seed:12 });
  assert.ok(tamil.sentences.includes(passage));
  const segmenter = new Intl.Segmenter('ta');
  const lengths = tamil.sentences.map(line => [...segmenter.segment(line)].length).sort((a, b) => a - b);
  assert.ok([...segmenter.segment(passage)].length >= lengths[Math.ceil((lengths.length - 1) * .75)]);
  assert.ok(selectPackMaterial(tamil, { kind:'sentences', sentenceLength:'long' }).length < tamil.sentences.length);
  assert.match(passage, /\p{P}/u);
});

test('challenge metadata is immutable and correction gates block advancing past an incorrect word', () => {
  const filters = { punctuation:true };
  const spec = {pack:'en-Latn', direction:'ltr', kind:'words', title:'Word accuracy practice', corpus:'en-Latn',
    category:'All', contentVersion:'test', layout:'system', seed:6, count:2, scoring:metricsPolicy, competitive:false,
    stopOnError:'word', corpusFilters:filters };
  const first = createChallengeSession(spec, 'left right.');
  filters.punctuation = false;
  assert.equal(first.challenge.corpusFilters.punctuation,true);
  assert.ok(Object.isFrozen(first.challenge.corpusFilters));
  const blocked = commitInput(first, 'loft ', 500);
  assert.equal(blocked.text, 'loft');
  const corrected = commitInput(blocked, 'left ', 600);
  assert.equal(corrected.text, 'left ');
  assert.equal(restartSession(corrected,true).config.stopOnError,'word');
});


test('original Hindi passages are distinct, deterministic and typeable with the browser InScript key map', async () => {
  const meta = languagePacks.find(pack => pack.id === 'hi-Deva');
  const raw = JSON.parse(await readFile(new URL('../public/arena-corpus/v1/hi-Deva.json', import.meta.url), 'utf8'));
  const pack = decodeLanguagePack(meta, raw);
  const options = { kind: 'sentences', passageSource: HINDI_INSCRIPT_COLLECTION, inputAlphabet: directInputAlphabet(INSCRIPT_KEY_MAP) };
  const passages = selectPackMaterial(pack, options);
  assert.equal(passages.length, 12);
  assert.equal(new Set(passages).size, 12);
  assert.ok(passages.every(passage => !raw.sentences.includes(passage)));
  assert.ok(passages.every(passage => passage.endsWith('।')));
  const inverse = new Map(Object.entries(INSCRIPT_KEY_MAP).map(([key, value]) => [value, key]));
  for (const passage of passages) {
    const keys = [...passage.normalize('NFD')].map(character => inverse.get(character) ?? character);
    assert.equal(keys.map(key => INSCRIPT_KEY_MAP[key] ?? key).join('').normalize('NFC'), passage);
  }
  const sample = composePackPrompt(pack, { ...options, seed: 807, count: 1 });
  assert.equal(sample, composePackPrompt(pack, { ...options, seed: 807, count: 1 }));
  assert.ok(passages.includes(sample));
  assert.equal(selectPackMaterial(pack, { ...options, numbers: true }).length, 2);
  assert.throws(() => selectPackMaterial(pack, { ...options, kind: 'words' }), RangeError);
});
