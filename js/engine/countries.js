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
import { NO } from './no/index.js';
import { FI } from './fi/index.js';

export const COUNTRIES = Object.freeze({ NO, FI });
export const DEFAULT_COUNTRY = 'NO';

export const isCountry = (id) => typeof id === 'string' && Object.hasOwn(COUNTRIES, id);
export const countryOf = (household) => household?.country ?? DEFAULT_COUNTRY;

export function countryPack(id = DEFAULT_COUNTRY) {
  if (!isCountry(id)) throw new RuleError('unknownCountry', `No country pack for ${id}`, { country: id });
  return COUNTRIES[id];
}

// Checks the country, then hands the household to that country's own validation.
export function validateHousehold(household) {
  const id = household && typeof household === 'object' && !Array.isArray(household) ? countryOf(household) : DEFAULT_COUNTRY;
  if (!isCountry(id)) return { ok: false, errors: [{ path: 'country', code: 'unknownCountry' }] };
  return COUNTRIES[id].validateHousehold(household);
}

// The path of a rule file, relative to the site root.
export const rulePath = (id, name) => `data/rules/${countryPack(id).code}/${name}.json`;

// readJson(path) -> parsed JSON for a path relative to the site root.
export async function loadCountryRules(id, readJson) {
  const pack = countryPack(id);
  const files = await Promise.all(pack.ruleFiles.map((name) => readJson(rulePath(id, name))));
  return { pack, files, rules: pack.createRules(files) };
}
