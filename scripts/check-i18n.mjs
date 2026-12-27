// Checks the translation files: every language has the same keys and the same placeholders,
// every key the app code asks for exists, and every code the engine can produce has a text.
import { readFile, readdir } from 'node:fs/promises';
import { LANGUAGES } from '../js/app/i18n.js';
import { loadAllCountries } from '../js/engine/countries.js';

const COUNTRIES = await loadAllCountries();

const root = new URL('../', import.meta.url);
const read = async (path) => readFile(new URL(path, root), 'utf8');
const texts = Object.fromEntries(await Promise.all(LANGUAGES.map(async (l) => [l, JSON.parse(await read(`data/i18n/${l}.json`))])));
const nb = texts.nb;
const problems = [];

const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
for (const lang of LANGUAGES.filter((l) => l !== 'nb')) {
  const other = texts[lang];
  for (const key of Object.keys(nb)) if (!(key in other)) problems.push(`${lang} is missing ${key}`);
  for (const key of Object.keys(other)) if (!(key in nb)) problems.push(`nb is missing ${key} (found in ${lang})`);
  for (const key of Object.keys(nb)) {
    if (key in other && placeholders(nb[key]) !== placeholders(other[key])) problems.push(`${key}: placeholders differ between nb and ${lang}`);
    if (key in other && typeof other[key] === 'string' && other[key].trim() === '' && nb[key].trim() !== '') problems.push(`${lang} has an empty text for ${key}`);
  }
}

// Letters lost to a wrong file encoding: "Forel?pig", "P? veikartet", or the replacement character.
for (const lang of LANGUAGES) {
  for (const [key, text] of Object.entries(texts[lang])) {
    if (typeof text === 'string' && (/\uFFFD|\p{L}\?(?:\p{L}|\s\p{Ll})/u.test(text) || /Ã[\u0080-\u00BF]/u.test(text))) problems.push(`${lang} ${key} has a damaged letter: ${text}`);
  }
}

async function files(dir) {
  const out = [];
  for (const entry of await readdir(new URL(dir, root), { withFileTypes: true })) {
    if (entry.isDirectory()) out.push(...await files(`${dir}${entry.name}/`));
    else if (entry.name.endsWith('.js')) out.push(`${dir}${entry.name}`);
  }
  return out;
}

// Keys written out in full in the app code: t('some.key').
const need = (key, where) => { if (!(key in nb)) problems.push(`${where} uses ${key}, which has no text`); };
for (const file of await files('js/app/')) {
  const source = await read(file);
  for (const m of source.matchAll(/\bt\('([A-Za-z0-9.]+)'/g)) need(m[1], file);
  for (const m of source.matchAll(/'((?:nav|plan|timeline)\.[A-Za-z.]+)'/g)) need(m[1], file);
}

// Keys built from codes. Each list is read from the code that produces the codes (the
// Norwegian pack in js/engine/no/).
const engine = Object.fromEntries(await Promise.all((await files('js/engine/no/')).map(async (f) => [f.split('/').at(-1), await read(f)])));
const all = (source, pattern) => [...new Set([...source.matchAll(pattern)].map((m) => m[1]))];
const groups = {
  violation: [...all(engine['validate.js'], /(?:add|addOnce)\(\s*'([A-Za-z]+)'/g), ...all(engine['validate.js'], /code: '([A-Za-z]+)'/g),
    ...all(engine['validate.js'], /[?:] '((?:holiday|mother)[A-Za-z]+)'/g)],
  warning: [...all(engine['quota.js'], /code: '([A-Za-z]+)'/g), ...all(engine['entitlement.js'], /code: '([A-Za-z]+)'/g), ...all(engine['basis.js'], /code: '([A-Za-z]+)'/g)],
  note: [...all(engine['basis.js'], /notes\.push\('([A-Za-z]+)'/g), ...all(engine['pay.js'], /notes\.add\('([A-Za-z]+)'/g)],
  todo: all(engine['explain.js'], /todo\('([A-Za-z]+)'/g),
  case: all(engine['entitlement.js'], /'(bothEntitled|onlyMother|onlyPartner|soleMother|solePartner|none|unsupported)'/g),
  unsupported: all(engine['entitlement.js'], /reason: '([A-Za-z]+)'/g),
  label: all(engine['optimize.js'], /add\('([A-Za-z]+)'/g),
  bucket: all(engine['quota.js'], /\sadd\('([A-Za-z]+)'/g),
  rulefile: all(engine['index.js'], /'(foreldrepenger|uttak|beregning|permisjon|grunnbelop|kontantstotte|barnehage|holidays|tax|stotte)'/g),
  role: all(engine['household.js'], /'(mother|father|coMother)'/g),
};
for (const [prefix, codes] of Object.entries(groups)) {
  if (codes.length === 0) problems.push(`found no codes for ${prefix}: the pattern in this script no longer matches the engine`);
  for (const code of codes) need(`${prefix}.${code}`, 'engine');
}

// The questions: every step, option and field the model can produce.
const { steps, defaultAnswers, WORK } = await import('../js/app/model.js');
const variants = [];
for (const eventType of ['birth', 'adoption']) {
  for (const householdType of ['twoParents', 'single']) {
    for (const work of WORK) {
      const a = defaultAnswers();
      Object.assign(a, { eventType, householdType, born: true, barnehageMode: 'month' });
      Object.assign(a.p0, { work, returnMode: 'date', months: 3 });
      Object.assign(a.p1, { work, returnMode: 'date' });
      variants.push(a);
      variants.push({ ...a, p0: { ...a.p0, role: 'father' } });
    }
  }
}
for (const a of variants) {
  for (const step of steps(a)) {
    need(`step.${step.id}.title`, 'model');
    for (const field of step.fields) {
      const key = field.path.replace(/^p[01]\./, '');
      if (field.type === 'choice') for (const value of field.values) need(`opt.${key}.${value}`, 'model');
      else need(`field.${key}`, 'model');
      if (field.disabled?.length) need(`opt.${key}.soon`, 'model');
    }
  }
}

// The rules view: every name, fixed value and unit in the rule data of every registered country
// has a text.
for (const { code, ruleFiles } of Object.values(COUNTRIES)) for (const name of ruleFiles) {
  const entry = `${code}/${name}.json`;
  const data = JSON.parse(await read(`data/rules/${entry}`));
  const walk = (value) => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') for (const [key, part] of Object.entries(value)) { need(`rv.${key}`, entry); walk(part); }
    else if (typeof value === 'string' && !/^\d{2}-\d{2}$/.test(value)) need(`rv.${value}`, entry);
  };
  for (const rule of data.rules ?? []) {
    for (const version of rule.versions) {
      walk(version.value);
      if (!['table', 'list', 'boolean', 'code'].includes(version.unit)) need(`rv.unit.${version.unit}`, entry);
    }
  }
}

if (problems.length) {
  console.error([...new Set(problems)].join('\n'));
  process.exit(1);
}
const listed = `${LANGUAGES.slice(0, -1).join(', ')} and ${LANGUAGES.at(-1)}`;
console.log(`${listed} have identical key sets (${Object.keys(nb).length} keys); every key the app uses has a text`);
