// Trusted launcher. Do not import any repository or npm modules before capture.
import { registerHooks, isBuiltin } from 'node:module';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../../',import.meta.url));
const git = (args,input) => execFileSync('git',['--no-lazy-fetch','--no-replace-objects','-c','core.fsmonitor=false',...args],{
  cwd:root, input, maxBuffer:128*1024*1024, stdio:['pipe','pipe','pipe'],
  env:{...process.env,GIT_ALLOW_PROTOCOL:'',GIT_TERMINAL_PROMPT:'0'}
});
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const local = [
  'scripts/backend-source-policy.mjs','scripts/repository-safety.mjs',
  ...['graph','pipeline','inputs','publication','graphify','structure','report'].map(n=>'tools/engineering/'+n+'.mjs')
];
const packages = {
  typescript:['node_modules/typescript/lib/typescript.js','d3f3cd2b04b7f466f4484df921b744223f7bd1f3e353ec9110bdf52695b983d5'],
  '@typescript/old':['node_modules/@typescript/old/lib/typescript.js','569177652966bd528c319171c7dd22860dbf72bde116cbc4f644f1d02bb12e39']
};
const url = name => pathToFileURL(path.join(root,name)).href;
const head = () => git(['rev-parse','--verify','HEAD']).toString().trim();

function disk(name) {
  const file = path.join(root,name);
  if (realpathSync(file)!==file) throw new Error('Redirected tooling input');
  return readFileSync(file);
}

// Hooks deny unknown local imports, including dependencies introduced by a policy
// change. The loader and fingerprint consume the same private, captured bytes.
export function capture(read, committed) {
  const sources = new Map(), ledger = [];
  function pin(name, expected, format) {
    const bytes = read(name);
    const hash = sha(bytes);
    if (hash!==expected) throw new Error('Unverified extractor input: '+name);
    ledger.push([name,hash]);
    sources.set(url(name),{format,source:new TextDecoder('utf8',{fatal:true,ignoreBOM:true}).decode(bytes)});
  }
  for (const name of local) {
    const bytes=committed(name);
    // Git may expand LF on checkout. Admit only the exact blob or that full
    // expansion. The fingerprint always describes the bytes actually loaded.
    const crlf=Buffer.from(bytes.toString().replaceAll(/\r?\n/g,'\r\n'));
    pin(name,sha(read(name).equals(crlf) ? crlf : bytes),'module');
  }
  for (const [name,digest] of Object.values(packages)) pin(name,digest,'commonjs');
  return {
    fingerprint:sha(JSON.stringify([process.versions,process.platform,process.arch,ledger])),
    assertCurrent() {
      if (ledger.some(([name,hash])=>sha(read(name))!==hash)) throw new Error('Extractor changed during analysis');
    },
    hooks:{
      resolve(specifier,context,next) {
        if (isBuiltin(specifier)) return next(specifier,context);
        // The pinned wrapper only re-exports @typescript/old. Avoid its ambient
        // CommonJS require and supply the captured compiler directly.
        const id = Object.hasOwn(packages,specifier) ? url(packages['@typescript/old'][0])
          : new URL(specifier,context.parentURL).href;
        if (!sources.has(id)) throw new Error('Unpinned extractor dependency');
        return {url:id,shortCircuit:true};
      },
      load(id,context,next) {
        if (isBuiltin(id)) return next(id,context);
        if (!sources.has(id)) throw new Error('Unpinned extractor module');
        return {...sources.get(id),shortCircuit:true};
      }
    }
  };
}

if (process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const revision = head();
  const inputs = capture(disk,name=>git(['show',revision+':'+name]));
  const hooks = registerHooks(inputs.hooks);
  try {
    const {run} = await import('./pipeline.mjs');
    run(process.argv.slice(2),git,revision,inputs.fingerprint,()=>{
      if (head()!==revision) throw new Error('Tooling HEAD moved');
      inputs.assertCurrent();
    });
  } finally {
    hooks.deregister();
  }
}
