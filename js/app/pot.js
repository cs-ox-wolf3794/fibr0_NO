// What is in the pot of days: the days NAV gives, and the extra days a plan adds to them.
// No DOM here, so the counting can be tested on its own.
//
// "Extra" is counted strictly. A public holiday is extra only when pausing the benefit on it
// saved a benefit day; other public holidays inside the leave are days off with any plan.
import { countryPack, countryOf } from '../engine/countries.js';

export const EXTRA_KINDS = ['paused', 'holiday', 'careLeave', 'unpaid'];
const round = (n) => Math.round(n * 100) / 100;
const sum = (list) => round(list.reduce((a, b) => a + b, 0));

function pot(parents, shared = 0) {
  for (const p of parents) p.extra = sum(EXTRA_KINDS.map((kind) => p.extras[kind]));
  const extra = sum(parents.map((p) => p.extra));
  const base = sum([shared, ...parents.map((p) => p.nav + p.anyway)]);
  const unpaid = sum(parents.map((p) => p.extras.unpaid));
  return { parents, shared, base, extra, unpaid, total: round(base + extra) };
}

// The days of a finished plan. The total is the plan's time at home (daysOff.planDays).
export function planPot(plan, ctx, daysOff) {
  const paused = countryPack(countryOf(ctx.household)).pausedPublicHolidays(plan, ctx);
  return pot(Object.entries(daysOff.parents).map(([parent, d]) => ({
    parent,
    role: ctx.people[parent].role,
    nav: d.paidByNav,
    anyway: round(d.publicHolidaysInLeave - paused[parent].length),
    extras: { paused: paused[parent].length, holiday: d.holiday, careLeave: d.careLeave, unpaid: d.unpaid },
  })));
}
