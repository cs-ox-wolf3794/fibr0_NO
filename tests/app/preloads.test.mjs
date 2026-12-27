import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { preloadBlock, moduleGraph, PRELOAD_ROOTS } from '../../scripts/lib/module-graph.mjs';

const root = new URL('../../', import.meta.url);

test('the boot script preloads exactly the modules the first screen loads', async () => {
  const html = await readFile(new URL('js/boot.js', root), 'utf8');
  assert.ok(html.includes(await preloadBlock()), 'the preload list is stale. Run: npm run build:preloads');
});

test('every preloaded module exists and belongs to the site', async () => {
  const files = await moduleGraph(PRELOAD_ROOTS);
  assert.ok(files.length > 20);
  for (const file of files) {
    assert.match(file, /^js\/[\w./-]+\.js$/);
    await access(new URL(file, root));
  }
  // The planner and the optimizer's engine are among them.
  for (const needed of ['js/app/views/planner.js', 'js/app/components/timeline.js', 'js/engine/no/optimize.js', 'js/engine/no/edit.js']) assert.ok(files.includes(needed), needed);
});
