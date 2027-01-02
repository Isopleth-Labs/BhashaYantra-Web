import { bucket, suite } from './structure.mjs';

const ws = 'experiences/workstation/src/';
const fn = 'backend/supabase/functions/';
const db = 'backend/supabase/migrations/';

// Explicit review links cover interfaces that static ES imports cannot express.
export function boundaries(files) {
  const auth = ws+'features/settings/useWorkspaceAuth.tsx';
  const client = ws+'data/supabase/client.ts';
  const otp = fn+'request-email-otp/index.ts';
  const proof = fn+'_shared/turnstile.ts';
  const hook = fn+'razorpay-webhook/index.ts';
  const pricing = ws+'features/billing/PricingWorkspace.tsx';
  const recovery = db+'20261228185500_payment_link_recovery.sql';
  const entries = [
    [auth,otp,'invokes'],[auth,fn+'verify-email-otp/index.ts','invokes'],
    [auth,'boundary:native-auth'],[client,'boundary:sdk-and-tab-locks'],
    [ws+'data/supabase/auth-session-storage.ts','boundary:browser-storage'],
    [ws+'data/supabase/device-licensing.ts',fn+'register-device/index.ts','invokes'],
    [ws+'application/translation-service.ts',fn+'translate-text/index.ts','invokes'],
    [pricing,fn+'create-payment-link/index.ts','invokes'],[pricing,fn+'payment-status/index.ts','invokes'],
    [ws+'features/auth/turnstile.ts','scripts/v2-captcha-frame.js','postMessage'],
    ['scripts/v2-captcha-frame.js','boundary:isolated-widget-origin'],
    [proof,'boundary:siteverify'],[proof,'boundary:atomic-admission'],[otp,'boundary:mail-provider'],
    [hook,'boundary:provider-signature'],[hook,recovery,'rpc'],
    [recovery,db+'20261228183000_protect_permanent_entitlements.sql','sql-call'],
    ['scripts/v2-release.mjs','boundary:v2-offline-preflight'],
    ['scripts/v2-verifier.test.sh',proof,'tests'],['scripts/backend-contract.test.mjs',otp,'tests'],
    ['scripts/security-headers.test.mjs','scripts/v2-release.mjs','tests'],
    ['scripts/workstation-checkout.browser.mjs',pricing,'tests']
  ];
  const links = entries.filter(([a,b]) => files.has(a) && (files.has(b) || b.startsWith('boundary:')))
    .map(([source,target,relation='trust']) => ({source,target,relation,evidence:'curated'}));
  for (const [source,code] of files) {
    if (!source.endsWith('.sql')) continue;
    for (const m of code.matchAll(/^\s*create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?(\w+)\s*\(/gim)) {
      links.push({source,target:'boundary:sql.' + m[1],relation:'declares'});
    }
  }
  return links;
}

export function summary(a,metadata,links) {
  const active = p => ['workstation','backend','site'].includes(bucket(p));
  const inbound = new Map(), outbound = new Map();
  for (const {source,target,relation} of links) {
    if (relation !== 'imports' || suite(source)) continue;
    if (!inbound.has(target)) inbound.set(target,new Set());
    if (!outbound.has(source)) outbound.set(source,new Set());
    inbound.get(target).add(source);
    outbound.get(source).add(target);
  }
  for (const m of a.modules) {
    m.fanIn = inbound.get(m.file)?.size ?? 0;
    m.fanOut = outbound.get(m.file)?.size ?? 0;
  }
  const modules = a.modules.filter(m => active(m.file));
  const functions = a.functions.filter(f => active(f.file));
  const totals = { productModules:modules.length, productFunctions:functions.length,
    lines:modules.reduce((n,m) => n+m.lines,0), decisions:modules.reduce((n,m) => n+m.decisions,0),
    awaits:modules.reduce((n,m) => n+m.awaits,0), imports:modules.reduce((n,m) => n+m.fanOut,0),
    cycles:a.cycles.length, unresolved:a.unresolved.length,
    calls:links.filter(e => e.relation === 'calls').length,
    testEdges:links.filter(e => e.relation === 'tests').length };
  return {metadata,totals,cycles:a.cycles,unresolved:a.unresolved,duplicates:a.duplicates,modules:a.modules,
    functions:a.functions.sort((x,y) => y.complexity - x.complexity)};
}

export function impact({graph,nodes,links},key) {
  const matches = nodes.filter(n => n.id === key || (n.kind === 'function' && n.label === key));
  if (!matches.length) throw new Error('Use an exact relative path, function name or node ID');
  const byId = new Map(nodes.map(n => [n.id,n]));
  const reverse = new Map();
  for (const e of links) {
    if (!['imports','type','dynamic','invokes','rpc','postMessage','sql-call','tests'].includes(e.relation)) continue;
    if (!reverse.has(e.target)) reverse.set(e.target,new Set());
    reverse.get(e.target).add(e.source);
  }
  return matches.map(n => {
    const file = n.source_file;
    const relevant = x => x === n.id || (n.kind === 'file' && byId.get(x)?.source_file === file);
    const incoming = new Set(), outgoing = new Set(), tests = new Set(), state = new Set();
    for (const e of links) {
      if (e.relation === 'tests' && e.target === file) tests.add(e.source);
      if (e.relation === 'state' && relevant(e.source)) state.add(e.target);
      if (['symbol','defines','binding','state'].includes(e.relation)) continue;
      if (relevant(e.target) && !relevant(e.source)) incoming.add(e.relation+' '+e.source);
      if (relevant(e.source) && !relevant(e.target)) outgoing.add(e.relation+' '+e.target);
    }
    const affected = new Set([file]);
    for (const p of affected) {
      if (!suite(p)) for (const importer of reverse.get(p) ?? []) affected.add(importer);
    }
    const indirectTests = [...affected].filter(p => p && p !== file && suite(p) && !tests.has(p));
    return {commit:graph.commit,id:n.id,callers:[...incoming],downstream:[...outgoing],state:[...state],tests:[...tests],indirectTests};
  });
}
