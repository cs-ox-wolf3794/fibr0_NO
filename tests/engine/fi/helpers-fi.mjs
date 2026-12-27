// Finnish test helpers: household fixtures and plan segments counted in payment days.
import { loadTestRules } from '../helpers.mjs';
import { loadCountry } from '../../../js/engine/countries.js';

export const FI = await loadCountry('FI');
export const loadFiRules = () => loadTestRules('FI');

// A two-parent birth due Wednesday 10 March 2027; the mother earns 42 000 EUR, the father 48 000.
export function fiHousehold({ event = {}, mother = {}, partner = {}, ...rest } = {}) {
  return {
    country: 'FI',
    event: { type: 'birth', dueDate: '2027-03-10', children: 1, ...event },
    householdType: 'twoParents',
    parents: [
      { role: 'mother', income: { employee: 42_000 }, ...mother },
      { role: 'father', income: { employee: 48_000 }, ...partner },
    ],
    ...rest,
  };
}

export const fiSingle = (parent, event = {}) => ({
  country: 'FI',
  event: { type: 'birth', dueDate: '2027-03-10', children: 1, ...event },
  householdType: 'single',
  parents: [{ income: { employee: 30_000 }, ...parent }],
});

// The date of the n-th payment day (Monday to Saturday, not a public holiday) counted from `from`.
export function nthPaymentDay(ctx, from, n) {
  const { cal } = ctx;
  const i = cal.lastOfPayDays(cal.idx(from), n);
  if (i < 0) throw new Error(`calendar ends before ${n} payment days from ${from}`);
  return cal.dates[i];
}
// The first payment day after a date.
export function nextPay(ctx, date) {
  const { cal } = ctx;
  return cal.dates[cal.payFrom(cal.idx(date) + 1)];
}

// A benefit segment using `days` allowance days from `from` (a 50 % segment stretches to twice the payment days).
export function seg(ctx, parent, bucket, from, days, benefitPercent = 100) {
  return { parent, type: 'benefit', bucket, benefitPercent, from, to: nthPaymentDay(ctx, from, Math.round(days * 100 / benefitPercent)) };
}
export const other = (ctx, parent, type, from, payDays) => ({ parent, type, from, to: nthPaymentDay(ctx, from, payDays) });

// Pregnancy allowance from its earliest start, then the mother's own 160 days; returns the segments.
export function motherRun(ctx, shareDays = 160) {
  const pregnancy = seg(ctx, 'mother', 'pregnancy', ctx.marks.earliestStart, 40);
  const own = seg(ctx, 'mother', 'motherShare', nextPay(ctx, pregnancy.to), shareDays);
  return [pregnancy, own];
}
