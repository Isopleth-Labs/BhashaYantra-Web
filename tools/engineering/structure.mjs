import ts from 'typescript';
import path from 'node:path/posix';
import { createHash } from 'node:crypto';

const ws = 'experiences/workstation/';
export const script = p => /\.[cm]?[jt]sx?$/.test(p);
export const suite = p => /[.](?:test|browser|spec)[.]|[/]tests[/]/.test(p);
export const bucket = p => suite(p) ? 'test' : /^(vendor|public)\//.test(p) ? 'vendor'
  : p.startsWith('tools/') ? 'engineering' : p.startsWith(ws) ? 'workstation'
  : p.startsWith('backend/') ? 'backend' : p.startsWith('app/') ? 'site' : 'build';

function resolve(files, from, spec) {
  if (!spec.startsWith('.') && !spec.startsWith('@/')) return;
  const prefix = from.startsWith(ws) ? ws + 'src/' : '';
  const base = spec.startsWith('@/') ? prefix + spec.slice(2) : path.join(path.dirname(from), spec);
  for (const suffix of ['', '.ts', '.tsx', '.d.ts', '.js', '.mjs', '.json', '/index.ts', '/index.tsx', '/index.js']) {
    if (files.has(base + suffix)) return base + suffix;
  }
  const alternate = base.replace(/\.js$/, '.ts');
  if (files.has(alternate)) return alternate;
}

// Resolve symbols only against the supplied Git snapshot. Never load the ambient filesystem.
function compiler(files) {
  const names = [...files.keys()].filter(script);
  const options = { allowJs: true, noLib: true, types: [], jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.Latest };
  const host = {
    getSourceFile: p => files.has(p) ? ts.createSourceFile(p, files.get(p), options.target, true) : undefined,
    getCurrentDirectory: () => '', getDirectories: () => [], fileExists: p => files.has(p),
    readFile: p => files.get(p), getDefaultLibFileName: () => '', getNewLine: () => '\n',
    getCanonicalFileName: p => p, useCaseSensitiveFileNames: () => true,
    resolveModuleNames: (imports, from) => imports.map(spec => {
      const file = resolve(files, from, spec);
      return file && script(file) ? { resolvedFileName: file } : undefined;
    })
  };
  return ts.createProgram(names, options, host);
}

export function cycles(files, links) {
  const adjacency = new Map([...files].map(p => [p, new Set()]));
  for (const e of links) if (e.relation === 'imports') adjacency.get(e.source).add(e.target);
  const stack = [], active = new Set(), index = new Map(), low = new Map(), groups = [];
  function visit(v) {
    low.set(v, index.size);
    index.set(v, index.size);
    stack.push(v);
    active.add(v);
    for (const w of adjacency.get(v)) {
      if (!index.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v), low.get(w)));
      } else if (active.has(w)) low.set(v, Math.min(low.get(v), index.get(w)));
    }
    if (low.get(v) !== index.get(v)) return;
    const group = [];
    do {
      const w = stack.pop();
      active.delete(w);
      group.push(w);
    } while (group.at(-1) !== v);
    if (group.length > 1 || adjacency.get(v).has(v)) groups.push(group.sort());
  }
  for (const v of adjacency.keys()) if (!index.has(v)) visit(v);
  return groups;
}

const K = ts.SyntaxKind;
const decisions = new Set([K.IfStatement, K.ForStatement, K.ForInStatement, K.ForOfStatement,
  K.WhileStatement, K.DoStatement, K.CatchClause, K.ConditionalExpression, K.CaseClause,
  K.AmpersandAmpersandToken, K.BarBarToken, K.QuestionQuestionToken]);
const line = n => 1 + n.getSourceFile().getLineAndCharacterOfPosition(n.getStart()).line;
function idName(n) {
  const id = n.name ?? n.parent?.name;
  return id && ts.isIdentifier(id) ? id.text : 'anonymous';
}

// Resolve import bindings, rather than treating every callback argument as the
// function returned by its enclosing call. A shadowed hook is an ordinary call.
function callbackOwner(call, checker) {
  if (!ts.isCallExpression(call) || !ts.isVariableDeclaration(call.parent) ||
      call.parent.initializer !== call || !ts.isIdentifier(call.parent.name)) return;
  const ref = call.expression;
  const direct = ts.isIdentifier(ref);
  if (!direct && !(ts.isPropertyAccessExpression(ref) && ref.name.text === 'useCallback')) return;
  const decl = checker.getSymbolAtLocation(direct ? ref : ref.expression)?.declarations?.[0];
  if (!decl) return;
  const clause = ts.isImportClause(decl) ? decl : ts.isNamespaceImport(decl) ? decl.parent
    : ts.isImportSpecifier(decl) ? decl.parent.parent : null;
  if (!clause || clause.parent.moduleSpecifier.text !== 'react') return;
  if (direct && (!ts.isImportSpecifier(decl) || (decl.propertyName ?? decl.name).text !== 'useCallback')) return;
  return call.parent;
}

