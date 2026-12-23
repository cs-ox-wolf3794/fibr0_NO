// Checks that every rule value of every registered country is backed by an official source.
//   --offline  every version has an allowed sourceUrl, a quote and a checkedOn date (default)
//   --links    also request every source URL and report the ones that do not answer 200
//   --quotes   also check that each sourceQuote appears in the text of its page
// Exits non-zero when anything fails.
import { COUNTRY_CODES, loadAllVersions, publisherOf, htmlToText, normaliseText } from './lib/rule-files.mjs';

const args = new Set(process.argv.slice(2));
const wantLinks = args.has('--links') || args.has('--quotes');
const wantQuotes = args.has('--quotes');

const versions = (await Promise.all(COUNTRY_CODES.map((code) => loadAllVersions(code)))).flat();
let failed = false;

// --- offline -----------------------------------------------------------------------------
const unsourced = [];
for (const { country, file, ruleId, version: v } of versions) {
  const why = [];
  if (!v.sourceUrl || !publisherOf(v.sourceUrl, country)) why.push('sourceUrl missing or not an official domain');
  if (!v.sourceQuote || v.sourceQuote.trim().length < 10) why.push('sourceQuote missing');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.checkedOn ?? '')) why.push('checkedOn missing');
  if (why.length) unsourced.push(`${file} ${ruleId}: ${why.join('; ')}`);
}
if (unsourced.length) {
  failed = true;
  console.error(unsourced.join('\n'));
}
console.log(`${versions.length} rule values checked, ${unsourced.length} rules without source`);

// --- online ------------------------------------------------------------------------------
async function fetchPage(url) {
  const pageUrl = url.split('#')[0];
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const res = await fetch(pageUrl, {
        redirect: 'follow',
        headers: { 'User-Agent': 'vugge-rules-check/1.0', 'Accept-Language': 'nb,no;q=0.9' },
        signal: AbortSignal.timeout(30_000),
      });
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      return { status: res.status, text: res.ok ? htmlToText(await res.text()) : '' };
    } catch (err) {
      if (attempt === 3) return { status: 0, text: '', error: err.message };
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

if (wantLinks) {
  const byUrl = new Map();
  for (const entry of versions) {
    const key = entry.version.sourceUrl.split('#')[0];
    if (!byUrl.has(key)) byUrl.set(key, []);
    byUrl.get(key).push(entry);
  }

  const dead = [];
  const missingQuotes = [];
  for (const [url, entries] of byUrl) {
    const page = await fetchPage(url);
    if (page.status !== 200) {
      dead.push(`${url} -> ${page.status || page.error} (used by ${entries.map((e) => e.ruleId).join(', ')})`);
    } else if (wantQuotes) {
      for (const { ruleId, version } of entries) {
        // A quote may be given in parts separated by " [...] "; every part must be on the page.
        const parts = version.sourceQuote.split(/\s*\[(?:\.\.\.|…)\]\s*/).map(normaliseText).filter(Boolean);
        const absent = parts.filter((p) => !page.text.includes(p));
        if (absent.length) missingQuotes.push(`${ruleId} @ ${url}\n    not on page: "${absent[0].slice(0, 140)}"`);
      }
    }
    await new Promise((r) => setTimeout(r, 400)); // be gentle with the source sites
  }

  if (dead.length) {
    failed = true;
    console.error(dead.join('\n'));
  }
  console.log(`${byUrl.size} source pages requested, ${dead.length} dead links`);

  if (wantQuotes) {
    if (missingQuotes.length) {
      failed = true;
      console.error(missingQuotes.join('\n'));
    }
    console.log(`${missingQuotes.length} quotes not found on their page`);
  }
}

process.exit(failed ? 1 : 0);
