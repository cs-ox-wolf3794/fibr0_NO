// Translations. Text lives in data/i18n/<language>.json; a missing key shows up as
// [missing:key] so that tests can find it.

export const LANGUAGES = ['nb', 'en', 'fi', 'sv'];
const dictionaries = {};
let current = 'nb';

export async function setLanguage(language) {
  const lang = LANGUAGES.includes(language) ? language : 'nb';
  if (!dictionaries[lang]) {
    const response = await fetch(new URL(`../../data/i18n/${lang}.json`, import.meta.url));
    if (!response.ok) throw new Error(`Could not load language ${lang}`);
    dictionaries[lang] = await response.json();
  }
  current = lang;
  document.documentElement.lang = lang;
}

export const language = () => current;
// Sentences that start with a role ("mor", "the mother") get a capital letter.
export const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);
export const hasText = (key) => Object.hasOwn(dictionaries[current] ?? {}, key);

export function t(key, vars) {
  const text = dictionaries[current]?.[key];
  if (text === undefined) return `[missing:${key}]`;
  return text.replace(/\{(\w+)\}/g, (match, name) => (vars && vars[name] !== undefined ? String(vars[name]) : match));
}

// For codes that come from the engine: a specific text if there is one, otherwise a general one.
export const tCode = (prefix, code, vars) => (hasText(`${prefix}.${code}`) ? t(`${prefix}.${code}`, vars) : t(`${prefix}.other`, { ...vars, code }));
