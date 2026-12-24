// Saved scenarios: up to ten plans kept on this device, each with a letter (Plan A, Plan B …) and
// the time it was saved. There are no names to type: the app has no free-text fields.
// Stored under SCENARIOS_KEY as { version: 1, items: [{ id, letter, savedAt, scenario, summary }] }.
// Nothing here is sent anywhere.
import { checkScenario, validate } from './scenario.js';
import { isAvailableCountry, isComplete } from './model.js';

export const SCENARIOS_KEY = 'vugge.scenarios.v1';
export const MAX_SCENARIOS = 10;
export const LETTERS = 'ABCDEFGHIJ';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isAmount = (n) => typeof n === 'number' && Number.isFinite(n);
const isSummary = (s) => s === null || (isObject(s) && isAmount(s.gross) && isAmount(s.net));

// An item as saved, or null when it is broken or no longer a valid scenario.
function clean(item) {
  if (!isObject(item) || typeof item.id !== 'string' || !/^[A-Za-z0-9-]{1,40}$/.test(item.id)) return null;
  if (typeof item.letter !== 'string' || item.letter.length !== 1 || !LETTERS.includes(item.letter)) return null;
  if (typeof item.savedAt !== 'string' || Number.isNaN(Date.parse(item.savedAt))) return null;
  const scenario = item.scenario;
  const unavailable = validate(scenario).ok && scenario.country === scenario.answers.country
    && !isAvailableCountry(scenario.country) && isComplete({ ...scenario.answers, country: 'NO' });
  if (!unavailable && !checkScenario(scenario).ok) return null;
  const summary = isSummary(item.summary ?? null) ? item.summary ?? null : null;
  return { id: item.id, letter: item.letter, savedAt: item.savedAt, scenario: item.scenario, summary };
}

// The scenario list on a Storage (localStorage in the app; anything with getItem, setItem and
// removeItem in tests). Every read goes to the storage, so two tabs see the same list.
export function scenarioStore(storage) {
  const area = () => storage ?? globalThis.localStorage;
  function list() {
    let saved;
    try {
      saved = JSON.parse(area().getItem(SCENARIOS_KEY));
    } catch {
      return [];
    }
    if (!isObject(saved) || saved.version !== 1 || !Array.isArray(saved.items)) return [];
    const out = [];
    const letters = new Set();
    const ids = new Set();
    for (const raw of saved.items) {
      const item = clean(raw);
      if (!item || letters.has(item.letter) || ids.has(item.id)) continue;
      letters.add(item.letter);
      ids.add(item.id);
      out.push(item);
      if (out.length === MAX_SCENARIOS) break;
    }
    return out;
  }

  function write(items) {
    try {
      if (items.length === 0) area().removeItem(SCENARIOS_KEY);
      else area().setItem(SCENARIOS_KEY, JSON.stringify({ version: 1, items }));
      return true;
    } catch {
      return false;
    }
  }

  return {
    list,
    get: (id) => list().find((item) => item.id === id) ?? null,
    // Saves a scenario with the first free letter. Returns { ok, item } or { ok: false, reason }
    // with reason 'full' (ten already), 'invalid' or 'storage' (storage full or blocked).
    add(scenario, summary = null, now = new Date()) {
      if (!checkScenario(scenario).ok) return { ok: false, reason: 'invalid' };
      const items = list();
      if (items.length >= MAX_SCENARIOS) return { ok: false, reason: 'full' };
      const used = new Set(items.map((item) => item.letter));
      const letter = [...LETTERS].find((l) => !used.has(l));
      const savedAt = now.toISOString();
      const item = { id: `${letter}-${now.getTime().toString(36)}`, letter, savedAt, scenario, summary: isSummary(summary) ? summary : null };
      const next = [...items, item].sort((a, b) => LETTERS.indexOf(a.letter) - LETTERS.indexOf(b.letter));
      return write(next) ? { ok: true, item } : { ok: false, reason: 'storage' };
    },
    remove(id) {
      const items = list();
      const next = items.filter((item) => item.id !== id);
      return next.length !== items.length && write(next);
    },
    clear: () => write([]),
  };
}
