import { builtinModules } from 'node:module';
import { readdir, readFile, lstat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { assertSafeFile, forbiddenPath, projectRoot, secretFindings } from './repository-safety.mjs';
import { isBackendPath } from './backend-source-policy.mjs';

const codeExtensions = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts']);
const serverModules = new Set([...builtinModules.map(name => name.replace(/^node:/, '')),
  'server-only', 'next/headers', 'next/server']);
const serverPackages = new Set(['pg', 'postgres', 'mysql', 'mysql2', 'mongodb', 'mongoose', 'redis', 'ioredis',
  'better-sqlite3', 'sqlite3', 'knex', 'sequelize', 'typeorm', 'prisma', '@prisma/client',
  'firebase-admin', '@supabase/supabase-js', '@supabase/ssr', 'stripe', 'razorpay',
  'nodemailer', 'aws-sdk', '@vercel/postgres', '@neondatabase/serverless']);
const safeViteFlags = new Set(['MODE', 'BASE_URL', 'DEV', 'PROD', 'SSR']);
const sensitiveEnvironment = /SECRET|TOKEN|PASSWORD|API_?KEY|PRIVATE_?KEY|SERVICE_?ROLE|CREDENTIAL|DATABASE|ACCESS_?KEY|SIGNING_?KEY/i;
const safeArtifactText = new Set(['.js', '.mjs', '.cjs', '.css', '.html', '.json', '.svg', '.txt', '.webmanifest']);
const safeArtifactBinary = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico', '.woff', '.woff2', '.ttf', '.otf', '.mp4', '.webm', '.mp3', '.ogg', '.wav']);
const generatedTextFiles = new Set(['_headers', '_redirects', '.assetsignore']);

function portablePath(root, file) {
  return path.relative(root, file).replaceAll('\\', '/');
}

function isInside(root, file) {
  const relative = path.relative(root, file);
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}

function memberName(node) {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && node.argumentExpression && ts.isStringLiteralLike(node.argumentExpression)) return node.argumentExpression.text;
  return undefined;
}

function unwrap(node) {
  while (ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node) || ts.isAsExpression(node)
    || ts.isTypeAssertionExpression(node) || ts.isSatisfiesExpression(node)) node = node.expression;
  return node;
}

function isProcessHost(node) {
  node = unwrap(node);
  if (ts.isIdentifier(node)) return node.text === 'process';
  return (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))
    && memberName(node) === 'process' && ts.isIdentifier(unwrap(node.expression))
    && ['globalThis', 'window', 'self', 'global'].includes(unwrap(node.expression).text);
}

function environmentKind(node) {
  if (!ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node)) return undefined;
  if (memberName(node) !== 'env') return undefined;
  const expression = unwrap(node.expression);
  if (isProcessHost(expression)) return 'process';
  if (ts.isMetaProperty(expression) && expression.keywordToken === ts.SyntaxKind.ImportKeyword && expression.name.text === 'meta') return 'vite';
  return undefined;
}

function packageName(specifier) {
  return specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0];
}

function isServerSpecifier(specifier) {
  const name = packageName(specifier);
  return specifier.startsWith('node:') || serverModules.has(specifier) || name === 'server-only' || serverPackages.has(name)
    || /^(?:next\/(?:headers|server)(?:[./]|$)|@(?:aws-sdk|google-cloud)\/|cloudflare:|bun:)/.test(specifier);
}

function privateConfigPath(relative) {
  return forbiddenPath(relative)
    || isBackendPath(relative)
    || /(^|\/)(?:vite|next|wrangler)\.config\./i.test(relative)
    || /(^|\/)hosting(?:\.example)?\.json$/i.test(relative);
}

function privateSourcePath(relative) {
  return privateConfigPath(relative)
    || /(^|\/)(?:server|server-only|private|secrets?|database|db|api)(\/|$)/i.test(relative)
    || /(?:^|\/)(?:server|database|db|secrets?|credentials)(?:\.|$)/i.test(relative)
    || /\.server(?:\.[^/]+)?$/i.test(relative);
}

