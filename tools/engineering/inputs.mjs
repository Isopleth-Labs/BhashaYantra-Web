import { createHash } from 'node:crypto';
import { forbiddenPath, secretFindings } from '../../scripts/repository-safety.mjs';
import { script } from './structure.mjs';

const utf8 = new TextDecoder('utf-8', {fatal:true, ignoreBOM:true});
export const hash = value => createHash('sha256').update(value).digest('hex');

function portablePath(p) {
  return typeof p === 'string' && !/[^\w./()[\]-]/.test(p) && p.split('/').every(part =>
    part && !part.endsWith('.') && !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part));
}
export function approved(p) {
  if (!portablePath(p) || forbiddenPath(p)) return false;
  if (/(^|\/)(?:\.env|\.openai|\.dev|backup|customer|credential|private[./]|secret|logs?\/|snapshot|dump|tokens?\.|local[./]|\.local|session[s]?\/)/i.test(p)
      || /(?:^|[/.])(?:local|private|log|backup|api[-_]key)[./]|\.toml$|^release\/|\/meta\//i.test(p)) return false;
  return /^(?:app|backend|docs|experiences\/workstation|public|scripts|tools\/engineering|vendor|\.github\/workflows)\//.test(p)
    || /^(?:[\w-]+\.md|[\w-]+\.config\.(?:mjs|ts)|(?:package(-lock)?|tsconfig)\.json)$/.test(p);
}


// Check every component before filtering. Directory aliases and a file used as a
// directory are ambiguous even when one spelling would have been excluded.
export function parseTree(bytes) {
  const paths = new Map(), records = [];
  for (let start=0; start<bytes.length;) {
    const end = bytes.indexOf(0,start);
    const tab = bytes.indexOf(9,start);
    if (end<0 || tab<start || tab>=end) throw new Error('Invalid tree framing');
    const meta = /^(100644|100755|120000|160000) (blob|commit) ([0-9a-f]{40})$/.exec(utf8.decode(bytes.subarray(start,tab)));
    const name = utf8.decode(bytes.subarray(tab+1,end));
    if (!meta || (meta[1]==='160000') !== (meta[2]==='commit') || !portablePath(name))
      throw new Error('Unsupported Git entry');
    let prefix='';
    for (const part of name.split('/')) {
      prefix = prefix ? prefix+'/'+part : part;
      const key = prefix.toLowerCase(), directory = prefix!==name;
      const prior = paths.get(key);
      if (prior && (!prior.directory || !directory || prior.prefix!==prefix)) throw new Error('Ambiguous Git path');
      paths.set(key,{prefix,directory});
    }
    records.push({name,mode:meta[1],oid:meta[3]});
    start=end+1;
  }
  return records;
}

export function source(commit,git) {
  const entries = parseTree(git(['ls-tree','-r','-z','--full-tree',commit]));
  const included = entries.filter(e=>e.mode.startsWith('100') && approved(e.name));
  if (included.some(e=>secretFindings(e.name).length)) throw new Error('Refusing flagged path. Review locally.');
  const files = new Map(included.map(e=>[e.name,'']));
  const selected = included.filter(e=>script(e.name) || e.name.endsWith('.sql'));
  const raw = git(['cat-file','--batch'],selected.map(e=>e.oid+'\n').join(''));
  let pos=0;
  for (const {name,oid} of selected) {
    const end = raw.indexOf(10,pos);
    if (end<0) throw new Error('Missing blob header');
    const header = /^([0-9a-f]{40}) blob (0|[1-9]\d*)$/.exec(utf8.decode(raw.subarray(pos,end)));
    if (!header || header[1]!==oid) throw new Error('Git snapshot mismatch');
    pos=end+1;
    const size=Number(header[2]);
    if (!Number.isSafeInteger(size) || raw[pos+size]!==10) throw new Error('Invalid blob framing');
    const bytes=raw.subarray(pos,pos+size);
    // Verify the Git object ID, including its type and exact byte length.
    if (createHash('sha1').update('blob '+size+'\0').update(bytes).digest('hex')!==oid)
      throw new Error('Blob identity mismatch');
    const code=utf8.decode(bytes);
    if (code.includes('\0') || secretFindings(code).length) throw new Error('Refusing flagged source. Review locally.');
    files.set(name,code);
    pos+=size+1;
  }
  if (pos!==raw.length) throw new Error('Trailing Git data');
  return {files, excluded:entries.length-files.size, sourceHash:hash(JSON.stringify(included))};
}
