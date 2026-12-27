// The app's connection to the engine: loads a country's rule module once, runs the optimizer in a
// worker, and keeps the latest result so that moving between views does not recalculate.
// Everything country-specific is reached through the registry in js/engine/countries.js.
import { countryPack, countryOf, loadCountry, validateHousehold } from '../engine/countries.js';
import { loadRuleModule } from './modules.js';
import { state, save } from './store.js';
import { computationKey, isExample } from './model.js';
import { ownPlans, planOf, keyOf } from './plans.js';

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

// The plan changed by hand for a calculation. A changed plan is kept as an own plan ("Min plan 1",
// see plans.js) and state.ownId names the one on show; it counts here only when it was made for
// this calculation. While the figures are the example's, or when an own plan cannot be kept, the
// change lives for this visit only.
const own = ownPlans();
const visit = new Map();
export { own as ownPlanList };
export function editsFor(key) {
  const shown = () => {
    const item = state.ownId ? own.get(state.ownId) : null;
    return item && keyOf(item) === key ? item : null;
  };
  const ownAt = (index) => { const item = shown(); return item && item.scenario.plan.index === Number(index) ? item : null; };
  const k = (index) => `${key}|${Number(index)}`;
  return {
    // The own plan on show, or null.
    own: shown,
    has: (index) => Boolean(ownAt(index)) || visit.has(k(index)),
    get(index) { const item = ownAt(index); return item ? planOf(item) : visit.get(k(index)); },
    // Returns false when five own plans exist and none was named to give way (replace: its id).
    set(index, plan, replace = null) {
      const item = ownAt(index);
      if (item) { own.update(item.id, { plan }); return true; }
      if (visit.has(k(index)) || isExample(state.answers)) { visit.set(k(index), plan); return true; }
      const made = own.create({ answers: state.answers, weight: state.weight, index: Number(index), plan, kindergarten: state.kindergarten }, replace);
      if (made.ok) { state.ownId = made.item.id; save(); return true; }
      if (made.reason === 'limit') return false;
      visit.set(k(index), plan);
      return true;
    },
    // For this visit only (a plan opened from a file when no own plan can be kept).
    setForVisit(index, plan) { visit.set(k(index), plan); },
    delete(index) {
      const item = ownAt(index);
      if (item) { own.remove(item.id); state.ownId = null; save(); } else visit.delete(k(index));
    },
    entries() {
      const item = shown();
      if (item) return [[String(item.scenario.plan.index), planOf(item)]];
      return [...visit].filter(([name]) => name.startsWith(`${key}|`)).map(([name, plan]) => [name.slice(key.length + 1), plan]);
    },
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
