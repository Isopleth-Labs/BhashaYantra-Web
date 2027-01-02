import path from 'node:path';
import ts from 'typescript';
import { projectRoot, secretFindings } from '../../scripts/repository-safety.mjs';
import { analyse } from './structure.mjs';
import { graphify } from './graphify.mjs';
import { boundaries, summary, impact } from './report.mjs';
import { source, hash } from './inputs.mjs';
import { external, checkHandoff, publish, readSnapshot } from './publication.mjs';

const home = path.resolve(projectRoot,'../graphify-local');
function build(snapshot,expected,assertCurrent,env) {
  const {files,excluded} = snapshot;
  const g = graphify(files,home);
  if (g.environment!==env) throw new Error('External extraction environment changed');
  const a = analyse(files);
  const metadata = {...expected,graphify:'0.9.140',typescript:ts.version,files:files.size,excluded,
    parsed:g.files,graphifySymbols:g.nodes.length};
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
  const result=publish(home,expected,payload,metrics,assertCurrent);
  console.log(metadata,report.totals,result);
}

export function checkoutDirty(git,guard) {
  guard();
  const status=git(['status','--porcelain','-z','--untracked-files=all']);
  guard();
  return status.length > 0;
}

export function run([cmd,arg,rev],git,head,toolHash,guard) {
  external(home);
  const commit = (cmd === 'build' ? arg : rev) || head;
  if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error('Supply a full local commit SHA');
  git(['merge-base','--is-ancestor',commit,head]);
  const snapshot=source(commit,git);
  const environment=graphify(new Map(),home).environment;
  const expected={commit,tree:git(['rev-parse',commit+'^{tree}']).toString().trim(),
    extractor:hash(toolHash+environment),sourceHash:snapshot.sourceHash};
  if (cmd==='build') return build(snapshot,expected,guard,environment);
  const graph=readSnapshot(home,expected);
  if (cmd === 'impact' && arg) {
    if (checkoutDirty(git,guard)) console.error('Committed snapshot only. Inspect the working diff separately.');
    return console.log(JSON.stringify(impact(graph,arg),null,2));
  }
  if (cmd !== 'check' || rev) throw new Error('Use build [SHA], check [base SHA] or impact <symbol or path> [SHA]');
  const base = arg ?? git(['rev-parse',head+'^']).toString().trim();
  if (!/^[a-f0-9]{40}$/.test(base)) throw new Error('Supply a full base SHA');
  git(['merge-base','--is-ancestor',base,commit]);
  const file='docs/SESSION_HANDOFF.md';
  const record=id=>git(['show',id+':'+file]).toString();
  const before=git(['ls-tree',base,'--',file]).length ? record(base) : '';
  checkHandoff(before,record(commit));
  if (checkoutDirty(git,guard)) throw new Error('Uncommitted changes');
  console.log('Graph and change record verified',commit);
}
