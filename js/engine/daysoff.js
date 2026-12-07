// Counts the time at home under a plan, in weekdays, over [from, to] (inclusive).
// A graded day counts by the share the parent is away from work.

import { SEGMENT_TYPES, PLAN_PARENTS, timeline } from './plan.js';
import { isBenefitDay } from './dates.js';

const { benefit, holiday, unpaidLeave, careLeave } = SEGMENT_TYPES;

export function countDaysOff(plan, ctx, { from, to }) {
  const days = timeline(plan, from, to);
  const parents = {};
  for (const parent of PLAN_PARENTS) {
    if (ctx.people[parent]) parents[parent] = { paidByNav: 0, holiday: 0, unpaid: 0, careLeave: 0, publicHolidays: 0, total: 0 };
  }
  let bothHome = 0;
  let someoneHome = 0;

  for (let i = 0; i < days.dates.length; i += 1) {
    const date = days.dates[i];
    if (!isBenefitDay(date)) continue;
    const redDay = ctx.isPublicHoliday(date);
    const away = {};
    for (const parent of Object.keys(parents)) {
      const seg = days[parent][i];
      const p = parents[parent];
      let share = 0;
      if (!seg) {
        // A public holiday on a working day is a day off without using anything.
        if (redDay) { p.publicHolidays += 1; share = 1; }
      } else if (seg.type === benefit) {
        share = seg.benefitPercent / 100;
        p.paidByNav += share;
        // On a graded day that is a public holiday, the working part is off too.
        if (redDay && share < 1) { p.publicHolidays += 1 - share; share = 1; }
      } else if (seg.type === holiday) {
        share = 1;
        if (redDay) p.publicHolidays += 1; else p.holiday += 1;
      } else if (seg.type === unpaidLeave) { share = 1; p.unpaid += 1; }
      else if (seg.type === careLeave) { share = 1; p.careLeave += 1; }
      p.total += share;
      away[parent] = share;
    }
    const shares = Object.values(away);
    if (shares.length === 2) bothHome += Math.min(shares[0], shares[1]);
    someoneHome += Math.max(0, ...shares);
  }

  const round = (n) => Math.round(n * 100) / 100;
  for (const p of Object.values(parents)) for (const k of Object.keys(p)) p[k] = round(p[k]);
  const household = round(Object.values(parents).reduce((s, p) => s + p.total, 0));
  return {
    from,
    to,
    parents,
    // Sum over the parents: a day with both at home counts twice.
    householdDays: household,
    // Weekdays on which at least one parent is at home, and on which both are.
    daysWithSomeoneHome: round(someoneHome),
    daysWithBothHome: round(bothHome),
  };
}
