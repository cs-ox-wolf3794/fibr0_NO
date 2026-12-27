// Only Norway's pack is there from the start; another country's code is fetched when asked for.
// This file imports nothing else that loads a pack, so it sees the registry as a visitor's
// browser does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COUNTRIES, COUNTRY_IDS, countryPack, isCountry, loadCountry, loadCountryRules, validateHousehold } from '../../js/engine/countries.js';

const code = (fn) => { try { fn(); return ''; } catch (error) { return error.code; } };

test('a country pack other than Norway is fetched on demand', async () => {
  assert.deepEqual(Object.keys(COUNTRIES), ['NO']);
  assert.deepEqual(COUNTRY_IDS, ['NO', 'FI']);
  // Known, but not there yet: using it says so instead of answering for another country.
  assert.equal(isCountry('FI'), true);
  assert.equal(code(() => countryPack('FI')), 'countryNotLoaded');
  assert.equal(code(() => validateHousehold({ country: 'FI' })), 'countryNotLoaded');

  const [first, second] = await Promise.all([loadCountry('FI'), loadCountry('FI')]);
  assert.equal(first, second);
  assert.equal(first, countryPack('FI'));
  assert.equal(first.id, 'FI');
  assert.deepEqual(Object.keys(COUNTRIES), ['NO', 'FI']);
  assert.equal(await loadCountry('NO'), countryPack('NO'));
  assert.equal(await loadCountry(), countryPack('NO'));
  // An id that is no country loads nothing; validation reports it.
  assert.equal(await loadCountry('XX'), null);
  assert.deepEqual(validateHousehold({ country: 'XX' }), { ok: false, errors: [{ path: 'country', code: 'unknownCountry' }] });
  await assert.rejects(loadCountryRules('XX', async () => ({})), { code: 'unknownCountry' });
});
