import { copyFile, mkdir, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.join(root, '.openai', 'hosting.json');
try {
  await access(target);
  console.log('Existing local hosting configuration preserved.');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  await mkdir(path.dirname(target), { recursive: true });
  await copyFile(path.join(root, '.openai', 'hosting.example.json'), target);
  console.log('Created ignored placeholder hosting configuration for local builds.');
  console.log('This is NOT a deployment registration; configure hosting locally before publishing.');
}
