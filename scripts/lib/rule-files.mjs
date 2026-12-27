// Shared helpers for scripts that read the rule files in data/rules/<country>/.
// Only countries registered in js/engine/countries.js are processed; any other folder under
// data/rules (for example a pack still being written) is left alone.
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAllCountries } from '../../js/engine/countries.js';

const COUNTRIES = await loadAllCountries();

export const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const RULES_ROOT = join(ROOT, 'data', 'rules');

// Folder codes of the registered countries, for example ['no'].
export const COUNTRY_CODES = Object.values(COUNTRIES).map((c) => c.code);
export const rulesDir = (code) => join(RULES_ROOT, code);

// Files in a country's rule folder that are not rule files (they have their own schema).
export const NON_RULE_FILES = new Set(['sources.json', 'bounds.json', 'quoted-values.json']);

// Official publishers each country's rule values may be sourced from.
export const ALLOWED_HOSTS = {
  no: {
    'nav.no': 'NAV',
    'lovdata.no': 'Lovdata',
    'skatteetaten.no': 'Skatteetaten',
    'regjeringen.no': 'Regjeringen',
    'udir.no': 'Udir',
    'stortinget.no': 'Stortinget',
  },
  fi: {
    'kela.fi': 'Kela',
    'vero.fi': 'Vero',
    'tyosuojelu.fi': 'Työsuojelu',
    'stm.fi': 'STM',
    'okm.fi': 'OKM',
    'valtioneuvosto.fi': 'Valtioneuvosto',
    'kuntaliitto.fi': 'Kuntaliitto',
    'almanakka.helsinki.fi': 'Almanakka',
  },
};

export function publisherOf(url, code = 'no') {
  let host;
  try {
    host = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
  return ALLOWED_HOSTS[code]?.[host] ?? null;
}

export async function loadRuleFiles(code) {
  const dir = rulesDir(code);
  const names = (await readdir(dir)).filter((f) => f.endsWith('.json') && !NON_RULE_FILES.has(f)).sort();
  const files = [];
  for (const name of names) {
    files.push({ name, data: JSON.parse(await readFile(join(dir, name), 'utf8')) });
  }
  return files;
}

// Flat list of every version of every rule of one country: { country, file, ruleId, version }.
export async function loadAllVersions(code) {
  const out = [];
  for (const { name, data } of await loadRuleFiles(code)) {
    for (const rule of data.rules ?? []) {
      for (const version of rule.versions ?? []) out.push({ country: code, file: `${code}/${name}`, ruleId: rule.id, version });
    }
  }
  return out;
}
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', laquo: '«', raquo: '»', ndash: '–', mdash: '—', shy: '' };
// Named letters that Norwegian pages use; these are case-sensitive (&aring; and &Aring;).
const LETTERS = { aring: 'å', Aring: 'Å', oslash: 'ø', Oslash: 'Ø', aelig: 'æ', AElig: 'Æ', eacute: 'é', Eacute: 'É', egrave: 'è', ouml: 'ö', Ouml: 'Ö', auml: 'ä', Auml: 'Ä', uuml: 'ü', oacute: 'ó', ograve: 'ò', ocirc: 'ô', sect: '§' };

// Reduce an HTML page to comparable plain text.
export function htmlToText(html) {
  return normaliseText(
    html
      .replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
      .replace(/&([a-z]+);/gi, (m, n) => LETTERS[n] ?? ENTITIES[n.toLowerCase()] ?? m),
  );
}

// Make quotes and page text comparable: collapse whitespace, unify dashes and quote marks,
// drop soft hyphens, and ignore spaces around punctuation that tag stripping introduces.
export function normaliseText(s) {
  return s
    .replace(/[­​‌‍﻿]/g, '')
    .replace(/[   ]/g, ' ')
    .replace(/[‐-―−]/g, '-')
    .replace(/[«»“”„]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .replace(/ ([.,;:!?)])/g, '$1')
    .replace(/\( /g, '(')
    .trim()
    .toLowerCase();
}
