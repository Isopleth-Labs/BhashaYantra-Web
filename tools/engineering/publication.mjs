import { lstatSync, realpathSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync,
  renameSync, readdirSync, unlinkSync, rmdirSync, openSync, closeSync, fsyncSync } from 'node:fs';
import path from 'node:path';
import { hash } from './inputs.mjs';

const fields = ['Reason','Modules','Dependencies','Before','After','Evidence','Risks','Rollback'];
export function checkRecord(text) {
  const parts = text.replaceAll('\r\n','\n').split(/^ {0,3}##(?:[ \t]+|$)/m);
  const entries = parts.length===1 ? parts : parts.slice(1);
  for (const entry of entries) {
    const lines = entry.split('\n');
    for (const key of fields) {
      const prefix = '- '+key+' — ';
      const matches = lines.filter(line=>line.startsWith(prefix));
      if (matches.length!==1 || !matches[0].slice(prefix.length).trim())
        throw new Error('Incomplete engineering record. Check '+key);
    }
  }
}

export function checkHandoff(before,after) {
  if (before===after || (before && !after.startsWith(before.trimEnd()+'\n'))) throw new Error('Append a new engineering entry');
  const addition=after.slice(before.trimEnd().length).trim();
  // A range beginning before the handoff file exists includes its title and
  // instructions. Never allow that preamble to satisfy any entry's fields.
  const heading=before ? /^##[ \t]+\S/ : /^##[ \t]+\S/m;
  if (!heading.test(addition)) throw new Error('Missing new engineering entry');
  checkRecord(addition);
}

export function verifySnapshot(snapshot, expected, dirty) {
  if (dirty || Object.entries(expected).some(([k,v])=>snapshot[k]!==v))
    throw new Error('Snapshot mismatch. Check the diff, commit and rebuild the graph.');
}

export function external(dir) {
  const stat=lstatSync(dir);
  if (!stat.isDirectory() || stat.isSymbolicLink() || realpathSync(dir)!==dir)
    throw new Error('External graph directory must not be redirected.');
}

function location(home,{commit,extractor},create) {
  if (!/^[a-f0-9]{40}$/.test(commit) || !/^[a-f0-9]{64}$/.test(extractor)) throw new Error('Invalid cache key');
  external(home);
  let p=home;
  for (const segment of ['graphs',commit]) {
    p=path.join(p,segment);
    if (create) {
      try { mkdirSync(p,{mode:0o700}); } catch (e) { if (e.code!=='EEXIST') throw e; }
    }
    external(p);
  }
  return path.join(p,extractor);
}

function manifest(graph,metrics) {
  const data=JSON.parse(graph), report=JSON.parse(metrics);
  if (JSON.stringify(data.graph)!==JSON.stringify(report.metadata)) throw new Error('Inconsistent graph metadata');
  return JSON.stringify({...data.graph,nodes:data.nodes.length,edges:data.links.length,
    graphHash:hash(graph),metricsHash:hash(metrics)},null,2);
}

const files=['graph.json','metrics.json','manifest.json'];
function verify(folder,expected,match) {
  external(folder);
  if (readdirSync(folder).length!==files.length) throw new Error('Unexpected snapshot contents');
  const [graph,metrics,receipt]=files.map(name=>{
    const file=path.join(folder,name), stat=lstatSync(file);
    if (!stat.isFile() || stat.nlink!==1 || stat.isSymbolicLink()) throw new Error('Invalid snapshot file');
    return new TextDecoder('utf8',{fatal:true,ignoreBOM:true}).decode(readFileSync(file));
  });
  if (receipt!==manifest(graph,metrics) || (match!==undefined && receipt!==match)) throw new Error('Snapshot integrity mismatch');
  verifySnapshot(JSON.parse(receipt),expected,false);
  return JSON.parse(graph);
}

export function readSnapshot(home,expected) {
  return verify(location(home,expected,false),expected);
}

// A single rename installs an entire generation. No mutable pointer or replacement.
// An identical concurrent writer may win. A different result must fail closed.
export function publish(home,expected,graph,metrics,assertCurrent) {
  const dest=location(home,expected,true);
  const receipt=manifest(graph,metrics);
  const stage=mkdtempSync(path.join(path.dirname(dest),'.building-'));
  const written=[];
  try {
    for (const [index,bytes] of [graph,metrics,receipt].entries()) {
      const file=path.join(stage,files[index]);
      const fd=openSync(file,'wx',0o600);
      written.push(file);
      try {
        writeFileSync(fd,bytes);
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
    }
    verify(stage,expected,receipt);
    assertCurrent();
    try { renameSync(stage,dest); }
    catch (e) {
      if (!['EEXIST','ENOTEMPTY','EPERM','EACCES'].includes(e.code)) throw e;
      verify(dest,expected,receipt);
      return 'reused';
    }
    written.length=0;
    return 'published';
  } finally {
    if (written.length) {
      external(stage);
      for (const file of written) unlinkSync(file);
      rmdirSync(stage);
    }
  }
}
