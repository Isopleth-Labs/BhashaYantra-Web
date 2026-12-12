import { lstat, readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { backendSourcePaths, backendMetadataPaths, backendPublishPaths, webSourcePaths } from './backend-source-policy.mjs';
import { assertSafeFile, projectRoot, secretFindings } from './repository-safety.mjs';

const reviewedFiles = new Set(backendPublishPaths);
const reviewedSources = new Set(backendSourcePaths);
const provenancePaths = [...backendSourcePaths, 'LICENSE.md', 'THIRD_PARTY_NOTICES.md'].sort();
const webAuthored = new Set(webSourcePaths);
const allowedSdk = 'https://esm.sh/@supabase/supabase-js@2.112.0';
const excludedCliDirectories = new Set(['backend/supabase/.temp', 'backend/supabase/.branches', 'backend/supabase/snippets']);
const maxSourceBytes = 5 * 1024 * 1024;
const hashPattern = /^[a-f0-9]{64}$/;
const reviewedDirectories = new Set(['backend']);
for (const file of reviewedFiles) {
  for (let directory = path.posix.dirname(file); directory !== '.'; directory = path.posix.dirname(directory)) {
    reviewedDirectories.add(directory);
  }
}

function exactStrings(actual, expected) {
  return Array.isArray(actual) && actual.length === expected.length
    && actual.every(value => typeof value === 'string')
    && [...actual].sort().every((value, index) => value === [...expected].sort()[index]);
}

function exactKeys(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && exactStrings(Object.keys(value), keys);
}

function normalizedHash(content) {
  return createHash('sha256').update(content.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
}

function inspectImports(content, relative) {
  const source = ts.createSourceFile(relative, content, ts.ScriptTarget.Latest, true);
  const findings = [];
  let remoteImportCount = 0;
  const record = (category, node) => findings.push({ category, path: `backend/${relative}`,
    line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1 });
  for (const diagnostic of source.parseDiagnostics) {
    findings.push({ category: 'backend-source-parse-error', path: `backend/${relative}`,
      line: source.getLineAndCharacterOfPosition(diagnostic.start ?? 0).line + 1 });
  }
  if (source.referencedFiles.length || source.typeReferenceDirectives.length || source.libReferenceDirectives.length) {
    findings.push({ category: 'backend-reference-directive', path: `backend/${relative}` });
  }
  function inspectSpecifier(node) {
    if (!node || !ts.isStringLiteralLike(node)) {
      record('backend-computed-import', node ?? source); return;
    }
    const specifier = node.text;
    if (specifier === allowedSdk) { remoteImportCount++; return; }
    if (!specifier.startsWith('./') && !specifier.startsWith('../')) {
      record('backend-unreviewed-import', node); return;
    }
    if (/[\\%?#\u0000-\u0020]/.test(specifier) || !specifier.endsWith('.ts')) {
      record('backend-unsafe-local-import', node); return;
    }
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(relative), specifier));
    const fromTarget = path.posix.relative(path.posix.dirname(relative), target);
    const canonical = fromTarget.startsWith('../') ? fromTarget : `./${fromTarget}`;
    if (specifier !== canonical || !target.startsWith('supabase/functions/') || !reviewedSources.has(target)) {
      record('backend-unsafe-local-import', node);
    }
  }
  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier) inspectSpecifier(node.moduleSpecifier);
    } else if (ts.isImportTypeNode(node)) {
      inspectSpecifier(ts.isLiteralTypeNode(node.argument) ? node.argument.literal : node.argument);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      record('backend-unreviewed-loader', node);
    } else if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) inspectSpecifier(node.arguments[0] ?? node);
      else if ((ts.isIdentifier(node.expression) && node.expression.text === 'require')
        || (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'require')) {
        record('backend-unreviewed-loader', node);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return { findings, remoteImportCount };
}

