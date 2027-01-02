import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { script } from './structure.mjs';

// No CLI hooks, LLM enrichment or persistent source cache. Never return raw
// Graphify IDs (which can include absolute paths), call text or attributes.
const extract = String.raw`
import sys, os, json, re, tempfile, contextlib, io
from pathlib import Path
from importlib.metadata import version
def offline(event, args):
    if event.startswith(('socket.', 'subprocess.', 'os.system')):
        raise PermissionError('offline extraction')
sys.addaudithook(offline)
assert version('graphifyy') == '0.9.140'
from graphify.extract import extract_js
sources = json.load(sys.stdin.buffer)
nodes, edges = [], []
with tempfile.TemporaryDirectory(dir='.') as tmp:
    parent = Path.cwd()
    os.chdir(tmp)
    try:
        for p, source in sources.items():
            Path(p).parent.mkdir(parents=True, exist_ok=True)
            Path(p).write_bytes(source.encode('utf-8'))
        for p in sources:
            with contextlib.redirect_stdout(io.StringIO()):
                data = extract_js(Path(p))
            ids = {}
            for n in data['nodes']:
                if n.get('source_file','').replace('\\','/') != p: continue
                label = n.get('label','').removeprefix('.').removesuffix('()')
                if label == Path(p).name:
                    ids[n['id']] = p
                elif re.fullmatch(r'[A-Za-z_$][A-Za-z0-9_$]{0,95}', label):
                    loc = re.match(r'L(\d+)', n.get('source_location') or '')
                    line = int(loc.group(1)) if loc else 0
                    name = p + '#g:' + str(len(nodes))
                    ids[n['id']] = name
                    nodes.append(dict(id=name,label=label,source_file=p,line=line,kind='graphify'))
                    edges.append(dict(source=p,target=name,relation='symbol'))
            for e in data['edges']:
                a,b = ids.get(e['source']),ids.get(e['target'])
                if a and b and e['relation'] in ('calls','indirect_call','method','contains'):
                    edges.append(dict(source=a,target=b,relation='ast_'+e['relation']))
    finally:
        os.chdir(parent)
json.dump(dict(nodes=nodes,links=edges,files=len(sources)),sys.stdout)
`;

export function graphify(files, home) {
  const python = path.join(home,'venv',process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const input = JSON.stringify(Object.fromEntries([...files].filter(([p]) => script(p))));
  const env = Object.fromEntries(['SystemRoot','WINDIR','LANG'].filter(k => process.env[k]).map(k => [k, process.env[k]]));
  const result = spawnSync(python,['-I','-B','-c',extract],{
    env, cwd:home, input, encoding:'utf8', maxBuffer:128*1024*1024, timeout:180000, windowsHide:true
  });
  if (result.status !== 0) throw new Error('Graphify offline extraction failed. Check external venv and pinned version. ' + (result.error?.code ?? result.status));
  return JSON.parse(result.stdout);
}
