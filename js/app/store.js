// What the app remembers on this device: the answers, the language, the theme and the slider.
// Nothing here is sent anywhere.
import { defaultAnswers } from './model.js';

const KEY = 'fibr0.state.v1';

function read() {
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