export async function auditBackendBoundary({ root = projectRoot } = {}) {
  const findings = [];
  const contents = new Map();
  const present = new Set();
  let remoteImportCount = 0;
  let excludedLocalDirectoryCount = 0;
  const limitation = 'Offline fixed source inventory, UTF-8 text/import and provenance checks only. No code execution, network, deployed-source equality, provider configuration or database/RLS runtime proof.';
  const result = () => ({
    sourceFileCount: backendSourcePaths.filter(relative => contents.has(`backend/${relative}`)).length,
    metadataFileCount: backendMetadataPaths.filter(relative => contents.has(`backend/${relative}`)).length,
    remoteImportCount, excludedLocalDirectoryCount, findings, limitation,
  });
  async function visit(directory) {
    const metadata = await lstat(path.join(root, directory));
    if (metadata.isSymbolicLink()) { findings.push({ category: 'backend-symlink', path: directory }); return; }
    if (!metadata.isDirectory()) { findings.push({ category: 'backend-invalid-directory', path: directory }); return; }
    for (const entry of await readdir(path.join(root, directory), { withFileTypes: true })) {
      const relative = path.posix.join(directory, entry.name);
      if (entry.isSymbolicLink()) { findings.push({ category: 'backend-symlink', path: relative }); continue; }
      if (entry.isDirectory()) {
        if (excludedCliDirectories.has(relative)) {
          // Local CLI state is never traversed, read, exported or trusted. Check
          // the directory itself again before excluding this exact path.
          const localMetadata = await lstat(path.join(root, relative));
          if (localMetadata.isSymbolicLink()) findings.push({ category: 'backend-symlink', path: relative });
          else if (!localMetadata.isDirectory()) findings.push({ category: 'backend-invalid-directory', path: relative });
          else excludedLocalDirectoryCount++;
        } else if (reviewedDirectories.has(relative)) await visit(relative);
        else findings.push({ category: 'backend-unreviewed-directory', path: relative });
      } else if (!entry.isFile() || !reviewedFiles.has(relative)) {
        findings.push({ category: 'backend-unreviewed-file', path: relative });
      } else present.add(relative);
    }
  }
  try { await visit('backend'); }
  catch {
    findings.push({ category: 'backend-inventory-unavailable', path: 'backend' });
    return result();
  }
  for (const relative of backendPublishPaths) {
    if (!present.has(relative)) {
      findings.push({ category: 'backend-reviewed-file-missing', path: relative }); continue;
    }
    try {
      await assertSafeFile(root, relative);
      if ((await lstat(path.join(root, relative))).size > maxSourceBytes) {
        findings.push({ category: 'backend-oversize-source', path: relative }); continue;
      }
      const content = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await readFile(path.join(root, relative)));
      contents.set(relative, content);
      findings.push(...secretFindings(content).map(finding => ({ ...finding, path: relative })));
      if (relative.startsWith('backend/supabase/functions/') && relative.endsWith('.ts')) {
        const inspection = inspectImports(content, relative.slice('backend/'.length));
        findings.push(...inspection.findings);
        remoteImportCount += inspection.remoteImportCount;
      }
    } catch {
      findings.push({ category: 'backend-unsafe-source-file', path: relative });
    }
  }
  if (contents.has('backend/source-files.json')) {
    try {
      const manifest = JSON.parse(contents.get('backend/source-files.json'));
      if (!exactKeys(manifest, ['version', 'files']) || manifest.version !== 1
        || !exactStrings(manifest.files, backendSourcePaths)) throw new Error('Invalid source manifest');
    } catch { findings.push({ category: 'backend-source-manifest-invalid', path: 'backend/source-files.json' }); }
  }
  if (contents.has('backend/provenance.json')) {
    try {
      const provenance = JSON.parse(contents.get('backend/provenance.json'));
      if (!exactKeys(provenance, ['version', 'sourceRef', 'sourceState', 'hashEncoding', 'notes', 'files'])
        || provenance.version !== 1 || provenance.hashEncoding !== 'utf8-lf'
        || typeof provenance.sourceRef !== 'string' || !/^[a-f0-9]{40}$/.test(provenance.sourceRef)
        || provenance.sourceState !== 'reviewed local working tree'
        || !Array.isArray(provenance.notes) || !provenance.notes.every(note => typeof note === 'string')
        || !Array.isArray(provenance.files) || !exactStrings(provenance.files.map(file => file?.path), provenancePaths)
        || !provenance.files.every(file => exactKeys(file, ['path', 'sourceSha256', 'importedSha256'])
          && (webAuthored.has(file.path) ? file.sourceSha256 === null : typeof file.sourceSha256 === 'string' && hashPattern.test(file.sourceSha256))
          && typeof file.importedSha256 === 'string' && hashPattern.test(file.importedSha256))) {
        throw new Error('Invalid provenance manifest');
      }
      for (const file of provenance.files) {
        const relative = `backend/${file.path}`;
        if (contents.has(relative) && normalizedHash(contents.get(relative)) !== file.importedSha256) {
          findings.push({ category: 'backend-provenance-hash-mismatch', path: relative });
        }
      }
    } catch { findings.push({ category: 'backend-provenance-invalid', path: 'backend/provenance.json' }); }
  }
  return result();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.length && (args.length !== 2 || args[0] !== '--root')) throw new Error('Invalid arguments');
    const report = await auditBackendBoundary({ root: args.length ? path.resolve(args[1]) : projectRoot });
    console.log(JSON.stringify(report, null, 2));
    if (report.findings.length) process.exitCode = 1;
  } catch {
    console.log(JSON.stringify({ findings: [{ category: 'backend-boundary-check-failed' }] }));
    process.exitCode = 1;
  }
}
