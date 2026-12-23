// What the app remembers on this device: the answers, the language, the theme and the slider.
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
      // The country question now comes first, so every saved step moves one on.
      for (const key of ['step', 'reached']) if (Number.isInteger(saved[key])) saved[key] += 1;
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

export const state = { answers: defaultAnswers(), step: 0, reached: 0, done: false, language: 'nb', theme: 'dark', weight: 50, kindergarten: null, ...read() };
// Answers saved by an earlier version get the defaults for questions added since.
{
  const fresh = defaultAnswers();
  state.answers = { ...fresh, ...state.answers, p0: { ...fresh.p0, ...state.answers.p0 }, p1: { ...fresh.p1, ...state.answers.p1 } };
  if (!isCountry(state.answers.country)) state.answers.country = DEFAULT_COUNTRY;
}

// Only for this visit: the questions were just finished, so the pot celebrates once.
export const session = { celebrate: false };

export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch { /* storage full or blocked: the app still works for this visit */ }
}

export function reset() {
  Object.assign(state, { answers: defaultAnswers(), step: 0, reached: 0, done: false, kindergarten: null });
  save();
}
