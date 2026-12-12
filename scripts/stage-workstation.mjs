import { cp, lstat, readdir, realpath, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertSafeFile } from './repository-safety.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const source = path.join(root, 'experiences/workstation/dist');
const destination = path.join(root, 'public/workstation');
const permitted = new Set(['.js', '.css', '.html', '.json', '.png', '.webp', '.woff', '.woff2']);
async function validate(directory) {
  if ((await lstat(directory)).isSymbolicLink()) throw new Error('Symlink in workstation build');
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error('Symlink in workstation build');
    if (entry.isDirectory()) await validate(file);
    else {
      if (!entry.isFile() || !permitted.has(path.extname(file))) throw new Error('Unreviewed workstation artifact');
      await assertSafeFile(root, path.relative(root, file));
    }
  }
}
await assertSafeFile(root, 'experiences/workstation/dist/index.html');
await validate(source);
const resolvedRoot = await realpath(root);
const resolvedPublic = await realpath(path.join(root, 'public'));
if (resolvedPublic !== path.join(resolvedRoot, 'public')) throw new Error('Unexpected public path');
try {
  if ((await lstat(destination)).isSymbolicLink() || await realpath(destination) !== path.join(resolvedPublic, 'workstation')) {
    throw new Error('Unsafe generated output destination');
  }
  // Only this exact reviewed generated directory is replaced. Never source/data.
  await rm(destination, { recursive: true });
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
await cp(source, destination, { recursive: true, errorOnExist: true, force: false });
console.log('Browser workstation staged in public/workstation (generated output only).');
