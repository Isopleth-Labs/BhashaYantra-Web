import { readdir, readFile, lstat, realpath } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { backendPublishPaths, isBackendPath, isReviewedBackendPath } from './backend-source-policy.mjs';

export const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const roots = ['app', 'docs', 'vendor', 'experiences/workstation'];
const rootFiles = ['.gitignore', '.env.example', 'AGENTS.md', 'README.md', 'SECURITY.md', 'LICENSE', 'NOTICE',
  'package.json', 'package-lock.json', 'eslint.config.mjs', 'next.config.ts', 'tsconfig.json', 'vite.config.ts'];
const safeScripts = ['setup-local.mjs', 'repository-safety.mjs', 'repository-safety.test.mjs',
  'next-lint-regression.test.mjs', 'dynamic-import-regression.test.mjs',
  'client-boundary.mjs', 'client-boundary.test.mjs', 'contact-draft.test.mjs',
  'security-headers.test.mjs', 'v2-turnstile-csp.mjs', 'v2-captcha-frame.js', 'v2-release.mjs', 'v2-verifier.test.sh',
  'scrollcraft-lifecycle.test.mjs', 'focus-preview.test.mjs', 'focus-workspace.test.mjs',
  'typing-engine.test.mjs', 'typing-storage.test.mjs', 'arena-unicode-research.mjs',
  'dev-local.mjs', 'stage-workstation.mjs', 'workstation-boundary.mjs', 'workstation-boundary.test.mjs',
  'workstation-preflight.mjs', 'backend-source-policy.mjs', 'backend-boundary.mjs', 'backend-contract.test.mjs', 'backend-boundary.test.mjs'];
const publicFiles = ['bhashayantra-medallion.png', 'bhashayantra-splash-reference.png',
  'bhashayantra-type-artisans-v1.webp', 'bridge-butterfly-source-v3.png',
  'bridge-fish-source-v1.png', 'footer-painted-courtyard-v10.webp',
  'hero-ornament-v3.png', 'pricing-matte-metal-v2.webp', 'pricing-script-keeper-v3.webp',
  'scrollcraft/scrollcraft.js', 'scrollcraft/LICENSE.txt', 'favicon.svg',
  ...['convert', 'office', 'practice', 'start-typing', 'stenography', 'test']
    .map(name => `captures/bhashayantra-${name}-live-clean.png`)];
const binaryExtensions = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico', '.woff', '.woff2']);
const textExtensions = new Set(['.tsx', '.ts', '.css', '.js', '.mjs', '.cjs', '.json', '.md', '.svg', '.txt', '.yml', '.yaml', '.html']);

function inside(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}

export async function assertSafeFile(root, relative) {
  const absolute = path.resolve(root, relative);
  if (!inside(root, absolute)) throw new Error(`Path escapes project: ${relative}`);
  let cursor = absolute;
  while (cursor !== path.parse(cursor).root) {
    if ((await lstat(cursor)).isSymbolicLink()) throw new Error(`Symlink or junction rejected: ${relative}`);
    cursor = path.dirname(cursor);
  }
  if (!(await lstat(absolute)).isFile()) throw new Error(`Not a regular file: ${relative}`);
  if (!inside(await realpath(root), await realpath(absolute))) throw new Error(`Resolved path escapes project: ${relative}`);
}

export async function assertNewExternalDestination(destination, root = projectRoot) {
  if (destination === path.parse(destination).root) throw new Error('Destination must be a specific new folder.');
  let cursor = destination;
  const suffix = [];
  while (true) {
    try {
      const entry = await lstat(cursor);
      if (entry.isSymbolicLink()) throw new Error('Destination ancestor is a symlink/junction.');
      if (cursor === destination) throw new Error('Refusing to overwrite an existing destination.');
      break;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      suffix.unshift(path.basename(cursor));
      cursor = path.dirname(cursor);
    }
  }
  let ancestor = cursor;
  while (ancestor !== path.parse(ancestor).root) {
    if ((await lstat(ancestor)).isSymbolicLink()) throw new Error('Destination ancestor is a symlink/junction.');
    ancestor = path.dirname(ancestor);
  }
  const resolved = path.resolve(await realpath(cursor), ...suffix);
  if (inside(await realpath(root), resolved)) throw new Error('Destination must be outside the project.');
}

export function forbiddenPath(relative) {
  const p = relative.replaceAll('\\', '/');
  if (isBackendPath(p)) return relative !== p || !isReviewedBackendPath(p);
  if (/(^|\/)supabase\/(?:\.temp|\.branches|snippets)(\/|$)/i.test(p)) return true;
  if (/(^|\/)\.openai(\/|$)/i.test(p)) return p !== '.openai/hosting.example.json';
  if (/(^|\/)\.env(?:\.|$)/i.test(p)) return p !== '.env.example';
  if (/(^|\/)\.dev\.vars(?:\.|$)/i.test(p)) return true;
  return /(^|\/)(node_modules|\.next|\.vinext|dist|\.wrangler|\.git|\.private|backups|conversations|local-only|encrypted|\.ssh|\.aws|\.gcloud|\.codex|\.gemini|\.antigravity|\.claude)(\/|$)/i.test(p)
    || /\.(?:pem|key|p12|pfx|jks|keystore|sqlite3?|db|log|zip|gz|7z|rar|tar|bundle|jsonl|tsbuildinfo|sql|dump|har|heapsnapshot)$/i.test(p)
    || /(^|\/)(auth\.json|credentials(?:\.json)?|secrets?(?:\.json)?|tokens?(?:\.json)?|service[-_]account(?:[^/]*)\.json|\.npmrc|\.netrc|\.envrc|\.htpasswd)$/i.test(p)
    || /^(scrollcraft\/builds|lab)\//i.test(p);
}

