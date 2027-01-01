import { readFile, lstat, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectClientModule } from './client-boundary.mjs';
import { assertSafeFile, forbiddenPath, projectRoot, secretFindings } from './repository-safety.mjs';
import { isBackendPath } from './backend-source-policy.mjs';

const prefix = 'experiences/workstation';
const code = new Set(['.ts', '.tsx', '.js', '.mjs']);
const binary = new Set(['.png', '.webp', '.woff', '.woff2']);
const text = new Set(['.html', '.js', '.css', '.json']);
const publicConfiguration = new Set(['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY',
  'VITE_TURNSTILE_AUTH_SITE_KEY', 'VITE_TURNSTILE_OTP_SITE_KEY']);
const privateEnvironment = /SECRET|TOKEN|PASSWORD|PRIVATE|SERVICE_ROLE|DATABASE|CREDENTIAL|API_KEY|ACCESS_KEY/i;
const portable = value => value.replaceAll('\\', '/');
const inside = (root, file) => { const rel = path.relative(root, file); return rel === '' || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${path.sep}`)); };

async function resolveImport(root, from, specifier) {
  const base = specifier.startsWith('@/')
    ? path.join(root, prefix, 'src', specifier.slice(2))
    : path.resolve(path.dirname(from), specifier);
  if (!inside(path.join(root, prefix, 'src'), base)) throw new Error('Workstation import outside source');
  const relative = portable(path.relative(root, base));
  if (isBackendPath(relative) || forbiddenPath(relative) || /\/(?:db|server|private|supabase\/functions|src-tauri)\//i.test(relative)) throw new Error('Workstation private source import');
  for (const candidate of [base, ...[...code, '.css', '.json'].map(ext => base + ext), ...[...code].map(ext => path.join(base, 'index' + ext))]) {
    try {
      const metadata = await lstat(candidate);
      if (metadata.isSymbolicLink()) throw new Error('Workstation symlink import');
      if (!metadata.isFile()) continue;
      await assertSafeFile(root, portable(path.relative(root, candidate)));
      return candidate;
    } catch (error) { if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error; }
  }
  throw new Error('Unresolved workstation source import');
}

export async function auditWorkstation(root = projectRoot, built = false) {
  const findings = [];
  const external = new Set();
  const visited = new Set();
  const manifest = JSON.parse(await readFile(path.join(root, prefix, 'package.json'), 'utf8'));
  const packages = new Set(Object.keys(manifest.dependencies ?? {}));
  const queue = [path.join(root, prefix, 'src/main.tsx')];
  while (queue.length) {
    const file = queue.shift();
    if (visited.has(file)) continue;
    visited.add(file);
    const relative = portable(path.relative(root, file));
    await assertSafeFile(root, relative);
    if (binary.has(path.extname(file))) continue;
    const source = await readFile(file, 'utf8');
    if (!code.has(path.extname(file))) {
      findings.push(...secretFindings(source).map(item => ({ ...item, path: relative })));
      continue;
    }
    const inspection = inspectClientModule(source, relative, 'workstation');
    findings.push(...inspection.findings);
    for (const match of source.matchAll(/\bVITE_[A-Z0-9_]+/g)) {
      if (!publicConfiguration.has(match[0])) findings.push({ category: 'workstation-unreviewed-environment', path: relative });
    }
    for (const dependency of inspection.imports) {
      if (dependency.value.startsWith('.') || dependency.value.startsWith('@/')) {
        try { queue.push(await resolveImport(root, file, dependency.value)); }
        catch { findings.push({ category: 'workstation-unsafe-or-unresolved-import', path: relative, line: dependency.line }); }
      } else {
        const name = dependency.value.startsWith('@') ? dependency.value.split('/').slice(0, 2).join('/') : dependency.value.split('/')[0];
        if (!packages.has(name) || dependency.value.startsWith('@tauri-apps/') || /^(node:|https?:|file:|[A-Z]:)/i.test(dependency.value)) {
          findings.push({ category: 'workstation-unreviewed-external', path: relative, line: dependency.line });
        }
        external.add(name);
      }
    }
  }
  let artifactCount = 0;
  let binaryCount = 0;
  if (built) {
    const directory = path.join(root, 'public/workstation');
    async function visit(folder) {
      if ((await lstat(folder)).isSymbolicLink()) throw new Error('Workstation output symlink');
      for (const entry of await readdir(folder, { withFileTypes: true })) {
        const file = path.join(folder, entry.name);
        const relative = portable(path.relative(root, file));
        if (entry.isSymbolicLink()) { findings.push({ category: 'workstation-output-symlink', path: relative }); continue; }
        if (entry.isDirectory()) { await visit(file); continue; }
        artifactCount++;
        await assertSafeFile(root, relative);
        const ext = path.extname(file);
        if (isBackendPath(relative.slice('public/'.length))) {
          findings.push({ category: 'workstation-private-output', path: relative }); continue;
        }
        if (binary.has(ext)) { binaryCount++; continue; }
        if (!text.has(ext) || forbiddenPath(relative.slice('public/'.length)) || /package(?:-lock)?\.json$/i.test(relative)) {
          findings.push({ category: 'workstation-private-output', path: relative }); continue;
        }
        const content = await readFile(file, 'utf8');
        findings.push(...secretFindings(content).map(item => ({ ...item, path: relative })));
        if (/sourceMappingURL|@tauri-apps\//.test(content)) findings.push({ category: 'workstation-native-or-source-map-output', path: relative });
        for (const match of content.matchAll(/\b(?:VITE_|NEXT_PUBLIC_)[A-Z0-9_]+/g)) {
          if (privateEnvironment.test(match[0])) findings.push({ category: 'workstation-private-environment-output', path: relative });
        }
      }
    }
    await visit(directory);
    const index = await readFile(path.join(directory, 'index.html'), 'utf8');
    const buildManifest = JSON.parse(await readFile(path.join(directory, '.vite/manifest.json'), 'utf8'));
    const entry = buildManifest['index.html'];
    if (!entry?.isEntry || typeof entry.file !== 'string' || !entry.file.endsWith('.js') || !inside(directory, path.resolve(directory, entry.file))
      || !index.includes('/workstation/' + entry.file)) throw new Error('Missing workstation browser entry');
    await assertSafeFile(root, portable(path.relative(root, path.join(directory, entry.file))));
  }
  return { reachableFileCount: visited.size, externalPackageCount: external.size, artifactCount, binaryCount, findings,
    limitation: 'Static first-party SPA import graph and emitted text patterns. Not backend authorization proof, an external-package audit, binary pixel review or complete secret detection.' };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const report = await auditWorkstation(projectRoot, process.argv.includes('--built'));
    console.log(JSON.stringify(report, null, 2));
    if (report.findings.length) process.exitCode = 1;
  } catch {
    console.log(JSON.stringify({ findings: [{ category: 'workstation-check-failed-closed' }] }));
    process.exitCode = 1;
  }
}
