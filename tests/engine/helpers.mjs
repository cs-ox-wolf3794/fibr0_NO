// Shared test helpers: load the real rule data and build household fixtures.
import { readFile } from 'node:fs/promises';
import { loadCountryRules } from '../../js/engine/countries.js';

// The rules of a registered country (default Norway), read from data/rules/<code>/.
export const loadTestRules = async (country = 'NO') =>
  (await loadCountryRules(country, async (path) => JSON.parse(await readFile(new URL(`../../${path}`, import.meta.url), 'utf8')))).rules;

export const G_2026 = 136549; // nav.no/grunnbelopet, from 1 May 2026

export const employee = (annual, extra = {}) => ({
  role: 'mother', monthsWithIncomeLast10: 10, income: { employee: annual }, ...extra,
});

// A two-parent birth with both parents employed, due 10 March 2027. Override any part.
export function household({ event = {}, mother = {}, partner = {}, ...rest } = {}) {
  return {
    event: { type: 'birth', dueDate: '2027-03-10', children: 1, ...event },
    householdType: 'twoParents',
    parents: [
      { role: 'mother', monthsWithIncomeLast10: 10, income: { employee: 600_000 }, ...mother },
      { role: 'father', monthsWithIncomeLast10: 10, income: { employee: 650_000 }, ...partner },
    ],
    ...rest,
  };
}

export const single = (parent, event = {}) => ({
  event: { type: 'birth', dueDate: '2027-03-10', children: 1, ...event },
  householdType: 'single',
  parents: [{ monthsWithIncomeLast10: 10, income: { employee: 500_000 }, ...parent }],
});

export const notEarned = { monthsWithIncomeLast10: 2, income: { employee: 40_000 } };

export const bucketDays = (quota) => Object.fromEntries(quota.buckets.map((b) => [b.id, b.days]));

// --- plan building -----------------------------------------------------------------------
import { addDays as _addDays, addBenefitDays as _addBenefitDays, isBenefitDay as _isBenefitDay } from '../../js/engine/core/dates.js';

// A benefit segment of `days` weekdays starting at `from` (graded segments stretch accordingly).
export function benefitSeg(parent, bucket, from, days, benefitPercent = 100) {
  const weekdays = Math.round(days * 100 / benefitPercent);
  return { parent, type: 'benefit', bucket, benefitPercent, from, to: _addDays(_addBenefitDays(from, weekdays), -1) };
}
export const other = (parent, type, from, weekdays) => ({ parent, type, from, to: _addDays(_addBenefitDays(from, weekdays), -1) });
// The first weekday after a segment.
export function after(seg) {
  let d = _addDays(seg.to, 1);
  while (!_isBenefitDay(d)) d = _addDays(d, 1);
  return d;
}

// The plain plan for the default household (due Wednesday 10 March 2027): the mother takes the
// three weeks before, her quota and the whole shared period; the partner then takes the quota.
export function standardPlan(rate = 'full') {
  const q = rate === 'full' ? { quota: 75, shared: 80 } : { quota: 95, shared: 101 };
  const before = benefitSeg('mother', 'beforeBirth', '2027-02-17', 15);
  const mq = benefitSeg('mother', 'motherQuota', '2027-03-10', q.quota);
  const sh = benefitSeg('mother', 'shared', after(mq), q.shared);
  const pq = benefitSeg('partner', 'partnerQuota', after(sh), q.quota);
  return { rate, segments: [before, mq, sh, pq] };
}
