// The app's connection to the engine: loads a country's rule module once, runs the optimizer in a
// worker, and keeps the latest result so that moving between views does not recalculate.
// Everything country-specific is reached through the registry in js/engine/countries.js.
import { countryPack, countryOf, loadCountry, validateHousehold } from '../engine/countries.js';
import { loadRuleModule } from './modules.js';
import { state, save } from './store.js';
import { computationKey } from './model.js';

export { computationKey };

// The country pack for the current answers.
export const pack = () => countryPack(state.answers.country ?? 'NO');
// The country pack a computed context belongs to.
export const packOf = (ctx) => countryPack(countryOf(ctx.household));

const loading = new Map();
export function loadEngine(country = state.answers.country ?? 'NO') {
  if (!loading.has(country)) {
    const promise = (async () => {
      const { files, rules, checkedOn } = await loadRuleModule(country);
      const byId = new Map(files.flatMap((f) => f.rules.map((r) => [r.id, r])));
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
function startWorker() {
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
  return worker;
}
function optimizeInWorker(household, options) {
  startWorker();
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

// Plans changed by hand, kept with the answers on this device (state.edits), so they survive a
// reload. Only the edits of one calculation are kept: changing the answers starts afresh.
export function editsFor(key) {
  const mine = () => (state.edits?.key === key ? state.edits.plans : {});
  const write = (change) => {
    const plans = { ...mine() };
    change(plans);
    state.edits = { key, plans };
    save();
  };
  return {
    has: (index) => Object.hasOwn(mine(), String(index)),
    get: (index) => (Object.hasOwn(mine(), String(index)) ? mine()[String(index)] : undefined),
    set: (index, plan) => write((plans) => { plans[String(index)] = plan; }),
    delete: (index) => write((plans) => { delete plans[String(index)]; }),
    entries: () => Object.entries(mine()),
  };
}

// Returns { key, household, ctx, result, edits } or { invalid: errors }.
// result is null when the situation is not supported by the rule data.
export async function compute(household, options) {
  const key = computationKey(household, options);
  if (results.has(key)) return results.get(key);
  await loadCountry(countryOf(household));
  const checked = validateHousehold(household);
  if (!checked.ok) return { invalid: checked.errors };
  const country = countryOf(household);
  const { rules } = await loadEngine(country);
  const ctx = countryPack(country).createContext(household, rules);
  const result = ctx.case === 'unsupported' ? null : await optimizeInWorker(household, options);
  // Every plan that can be opened, by index: the slider's frontier first, then any extra plan.
  if (result && !result.plans) result.plans = result.frontier;
  const value = { key, household, ctx, result, edits: editsFor(key) };
  if (results.size >= KEEP) results.delete(results.keys().next().value);
  results.set(key, value);
  return value;
}
