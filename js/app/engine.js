// The app's connection to the engine: loads a country's rule files once, runs the optimizer in a
// worker, and keeps the latest result so that moving between views does not recalculate.
// Everything country-specific is reached through the registry in js/engine/countries.js.
import { countryPack, countryOf, validateHousehold, loadCountryRules } from '../engine/countries.js';
import { state } from './store.js';

// The country pack for the current answers.
export const pack = () => countryPack(state.answers.country ?? 'NO');
// The country pack a computed context belongs to.
export const packOf = (ctx) => countryPack(countryOf(ctx.household));

const loading = new Map();
export function loadEngine(country = state.answers.country ?? 'NO') {
  if (!loading.has(country)) {
    const promise = (async () => {
      const { files, rules } = await loadCountryRules(country, async (path) => {
        const response = await fetch(new URL(`../../${path}`, import.meta.url));
        if (!response.ok) throw new Error(`Could not load rules: ${path}`);
        return response.json();
      });
      const byId = new Map(files.flatMap((f) => f.rules.map((r) => [r.id, r])));
      const checkedOn = files.flatMap((f) => f.rules.flatMap((r) => r.versions.map((v) => v.checkedOn))).sort().at(-1);
      return { files, rules, byId, checkedOn };
    })();
    // A failed load is not kept, so the next call tries again.
    promise.catch(() => loading.delete(country));
    loading.set(country, promise);
  }
  return loading.get(country);
}

let worker;
let nextId = 1;
const waiting = new Map();
function optimizeInWorker(household, options) {
  if (!worker) {
    worker = new Worker(new URL('./optimizer.worker.js', import.meta.url), { type: 'module' });
    worker.addEventListener('message', (event) => {
      const { id, ok, result, error } = event.data;
      const entry = waiting.get(id);
      waiting.delete(id);
      if (!entry) return;
      if (ok) entry.resolve(result);
      else entry.reject(new Error(error?.message ?? error?.code ?? 'optimizer failed'));
    });
  }
  return new Promise((resolve, reject) => {
    const id = nextId;
    nextId += 1;
    waiting.set(id, { resolve, reject });
    worker.postMessage({ id, household, options });
  });
}

// The latest results, so that a plan can be compared with the one for other choices.
const KEEP = 4;
const results = new Map();
// Returns { key, household, ctx, result, edits } or { invalid: errors }.
// result is null when the situation is not supported by the rule data.
export async function compute(household, options) {
  const key = JSON.stringify([household, options]);
  if (results.has(key)) return results.get(key);
  const checked = validateHousehold(household);
  if (!checked.ok) return { invalid: checked.errors };
  const country = countryOf(household);
  const { rules } = await loadEngine(country);
  const ctx = countryPack(country).createContext(household, rules);
  const result = ctx.case === 'unsupported' ? null : await optimizeInWorker(household, options);
  const value = { key, household, ctx, result, edits: new Map() };
  if (results.size >= KEEP) results.delete(results.keys().next().value);
  results.set(key, value);
  return value;
}
