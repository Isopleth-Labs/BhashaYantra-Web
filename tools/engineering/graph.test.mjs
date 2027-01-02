import assert from 'node:assert/strict';
import test from 'node:test';
import { approved, checkRecord, verifySnapshot } from './graph.mjs';
import { analyse } from './structure.mjs';
import { impact } from './report.mjs';
import { graphify } from './graphify.mjs';
import { fileURLToPath } from 'node:url';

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
