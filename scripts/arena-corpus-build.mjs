// Run with Node 24 from the repository root. The optional cache belongs outside Git.
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { languagePacks, CORPUS_VERSION } from '../app/play/linguistics/catalogue.ts';
import { examplesByLanguage } from './arena-corpus-categories.mjs';

const run = promisify(execFile);
const target = resolve('public/arena-corpus/v1');
const cache = resolve(process.argv[2] || join(tmpdir(), 'bhashayantra-corpus-sources-v1'));
const google = 'https://raw.githubusercontent.com/google-research-datasets/indic-gen-bench/c96a10d90ed9b38cc2108cac6f515a1b8bfdc230/';
const libre = 'https://raw.githubusercontent.com/LibreOffice/translations/4da4dc188299c9535a0170adc9a00a3bc693fd60/';
const presentationLanguages = {'doi-Deva':'dgo','ks-Arab':'ks','ne-Deva':'ne','sd-Arab':'sd','sat-Deva':'sat'};
const rawHashes = new Map();
const sha = value => createHash('sha256').update(value).digest('hex');
await mkdir(target,{recursive:true});
await mkdir(cache,{recursive:true});

async function source(url) {
  const path = join(cache,sha(url));
  let value;
  try { value = await readFile(path); } catch(error) {
    if (error.code !== 'ENOENT') throw error;
    const {stdout} = await run(process.platform === 'win32' ? 'curl.exe' : 'curl',
      ['--fail','--silent','--show-error','--location','--retry','2','--max-time','90',url],
      {encoding:'buffer',maxBuffer:32*1024*1024, windowsHide:true});
    value = stdout;
    await writeFile(path,value);
  }
  rawHashes.set(url, sha(value));
  return value.toString('utf8');
}

function stringsFromPo(text) {
  const results = [];
  for (const block of text.split(/\r?\n\s*\r?\n/u)) {
    if (block.includes('#, fuzzy')) continue;
    const orig = block.match(/^msgid (".*")$/mu);
    const translated = block.match(/^msgstr (".*")$/mu);
    if (!orig || !translated) continue;
    let english, native;
    try { english = JSON.parse(orig[1]); native = JSON.parse(translated[1]); } catch { continue; }
    if (!/[.!?]$/u.test(english) || english.split(/\s+/u).length < 4 ||
      /[<>=%$~_\\{}|]|https?:|[A-Za-z0-9]@[A-Za-z0-9]/u.test(english + native)) continue;
    results.push(native);
  }
  return results;
}

async function sourceSentences(meta) {
  if (presentationLanguages[meta.id]) {
    const parts = await Promise.all(['svtools','sfx2','cui'].map(async component => {
      const path = 'source/'+presentationLanguages[meta.id]+'/'+component+'/messages.po';
      return stringsFromPo(await source(libre+path));
    }));
    return parts.flat();
  }
  const splits = await Promise.all(['train','dev'].map(async split => {
    const data = JSON.parse(await source(google+'xorqa_in/xorqa_'+meta.language+'_'+split+'.json'));
    return data.examples.filter(e => e.lang === meta.language &&
      !/suicid|assassinat|rape\b|murder|porn|terroris|genocid|bomb|weapon|kill|slaughter|massacre|the worst|most beautiful/i.test(e.oracle_question))
      .map(e => e.question);
  }));
  return splits.flat();
}

