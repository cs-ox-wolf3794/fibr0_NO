// Shared helpers for scripts that read the rule files in data/rules.
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const RULES_DIR = join(ROOT, 'data', 'rules');

// Files in data/rules that are not rule files (they have their own schema).
export const NON_RULE_FILES = new Set(['sources.json', 'bounds.json']);

export const ALLOWED_HOSTS = {
  'nav.no': 'NAV',
  'lovdata.no': 'Lovdata',
  'skatteetaten.no': 'Skatteetaten',
  'regjeringen.no': 'Regjeringen',
  'udir.no': 'Udir',
  'stortinget.no': 'Stortinget',
};

export function publisherOf(url) {
  let host;
  try {
    host = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
  return ALLOWED_HOSTS[host] ?? null;
}

export async function loadRuleFiles() {
  const names = (await readdir(RULES_DIR)).filter((f) => f.endsWith('.json') && !NON_RULE_FILES.has(f)).sort();
  const files = [];
  for (const name of names) {
    files.push({ name, data: JSON.parse(await readFile(join(RULES_DIR, name), 'utf8')) });
  }
  return files;
}

// Flat list of every version of every rule: { file, ruleId, version }.
export async function loadAllVersions() {
  const out = [];
  for (const { name, data } of await loadRuleFiles()) {
    for (const rule of data.rules ?? []) {
      for (const version of rule.versions ?? []) out.push({ file: name, ruleId: rule.id, version });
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
