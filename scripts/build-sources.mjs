// Regenerates data/rules/<country>/sources.json for every registered country from its rule
// files: one entry per official page, listing the rules that depend on it. Run after editing
// any rule file.
//   --check   do not write; exit non-zero if a sources.json is out of date
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { COUNTRY_CODES, rulesDir, loadAllVersions, publisherOf } from './lib/rule-files.mjs';

const check = process.argv.includes('--check');
let stale = false;

for (const code of COUNTRY_CODES) {
  const target = join(rulesDir(code), 'sources.json');
  const shown = `data/rules/${code}/sources.json`;
  const byUrl = new Map();

  for (const { ruleId, version } of await loadAllVersions(code)) {
    const url = version.sourceUrl.split('#')[0];
    if (!byUrl.has(url)) byUrl.set(url, { url, publisher: publisherOf(url, code), ruleIds: new Set(), lastCheckedOn: version.checkedOn });
    const entry = byUrl.get(url);
    entry.ruleIds.add(ruleId);
    if (version.checkedOn > entry.lastCheckedOn) entry.lastCheckedOn = version.checkedOn;
  }

  const sources = [...byUrl.values()]
    .map((s) => ({ ...s, ruleIds: [...s.ruleIds].sort() }))
    .sort((a, b) => a.url.localeCompare(b.url));

  const json = `${JSON.stringify({ generatedFrom: 'scripts/build-sources.mjs', sources }, null, 2)}\n`;

  if (check) {
    const current = await readFile(target, 'utf8').catch(() => '');
    if (current.replace(/\r\n/g, '\n') !== json) {
      console.error(`${shown} is out of date. Run: node scripts/build-sources.mjs`);
      stale = true;
    } else {
      console.log(`${shown} is up to date (${sources.length} pages)`);
    }
  } else {
    await writeFile(target, json);
    console.log(`wrote ${sources.length} source pages to ${shown}`);
  }
}

if (stale) process.exit(1);