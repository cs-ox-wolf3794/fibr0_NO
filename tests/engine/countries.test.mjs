import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { COUNTRIES, DEFAULT_COUNTRY, countryPack, countryOf, isCountry, loadAllCountries, validateHousehold, rulePath, loadCountryRules } from '../../js/engine/countries.js';

await loadAllCountries();
import { loadRules, RuleError } from '../../js/engine/core/rules.js';
import { validateHousehold as validateNorwegian } from '../../js/engine/no/household.js';
import { household, loadTestRules } from './helpers.mjs';
import { NON_RULE_FILES } from '../../scripts/lib/rule-files.mjs';

const code = async (fn) => { try { await fn(); } catch (e) { assert.ok(e instanceof RuleError); return e.code; } return 'noError'; };

test('country-neutral core modules never import a country pack', async () => {
  const dir = new URL('../../js/engine/core/', import.meta.url);
  const files = (await readdir(dir)).filter((f) => f.endsWith('.js'));
  assert.ok(files.includes('rules.js') && files.includes('dates.js'));
  for (const file of files) {
    const source = await readFile(new URL(file, dir), 'utf8');
    const imports = [...source.matchAll(/(?:import|export)[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1] ?? m[2]);
    for (const spec of imports) {
      assert.ok(spec.startsWith('./'), `${file} imports ${spec}; core modules may only import other core modules`);
    }
  }
});

test('the registry holds Norway and Finland with the interface the app and worker use', async () => {
  assert.deepEqual(Object.keys(COUNTRIES), ['NO', 'FI']);
  assert.equal(DEFAULT_COUNTRY, 'NO');
  const no = countryPack('NO');
  assert.equal(no, countryPack());
  assert.deepEqual([no.id, no.code, no.currency], ['NO', 'no', 'NOK']);
  assert.deepEqual(no.benefitWeekdays, [1, 2, 3, 4, 5]);
  for (const fn of ['createRules', 'validateHousehold', 'createContext', 'optimize', 'rank', 'validatePlan', 'explainPlan', 'reconcilePlan', 'otherBenefits', 'computePay', 'estimateTax']) {
    assert.equal(typeof no[fn], 'function', fn);
  }
  // Every rule file the pack lists is in its data folder, and nothing else is.
  const onDisk = (await readdir(new URL('../../data/rules/no/', import.meta.url))).filter((f) => f.endsWith('.json') && !NON_RULE_FILES.has(f)).map((f) => f.replace('.json', ''));
  assert.deepEqual([...no.ruleFiles].sort(), onDisk.sort());
  assert.equal(rulePath('NO', 'uttak'), 'data/rules/no/uttak.json');
  assert.equal(isCountry('FI'), true);
  assert.equal(isCountry('constructor'), false);
  assert.equal(await code(() => countryPack('XX')), 'unknownCountry');
  assert.equal(await code(() => loadCountryRules('XX', async () => ({}))), 'unknownCountry');
  assert.equal(await code(() => loadRules(async () => ({ rules: [] }))), 'noRuleFiles');
});

test('a household without a country is Norwegian; an unknown country is rejected', async () => {
  const h = household();
  assert.equal(countryOf(h), 'NO');
  assert.equal(validateHousehold(h).ok, true);
  assert.equal(validateHousehold({ ...h, country: 'NO' }).ok, true);
  for (const country of ['XX', 7]) {
    assert.deepEqual(validateHousehold({ ...h, country }).errors, [{ path: 'country', code: 'unknownCountry' }]);
  }
  // The Norwegian pack on its own also refuses a household from another country.
  assert.deepEqual(validateNorwegian({ ...h, country: 'SE' }).errors, [{ path: 'country', code: 'unknownCountry' }]);
  assert.deepEqual(validateHousehold(null).errors, [{ path: '', code: 'notAnObject' }]);

  // The same household gives the same context with and without the country.
  const rules = await loadTestRules();
  const pack = countryPack('NO');
  const plain = pack.optimize(pack.createContext(h, rules));
  const marked = pack.optimize(pack.createContext({ ...h, country: 'NO' }, rules));
  assert.deepEqual(marked.picks.map((p) => [p.label, p.money, p.time]), plain.picks.map((p) => [p.label, p.money, p.time]));
});
