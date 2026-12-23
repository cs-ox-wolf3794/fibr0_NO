// The app's connection to the engine: loads the rule files once, runs the optimizer in a
// worker, and keeps the latest result so that moving between views does not recalculate.
import { RULE_FILES, createRules } from '../engine/rules.js';
import { validateHousehold } from '../engine/household.js';
import { createContext } from '../engine/plan.js';

let loading;
export function loadEngine() {
  loading ??= (async () => {
    const files = await Promise.all(RULE_FILES.map(async (name) => {
      const response = await fetch(new URL(`../../data/rules/${name}.json`, import.meta.url));
      if (!response.ok) throw new Error(`Could not load rules: ${name}`);
      return response.json();
    }));
    const byId = new Map(files.flatMap((f) => f.rules.map((r) => [r.id, r])));
    const checkedOn = files.flatMap((f) => f.rules.flatMap((r) => r.versions.map((v) => v.checkedOn))).sort().at(-1);
    return { files, rules: createRules(files), byId, checkedOn };
  })();
  return loading;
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
  const { rules } = await loadEngine();
  const ctx = createContext(household, rules);
  const result = ctx.case === 'unsupported' ? null : await optimizeInWorker(household, options);
  const value = { key, household, ctx, result, edits: new Map() };
  if (results.size >= KEEP) results.delete(results.keys().next().value);
  results.set(key, value);
  return value;
}
