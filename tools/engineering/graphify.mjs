import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { script } from './structure.mjs';

// CPython -I -S skips user paths, site startup, .pth files and the environment.
// Only the executable contents of the five required distributions are admitted.
// These pins come from the published wheels. See docs/ARCHITECTURE.md.
export const extract = String.raw`
import sys, os, json, re, hashlib, importlib.abc, importlib.util, importlib.machinery
from pathlib import Path
from contextlib import redirect_stdout
from io import StringIO

if sys.version_info[:2] != (3, 14) or sys.platform not in ('win32','linux'):
    raise RuntimeError('Unsupported interpreter')
parsing = False
def offline(event, args):
    if event.startswith(('socket.', 'subprocess.', 'os.system','os.spawn','os.exec','os.fork')):
        raise PermissionError('Offline extraction')
    if event == 'open' and (parsing or args[2] & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC)):
        raise PermissionError('Read only')
sys.addaudithook(offline)

win = sys.platform == 'win32'
site = Path(sys.prefix) / ('Lib/site-packages' if win else 'lib/python3.14/site-packages')
pins = {
    'graphify':'df6dab957d10e74c81fe377075dd8c18019a90d9d513b206025cb43116eb7a5f',
    'networkx':'c5529383c7734ae64e937bacd2f866984dd47d2fe9e86405fab286a20592af5c',
    'tree_sitter': '6e3c5f402dc92fe60252c45321b57377db0def7690191fd8b365bf10bfc62669' if win else
        '67aef3a1344211c56a729061f5ff13ee6c4143174c819d12f6e280ba4f9d1e61',
    'tree_sitter_typescript':'12d7607eea07012642be9ad33d879d6caffb331a7fdd551ff9f01abb188654d6' if win else
        '43050c73df85dc4f670cff0daf79a67447f3a45a56a87a85da82af4f781122e2',
    'tree_sitter_javascript':'c5475329e4ec46175ec9f31bb7d5cee5f02f8fe67beb324a4b858faaae2b2743' if win else
        'b342591e1fbaa04a1aae58cabf84a84281c03caa644b167b57b25069e3c17b1a'
}
def sha(data):
    return hashlib.sha256(data).hexdigest()

def capture():
    result = {}
    for package, expected in pins.items():
        files = {}
        for p in (site/package).rglob('*'):
            if p.suffix in ('.py','.so','.pyd'):
                if p.resolve() != site.resolve()/p.relative_to(site):
                    raise RuntimeError('Redirected package')
                files[p.relative_to(site).as_posix()] = p.read_bytes()
        digest = sha(''.join(n+':'+sha(files[n])+'\n' for n in sorted(files)).encode())
        if digest != expected:
            raise RuntimeError('Unexpected package')
        result.update(files)
    return result

# Execute verified Python buffers, never cached bytecode. Native extension loading
# still trusts the host loader and access controls on the interpreter and venv.
class Pinned(importlib.abc.MetaPathFinder, importlib.abc.Loader):
    def find_spec(self, fullname, path, target=None):
        if fullname.partition('.')[0] not in pins:
            return None
        name = fullname.replace('.', '/')
        for suffix in ('/__init__.py', '.py'):
            if name+suffix in verified:
                return importlib.util.spec_from_file_location(fullname, site/(name+suffix),
                    loader=self, submodule_search_locations=[] if suffix.startswith('/') else None)
        for suffix in importlib.machinery.EXTENSION_SUFFIXES:
            if name+suffix in verified:
                binary = site/(name+suffix)
                if binary.read_bytes() != verified[name+suffix]:
                    raise RuntimeError('Native module drift')
                return importlib.util.spec_from_file_location(fullname,binary)
        raise ModuleNotFoundError(fullname)
    def exec_module(self, module):
        key = Path(module.__file__).relative_to(site).as_posix()
        exec(compile(verified[key], key, 'exec'), module.__dict__)

runtime = [sys.version,sys.platform,sha(Path(sys.executable).read_bytes()),pins,
           sha(Path(sys._base_executable).read_bytes())]
verified = capture()
sources = json.load(sys.stdin.buffer)
if not sources:
    json.dump(dict(nodes=[],links=[],inputs=[],runtime=runtime),sys.stdout)
    sys.exit(0)
sys.meta_path.insert(0,Pinned())
from graphify.extract import extract_js
import tree_sitter_javascript, tree_sitter_typescript

# No source mirror, even briefly. The pinned Graphify adapter reads Path.read_bytes.
class Blob(type(Path())):
    def read_bytes(self):
        name = self.as_posix()
        data = sources[name].encode('utf-8')
        inputs[name] = sha(data)
        return data

nodes, edges, inputs = [], [], {}
parsing = True
for p in sources:
    with redirect_stdout(StringIO()):
        data = extract_js(Blob(p))
    if 'error' in data:
        raise RuntimeError('Graphify parser failed')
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
parsing = False
if capture() != verified:
    raise RuntimeError('Package drift')
json.dump(dict(nodes=nodes,links=edges,inputs=list(inputs.items()),runtime=runtime),sys.stdout)
`;

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export function graphify(files, home) {
  const python = path.join(home,'venv',process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const entries = [...files].filter(([p]) => script(p));
  const input = JSON.stringify(Object.fromEntries(entries));
  const env = Object.fromEntries(['SystemRoot','WINDIR','LANG'].filter(k => process.env[k]).map(k => [k, process.env[k]]));
  const executable = digest(readFileSync(python));
  const result = spawnSync(python,['-I','-S','-B','-c',extract],{
    env, cwd:home, input, encoding:'utf8', maxBuffer:128*1024*1024, timeout:180000, windowsHide:true
  });
  if (result.status !== 0) throw new Error('Offline Graphify failed. Check interpreter, pins and adapter. Exit ' + (result.error?.code ?? result.status));
  const {inputs,runtime,nodes,links} = JSON.parse(result.stdout);
  if (runtime[2]!==executable || JSON.stringify(inputs)!==JSON.stringify(entries.map(([p,s])=>[p,digest(s)])))
    throw new Error('Graphify input drift');
  return {nodes,links,files:inputs.length,environment:digest(JSON.stringify(runtime))};
}
