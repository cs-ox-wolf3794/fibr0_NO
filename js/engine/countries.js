// The country packs. The app and the optimizer worker reach a country's rules and engine only
// through this registry, chosen by household.country ('NO' when a household has none, which is
// how households saved before there were country packs look).
//
// Registered: Norway (NO) and Finland (FI). A pack has: id ('NO'), code (folder name in data/rules/ and js/engine/), currency (ISO 4217),
// ruleFiles (the names in data/rules/<code>/), benefitWeekdays (ISO weekdays that count as
// benefit days), createRules(files), validateHousehold(household), createContext(household,
// rules), optimize(ctx, options), rank(frontier, weight), and the plan helpers the interface
// shows (validatePlan, explainPlan, reconcilePlan, otherBenefits, computePay, countDaysOff,
// estimateTax, incomeDates, incomeBetween, benefitSpans, expectedKindergartenStart,
// defaultStartDate, assessEntitlement, quotaFor, segmentWeekdays, pausedPublicHolidays,
// splitAtPublicHolidays, eventDate).
import { RuleError } from './core/rules.js';
//
// Norway's pack is always there. Any other pack is fetched the first time a household needs it
// (loadCountry), so a visitor planning in Norway does not download Finland's code. Before a
// country's pack is used, loadCountry(id) must have finished; countryPack says so if it has not.
import { NO } from './no/index.js';

export const DEFAULT_COUNTRY = 'NO';
const LOADERS = Object.freeze({
  FI: () => import('./fi/index.js').then((module) => module.FI),
});
export const COUNTRY_IDS = Object.freeze([DEFAULT_COUNTRY, ...Object.keys(LOADERS)]);

// The packs loaded so far, by id.
export const COUNTRIES = { NO };
const pending = new Map();

export const isCountry = (id) => typeof id === 'string' && COUNTRY_IDS.includes(id);
export const countryOf = (household) => household?.country ?? DEFAULT_COUNTRY;

// Fetches a country's pack if it is not there yet. Resolves to the pack, or to null for an id
// that is not a registered country (validateHousehold reports that).
export async function loadCountry(id = DEFAULT_COUNTRY) {
  if (!isCountry(id)) return null;
  if (Object.hasOwn(COUNTRIES, id)) return COUNTRIES[id];
  if (!pending.has(id)) {
    const promise = LOADERS[id]().then((pack) => { COUNTRIES[id] = pack; return pack; });
    // A failed load is not kept, so the next call tries again.
    promise.catch(() => pending.delete(id));
    pending.set(id, promise);
  }
  return pending.get(id);
}
export const loadAllCountries = async () => { await Promise.all(COUNTRY_IDS.map((id) => loadCountry(id))); return COUNTRIES; };

export function countryPack(id = DEFAULT_COUNTRY) {
  if (!isCountry(id)) throw new RuleError('unknownCountry', `No country pack for ${id}`, { country: id });
  if (!Object.hasOwn(COUNTRIES, id)) throw new RuleError('countryNotLoaded', `The country pack for ${id} is not loaded yet`, { country: id });
  return COUNTRIES[id];
}

// Checks the country, then hands the household to that country's own validation.
export function validateHousehold(household) {
  const id = household && typeof household === 'object' && !Array.isArray(household) ? countryOf(household) : DEFAULT_COUNTRY;
  if (!isCountry(id)) return { ok: false, errors: [{ path: 'country', code: 'unknownCountry' }] };
  return countryPack(id).validateHousehold(household);
}

// The path of a rule file, relative to the site root.
export const rulePath = (id, name) => `data/rules/${countryPack(id).code}/${name}.json`;

// readJson(path) -> parsed JSON for a path relative to the site root.
export async function loadCountryRules(id, readJson) {
  if (!isCountry(id)) countryPack(id);
  const pack = await loadCountry(id);
  const files = await Promise.all(pack.ruleFiles.map((name) => readJson(rulePath(id, name))));
  return { pack, files, rules: pack.createRules(files) };
}
