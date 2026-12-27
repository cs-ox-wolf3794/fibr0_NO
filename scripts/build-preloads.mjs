// Writes the list of modules in js/boot.js: every module the first screen loads, so the browser
// fetches them side by side and not one import after another.
// Usage: node scripts/build-preloads.mjs [--check]
import { readFile, writeFile } from 'node:fs/promises';
import { preloadBlock, START, END } from './lib/module-graph.mjs';

const file = new URL('../js/boot.js', import.meta.url);
const html = await readFile(file, 'utf8');
const from = html.indexOf(START);
const to = html.indexOf(END);
if (from < 0 || to < 0) {
  console.error('js/boot.js has no preload block');
  process.exit(1);
}
const next = html.slice(0, from) + await preloadBlock() + html.slice(to + END.length);
if (process.argv.includes('--check')) {
  if (next !== html) {
    console.error('js/boot.js: the preload list is stale. Run: npm run build:preloads');
    process.exit(1);
  }
  console.log('js/boot.js: the preload list is up to date');
} else {
  await writeFile(file, next);
  console.log('js/boot.js: preload list written');
}
