// Generates js/generated/ from data/: one ES module per registered country's rule files
// (rules-<code>.js), one per language (i18n-<lang>.js), and the service worker's list of every
// file the site serves (precache.js). Run after editing any rule file, text or site file.
//   --check               do not write; exit non-zero if anything in js/generated/ is out of date
//   --verify-site <dir>   exit non-zero unless <dir> (the assembled site) holds exactly the
//                         listed files, apart from CNAME and .nojekyll
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { ROOT, GENERATED_DIR, buildAll, readPrecache } from './lib/site-files.mjs';

const args = process.argv.slice(2);
const check = args.includes('--check');
const siteIndex = args.indexOf('--verify-site');

async function listAll(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await listAll(path));
    else out.push(path);
  }
  return out;
}

if (siteIndex !== -1) {
  const dir = args[siteIndex + 1];
  if (!dir) throw new Error('--verify-site needs a directory');
  const { files } = await readPrecache();
  const served = (await listAll(dir)).map((p) => relative(dir, p).split(sep).join('/')).filter((p) => !['CNAME', '.nojekyll'].includes(p));
  const missing = files.filter((f) => !served.includes(f));
  const extra = served.filter((f) => !files.includes(f));
  for (const f of missing) console.error(`${dir}: missing ${f}`);
  for (const f of extra) console.error(`${dir}: ${f} is not in ${GENERATED_DIR}/precache.js`);
  if (missing.length || extra.length) process.exit(1);
  console.log(`${dir} holds exactly the ${files.length} listed files`);
  process.exit(0);
}

const { generated, files, version } = await buildAll();
const existing = (await readdir(join(ROOT, GENERATED_DIR)).catch(() => [])).map((f) => `${GENERATED_DIR}/${f}`);
const stale = existing.filter((f) => !generated.has(f));

if (check) {
  const problems = [];
  for (const [rel, content] of generated) {
    const current = await readFile(join(ROOT, rel), 'utf8').catch(() => null);
    if (current === null) problems.push(`${rel} is missing`);
    else if (current.replace(/\r\n/g, '\n') !== content) problems.push(`${rel} is out of date`);
  }
  for (const rel of stale) problems.push(`${rel} is not generated from anything`);
  if (problems.length) {
    console.error(`${problems.join('\n')}\nRun: npm run build:modules`);
    process.exit(1);
  }
  console.log(`${GENERATED_DIR} is up to date (${generated.size} modules, ${files.length} site files, version ${version})`);
} else {
  await mkdir(join(ROOT, GENERATED_DIR), { recursive: true });
  for (const rel of stale) await rm(join(ROOT, rel));
  for (const [rel, content] of generated) await writeFile(join(ROOT, rel), content);
  console.log(`wrote ${generated.size} modules to ${GENERATED_DIR} (${files.length} site files, version ${version})`);
}
