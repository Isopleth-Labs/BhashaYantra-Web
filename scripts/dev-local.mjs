import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { access } from 'node:fs/promises';

const root = fileURLToPath(new URL('..', import.meta.url));
const workstation = path.join(root, 'experiences/workstation');
const workstationVite = path.join(workstation, 'node_modules/vite/bin/vite.js');
const websiteOptions = process.argv.slice(2);
const websiteArgs = ['dev'];
if (!websiteOptions.some(option => option === '--host' || option.startsWith('--host='))) websiteArgs.push('--host', '127.0.0.1');
if (!websiteOptions.some(option => option === '--port' || option.startsWith('--port='))) websiteArgs.push('--port', '5173');
websiteArgs.push('--strictPort', ...websiteOptions);
await access(workstationVite).catch(() => {
  throw new Error('Install the browser workspace first: npm run workstation:install');
});
const children = [];
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill();
  process.exitCode = code;
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop());
for (const [cwd, executable, args] of [
  [workstation, workstationVite, ['--host', '127.0.0.1', '--port', '5174', '--strictPort']],
  [root, path.join(root, 'node_modules/vite/bin/vite.js'), websiteArgs],
]) {
  const child = spawn(process.execPath, [executable, ...args], { cwd, stdio: 'inherit', windowsHide: true });
  children.push(child);
  child.on('error', () => stop(1));
  child.on('exit', code => stop(code ?? 1));
}
