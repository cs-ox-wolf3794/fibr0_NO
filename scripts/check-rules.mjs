import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isIsoDate } from '../js/engine/core/dates.js';
import { htmlToText, loadAllVersions, normaliseText, publisherOf, rulesDir } from './lib/rule-files.mjs';

const review = (reason, extra) => ({ status: 'needs-review', reason, ...extra });

// Every number in a stored value, with its path, for example { path: 'mother.full', value: 75 }.
export function numbersIn(value, path = '') {
  if (typeof value === 'number') return [{ path, value }];
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, part]) => numbersIn(part, path ? `${path}.${key}` : key));
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// How Norwegian sources write a number: 92 648, 10,2, and 4 or 4,0.
function written(n) {
  const [whole, decimals] = String(n).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const forms = decimals ? [`${grouped},${decimals}`] : [grouped, `${grouped},0`];
  return [...new Set([...forms, ...(decimals ? [] : [whole])])];
}

// Paths of the stored numbers that the quote does not state. `stated` gives the words a source
// uses instead of the number ("16 uker" for 80 days); `notInQuote` lists numbers deliberately
// not checked against this quote, each with the reason.
export function unstatedValues(value, quote, { stated = {}, notInQuote = {} } = {}) {
  const text = normaliseText(quote);
  return numbersIn(value).filter(({ path, value: n }) => {
    if (path in notInQuote) return false;
    if (path in stated) return ![].concat(stated[path]).some((words) => text.includes(normaliseText(words)));
    return !written(n).some((form) => new RegExp(`(?<![\\d,]|\\d )${escape(form)}(?!\\d|,\\d| \\d{3}(?!\\d))`, 'u').test(text));
  }).map(({ path }) => path || '(value)');
}

export function checkVersion(version, page, extractor, quoted) {
  if (!page.ok) return review(page.error);
  if (!extractor) {
    const quotes = version.sourceQuote.split(/\s*\[(?:\.\.\.|…)\]\s*/).map(normaliseText).filter(Boolean);
    if (!quotes.length || !quotes.every((q) => page.text.includes(q))) return review('Source quote no longer matches');
    if (!quoted) return { status: 'quote-present', reason: 'Source quote found; numeric extraction not configured' };
    const missing = unstatedValues(version.value, version.sourceQuote, quoted);
    return missing.length
      ? review(`Stored value not stated in the source quote (${missing.join(', ')})`)
      : { status: 'values-in-quote', reason: 'Source quote found and states every stored number' };
  }
  const { unit, pattern, minChangePercent, maxChangePercent } = extractor;
  if (unit !== version.unit || !Number.isFinite(version.value) || version.value <= 0 ||
      !Number.isFinite(minChangePercent) || !Number.isFinite(maxChangePercent) || minChangePercent > maxChangePercent) {
    return review('Invalid extractor unit or bounds');
  }
  const matches = [...page.text.matchAll(new RegExp(pattern, 'gu'))];
  const match = matches.length === 1 ? matches[0].groups : null;
  if (!match?.value) return review('Expected exactly one value with the configured unit');
  const proposed = Number(match.value.replaceAll(' ', '').replace(',', '.'));
  const effective = match.year ? `${match.year}-05-01` : version.validFrom;
  const extra = { proposed, effective };
  if (!Number.isFinite(proposed) || !isIsoDate(effective) || effective < version.validFrom) {
    return review('Invalid value or effective date', extra);
  }
  if (proposed === version.value && effective === version.validFrom) return { status: 'unchanged', reason: 'Value and date match' };
  const change = 100 * (proposed - version.value) / version.value;
  if (change < minChangePercent || change > maxChangePercent) return review('Change outside sanity bounds', extra);
  return review('Parsed change within bounds; maintainer approval required', extra);
}

async function fetchPage(source) {
  let url = new URL(source);
  for (let hop = 0; hop <= 3; hop++) {
    if (url.protocol !== 'https:' || !publisherOf(url.href, 'no')) return { ok: false, error: 'Non-official or non-HTTPS source' };
    try {
      const response = await fetch(url, {
        redirect: 'manual',
        headers: { 'User-Agent': 'vugge-rules-check/1.0', 'Accept-Language': 'nb,no;q=0.9' },
        signal: AbortSignal.timeout(15_000),
      });
      if (response.status >= 300 && response.status < 400 && response.headers.has('location')) {
        url = new URL(response.headers.get('location'), url);
        continue;
      }
      if (!response.ok) return { ok: false, error: `HTTP ${response.status}` };
      return { ok: true, text: htmlToText(await response.text()) };
    } catch (error) {
      return { ok: false, error: `Source request failed (${error.name})` };
    }
  }
  return { ok: false, error: 'Too many redirects' };
}

export async function auditRules(entries, extractors, loadPage, quoted = {}) {
  const pages = new Map();
  const unused = new Set(Object.keys(extractors));
  const unquoted = new Set(Object.keys(quoted));
  const results = [];
  for (const { ruleId, version } of entries) {
    const key = `${ruleId}@${version.validFrom}`;
    unused.delete(key);
    unquoted.delete(ruleId);
    const url = version.sourceUrl.split('#')[0];
    if (!pages.has(url)) pages.set(url, await loadPage(url));
    results.push({ ruleId, version, ...checkVersion(version, pages.get(url), extractors[key], quoted[ruleId]) });
  }
  if (unused.size) throw new Error(`Unknown rule or version in bounds.json: ${[...unused].join(', ')}`);
  if (unquoted.size) throw new Error(`Unknown rule in quoted-values.json: ${[...unquoted].join(', ')}`);
  return results;
}

function issueBody(rows) {
  const lines = rows.filter((r) => r.status === 'needs-review').map(({ ruleId, version, reason, effective, proposed }) =>
    `- ${ruleId} (${version.validFrom ?? 'open'}): ${reason}. Stored: ${JSON.stringify(version.value)} ${version.unit}.` +
    (proposed != null ? ` Parsed: ${proposed} ${version.unit}, effective ${effective}.` : '') + ` Source: ${version.sourceUrl}`);
  return lines.length ? [
    'Norway rule sources need review. The checker did not change any rule values or publish anything.',
    '', ...lines,
    '', 'Verify effective dates and the official text, then submit any correction through normal review and CI.',
  ].join('\n') : '';
}

async function main(args) {
  if (args.some((arg) => !['--dry-run', '--report'].includes(arg))) throw new Error('Use --dry-run or --report');
  const extractors = JSON.parse(await readFile(join(rulesDir('no'), 'bounds.json'), 'utf8'));
  const { rules: quoted } = JSON.parse(await readFile(join(rulesDir('no'), 'quoted-values.json'), 'utf8'));
  const results = await auditRules(await loadAllVersions('no'), extractors, async (url) => {
    const page = await fetchPage(url);
    await new Promise((resolve) => setTimeout(resolve, 400));
    return page;
  }, quoted);
  if (args.includes('--report')) {
    const report = issueBody(results);
    if (report) console.log(report);
  } else {
    console.table(results.map(({ ruleId, version, status, reason, proposed, effective }) => ({
      ruleId, from: version.validFrom, status, reason, stored: JSON.stringify(version.value), proposed, effective,
    })));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