async function compilePack(meta) {
  const script = meta.id.split('-')[1];
  const expected = new RegExp('\\p{Script_Extensions='+script+'}','u');
  const grapheme = new Intl.Segmenter(meta.locale,{granularity:'grapheme'});
  const word = new Intl.Segmenter(meta.locale,{granularity:'word'});
  const length = s => [...grapheme.segment(s)].length;
  const sentences = new Set();
  const counts = new Map();
  // One documented grammar correction; see docs/arena-pack-review-en-Latn.md.
  const corrections = meta.id === 'en-Latn' ? new Map([['Which is the oldest of Indian language?','Which is the oldest Indian language?']]) : new Map();
  const candidates = new Set((await sourceSentences(meta)).filter(s=>typeof s==='string').map(s=>{
    const normalized = s.normalize('NFC').trim().replace(/\s+/gu,' ');
    return corrections.get(normalized) ?? normalized;
  }));
  for (const line of candidates) {
    const letters = [...line].filter(c=>/\p{L}/u.test(c));
    if (line.length < 15 || line.length > 420 || letters.length < 5 || letters.filter(c=>expected.test(c)).length / letters.length < .9 ||
      /[\p{Cc}\u202a-\u202e\u2066-\u2069\uFFFD<>]|https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.\w+|\d{5}/u.test(line)) continue;
    const parts = [...word.segment(line)].filter(t=>t.isWordLike);
    if (parts.length < 3) continue;
    if (sentences.size < 120) sentences.add(line);
    for (const token of parts) {
      const form = token.segment.normalize('NFC');
      if (form.length > 70 || !/^\p{L}[\p{L}\p{M}\u200c\u200d’'-]*$/u.test(form) ||
          ![...form].every(c=>!/\p{L}/u.test(c) || expected.test(c))) continue;
      counts.set(form,(counts.get(form)||0)+1);
    }
  }
  const tags = new Map();
  for (const [label, examples] of Object.entries(examplesByLanguage[meta.language] || {})) {
    for (const sourceForm of examples.split('/')) {
      const form = sourceForm.normalize('NFC');
      counts.set(form,counts.get(form)||0);
      const labels = tags.get(form)||[];
      tags.set(form,[...labels,label]);
    }
  }
  if (sentences.size < 8 || counts.size < 60) throw Error(meta.id+' insufficient coverage: '+sentences.size+' sentences and '+counts.size+' forms');
  const rows = Array.from(counts,([form,count])=>{
    const g=length(form);
    const marks=[...form].filter(c=>/\p{M}/u.test(c)).length;
    const rarity = count ? Math.log2(1 + 1/count) : 1;
    return {form,count,g,score:g + .3*marks + rarity,band:0};
  });
  rows.sort((a,b)=>a.score-b.score || binaryCompare(a.form,b.form));
  // Use the midpoint rank of a tied feature score so identical measurements
  // cannot receive different bands merely because of alphabetic order.
  for (let from = 0; from < rows.length;) {
    let end = from + 1;
    while (end < rows.length && rows[end].score === rows[from].score) end++;
    const band = 1 + Math.floor((from + end - 1) * 7 / (2 * rows.length));
    for (let i = from; i < end; i++) rows[i].band = band;
    from = end;
  }
  rows.sort((a,b)=>b.count-a.count || binaryCompare(a.form,b.form));
  const observed = rows.filter(r=>r.count>0).length;
  const words=rows.map(({form,count,g,band},index)=>{
    const labels=[...(tags.get(form)||[])];
    for (const n of [100,500,1000,5000,10000]) {
      if (observed>=n && index<n) labels.push('Corpus top '+n);
    }
    if (g>=6) labels.push('Long forms (6+ graphemes)');
    if (/\p{M}/u.test(form)) labels.push('Combining marks');
    return [form,count,g,band,labels];
  });
  const sourceType=presentationLanguages[meta.id]?'LibreOffice UI':'XorQA-IN';
  const content={version:CORPUS_VERSION,id:meta.id,source:sourceType,license:sourceType==='LibreOffice UI'?'MPL-2.0':'MIT',
    attribution:'/arena-corpus/v1/NOTICE.txt',sentences:[...sentences],words};
  await writeFile(join(target,meta.id+'.json'),'{\n  '+Object.entries(content).map(([k,v])=>
    JSON.stringify(k)+': '+(Array.isArray(v)?'[\n    '+v.map(item=>JSON.stringify(item)).join(',\n    ')+'\n  ]':JSON.stringify(v))).join(',\n  ')+'\n}\n','utf8');
  console.log(meta.id, sentences.size, words.length);
}
function binaryCompare(a,b){return a<b?-1:a>b?1:0;}
for(let i=0;i<languagePacks.length;i+=4) await Promise.all(languagePacks.slice(i,i+4).map(compilePack));
const mit=await source(google+'LICENSE-MIT');
const mpl=await source('https://raw.githubusercontent.com/spdx/license-list-data/v3.26.0/text/MPL-2.0.txt');
await writeFile(join(target,'LICENSE-MPL-2.0.txt'),mpl.replace(/[ \t]+$/gmu, ''));
await writeFile(join(target,'NOTICE.txt'),[
 'BhashaYantra Arena corpus assets, version '+CORPUS_VERSION+'.',
 '',
 'XorQA-IN questions: IndicGenBench, Harman Singh, Nitish Gupta, Shikhar Bharadwaj, Dinesh Tewari and Partha Talukdar (2024), based on XorQA.',
 'Source: https://github.com/google-research-datasets/indic-gen-bench/tree/c96a10d90ed9b38cc2108cac6f515a1b8bfdc230/xorqa_in',
 'MIT terms for XorQA-IN: https://github.com/google-research-datasets/indic-gen-bench/blob/c96a10d90ed9b38cc2108cac6f515a1b8bfdc230/README.md#license',
 'Only questions from train and dev were used. This material is for human typing practice.',
 mit.trim(),'',
 'LibreOffice UI translation contributors and The Document Foundation. The Dogri, Kashmiri, Nepali, Sindhi and Devanagari Santali JSON data files contain modified localized messages.',
 'These five files are available in source form as the readable JSON served at this path under the Mozilla Public License, v. 2.0. See LICENSE-MPL-2.0.txt or https://mozilla.org/MPL/2.0/.',
 'Original sources and contributor history: https://github.com/LibreOffice/translations/tree/4da4dc188299c9535a0170adc9a00a3bc693fd60/source/',
 'Per-component licence: https://translations.documentfoundation.org/api/components/libo_ui-master/svtoolsmessages/',
 'Changes: NFC, whitespace normalization, filtering, word segmentation, frequency counting, subset selection and one grammar correction in en-Latn (see docs/arena-pack-review-en-Latn.md). English/Hindi practice tags and examples are project-authored.',
 'Source filenames and SHA-256 digests are available alongside these files in sources.json. No upstream endorsement is implied.',''
].join('\n'));
await writeFile(join(target,'sources.json'),JSON.stringify(Object.fromEntries([...rawHashes].sort((a,b)=>binaryCompare(a[0],b[0]))),null,2)+'\n');
