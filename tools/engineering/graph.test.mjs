import assert from 'node:assert/strict';
import test from 'node:test';
import { approved, parseTree, source, hash } from './inputs.mjs';
import { checkRecord, checkHandoff, verifySnapshot, publish, readSnapshot } from './publication.mjs';
import { capture } from './graph.mjs';
import { analyse } from './structure.mjs';
import { boundaries, impact } from './report.mjs';
import { graphify, extract } from './graphify.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { readFileSync, mkdtempSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import * as pipeline from './pipeline.mjs';

test('a clean status sampled across a checkout change cannot certify the starting revision',()=>{
  let head='first';
  const guard=()=>{if (head!=='first') throw Error('moved');};
  const status=args=>{
    assert.equal(args[0],'status');
    head='second';
    return Buffer.alloc(0);
  };
  assert.throws(()=>pipeline.checkoutDirty(status,guard),/moved/);
});

test('a path matching the secret policy never reaches blob selection',()=>{
  const p='app/ghp_'+'x'.repeat(35)+'.ts';
  assert.throws(()=>source('ref',args=>{
    assert.equal(args[0],'ls-tree');
    return tree(p);
  }),/flagged path/);
});

test('reverse impact traverses helpers in tests directories, even through a cycle',()=>{
  const model='app/model.ts', helper='app/tests/helper.ts', consumer='app/model.test.ts';
  const files=new Map([[model,'export const n=1'],[helper,'import "../model"; import "../model.test"'],
    [consumer,'import "./tests/helper"']]);
  const nodes=[...files.keys()].map(id=>({id,kind:'file',source_file:id}));
  const [result]=impact({graph:{},nodes,links:analyse(files).links},model);
  assert.ok(result.tests.includes(helper));
  assert.deepEqual(result.indirectTests,[consumer]);
});

