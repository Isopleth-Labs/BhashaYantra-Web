import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, posix } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import ts from 'typescript';
import { prepareV2Headers } from './v2-turnstile-csp.mjs';

function requireMatch(condition) {
  if (!condition) throw new Error('Incomplete or mismatched V2 release evidence');
}

function inventory(root, prefix = '', files = []) {
  requireMatch(lstatSync(root).isDirectory());
  for (const name of readdirSync(root).sort()) {
    const path = join(root, name);
    const stat = lstatSync(path);
    if (stat.isDirectory()) inventory(path, prefix + name + '/', files);
    else {
      requireMatch(stat.isFile() && !name.includes('\\'));
      files.push([prefix + name, createHash('sha256').update(readFileSync(path)).digest('hex')]);
    }
  }
  return files;
}

export function packageDigest(root) {
  return inventoryDigest(inventory(root));
}

const inventoryDigest = files => createHash('sha256').update(JSON.stringify(files)).digest('hex');

function validateWorkstation(dir, files, read, parse) {
  const appFiles = new Set(files.filter(([name]) => name.startsWith('app/')).map(([name]) => name.slice(4)));
  const requireFile = name => requireMatch(typeof name === 'string' && appFiles.has(name) && read(dir, 'app/' + name).length > 0);
  const html = read(dir, 'app/index.html');
  const entry = html.match(/src="\/workstation\/(assets\/[\w.-]+\.js)"/)?.[1];
  const manifest = parse(dir, 'app/.vite/manifest.json');
  requireMatch(entry && manifest?.['index.html']?.isEntry === true && manifest['index.html'].file === entry);
  for (const chunk of Object.values(manifest)) {
    requireFile(chunk?.file);
    for (const field of ['css', 'assets', 'imports', 'dynamicImports']) {
      if (chunk[field] === undefined) continue;
      requireMatch(Array.isArray(chunk[field]));
      for (const ref of chunk[field]) {
        if (field === 'imports' || field === 'dynamicImports') {
          requireMatch(typeof ref === 'string' && Object.hasOwn(manifest, ref));
        } else requireFile(ref);
      }
    }
  }
  for (const [, name] of html.matchAll(/\b(?:src|href)=["']\/workstation\/([^"']+)["']/g)) requireFile(name);

  const sources = [];
  for (const name of appFiles) {
    if (!/\.[cm]?js$/i.test(name)) continue;
    const source = ts.createSourceFile(name, read(dir, 'app/' + name), ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
    requireMatch(source.parseDiagnostics.length === 0);
    function visit(node) {
      const ref = ts.isImportDeclaration(node) || ts.isExportDeclaration(node) ? node.moduleSpecifier
        : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword ? node.arguments[0] : undefined;
      if (ref && ts.isStringLiteralLike(ref)) {
        const pathname = ref.text.split(/[?#]/, 1)[0];
        if (pathname.startsWith('/workstation/')) requireFile(pathname.slice('/workstation/'.length));
        else if (pathname.startsWith('./') || pathname.startsWith('../')) requireFile(posix.join(posix.dirname(name), pathname));
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
    sources.push(source);
  }
  return sources;
}

// Check the complete packaged graph, including re-exports and lazy imports.
// Validate against inventory names before reading, never against the host FS.
function checkFunctions(dir, files, read) {
  const tree = files.filter(([name]) => name.startsWith('functions/'));
  const names = new Set(tree.map(([name]) => name));
  for (const name of names) {
    requireMatch(name.endsWith('.ts'));
    const text = read(dir, name);
    const source = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
    requireMatch(text.trim() && source.parseDiagnostics.length === 0);
    function visit(node) {
      const ref = ts.isImportDeclaration(node) || ts.isExportDeclaration(node) ? node.moduleSpecifier
        : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword ? node.arguments[0] : undefined;
      if (ref) {
        requireMatch(ts.isStringLiteralLike(ref));
        const specifier = ref.text;
        if (specifier.startsWith('.')) {
          requireMatch(/^\.{1,2}\/[\w./-]+\.ts$/.test(specifier)
            && names.has(posix.join(posix.dirname(name), specifier)));
        } else requireMatch(/^(?:npm:|jsr:|node:|https:\/\/)/.test(specifier));
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  return tree.filter(([name]) => !['functions/request-email-otp/index.ts',
    'functions/_shared/rate-limit.ts', 'functions/_shared/turnstile.ts'].includes(name));
}

// Preserve the private adapter byte-for-byte. Never swap it for the public
// HTTP transport or bypass the existing ownership and restart checks.
export function bindV2Verifier(adapter) {
  requireMatch(adapter.includes('import { betaSecurityCommand } from "./beta-security-store.ts";')
    && !adapter.includes('verifierCommand'));
  return adapter + '\nexport { betaSecurityCommand as verifierCommand };\n';
}

export function bindV2Handler(original) {
  const anchor = '    if (!isBetaOtpRecipient(email))';
  const body = 'as Partial<OtpChallengeMetadata>;';
  const source = readFileSync(new URL('../backend/supabase/functions/request-email-otp/index.ts', import.meta.url), 'utf8')
    .replaceAll('\r\n', '\n');
  const gate = source.slice(source.indexOf('    const verification ='), source.indexOf('    const challenge ='));
  requireMatch(original.split(anchor).length === 2 && original.split(body).length === 2 && !original.includes('checkOtpCaptcha')
    && original.indexOf(anchor) < original.indexOf('await createOtpChallenge(')
    && gate.includes('await checkOtpCaptcha(') && gate.includes('verification !== "verified"'));
  const eol = original.includes('\r\n') ? '\r\n' : '\n';
  return 'import { checkOtpCaptcha } from "../_shared/turnstile.ts";' + eol
    + original.replace(body, 'as Partial<OtpChallengeMetadata> & { captchaToken?: unknown };')
      .replace(anchor, () => gate.replaceAll('\n', eol) + anchor);
}

// Inputs are independently approved raw packages and sanitized settings
// exports. A self-generated manifest or a successful OPTIONS is not evidence.
export function validateRelease(root, manifest, pins, observed) {
  const { target, origin, captchaOrigin, supabaseOrigin, authSiteKey, otpSiteKey } = manifest;
  const hostname = new URL(captchaOrigin).hostname;
  const candidate = join(root, 'candidate');
  const rollback = join(root, 'rollback');
  const read = (dir, name) => readFileSync(join(dir, name), 'utf8');
  const parse = (dir, name) => JSON.parse(read(dir, name));
  const helpers = [];
  requireMatch(target === 'v2' && origin !== supabaseOrigin && pins.candidate !== pins.rollback);
  for (const [role, dir] of [['candidate', candidate], ['rollback', rollback]]) {
    const files = inventory(dir);
    requireMatch(inventoryDigest(files) === pins[role]);
    helpers.push(checkFunctions(dir, files, read));
    const enabled = role === 'candidate';
    const widget = siteKey => ({ siteKey, mode: 'managed', domains: [enabled ? hostname : new URL(origin).hostname] });
    const expected = {
      target, origin, supabaseOrigin, authWidget: widget(authSiteKey), otpWidget: widget(otpSiteKey),
      nativeCaptcha: enabled ? 'turnstile' : null, otpExpectedHostname: enabled ? hostname : null,
      nativeWidgetKey: enabled ? authSiteKey : null, otpWidgetKey: enabled ? otpSiteKey : null,
    };
    requireMatch(isDeepStrictEqual(parse(dir, 'settings.json'), expected));
    for (const name of ['app/index.html', 'worker.mjs', 'functions/request-email-otp/index.ts',
      'functions/_shared/rate-limit.ts', 'functions/_shared/otp-cache.ts', 'functions/_shared/security.ts']) {
      requireMatch(read(dir, name).trim().length > 0);
    }
    const sources = validateWorkstation(dir, files, read, parse);
    checkBindings(sources, manifest, enabled);
  }
  requireMatch(isDeepStrictEqual(helpers[0], helpers[1]));
  const prepared = prepareV2Headers(parse(rollback, 'policies.json'), read(rollback, '_headers'), manifest);
  requireMatch(isDeepStrictEqual(parse(candidate, 'policies.json'), prepared.policies)
    && read(candidate, '_headers') === prepared.headers);
  const frame = join(candidate, 'captcha');
  requireMatch(isDeepStrictEqual(readdirSync(frame).sort(), Object.keys(prepared.captcha).sort()));
  for (const [name, value] of Object.entries(prepared.captcha)) requireMatch(read(frame, name) === value);
  const verifier = readFileSync(new URL('../backend/supabase/functions/_shared/turnstile.ts', import.meta.url), 'utf8');
  requireMatch(read(candidate, 'functions/_shared/turnstile.ts').replaceAll('\r\n', '\n') === verifier.replaceAll('\r\n', '\n'));
  const adapter = 'functions/_shared/rate-limit.ts';
  const handler = 'functions/request-email-otp/index.ts';
  requireMatch(read(candidate, handler) === bindV2Handler(read(rollback, handler)));
  requireMatch(read(candidate, adapter) === bindV2Verifier(read(rollback, adapter)));
  for (const helper of ['otp-cache', 'security', 'beta-security-store', 'valkey-tls', 'resend-beta-transport', 'brevo-transport']) {
    const file = 'functions/_shared/' + helper + '.ts';
    requireMatch(read(rollback, file).trim() && read(candidate, file) === read(rollback, file));
  }
  if (observed !== undefined) {
    requireMatch(['candidate', 'rollback'].includes(observed) && packageDigest(join(root, 'observed')) === pins[observed]);
  }
  return { status: 'offline-package-match', compared: observed ?? 'prepared', activation: 'HOLD' };
}

function checkBindings(sources, { origin, captchaOrigin, supabaseOrigin, publishableKey }, enabled) {
  const bindings = new Set([supabaseOrigin, publishableKey]);
  let foundOrigins = false;
  // Check decoded JS literals, including escaped and scheme-relative URLs.
  // Computed runtime URLs still rely on the pinned, self-only script CSP.
  function checkLiteral(node) {
    // Vite emits __TURNSTILE_ORIGINS__ as one object. Both roles must
    // agree even if another chunk also contains the approved literals.
    if (enabled && ts.isObjectLiteralExpression(node)) {
      const properties = node.properties.filter(ts.isPropertyAssignment);
      const app = properties.find(p => p.name.text === 'app');
      const captcha = properties.find(p => p.name.text === 'captcha');
      if (app && captcha) {
        requireMatch(node.properties.length === 2
          && ts.isStringLiteralLike(app.initializer) && app.initializer.text === origin
          && ts.isStringLiteralLike(captcha.initializer) && captcha.initializer.text === captchaOrigin);
        foundOrigins = true;
      }
    }
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node)) {
      const value = node.text;
      bindings.delete(value);
      if (URL.canParse(value, origin)) {
        requireMatch(new URL(value, origin).hostname.replace(/\.$/u, '') !== 'challenges.cloudflare.com');
      }
    }
    ts.forEachChild(node, checkLiteral);
  }
  for (const source of sources) checkLiteral(source);
  requireMatch((!enabled || foundOrigins) && bindings.size === 0);
}