export function analyse(files) {
  const program = compiler(files);
  const expected = new Set([...files.keys()].filter(script));
  for (const sf of program.getSourceFiles()) {
    if (!expected.delete(sf.fileName) || files.get(sf.fileName) !== sf.text) throw new Error('Compiler input drift');
  }
  if (expected.size) throw new Error('Incomplete compiler inputs');
  const checker = program.getTypeChecker();
  const functions = [], modules = [], links = [], unresolved = [], states = [];
  const byDeclaration = new Map(), references = [], bodies = new Map();
  function edge(source, target, relation, n) {
    links.push({source, target, relation, line: line(n)});
  }
  for (const sf of program.getSourceFiles()) {
    const p = sf.fileName;
    const mod = {file:p, bucket:bucket(p), lines:sf.text.trimEnd().split('\n').length, decisions:0, awaits:0};
    modules.push(mod);
    const symbol = n => p + '#' + idName(n) + ':' + line(n) + ':' + n.getStart();
    function visit(n, fn) {
      const scope = fn?.id ?? p;
      if (ts.isFunctionLike(n) && n.body) {
        const owner = n.parent.arguments?.[0] === n && callbackOwner(n.parent, checker);
        const name = owner ? owner.name.text : idName(n);
        const id = p + '#' + name + ':' + line(n) + ':' + n.getStart();
        fn = {id, file:p, name, line:line(n), lines:sf.getLineAndCharacterOfPosition(n.end).line + 2 - line(n),
          complexity:1, awaits:0};
        functions.push(fn);
        byDeclaration.set(n, id);
        if (owner) byDeclaration.set(owner,id);
        if (ts.isVariableDeclaration(n.parent) || ts.isPropertyAssignment(n.parent)) byDeclaration.set(n.parent, id);
        edge(scope, id, 'defines', n);
        if (fn.lines >= 10 && !['test','vendor'].includes(mod.bucket)) {
          const digest = createHash('sha256').update(n.body.getText(sf)).digest('hex');
          if (!bodies.has(digest)) bodies.set(digest, []);
          bodies.get(digest).push(id);
        }
      }
      if (ts.isBindingElement(n) && ts.isIdentifier(n.name) && ts.isArrayBindingPattern(n.parent)
        && /^(useState|useReducer)$/.test(n.parent.parent.initializer?.expression?.getText(sf) ?? '')) {
        const id = symbol(n);
        states.push({id,file:p,name:idName(n),line:line(n)});
        byDeclaration.set(n,id);
        edge(scope,id,'binding',n);
      }
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer &&
        ((!fn && !ts.isFunctionLike(n.initializer) && !callbackOwner(n.initializer,checker)) ||
          (ts.isCallExpression(n.initializer) && /^(useRef|useState|useReducer)$/.test(n.initializer.expression.getText(sf))))) {
        const id = symbol(n);
        states.push({id, file:p, name:idName(n), line:line(n)});
        byDeclaration.set(n, id);
        edge(scope, id, 'binding', n);
      }
      if (decisions.has(n.kind)) {
        mod.decisions++;
        if (fn) fn.complexity++;
      }
      if (ts.isAwaitExpression(n)) {
        mod.awaits++;
        if (fn) fn.awaits++;
      }
      const decl = ts.isImportDeclaration(n) || ts.isExportDeclaration(n);
      const call = ts.isCallExpression(n) || ts.isNewExpression(n);
      const dyn = call && n.expression.kind === K.ImportKeyword;
      const spec = decl ? n.moduleSpecifier : (dyn || (call && n.expression.getText(sf) === 'require')) ? n.arguments?.[0] : null;
      if (spec && ts.isStringLiteral(spec)) {
        const target = resolve(files,p,spec.text);
        const clause = n.importClause ?? n;
        const items = clause.namedBindings?.elements ?? n.exportClause?.elements;
        const types = sf.isDeclarationFile || clause.isTypeOnly || (!clause.name && items?.length && items.every(i => i.isTypeOnly));
        if (target) {
          edge(p,target,dyn ? 'dynamic' : types ? 'type' : 'imports',n);
          if (suite(p) && !suite(target)) edge(p,target,'tests',n);
        } else if (/^(\.|@\/)/.test(spec.text)) unresolved.push({file:p,line:line(n)});
      }
      if (call && !dyn) {
        const ref = ts.isPropertyAccessExpression(n.expression) ? n.expression.name : n.expression;
        if (ts.isIdentifier(ref)) {
          references.push([scope,ref,'calls']);
          if (/^(?:addEventListener|onAuthStateChange|subscribe|postMessage|setTimeout|setInterval|queueMicrotask|then|fetch|requestAnimationFrame)$/.test(ref.text))
            edge(scope,'async:' + ref.text,'schedules',n);
        }
      }
      if (ts.isIdentifier(n) && (n.parent.name !== n || ts.isShorthandPropertyAssignment(n.parent))) {
        references.push([scope,n,'state']);
      }
      ts.forEachChild(n, child => visit(child,fn));
    }
    visit(sf);
  }
  const stateIds = new Set(states.map(x => x.id));
  for (const [source,n,kind] of references) {
    let s = ts.isShorthandPropertyAssignment(n.parent) && n.parent.name === n
      ? checker.getShorthandAssignmentValueSymbol(n.parent) : checker.getSymbolAtLocation(n);
    if (s && (s.flags & ts.SymbolFlags.Alias)) s = checker.getAliasedSymbol(s);
    const target = byDeclaration.get(s?.valueDeclaration);
    if (target && stateIds.has(target) === (kind === 'state')) edge(source,target,kind,n);
  }
  return {modules,functions,states,links,cycles:cycles(files.keys(),links),unresolved,
    duplicates:[...bodies.values()].filter(g => g.length > 1)};
}