function safeEnvironmentKey(kind, key) {
  if (!key || sensitiveEnvironment.test(key)) return false;
  if (kind === 'process' && key === 'NODE_ENV') return true;
  if (kind === 'vite' && safeViteFlags.has(key)) return true;
  return kind === 'process' ? /^NEXT_PUBLIC_[A-Z0-9_]+$/.test(key) : /^VITE_[A-Z0-9_]+$/.test(key);
}

function directives(source) {
  const result = new Map();
  for (const statement of source.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break;
    result.set(statement.expression.text, statement);
  }
  return result;
}

function runtimeSpecifier(node) {
  if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) {
    const clause = node.importClause;
    const bindings = clause?.namedBindings;
    if (!clause?.name && bindings && ts.isNamedImports(bindings) && bindings.elements.length
      && bindings.elements.every(element => element.isTypeOnly)) return undefined;
    return node.moduleSpecifier;
  }
  if (ts.isExportDeclaration(node) && !node.isTypeOnly) {
    if (node.exportClause && ts.isNamedExports(node.exportClause) && node.exportClause.elements.length
      && node.exportClause.elements.every(element => element.isTypeOnly)) return undefined;
    return node.moduleSpecifier;
  }
  if (ts.isImportEqualsDeclaration(node) && !node.isTypeOnly && ts.isExternalModuleReference(node.moduleReference)) return node.moduleReference.expression;
  if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) return node.arguments[0] ?? node;
  return undefined;
}

export function inspectClientModule(content, relative, profile = 'commercial') {
  const source = ts.createSourceFile(relative, content, ts.ScriptTarget.Latest, true);
  const imports = [];
  const findings = secretFindings(content).map(item => ({ path: relative, ...item }));
  const directiveMap = directives(source);
  const record = (category, node) => findings.push({ category, path: relative, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1 });
  if (directiveMap.has('use server')) record('client-reaches-server-module', directiveMap.get('use server'));
  for (const diagnostic of source.parseDiagnostics) findings.push({ category: 'client-source-parse-error', path: relative,
    line: source.getLineAndCharacterOfPosition(diagnostic.start ?? 0).line + 1 });
  function visit(node) {
    const kind = environmentKind(node);
    if (kind) {
      let access = node;
      while (access.parent && unwrap(access.parent) === node && access.parent !== node) access = access.parent;
      const parent = access.parent;
      const hasAccess = (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) && parent.expression === access;
      if (!hasAccess || !safeEnvironmentKey(kind, memberName(parent))) record(hasAccess ? 'client-private-environment' : 'client-broad-environment', node);
    }
    // A whole process/environment alias or destructure escapes the key policy.
    // Reject it instead of pretending to resolve arbitrary alias/data flow.
    if (isProcessHost(node) && !(ts.isIdentifier(node) && ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)) {
      let access = node;
      while (access.parent && unwrap(access.parent) === node && access.parent !== node) access = access.parent;
      const parent = access.parent;
      const directEnvironment = parent && (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent))
        && parent.expression === access && memberName(parent) === 'env';
      const declarationName = parent && ((ts.isVariableDeclaration(parent) || ts.isParameter(parent)
        || ts.isFunctionDeclaration(parent) || ts.isImportSpecifier(parent)) && parent.name === access);
      const globalProperty = ts.isIdentifier(node) && node.parent && memberName(node.parent) === 'process'
        && node.parent.name === node;
      if (!directEnvironment && !declarationName && !globalProperty) record('client-broad-environment', node);
    }
    const specifier = runtimeSpecifier(node);
    if (specifier) {
      if (ts.isStringLiteralLike(specifier)) {
        const value = specifier.text;
        // Only the reviewed adapters may construct a browser Supabase client.
        // The Arena QA adapter accepts only its isolated loopback origin and a publishable key.
        const workstationAuth = profile === 'workstation' && relative === 'experiences/workstation/src/data/supabase/client.ts';
        const arenaQaAuth = relative === 'experiences/workstation/src/data/supabase/arena-qa-client.ts';
        const browserAuthAdapter = (workstationAuth || arenaQaAuth) && value === '@supabase/supabase-js';
        if (isServerSpecifier(value) && !browserAuthAdapter) record('client-server-import', specifier);
        imports.push({ value, line: source.getLineAndCharacterOfPosition(specifier.getStart(source)).line + 1 });
      } else record('client-dynamic-import-unreviewed', specifier);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return { isClient: directiveMap.has('use client'), imports, findings };
}

async function allFiles(root, relative, ignorePrivate = false) {
  const directory = path.resolve(root, relative);
  if (!isInside(root, directory)) throw new Error('Outside project directory');
  // Reject the starting directory too: readdir() follows a public/ junction.
  const metadata = await lstat(directory);
  if (metadata.isSymbolicLink()) return [{ relative, unsafe: true }];
  if (!metadata.isDirectory()) throw new Error('Not a directory');
  const result = [];
  for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
    const candidate = path.posix.join(relative.replaceAll('\\', '/'), entry.name);
    if (ignorePrivate && isBackendPath(candidate)) {
      result.push({ relative: candidate, backend: true }); continue;
    }
    if (ignorePrivate && forbiddenPath(candidate)) continue;
    if (entry.isSymbolicLink()) { result.push({ relative: candidate, unsafe: true }); continue; }
    if (entry.isDirectory()) result.push(...await allFiles(root, candidate, ignorePrivate));
    else if (entry.isFile()) result.push({ relative: candidate, unsafe: false });
  }
  return result;
}

