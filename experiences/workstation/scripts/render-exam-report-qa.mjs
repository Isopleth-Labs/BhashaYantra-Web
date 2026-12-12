// Static, synthetic document rendering only. Never reads saved candidates,
// attempts, browser profiles, application storage or environment credentials.
import { spawn } from 'node:child_process';
import { access, mkdir, readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const workstation = fileURLToPath(new URL('..', import.meta.url));
const repository = path.resolve(workstation, '../..');
const [outputArgument, chromeArgument] = process.argv.slice(2);
if (!outputArgument || !chromeArgument || !path.isAbsolute(outputArgument) || !path.isAbsolute(chromeArgument)) {
  throw new Error('Provide absolute paths: output directory outside source, installed Chrome executable.');
}
const output = path.resolve(outputArgument);
const relativeOutput = path.relative(repository, output);
if (!(relativeOutput === '..' || relativeOutput.startsWith(`..${path.sep}`) || path.isAbsolute(relativeOutput))) {
  throw new Error('Synthetic report artifacts must stay outside repository source.');
}
await access(chromeArgument);
await mkdir(output, { recursive: true });
const vite = await createServer({
  root: workstation, configFile: false, appType: 'custom',
  resolve: { alias: { '@': path.join(workstation, 'src') } },
  server: { middlewareMode: true, watch: null, hmr: false },
});
const documents = new Map();
const assets = new Map();
const server = http.createServer((request, response) => {
  const entry = documents.get(request.url) ?? assets.get(request.url);
  response.writeHead(entry ? 200 : 404, { 'Content-Type': entry?.type ?? 'text/plain', 'Cache-Control': 'no-store' });
  response.end(entry?.bytes ?? 'Not found');
});
try {
  const { EXAM_PROFILES } = await vite.ssrLoadModule('/src/domain/training/exam-profiles.ts');
  const { createExamResultSnapshot } = await vite.ssrLoadModule('/src/domain/training/exam-result.ts');
  const { createExamReportPrintDocument } = await vite.ssrLoadModule('/src/features/training/exam-result-print.ts');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  for (const [key, packageName, filename] of [
    ['regular', 'source-sans-3', 'source-sans-3-latin-400-normal.woff2'],
    ['semibold', 'source-sans-3', 'source-sans-3-latin-600-normal.woff2'],
    ['devanagari', 'noto-serif-devanagari', 'noto-serif-devanagari-devanagari-400-normal.woff2'],
  ]) {
    assets.set(`/${key}.woff2`, { type: 'font/woff2', bytes: await readFile(path.join(workstation, 'node_modules', '@fontsource', packageName, 'files', filename)) });
  }
  const fixtures = [
    { name: 'english-a4-summary', id: 'ssc-chsl-english', layout: 'english-qwerty', expected: 'Records support public service and clear decisions. '.repeat(32).trim(), actual: 'Records support public service and clear decisions. '.repeat(28).trim(), appendix: false },
    { name: 'hindi-a4-with-review', id: 'general-hindi', layout: 'bhashayantra-smart', expected: 'नमस्ते भारत भाषा सेवा शिक्षा कार्यालय पुस्तक समय '.repeat(10).trim(), actual: 'नमस्ते भारत भाषा सेवा शिक्षा गलत पुस्तक समय '.repeat(8).trim(), appendix: true },
  ];
  for (const fixture of fixtures) {
    const profile = EXAM_PROFILES.find(item => item.id === fixture.id);
    if (!profile) throw new Error(`Missing synthetic fixture profile: ${fixture.id}`);
    const result = createExamResultSnapshot({ profile, layoutId: fixture.layout,
      expectedText: fixture.expected, actualText: fixture.actual, sourceText: fixture.actual,
      elapsedSeconds: profile.durationSeconds, configuredDurationSeconds: profile.durationSeconds,
      corrections: 4, endReason: 'expired', attemptId: `SYNTHETIC-QA-${fixture.name}-2026-10-13`,
      completedAt: '2026-10-13T05:00:00.000Z', paperNumber: 1,
      policyVersion: 'synthetic-rendering-qa-v1', experienceMode: 'practice',
    });
    const html = createExamReportPrintDocument({ result, candidateName: 'Synthetic QA candidate', layoutName: fixture.layout,
      paperTitle: 'Synthetic rendering fixture - not a candidate examination', includeWordReview: fixture.appendix,
      fonts: { regular: `${origin}/regular.woff2`, semibold: `${origin}/semibold.woff2`, devanagari: `${origin}/devanagari.woff2`, origin },
    });
    documents.set(`/${fixture.name}`, { type: 'text/html; charset=utf-8', bytes: html });
    const pdf = path.join(output, `${fixture.name}.pdf`);
    await new Promise((resolve, reject) => {
      const process = spawn(chromeArgument, ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', '--run-all-compositor-stages-before-draw', '--timeout=15000', `--print-to-pdf=${pdf}`, `${origin}/${fixture.name}`], { windowsHide: true, stdio: 'ignore' });
      process.once('error', reject);
      process.once('exit', code => code === 0 ? resolve() : reject(new Error(`Static PDF renderer exited ${code}`)));
    });
    await access(pdf);
    console.log(`Rendered synthetic artifact: ${fixture.name}.pdf`);
  }
} finally {
  await new Promise(resolve => server.close(resolve));
  await vite.close();
}
