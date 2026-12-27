// The modules a set of entry modules loads with static imports, entries included, as paths from
// the repository root with forward slashes, sorted.
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const IMPORT = /(?:^|\n)\s*(?:import|export)\s[^'"\n;]*?from\s*['"](\.[^'"]+)['"]|(?:^|\n)\s*import\s*['"](\.[^'"]+)['"]/g;

export async function moduleGraph(roots, root = new URL('../../', import.meta.url)) {
  const seen = new Set();
  const visit = async (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const source = await readFile(new URL(file, root), 'utf8');
    for (const match of source.matchAll(IMPORT)) {
      await visit(path.posix.normalize(path.posix.join(path.posix.dirname(file), match[1] ?? match[2])));
    }
  };
  for (const file of roots) await visit(file);
  return [...seen].sort();
}

// What the first screen needs: the app shell, the planner, and the Norwegian rules and texts.
export const PRELOAD_ROOTS = ['js/app/main.js', 'js/app/views/planner.js', 'js/generated/rules-no.js', 'js/generated/i18n-nb.js'];
export const START = '// preload:start (scripts/build-preloads.mjs; do not edit)';
export const END = '// preload:end';

export async function preloadBlock() {
  const files = (await moduleGraph(PRELOAD_ROOTS)).filter((file) => file !== 'js/app/main.js');
  return [START, 'const PRELOAD = [', ...files.map((file) => `  '${file}',`), '];', END].join('\n');
}
