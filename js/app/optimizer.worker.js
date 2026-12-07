// Runs the optimizer off the main thread so the interface stays responsive.
//
// Start with: new Worker(new URL('./optimizer.worker.js', import.meta.url), { type: 'module' })
// Send:    { id, household, options }
// Receive: { id, ok: true, result } or { id, ok: false, error: { code, errors? | message? } }
//
// Everything stays in the browser: the only requests are for this site's own rule files.

import { loadRules } from '../engine/rules.js';
import { validateHousehold } from '../engine/household.js';
import { createContext } from '../engine/plan.js';
import { optimize } from '../engine/optimize.js';

let rulesPromise;
const getRules = () => {
  rulesPromise ??= loadRules(async (name) => {
    const response = await fetch(new URL(`../../data/rules/${name}.json`, import.meta.url));
    if (!response.ok) throw new Error(`Could not load rules: ${name} (${response.status})`);
    return response.json();
  });
  // A failed load is not kept, so the next message tries again.
  rulesPromise.catch(() => { rulesPromise = undefined; });
  return rulesPromise;
};

self.addEventListener('message', async (event) => {
  const { id, household, options } = event.data ?? {};
  try {
    const checked = validateHousehold(household);
    if (!checked.ok) {
      self.postMessage({ id, ok: false, error: { code: 'invalidHousehold', errors: checked.errors } });
      return;
    }
    const rules = await getRules();
    const result = optimize(createContext(household, rules), options);
    self.postMessage({ id, ok: true, result });
  } catch (error) {
    self.postMessage({ id, ok: false, error: { code: 'optimizerFailed', message: String(error?.message ?? error) } });
  }
});