export function secretFindings(content) {
  // Report categories/line numbers only. Never emit matched strings or snippets.
  const patterns = [
    ['private-key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g],
    ['openai-key', /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{24,}\b/g],
    ['github-token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/g],
    ['aws-access-key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
    ['stripe-live-secret', /\b(?:sk|rk)_live_[A-Za-z0-9]{16,}\b/g],
    ['stripe-test-secret', /\b(?:sk|rk)_test_[A-Za-z0-9]{16,}\b/g],
    ['slack-token', /\bxox[baprs]-[A-Za-z0-9-]{16,}\b/g],
    ['google-api-key', /\bAIza[A-Za-z0-9_-]{30,}\b/g],
    ['jwt', /\beyJ[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/g],
    ['supabase-secret-key', /\bsb_secret_[A-Za-z0-9_-]{20,}\b/g],
    ['url-credentials', /https?:\/\/[^\s/:@]+:[^\s/@]+@/g],
    ['literal-credential', /\b(?:api[_-]?key|api[_-]?secret|secret[_-]?key|key[_-]?secret|client[_-]?secret|access[_-]?token|refresh[_-]?token|auth[_-]?token|bearer[_-]?token|service[_-]?role[_-]?key|database[_-]?password|password|secret|token)["']?\s*[:=]\s*["'][^\s"']{8,}["']/gi],
    ['public-credential', /\b(?:NEXT_PUBLIC_|VITE_)[A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|API_?KEY|PRIVATE_?KEY|SERVICE_?ROLE|CREDENTIAL)[A-Z0-9_]*["']?\s*[:=]\s*["'][^\s"']{8,}["']/g],
    ['personal-machine-path', /\b[A-Z]:[\\/]Users[\\/][^\s"'`<>]+/gi],
    ['managed-project-id', /\bg-p-[a-f0-9]{24,}\b/g],
  ];
  const findings = [];
  for (const [category, regex] of patterns) {
    for (const match of content.matchAll(regex)) {
      findings.push({ category, line: content.slice(0, match.index).split('\n').length });
    }
  }
  return findings;
}

export async function walk(root, relative = '') {
  const result = [];
  for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
    const p = path.posix.join(relative.replaceAll('\\', '/'), entry.name);
    // Local file dependencies can install nested node_modules (including .bin
    // symlinks). They are never part of the reviewed export or GitHub snapshot.
    if (forbiddenPath(p)) continue;
    if (entry.isSymbolicLink()) throw new Error(`Symlink rejected: ${p}`);
    if (entry.isDirectory()) result.push(...await walk(root, p));
    else if (entry.isFile()) result.push(p);
  }
  return result;
}

export async function exportFiles(root = projectRoot) {
  const files = [];
  for (const p of rootFiles) {
    try { if ((await lstat(path.join(root, p))).isFile()) files.push(p); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  for (const dir of roots) {
    for (const p of await walk(root, dir)) {
      if (!forbiddenPath(p)) files.push(p);
    }
  }
  for (const p of safeScripts) files.push(`scripts/${p}`);
  for (const p of publicFiles) files.push(`public/${p}`);
  files.push(...backendPublishPaths);
  files.push('.github/workflows/ci.yml');
  files.push('.openai/hosting.example.json');
  return [...new Set(files)].sort();
}

export async function auditFiles(root, files, staged = false) {
  const findings = [];
  let bytes = 0;
  let binaryCount = 0;
  for (const p of files) {
    if (forbiddenPath(p)) { findings.push({ path: p, category: 'local-only-file' }); continue; }
    await assertSafeFile(root, p);
    const ext = path.extname(p).toLowerCase();
    const reviewedBackendText = isReviewedBackendPath(p) && ['.sql', '.toml'].includes(ext);
    const basename = path.posix.basename(p);
    const reviewedSpecialText = p === 'public/_headers' || p === '.github/CODEOWNERS' || basename === '.gitattributes'
      || p === 'scripts/v2-verifier.test.sh'
      || /^(?:Dockerfile(?:\.[\w.-]+)?|[\w.-]+\.Dockerfile|[\w.-]*\.dockerignore)$/.test(basename);
    if (!binaryExtensions.has(ext) && !textExtensions.has(ext) && !reviewedBackendText && !rootFiles.includes(p) && !reviewedSpecialText) {
      findings.push({ path: p, category: 'unreviewed-file-type' }); continue;
    }
    const content = staged
      ? execFileSync('git', ['show', `:${p}`], { cwd: root, maxBuffer: 110 * 1024 * 1024 })
      : await readFile(path.join(root, p));
    bytes += content.length;
    if (content.length > 95 * 1024 * 1024) findings.push({ path: p, category: 'oversize-file' });
    if (binaryExtensions.has(ext)) { binaryCount++; continue; }
    for (const finding of secretFindings(content.toString('utf8'))) findings.push({ path: p, ...finding });
  }
  return { fileCount: files.length, bytes, binaryCount, findings,
    limitation: 'Heuristic text scan only. Binary artwork/screenshots require human review; not a guarantee against all secret formats.' };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const rootArg = args.indexOf('--root');
  const root = rootArg >= 0 ? path.resolve(args[rootArg + 1]) : projectRoot;
  const staged = args.includes('--staged');
  let files;
  if (staged || args.includes('--tracked')) {
    const gitArgs = staged
      ? ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']
      : ['ls-files', '-z'];
    files = execFileSync('git', gitArgs, { cwd: root }).toString().split('\0').filter(Boolean);
  } else files = await exportFiles(root);
  const report = await auditFiles(root, files, staged);
  console.log(JSON.stringify(report, null, 2));
  if (report.findings.length) process.exitCode = 1;
}
