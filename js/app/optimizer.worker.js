// Runs the optimizer off the main thread so the interface stays responsive.
//
// Start with: new Worker(new URL('./optimizer.worker.js', import.meta.url), { type: 'module' })
// Send:    { id, household, options }
// Receive: { id, ok: true, result } or { id, ok: false, error: { code, errors? | message? } }
//
// The country pack is chosen by household.country (see js/engine/countries.js). Everything stays
// in the browser: the only requests are module loads of this site's own code and rule modules.

import { countryPack, countryOf, loadCountry, validateHousehold } from '../engine/countries.js';
import { loadRuleModule } from './modules.js';

const rulesByCountry = new Map();
const getRules = (country) => {
  if (!rulesByCountry.has(country)) {
    const promise = loadRuleModule(country).then(({ rules }) => rules);
    // A failed load is not kept, so the next message tries again.
    promise.catch(() => rulesByCountry.delete(country));
    rulesByCountry.set(country, promise);
  }
  return rulesByCountry.get(country);
};

self.addEventListener('message', async (event) => {
  const { id, household, options } = event.data ?? {};
  try {
    await loadCountry(countryOf(household));
    const checked = validateHousehold(household);
    if (!checked.ok) {
      self.postMessage({ id, ok: false, error: { code: 'invalidHousehold', errors: checked.errors } });
      return;
    }
    const country = countryOf(household);
    const pack = countryPack(country);
    const rules = await getRules(country);
    const result = pack.optimize(pack.createContext(household, rules), options);
    self.postMessage({ id, ok: true, result });
  } catch (error) {
    self.postMessage({ id, ok: false, error: { code: 'optimizerFailed', message: String(error?.message ?? error) } });
  }
});