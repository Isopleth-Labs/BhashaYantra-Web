import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync, renameSync, lstatSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { forbiddenPath, projectRoot, secretFindings } from '../../scripts/repository-safety.mjs';
import { analyse, script } from './structure.mjs';
import { graphify } from './graphify.mjs';
import { boundaries, summary, impact } from './report.mjs';

const home = path.resolve(projectRoot, '../graphify-local');
const hash = x => createHash('sha256').update(x).digest('hex');
const git = (args,input) => execFileSync('git',args,{cwd:projectRoot,input,maxBuffer:128*1024*1024});
const head = () => git(['rev-parse','HEAD']).toString().trim();
const extractor = () => hash(ts.version + ['graph','graphify','structure','report'].map(name =>
  readFileSync(new URL('./' + name + '.mjs', import.meta.url),'utf8').replaceAll('\r\n','\n')).join('\n'));

export function approved(p) {
  if (forbiddenPath(p) || !/^[\w./()[\]-]+$/.test(p) || /(^|\/)\.\.?(\/|$)|^\/|\/\//.test(p)) return false;
  if (/(^|\/)(?:\.env|\.openai|\.dev|backup|customer|credential|private[./]|secret|logs?\/|snapshot|dump|tokens?\.|local[./]|\.local|session[s]?\/)/i.test(p)
      || /(?:^|[/.])(?:local|private|log|backup|api[-_]key)[./]|\.toml$|^release\/|\/meta\//i.test(p)) return false;
  return /^(?:app|backend|docs|experiences\/workstation|public|scripts|tools\/engineering|vendor|\.github\/workflows)\//.test(p)
    || /^(?:[\w-]+\.md|[\w-]+\.config\.(?:mjs|ts)|(?:package(-lock)?|tsconfig)\.json)$/.test(p);
}

export function verifySnapshot(snapshot, expected, dirty) {
  if (dirty || snapshot.commit !== expected.commit || snapshot.extractor !== expected.extractor)
    throw new Error('Snapshot mismatch. Check the diff, commit and rebuild the graph.');
}

export function checkRecord(text) {
  for (const key of ['Reason','Modules','Dependencies','Before','After','Evidence','Risks','Rollback']) {
    if (!text.split('\n').some(l => l.startsWith('- ' + key + ' — ') && l.split(' — ')[1]?.trim()))
      throw new Error('Incomplete engineering record. Missing ' + key);
  }
}

function source(commit) {
  const entries = git(['ls-tree','-r','-z',commit]).toString().split('\0').filter(Boolean);
  const files = new Map(), selected = [];
  for (const record of entries) {
    const [meta,p] = record.split('\t');
    if (!/^100(644|755) blob /.test(meta) || !approved(p)) continue;
    files.set(p,'');
    if (script(p) || p.endsWith('.sql')) selected.push([p,meta.split(' ')[2]]);
  }
  const raw = git(['cat-file','--batch'],selected.map(([,oid]) => oid + '\n').join(''));
  let pos = 0;
  for (const [p,oid] of selected) {
    const end = raw.indexOf(10,pos);
    const [id,kind,len] = raw.toString('ascii',pos,end).split(' ');
    if (id !== oid || kind !== 'blob' || !/^\d+$/.test(len)) throw new Error('Git snapshot mismatch');
    pos = end + 1;
    const code = raw.toString('utf8',pos,pos+Number(len));
    if (secretFindings(code).length) throw new Error('Refusing flagged source. Review locally.');
    files.set(p,code);
    pos += Number(len) + 1;
  }
  return {files, excluded: entries.length - files.size};
}

function external(dir) {
  if (lstatSync(dir).isSymbolicLink() || realpathSync(dir).toLowerCase() !== dir.toLowerCase())
    throw new Error('External graph directory must not be redirected.');
}

function build(commit,dir) {
  const {files,excluded} = source(commit);
  const g = graphify(files,home);
  const a = analyse(files);
  const metadata = {commit,tree:git(['rev-parse',commit+'^{tree}']).toString().trim(),extractor:extractor(),
    graphify:'0.9.140',typescript:ts.version,files:files.size,excluded,parsed:g.files,graphifySymbols:g.nodes.length};
  const nodes = [...files.keys()].map(id => ({id,label:id,kind:'file',source_file:id}));
  for (const [kind,list] of [['function',a.functions],['binding',a.states]]) {
    for (const n of list) nodes.push({id:n.id,kind,label:n.name,source_file:n.file,line:n.line});
  }
  nodes.push(...g.nodes);
  const links = [...g.links,...a.links,...boundaries(files)];
  const ids = new Set(nodes.map(n => n.id));
  for (const e of links) {
    if (!ids.has(e.target) && /^(async|boundary):/.test(e.target)) {
      nodes.push({id:e.target,label:e.target,kind:'boundary'});
      ids.add(e.target);
    }
    if (!ids.has(e.source) || !ids.has(e.target)) throw new Error('Dangling edge');
  }
  if (ids.size !== nodes.length || !g.nodes.length || g.files !== a.modules.length) throw new Error('Extraction incomplete');
  const report = summary(a,metadata,links);
  const payload = JSON.stringify({directed:true,multigraph:true,graph:metadata,nodes,links});
  const metrics = JSON.stringify(report,null,2);
  if (secretFindings(payload).length || secretFindings(metrics).length) throw new Error('Output quarantined');
  for (const folder of [path.dirname(dir),dir]) {
    mkdirSync(folder,{recursive:true});
    external(folder);
  }
  for (const [name,data] of Object.entries({'graph.json':payload,'metrics.json':metrics,
    'manifest.json':JSON.stringify({...metadata,nodes:nodes.length,edges:links.length,graphHash:hash(payload),metricsHash:hash(metrics)},null,2)})) {
    const dest = path.join(dir,name);
    const tmp = dest + '.' + process.pid;
    writeFileSync(tmp,data,{flag:'wx',mode:0o600});
    renameSync(tmp,dest);
  }
  console.log(metadata,report.totals);
}

function main([cmd,arg,rev]) {
  external(home);
  const commit = (cmd === 'build' ? arg : rev) || head();
  if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error('Supply a full local commit SHA');
  git(['merge-base','--is-ancestor',commit,'HEAD']);
  const dir = path.join(home,'graphs',commit);
  if (cmd === 'build') return build(commit,dir);
  external(path.dirname(dir));
  external(dir);
  const read = name => readFileSync(path.join(dir,name+'.json'),'utf8');
  const m = JSON.parse(read('manifest'));
  const dirty = git(['status','--porcelain','-z','--untracked-files=all']).length > 0;
  verifySnapshot(m,{commit,extractor:extractor()},cmd === 'check' && dirty);
  const graph = read('graph');
  if (hash(graph) !== m.graphHash || hash(read('metrics')) !== m.metricsHash) throw new Error('Graph integrity mismatch');
  if (cmd === 'impact' && arg) {
    if (dirty) console.error('Committed snapshot only. Inspect the working diff separately.');
    return console.log(JSON.stringify(impact(JSON.parse(graph),arg),null,2));
  }
  if (cmd !== 'check' || rev) throw new Error('Use build [SHA], check [base SHA] or impact <symbol or path> [SHA]');
  const base = arg ?? git(['rev-parse','HEAD^']).toString().trim();
  if (!/^[a-f0-9]{40}$/.test(base)) throw new Error('Supply a full base SHA');
  git(['merge-base','--is-ancestor',base,'HEAD']);
  const added = git(['diff','-U0',base,commit,'--','docs/SESSION_HANDOFF.md']).toString()
    .split('\n').filter(l => l.startsWith('+')).map(l => l.slice(1)).join('\n');
  checkRecord(added);
  console.log('Graph and change record verified',commit);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
