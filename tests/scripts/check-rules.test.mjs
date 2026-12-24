import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { auditRules, unstatedValues } from '../../scripts/check-rules.mjs';
import { htmlToText, loadAllVersions } from '../../scripts/lib/rule-files.mjs';

const config = JSON.parse(await readFile(new URL('../../data/rules/no/bounds.json', import.meta.url), 'utf8'));
const sourceUrl = 'https://www.nav.no/grunnbelopet';
const grant = {
  ruleId: 'grunnbelop.amount',
  version: { value: 136549, validFrom: '2026-05-01', unit: 'NOK', sourceUrl },
};
const page = (html) => ({ ok: true, text: htmlToText(html) });
const one = async (result) => (await auditRules([grant], { 'grunnbelop.amount@2026-05-01': config['grunnbelop.amount@2026-05-01'] }, async () => result))[0];

test('reads the rate and effective date without changing stored rules', async () => {
  const unchanged = await one(page('<p>Grunnbeløpet (G) per 1. mai 2026 er <strong>136&nbsp;549</strong> kroner.</p>'));
  assert.equal(unchanged.status, 'unchanged');
  const changed = await one(page('<p>Grunnbeløpet (G) per 1. mai 2027 er <strong>143 000</strong> kroner.</p>'));
  assert.equal(changed.status, 'needs-review');
  assert.match(changed.reason, /approval required/);
  assert.equal(changed.proposed, 143000);
  assert.equal(changed.effective, '2027-05-01');
  assert.equal(changed.version.value, 136549);
});

test('flags unsafe values, missing units, ambiguous matches and unavailable sources', async () => {
  const outOfBounds = await one(page('<p>Grunnbeløpet (G) per 1. mai 2027 er 200 000 kroner.</p>'));
  assert.match(outOfBounds.reason, /outside sanity bounds/);
  const newLayout = await one(page('<table><tr><th>2027</th><td>145 000</td></tr></table>'));
  const ambiguous = await one(page('<p>Grunnbeløpet (G) per 1. mai 2026 er 136 549 kroner.</p><p>Grunnbeløpet (G) per 1. mai 2027 er 140 000 kroner.</p>'));
  assert.ok([newLayout, ambiguous].every((r) => r.status === 'needs-review' && r.proposed === undefined));
  assert.equal((await one({ ok: false, error: 'HTTP 403' })).reason, 'HTTP 403');
});

test('reuses each source request and distinguishes quotes from numeric validation', async () => {
  const quote = (sourceQuote) => ({
    ruleId: 'rule.quote', version: { sourceUrl, sourceQuote, validFrom: null },
  });
  let requests = 0;
  const rows = await auditRules([quote('existing [...] sentence'), quote('changed sentence')], {}, async () => {
    requests++;
    return page('<p>An existing useful sentence</p>');
  });
  assert.equal(requests, 1);
  assert.deepEqual(rows.map((r) => r.status), ['quote-present', 'needs-review']);
});

const { rules: quoted } = JSON.parse(await readFile(new URL('../../data/rules/no/quoted-values.json', import.meta.url), 'utf8'));

test('every stored number of the important rules is written in its source quote', async () => {
  const versions = (await loadAllVersions('no')).filter((e) => e.ruleId in quoted);
  assert.deepEqual(Object.keys(quoted).filter((id) => !versions.some((e) => e.ruleId === id)), []);
  for (const { ruleId, version } of versions) {
    assert.deepEqual(unstatedValues(version.value, version.sourceQuote, quoted[ruleId]), [], `${ruleId}@${version.validFrom}`);
  }
});

test('a number is matched as written in Norwegian, not inside another number', () => {
  assert.deepEqual(unstatedValues({ a: 92648, b: 10.2, c: 4 }, 'Du får 92 648 kroner, 10,2 prosent og 4,0 pst.'), []);
  assert.deepEqual(unstatedValues({ a: 75, b: 2.5, c: 648 }, 'Det er 1 075 dager, 12,5 prosent og 92 648 kroner.'), ['a', 'b', 'c']);
  assert.deepEqual(unstatedValues(80, '16 uker', { stated: { '': '16 uker' } }), []);
  assert.deepEqual(unstatedValues({ weeks: 6 }, 'nothing', { notInQuote: { weeks: 'Stated on another official page.' } }), []);
});

test('a listed rule whose quote no longer states the stored number is flagged for review', async () => {
  const rule = (value) => ({ ruleId: 'rule.days', version: { value, sourceUrl, sourceQuote: 'Kvoten er 75 stønadsdager.', validFrom: null } });
  const run = (value) => auditRules([rule(value)], {}, async () => page('<p>Kvoten er 75 stønadsdager.</p>'), { 'rule.days': {} });
  assert.equal((await run(75))[0].status, 'values-in-quote');
  const wrong = (await run(80))[0];
  assert.equal(wrong.status, 'needs-review');
  assert.match(wrong.reason, /not stated in the source quote/);
  await assert.rejects(auditRules([], {}, async () => page(''), { 'rule.unknown': {} }), /quoted-values\.json/);
});
