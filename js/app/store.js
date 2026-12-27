// What the app remembers on this device: the answers, the language, the theme, the slider and the
// plan on show.
// Nothing here is sent anywhere.
import { defaultAnswers } from './model.js';
import { isCountry, DEFAULT_COUNTRY } from '../engine/countries.js';

export const KEY = 'vugge.state.v1';
// The key used before the app was called Vugge. Its state is moved to KEY once.
export const OLD_KEY = 'fibr0.state.v1';

function migrate() {
  try {
    if (localStorage.getItem(KEY) !== null) return;
    const old = localStorage.getItem(OLD_KEY);
    if (old === null) return;
    const saved = JSON.parse(old);
    if (saved && typeof saved === 'object' && saved.answers && typeof saved.answers === 'object') {
      saved.answers = { country: 'NO', ...saved.answers };
      // How far the questions had got, from the time they came one per screen, is not moved.
      for (const key of ['step', 'reached', 'done']) delete saved[key];
      localStorage.setItem(KEY, JSON.stringify(saved));
    }
    localStorage.removeItem(OLD_KEY);
  } catch { /* unreadable or blocked storage: start fresh */ }
}

function read() {
  migrate();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved && typeof saved === 'object' && saved.answers) return saved;
  } catch { /* unreadable or blocked storage: start fresh */ }
  return null;
}

// planIndex: the plan last looked at (its place on the frontier). ownId: the own plan on show
// (plans.js), or null. edits: plans changed by hand as an earlier version kept them,
// { key, plans: { index: plan } }; they are made into own plans once (the planner does that) and
// nothing writes them any more.
export const noEdits = () => ({ key: null, plans: {} });
export const state = { answers: defaultAnswers(), language: 'nb', theme: 'dark', weight: 50, kindergarten: null, planIndex: null, ownId: null, edits: noEdits(), ...read() };
// Answers saved by an earlier version get the defaults for questions added since.
{
  const fresh = defaultAnswers();
  state.answers = { ...fresh, ...state.answers, p0: { ...fresh.p0, ...state.answers.p0 }, p1: { ...fresh.p1, ...state.answers.p1 } };
  if (!isCountry(state.answers.country)) state.answers.country = DEFAULT_COUNTRY;
  // How far the questions had got, from the time they came one per screen, is no longer kept.
  for (const key of ['step', 'reached', 'done']) delete state[key];
  if (!(Number.isInteger(state.weight) && state.weight >= 0 && state.weight <= 100)) state.weight = 50;
  if (!(Number.isInteger(state.planIndex) && state.planIndex >= 0)) state.planIndex = null;
  if (typeof state.ownId !== 'string') state.ownId = null;
  const e = state.edits;
  if (!(e && typeof e === 'object' && typeof e.key === 'string' && e.plans && typeof e.plans === 'object' && !Array.isArray(e.plans))) state.edits = noEdits();
}

export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch { /* storage full or blocked: the app still works for this visit */ }
}

export function reset() {
  Object.assign(state, { answers: defaultAnswers(), kindergarten: null, planIndex: null, ownId: null, edits: noEdits() });
  save();
}
