// The ES modules in js/generated/ are the browser's copy of data/: they must say exactly what
// the JSON says, and the committed files must be what scripts/build-modules.mjs writes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { loadAllCountries } from '../../js/engine/countries.js';

const COUNTRIES = await loadAllCountries();
import { LANGUAGES } from '../../js/app/i18n.js';
import { buildAll, newestCheck, normalise, readPrecache } from '../../scripts/lib/site-files.mjs';

const readJson = async (rel) => JSON.parse(await readFile(new URL(`../../${rel}`, import.meta.url), 'utf8'));

for (const pack of Object.values(COUNTRIES)) {
  test(`rules-${pack.code}.js deep-equals data/rules/${pack.code}/ in ruleFiles order`, async () => {
    const module = await import(`../../js/generated/rules-${pack.code}.js`);
    const files = await Promise.all(pack.ruleFiles.map((name) => readJson(`data/rules/${pack.code}/${name}.json`)));
    assert.deepEqual(module.default, files);
    assert.equal(module.checkedOn, newestCheck(files));
    assert.match(module.checkedOn, /^\d{4}-\d{2}-\d{2}$/);
  });
}

for (const lang of LANGUAGES) {
  test(`i18n-${lang}.js deep-equals data/i18n/${lang}.json`, async () => {
    const module = await import(`../../js/generated/i18n-${lang}.js`);
    assert.deepEqual(module.default, await readJson(`data/i18n/${lang}.json`));
  });
}

test('scenario-schema.js deep-equals data/schema/scenario.schema.json', async () => {
  const module = await import('../../js/generated/scenario-schema.js');
  assert.deepEqual(module.default, await readJson('data/schema/scenario.schema.json'));
});

test('js/generated/ is what build-modules writes (no drift)', async () => {
  const { generated, files, version } = await buildAll();
  for (const [rel, content] of generated) {
    const disk = normalise(rel, await readFile(new URL(`../../${rel}`, import.meta.url))).toString('utf8');
    assert.equal(disk, content, `${rel} is stale; run npm run build:modules`);
  }
  assert.deepEqual(await readPrecache(), { version, files });
});

test('the precache list holds the site and nothing else', async () => {
  const { files } = await readPrecache();
  for (const must of ['index.html', 'sw.js', 'manifest.webmanifest', 'favicon.svg', 'js/app/main.js', 'js/generated/precache.js', 'icons/icon-192.png']) {
    assert.ok(files.includes(must), `${must} missing`);
  }
  for (const file of files) {
    assert.doesNotMatch(file, /^(data|scripts|tests|plans|node_modules)\/|CNAME|\.(json|mjs|md)$/, `${file} must not be served`);
  }
});
