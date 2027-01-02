import assert from 'node:assert/strict';
import test from 'node:test';
import { approved, checkRecord, verifySnapshot } from './graph.mjs';
import { analyse } from './structure.mjs';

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