async function resolveLocal(root, importer, specifier, discoverServerSource = false) {
  let normalized;
  try { normalized = decodeURIComponent(specifier.split(/[?#]/, 1)[0]); }
  catch { return { problem: 'client-import-encoding-unreviewed' }; }
  const base = normalized.startsWith('@/') ? path.join(root, normalized.slice(2)) : path.resolve(path.dirname(importer), normalized);
  if (!isInside(root, base)) return { problem: 'client-import-outside-project' };
  const relative = portablePath(root, base);
  if (privateConfigPath(relative) || (!discoverServerSource && privateSourcePath(relative))) return { problem: 'client-private-config-import' };
  const candidates = [base];
  if (!path.extname(base) || ![...codeExtensions, '.json', '.css', ...safeArtifactText, ...safeArtifactBinary].includes(path.extname(base))) {
    for (const extension of codeExtensions) candidates.push(`${base}${extension}`);
  }
  if (!path.extname(base)) candidates.push(`${base}.json`);
  const sourceExtension = { '.js': ['.ts', '.tsx'], '.mjs': ['.mts'], '.cjs': ['.cts'] }[path.extname(base)];
  for (const extension of sourceExtension ?? []) candidates.push(base.slice(0, -path.extname(base).length) + extension);
  for (const extension of codeExtensions) candidates.push(path.join(base, `index${extension}`));
  for (const candidate of candidates) {
    try {
      const entry = await lstat(candidate);
      if (entry.isSymbolicLink()) return { problem: 'client-symlink-import' };
      if (!entry.isFile()) continue;
      const extension = path.extname(candidate).toLowerCase();
      if (!codeExtensions.has(extension) && !safeArtifactText.has(extension) && !safeArtifactBinary.has(extension)) {
        return { problem: 'client-unreviewed-import-type' };
      }
      await assertSafeFile(root, portablePath(root, candidate));
      return { file: candidate };
    } catch (error) {
      if (['ENOENT', 'ENOTDIR'].includes(error.code)) continue;
      return { problem: 'client-unsafe-import-path' };
    }
  }
  return { problem: 'client-local-import-unresolved' };
}

export async function auditClientSource(root = projectRoot) {
  const all = await allFiles(root, 'app', true);
  const findings = [];
  const cache = new Map();
  const queue = [];
  const discoveryQueue = [];
  let packageDependencies = new Set();
  try {
    await assertSafeFile(root, 'package.json');
    const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
    packageDependencies = new Set([...Object.keys(manifest.dependencies ?? {}), ...Object.keys(manifest.devDependencies ?? {})]);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  let clientEntryCount = 0;
  for (const { relative, unsafe, backend } of all) {
    if (backend) { findings.push({ category: 'client-private-source-entry', path: relative }); continue; }
    if (unsafe) { findings.push({ category: 'client-source-symlink', path: relative }); continue; }
    if (!codeExtensions.has(path.extname(relative).toLowerCase())) continue;
    const file = path.join(root, relative);
    await assertSafeFile(root, relative);
    const content = await readFile(file, 'utf8');
    const record = inspectClientModule(content, relative);
    cache.set(file, record);
    discoveryQueue.push(file);
    if (record.isClient) {
      queue.push(file); clientEntryCount++;
      if (privateSourcePath(relative)) findings.push({ category: 'client-private-source-entry', path: relative });
    }
  }
  // A server page can import a use-client entry outside app/. Discover local
  // code reachable from app roots without scanning private config/env files.
  const discovered = new Set();
  while (discoveryQueue.length) {
    const file = discoveryQueue.shift();
    if (discovered.has(file)) continue;
    discovered.add(file);
    const record = cache.get(file);
    for (const dependency of record.imports) {
      if (!dependency.value.startsWith('.') && !dependency.value.startsWith('@/')) continue;
      const resolution = await resolveLocal(root, file, dependency.value, true);
      if (resolution.problem || !codeExtensions.has(path.extname(resolution.file).toLowerCase()) || cache.has(resolution.file)) continue;
      const relative = portablePath(root, resolution.file);
      const imported = inspectClientModule(await readFile(resolution.file, 'utf8'), relative);
      cache.set(resolution.file, imported);
      discoveryQueue.push(resolution.file);
      if (imported.isClient) {
        queue.push(resolution.file); clientEntryCount++;
        if (privateSourcePath(relative)) findings.push({ category: 'client-private-source-entry', path: relative });
      }
    }
  }
  const visited = new Set();
  const externalImports = new Set();
  while (queue.length) {
    const file = queue.shift();
    if (visited.has(file)) continue;
    visited.add(file);
    const relative = portablePath(root, file);
    let record = cache.get(file);
    if (!record) {
      if (safeArtifactBinary.has(path.extname(file).toLowerCase())) record = { imports: [], findings: [] };
      else {
        const content = await readFile(file, 'utf8');
        record = codeExtensions.has(path.extname(file).toLowerCase()) ? inspectClientModule(content, relative)
          : { imports: [], findings: secretFindings(content).map(item => ({ path: relative, ...item })) };
      }
      cache.set(file, record);
    }
    findings.push(...record.findings);
    for (const dependency of record.imports) {
      if (dependency.value.startsWith('.') || dependency.value.startsWith('@/')) {
        const resolution = await resolveLocal(root, file, dependency.value);
        if (resolution.problem) findings.push({ category: resolution.problem, path: relative, line: dependency.line });
        else queue.push(resolution.file);
      } else if (!isServerSpecifier(dependency.value) && (dependency.value.startsWith('#') || dependency.value.startsWith('~') || path.isAbsolute(dependency.value)
        || /^[A-Za-z]:[\\/]/.test(dependency.value) || /^[a-z][a-z0-9+.-]*:/i.test(dependency.value)
        || !packageDependencies.has(packageName(dependency.value)))) {
        findings.push({ category: 'client-import-alias-unreviewed', path: relative, line: dependency.line });
      } else externalImports.add(dependency.value);
    }
  }
  return { clientEntryCount, reachableFileCount: visited.size, externalImportCount: externalImports.size, findings };
}

export async function auditServedArtifacts(root = projectRoot, built = false) {
  const findings = [];
  let fileCount = 0;
  let binaryCount = 0;
  for (const directory of built ? ['public', 'dist/client'] : ['public']) {
    try {
      for (const { relative, unsafe } of await allFiles(root, directory)) {
        fileCount++;
        const servedPath = relative.slice(directory.length + 1);
        if (unsafe) { findings.push({ category: 'served-symlink', path: relative }); continue; }
        // Check the served path without its generated-output prefix: dist is
        // correctly forbidden for GitHub, but its client assets are deployable.
        if (isBackendPath(servedPath) || forbiddenPath(servedPath) || /(^|\/)(?:hosting(?:\.example)?|wrangler|package(?:-lock)?)\.json$/i.test(servedPath)) {
          findings.push({ category: 'served-private-file', path: relative }); continue;
        }
        const extension = path.extname(relative).toLowerCase();
        if (extension === '.map') { findings.push({ category: 'served-source-map', path: relative }); continue; }
        if (safeArtifactBinary.has(extension)) { binaryCount++; continue; }
        if (!safeArtifactText.has(extension) && !generatedTextFiles.has(servedPath)) { findings.push({ category: 'served-unreviewed-file-type', path: relative }); continue; }
        await assertSafeFile(root, relative);
        const content = await readFile(path.join(root, relative), 'utf8');
        findings.push(...secretFindings(content).map(item => ({ path: relative, ...item })));
        for (const match of content.matchAll(/\b(?:NEXT_PUBLIC_|VITE_|PUBLIC_)[A-Z0-9_]+/gi)) {
          if (sensitiveEnvironment.test(match[0])) findings.push({ category: 'served-sensitive-public-environment', path: relative,
            line: content.slice(0, match.index).split('\n').length });
        }
        for (const match of content.matchAll(/sourceMappingURL\s*=\s*(?:data:|[^\s]+\.map(?:[?#][^\s]*)?)/g)) {
          findings.push({ category: 'served-source-map-reference', path: relative, line: content.slice(0, match.index).split('\n').length });
        }
      }
    } catch (error) {
      if (error.code === 'ENOENT') findings.push({ category: directory === 'public' ? 'public-output-missing' : 'built-output-missing', path: directory });
      else throw error;
    }
  }
  if (built) {
    const manifestPath = 'dist/client/vinext-client-entry-manifest.json';
    try {
      await assertSafeFile(root, manifestPath);
      const manifest = JSON.parse(await readFile(path.join(root, manifestPath), 'utf8'));
      const entry = manifest.appBrowserEntry;
      if (typeof entry !== 'string' || !entry.endsWith('.js') || path.isAbsolute(entry)
        || entry.includes('\\') || !isInside(path.join(root, 'dist/client'), path.resolve(root, 'dist/client', entry))
        || privateSourcePath(entry)) throw new Error('Invalid browser entry');
      await assertSafeFile(root, path.posix.join('dist/client', entry));
    } catch {
      findings.push({ category: 'built-client-entry-invalid-or-missing', path: manifestPath });
    }
  }
  return { fileCount, binaryCount, findings };
}

export async function auditClientBoundary(root = projectRoot, built = false) {
  const source = await auditClientSource(root);
  const artifacts = await auditServedArtifacts(root, built);
  return { source: { ...source, findings: undefined }, artifacts: { ...artifacts, findings: undefined },
    findings: [...source.findings, ...artifacts.findings],
    limitation: 'Static local import graph rooted at app/ and heuristic public/browser-output text patterns only. Declared external package internals, arbitrary aliases/runtime code, server-rendered props/responses, CSS URL dependency graphs and binary pixels/metadata require review; not a penetration test, data-flow analysis or complete secret detector.' };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    const rootIndex = args.indexOf('--root');
    const root = rootIndex < 0 ? projectRoot : path.resolve(args[rootIndex + 1]);
    const report = await auditClientBoundary(root, args.includes('--built'));
    console.log(JSON.stringify(report, null, 2));
    if (report.findings.length) process.exitCode = 1;
  } catch {
    console.log(JSON.stringify({ findings: [{ category: 'client-boundary-check-failed' }], limitation: 'Check failed closed; no file content or credential values printed.' }));
    process.exitCode = 1;
  }
}