test('a short staging write preserves the error and the last generation',t=>{
  const home=scratch(t);
  publish(home,...fixture(),()=>{});
  const failure=Error('synthetic short write');
  const original=fs.writeFileSync;
  let writes=0;
  const mock=t.mock.method(fs,'writeFileSync',(p,bytes,options)=>{
    if (++writes!==2) return original(p,bytes,options);
    original(p,'{',options);
    throw failure;
  });
  syncBuiltinESMExports();
  try {
    assert.throws(()=>publish(home,...fixture(),()=>{}),e=>e===failure);
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
  assert.deepEqual(readdirSync(path.join(home,'graphs',identity.commit)),[identity.extractor]);
  assert.equal(readSnapshot(home,identity).value,0);
});

test('an absent promised tool blob cannot trigger a lazy fetch, even from a local remote',t=>{
  const root=scratch(t), repo=path.join(root,'repo'), clone=path.join(root,'clone');
  const env={...process.env,GIT_ALLOW_PROTOCOL:'file',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null'};
  for (const k of ['GIT_DIR','GIT_INDEX_FILE','GIT_WORK_TREE','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES']) delete env[k];
  function git(cwd,...args) {
    const r=spawnSync('git',args,{cwd,env,encoding:'utf8'});
    assert.equal(r.status,0,r.stderr);
    return r.stdout.trim();
  }
  git(root,'init','-q',repo);
  git(repo,'config','uploadpack.allowFilter','true');
  fs.mkdirSync(path.join(repo,'scripts'));
  const file='scripts/backend-source-policy.mjs';
  writeFileSync(path.join(repo,file),'// synthetic policy\n');
  git(repo,'add',file);
  git(repo,'-c','user.name=Fixture','-c','user.email=test@example.invalid','commit','-qm','fixture');
  git(root,'clone','-q','--filter=blob:none','--no-checkout',pathToFileURL(repo).href,clone);
  const missing=()=>git(clone,'--no-lazy-fetch','rev-list','--objects','--all','--missing=print').includes('?');
  assert.ok(missing());
  const result=spawnSync(process.execPath,[fileURLToPath(new URL('./graph.mjs',import.meta.url)),'check'],{
    cwd:clone,env:{...env,GIT_DIR:path.join(clone,'.git'),GIT_WORK_TREE:clone},timeout:15000
  });
  assert.equal(result.status,1);
  assert.ok(missing(),'launcher fetched the promised tool');
});

test('private, environment and unreviewed backend inputs stay out, including local config', () => {
  for (const file of ['.env.example', '.openai/hosting.json', 'app/.env.local', 'app/private/a.ts',
    'backend/supabase/other.sql', 'customer-data/test.ts', 'app/backups/test.ts', 'app/credentials.ts',
    'app/../app/x.ts', 'app/logs/snapshot.json', 'app/config.local.ts', 'app/.dev.vars',
    'wrangler.toml', 'app/dump.sql', 'app/key.pem', 'app/user@example.com.ts']) {
    assert.equal(approved(file), false, file);
  }
  assert.ok(approved('backend/supabase/functions/_shared/turnstile.ts'));
  assert.ok(approved('experiences/workstation/src/data/supabase/secure-login-credentials.ts'));
});

test('a moved ref, stale extractor or uncommitted source fails the graph gate', () => {
  const current = { commit: 'a', extractor: 'b' };
  verifySnapshot(current, current, false);
  for (const key of Object.keys(current)) assert.throws(() => verifySnapshot(current, { ...current, [key]: 'old' }, false));
  assert.throws(() => verifySnapshot(current, current, true));
});

test('change evidence must include each required field', () => {
  const entry = ['Reason','Modules','Dependencies','Before','After','Evidence','Risks','Rollback']
    .map(k => '- ' + k + ' — detail').join('\n');
  checkRecord(entry);
  assert.throws(() => checkRecord(entry.split('\n').slice(0,-1).join('\n')));
  assert.throws(() => checkRecord(entry.replace('Risks — detail','Risks — ')));
});

test('internal calls, awaits, shared state and tests resolve without retaining string values', () => {
  const a = 'experiences/workstation/src/a.ts';
  const b = 'experiences/workstation/src/b.ts';
  const res = analyse(new Map([
    [a, 'import {read as load} from "@/b"; export async function run(){ await load(); }'],
    [b, 'import type {T} from "./a"; let count=0; export function read(){ count++; return "private-text" }'],
    ['app/one.ts', 'import "./two";'], ['app/two.ts','import "./one";'],
    ['app/test.test.ts','import "./one"; import("./two");']
  ]));
  assert.deepEqual(res.cycles, [['app/one.ts','app/two.ts']]);
  assert.ok(res.links.some(e => e.source === a && e.target === b && e.relation === 'imports'));
  assert.ok(res.links.some(e => e.source.includes('#run:') && e.target.includes('#read:') && e.relation === 'calls'));
  assert.ok(res.links.some(e => e.relation === 'state' && e.target.includes('#count:')));
  assert.ok(res.links.some(e => e.relation === 'dynamic'));
  assert.ok(res.links.some(e => e.relation === 'tests'));
  assert.equal(res.functions.find(f => f.name === 'run').awaits, 1);
  assert.ok(!JSON.stringify(res).includes('private-text'));
});

test('declaration references, React setters and indirect test dependencies are visible', () => {
  const files = new Map([
    ['vendor/index.d.ts','import {Thing} from "./thing";'],
    ['vendor/thing.d.ts','export interface Thing {}'],
    ['app/one.ts','export function useCount(){ const [n,setN]=useState(0); return () => setN(n+1) }'],
    ['app/two.ts','import "./one";'],
    ['app/test.test.ts','import "./two";']
  ]);
  const a = analyse(files);
  assert.deepEqual(a.unresolved,[]);
  assert.ok(a.links.some(e => e.relation === 'type' && e.target === 'vendor/thing.d.ts'));
  for (const name of ['n','setN']) assert.ok(a.links.some(e => e.relation === 'state' && e.target.includes('#'+name+':')));
  const nodes = [...files.keys()].map(id => ({id,kind:'file',source_file:id}));
  const [result] = impact({graph:{},nodes,links:a.links},'app/one.ts');
  assert.deepEqual(result.indirectTests, ['app/test.test.ts']);
});

test('Graphify keeps local functions and calls without raw IDs, literals or source text', () => {
  const home = fileURLToPath(new URL('../../../graphify-local/',import.meta.url));
  const result = graphify(new Map([['app/a.ts','function read(){return "sample-text"}\nfunction caller(){return read()}']]),home);
  assert.ok(result.nodes.some(n => n.label === 'read'));
  assert.ok(result.links.some(e => e.relation === 'ast_calls'));
  assert.ok(!JSON.stringify(result).includes('sample-text'));
  assert.ok(result.nodes.every(n => n.id.startsWith('app/a.ts#g:')));
});

test('sensitive filenames inside otherwise public directories are excluded', () => {
  for (const p of ['app/.private/state.ts','app/api-key.ts','docs/access.log.md','app/accounts.backup.ts','scripts/deploy.private.mjs'])
    assert.equal(approved(p),false,p);
});

test('the workflow admits each of its own implementation modules',()=>{
  for(const name of readdirSync(new URL('.',import.meta.url)).filter(n=>n.endsWith('.mjs')))
    assert.ok(approved('tools/engineering/'+name),name);
});

test('a complete neighbour cannot supply missing handoff fields', () => {
  const fields = ['Reason','Modules','Dependencies','Before','After','Evidence','Risks','Rollback']
    .map(k => '- ' + k + ' — detail');
  const entry = fields.join('\n');
  checkRecord('## A\n'+entry+'\n## B\n'+entry);
  assert.throws(() => checkRecord('## A\n'+fields.slice(0,4).join('\n')+'\n## B\n'+fields.slice(4).join('\n')));
  assert.throws(() => checkRecord('## A\n'+entry+'\n## B\n- Evidence — example'));
});

test('callbacks bind to variables and calls, including React aliases', () => {
  const result = analyse(new Map([['app/hooks.ts', [
    'import React, {useCallback, useCallback as memo} from "react";',
    'const login=useCallback(async()=>{},[]), quit=React.useCallback(()=>{},[]), share=memo(()=>{},[]);',
    'function run(){login();quit();share()}',
    'function other(useCallback){ const unrelated=useCallback(()=>{},[]);unrelated() }'
  ].join('\n')]]));
  for (const name of ['login','quit','share']) {
    const fn = result.functions.find(f => f.name === name);
    assert.ok(fn, name);
    assert.ok(result.links.some(e => e.source.includes('#run:') && e.target===fn.id && e.relation==='calls'));
    assert.ok(!result.states.some(s => s.name===name));
  }
  assert.ok(!result.functions.some(f => f.name === 'unrelated'));
});

test('shorthand resolves the actual state binding without conflating shadowed locals', () => {
  const r = analyse(new Map([['app/s.tsx',
    'let user=0; function share(){return <Provider value={{user}}/>} function other(user){return {user}}']]));
  assert.deepEqual(r.links.filter(e=>e.relation==='state').map(e=>e.source.split('#')[1].split(':')[0]),['share']);
});

const tree = (...paths) => Buffer.from(paths.map(p=>'100644 blob '+'a'.repeat(40)+'\t'+p+'\0').join(''));

test('parse exact Git path bytes and reject unsupported or aliased names before cat-file', () => {
  const name = 'app/[locale]/(public)/index.tsx';
  assert.deepEqual(parseTree(tree(name)),[{mode:'100644',oid:'a'.repeat(40),name}]);
  for (const p of ['app/a.ts\tlocal.json','app/x.ts\n','app/a\\b.ts','app//b.ts','app/./b.ts',
    'app/../b.ts','app/CON.ts','app/nul','app/Lpt1.js','app/dir./x.ts','app/a.ts:meta',
    '/app/a.ts','app/é.ts','app/b .ts','app/a~1.ts']) {
    assert.throws(()=>parseTree(tree(p)),undefined,p);
  }
  for (const names of [['app/x.ts','app/x.ts'],['app/a.ts','app/A.ts'],['app/x/z.ts','app/X/y.ts'],
    ['app/a','app/a/b.ts'],['app/b/c.ts','app/b']]) {
    let batches=0;
    assert.throws(()=>source('ref',()=>{batches++;return tree(...names);}));
    assert.equal(batches,1);
  }
  const bad = tree('app/a.ts');
  assert.throws(()=>parseTree(bad.subarray(0,-1)));
  bad[bad.length-2]=255;
  assert.throws(()=>parseTree(bad));
});

test('separate paths may legitimately share a blob, but batch substitution fails', () => {
  const bytes=Buffer.from('const n=1;\r\n');
  const oid=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
  const entries=Buffer.from(tree('app/a.ts','app/b.ts').toString().replaceAll('a'.repeat(40),oid));
  const raw=Buffer.from((oid+' blob '+bytes.length+'\n'+bytes.toString()+'\n').repeat(2));
  const run=batch=>source('ref',args=>args[0]==='ls-tree'?entries:batch);
  assert.deepEqual([...run(raw).files.values()],[bytes.toString(),bytes.toString()]);
  assert.throws(()=>run(raw.subarray(0,-1)));
  assert.throws(()=>run(Buffer.concat([raw,Buffer.of(10)])));
  raw[raw.length-2]^=1;
  assert.throws(()=>run(raw),/identity/);
});

test('appending a complete entry never launders edits to earlier evidence',()=>{
  const previous='## Original\n- Reason — previous\n';
  const next='\n## Next\n'+['Reason','Modules','Dependencies','Before','After','Evidence','Risks','Rollback']
    .map(k=>'- '+k+' — detail').join('\n');
  checkHandoff(previous,previous+next);
  const intro='# Engineering handoff\n\nAppend evidence per entry.\n';
  checkHandoff('',intro+next);
  assert.throws(()=>checkHandoff('',intro));
  assert.throws(()=>checkHandoff('',intro+'\n## Bootstrap\n- Reason — incomplete\n'+next));
  assert.throws(()=>checkHandoff(previous,previous+intro+next));
  assert.throws(()=>checkHandoff(previous,previous.trimEnd()+'x'+next));
  assert.throws(()=>checkHandoff(previous,previous));
  assert.throws(()=>checkHandoff(previous,previous+next+'\n## Incomplete'));
});

test('both source policies, compiler payloads and all loaded tools are pinned before execution',()=>{
  const root = new URL('../../',import.meta.url);
  const read=k=>readFileSync(new URL(k,root));
  const changed=k=>Buffer.concat([read(k),Buffer.from('\n// drift')]);
  for (const path of ['scripts/repository-safety.mjs','scripts/backend-source-policy.mjs',
    'tools/engineering/structure.mjs','tools/engineering/graphify.mjs','tools/engineering/pipeline.mjs']) {
    let drift=false;
    const readNow=k=>k===path && drift ? changed(k) : read(k);
    const captured=capture(readNow,read);
    drift=true;
    const id=new URL(path,root).href;
    assert.equal(captured.hooks.load(id).source,read(path).toString());
    assert.throws(captured.assertCurrent,/changed/);
    assert.throws(()=>capture(readNow,read),/Unverified/);
    assert.notEqual(captured.fingerprint,capture(readNow,readNow).fingerprint);
  }
  assert.throws(()=>capture(k=>k.includes('@typescript/old')?changed(k):read(k),read),/Unverified/);
  assert.throws(()=>capture(read,read).hooks.load('file:///missing.mjs'),/Unpinned/);
});

const identity={commit:'a'.repeat(40),extractor:hash('first')};
function scratch(t) {
  const dir=mkdtempSync(path.join(tmpdir(),'graph-test-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}
function fixture(key=identity,value=0) {
  return [key,JSON.stringify({graph:key,nodes:[],links:[],value}),JSON.stringify({metadata:key})];
}

test('interruption and divergent output preserve the previous complete immutable result',t=>{
  const home=scratch(t);
  assert.equal(publish(home,...fixture(),()=>{}),'published');
  assert.throws(()=>publish(home,...fixture(identity,1),()=>{throw Error('interrupted');}),/interrupted/);
  assert.throws(()=>publish(home,...fixture(identity,1),()=>{}),/integrity/);
  assert.equal(readSnapshot(home,identity).value,0);
  assert.deepEqual(readdirSync(path.join(home,'graphs',identity.commit)),[identity.extractor]);
  assert.equal(publish(home,...fixture(),()=>{}),'reused');
});

test('independent processes sharing a commit converge or publish in separate namespaces',async t=>{
  const home=scratch(t);
  const next={...identity,extractor:hash('second')};
  async function build(key,cut=false) {
    const program='import {publish} from '+JSON.stringify(new URL('./publication.mjs',import.meta.url).href)+
      ';console.log(publish(...JSON.parse(process.argv[1]),()=>{'+(cut?'process.exit(71)':'')+'}))';
    const {stdout}=await promisify(execFile)(process.execPath,['--input-type=module','-e',program,JSON.stringify([home,...fixture(key)])]);
    return stdout.trim();
  }
  const results=await Promise.all([build(identity),build(next),build(identity)]);
  assert.deepEqual(results.sort(),['published','published','reused']);
  await assert.rejects(build(identity,true),{code:71});
  for (const key of [identity,next]) assert.deepEqual(readSnapshot(home,key).graph,key);
});

test('tampered graph, metrics, manifest and staging fail closed',t=>{
  for (const file of ['metrics.json','graph.json','manifest.json']) {
    const home=scratch(t);
    publish(home,...fixture(),()=>{});
    const dir=path.join(home,'graphs',identity.commit,identity.extractor);
    const p=path.join(dir,file);
    const altered=JSON.parse(readFileSync(p));
    altered.injected=true;
    writeFileSync(p,JSON.stringify(altered));
    assert.throws(()=>readSnapshot(home,identity));
    assert.throws(()=>publish(home,...fixture(),()=>{}));
  }
  const home=scratch(t);
  assert.throws(()=>publish(home,...fixture({...identity,commit:'../escape'}),()=>{}));
  assert.throws(()=>publish(home,identity,fixture()[1],'{"metadata":{}}',()=>{}));
});

test('offline adapter refuses package drift before parsing and leaves no source on forced exit', t=>{
  const dir=scratch(t);
  const python=fileURLToPath(new URL('../../../graphify-local/venv/'+
    (process.platform==='win32'?'Scripts/python.exe':'bin/python'),import.meta.url));
  const probe=script=>spawnSync(python,['-I','-S','-B','-c',script],{
    cwd:dir,input:'{"app/check.ts":"function check() {}"}',encoding:'utf8',
    env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR},timeout:30000
  });
  const drift=probe(extract.replace('verified = capture()', "pins['graphify']='changed'\nverified = capture()"));
  assert.notEqual(drift.status,0);
  assert.match(drift.stderr,/Unexpected package/);
  const killed=probe(extract.replace("    if 'error' in data:", [
    '    try:',
    "        Path('unexpected.txt').write_text('blocked')",
    '    except PermissionError:',
    "        if p in inputs: os._exit(71)",
    "    if 'error' in data:"
  ].join('\n')));
  assert.equal(killed.status,71);
  assert.deepEqual(readdirSync(dir),[]);
});

test('a policy edit after staging cannot publish an earlier in-memory generation',t=>{
  const dir=scratch(t), root=new URL('../../',import.meta.url);
  const read=k=>readFileSync(new URL(k,root));
  let changed=false;
  const pinned=capture(k=>changed && k.endsWith('backend-source-policy.mjs')?Buffer.from('different'):read(k),read);
  const key={...identity,extractor:pinned.fingerprint};
  assert.throws(()=>publish(dir,...fixture(key),()=>{
    changed=true;
    pinned.assertCurrent();
  }),/Extractor changed/);
  assert.deepEqual(readdirSync(path.join(dir,'graphs',key.commit)),[]);
});

test('translation handler impact includes its Workstation caller and test',()=>{
  const service='experiences/workstation/src/application/translation-service.ts';
  const target='backend/supabase/functions/translate-text/index.ts';
  const spec=service.replace('.ts','.test.ts');
  const files=new Map([[service,''],[target,''],[spec,'import "./translation-service"']]);
  const nodes=[...files.keys()].map(id=>({id,kind:'file',source_file:id}));
  const links=[...analyse(files).links,...boundaries(files)];
  const [item]=impact({nodes,links,graph:{}},target);
  assert.ok(item.callers.includes('invokes '+service));
  assert.deepEqual(item.indirectTests,[spec]);
  assert.deepEqual(boundaries(new Map([[service,'']])),[]);
});

test('TypeScript resolves straight to the verified compiler, without ambient CommonJS forwarding',()=>{
  const read=k=>readFileSync(new URL('../../'+k,import.meta.url));
  const {hooks}=capture(read,read);
  const target=hooks.resolve('typescript',{parentURL:import.meta.url});
  assert.equal(target.url,hooks.resolve('@typescript/old',{parentURL:import.meta.url}).url);
  assert.equal(hooks.load(target.url).source,read('node_modules/@typescript/old/lib/typescript.js').toString());
});
