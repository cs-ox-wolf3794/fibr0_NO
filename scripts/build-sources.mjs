// Regenerates data/rules/sources.json from the rule files: one entry per official page,
// listing the rules that depend on it. Run after editing any rule file.
//   --check   do not write; exit non-zero if sources.json is out of date
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { RULES_DIR, loadAllVersions, publisherOf } from './lib/rule-files.mjs';

const target = join(RULES_DIR, 'sources.json');
const byUrl = new Map();

for (const { ruleId, version } of await loadAllVersions()) {
  const url = version.sourceUrl.split('#')[0];
  if (!byUrl.has(url)) byUrl.set(url, { url, publisher: publisherOf(url), ruleIds: new Set(), lastCheckedOn: version.checkedOn });
  const entry = byUrl.get(url);
  entry.ruleIds.add(ruleId);
  if (version.checkedOn > entry.lastCheckedOn) entry.lastCheckedOn = version.checkedOn;
}

const sources = [...byUrl.values()]
  .map((s) => ({ ...s, ruleIds: [...s.ruleIds].sort() }))
  .sort((a, b) => a.url.localeCompare(b.url));

const json = `${JSON.stringify({ generatedFrom: 'scripts/build-sources.mjs', sources }, null, 2)}\n`;

if (process.argv.includes('--check')) {
  const current = await readFile(target, 'utf8').catch(() => '');
  if (current.replace(/\r\n/g, '\n') !== json) {
    console.error('data/rules/sources.json is out of date. Run: node scripts/build-sources.mjs');
    process.exit(1);
  }
  console.log(`sources.json is up to date (${sources.length} pages)`);
} else {
  await writeFile(target, json);
  console.log(`wrote ${sources.length} source pages to data/rules/sources.json`);
}
