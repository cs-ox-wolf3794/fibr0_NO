// Counts the time at home under a Finnish plan, in working days (Monday to Friday), over [from, to]
// (inclusive, inside the context's planning window). A partial-allowance day counts by half.
// Same result shape as the Norwegian countDaysOff; paidByNav counts days on Kela's allowance.

import { SEGMENT_TYPES, PLAN_PARENTS, layout } from './plan.js';

const { benefit, holiday, careLeave } = SEGMENT_TYPES;

export function countDaysOff(plan, ctx, { from, to } = ctx.window) {
  const cal = ctx.cal;
  const i0 = cal.idx(from);
  const i1 = cal.idx(to);
  if (i0 < 0 || i1 < 0) throw new Error(`${from} to ${to} is outside the planning window ${cal.from} to ${cal.to}`);
  const lanes = layout(plan, cal);
  const names = PLAN_PARENTS.filter((p) => ctx.people[p]);
  const parents = {};
  // The span of each parent's plan: public holidays inside it are days at home because of the plan.
  const span = {};
  for (const parent of names) {
    parents[parent] = { paidByNav: 0, holiday: 0, unpaid: 0, careLeave: 0, publicHolidays: 0, publicHolidaysInLeave: 0, total: 0 };
    const own = plan.segments.filter((s) => s.parent === parent);
    span[parent] = own.length
      ? { from: own.reduce((a, s) => (s.from < a ? s.from : a), own[0].from), to: own.reduce((a, s) => (s.to > a ? s.to : a), own[0].to) }
      : null;
  }
  let bothHome = 0;
  let someoneHome = 0;

  for (let i = i0; i <= i1; i += 1) {
    if (!cal.work[i]) continue;
    const redDay = cal.red[i] === 1;
    let low = 1;
    let high = 0;
    for (const parent of names) {
      const seg = lanes[parent][i];
      const p = parents[parent];
      const before = p.publicHolidays;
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
      } else if (seg.type === careLeave) { share = 1; p.careLeave += 1; }
      p.total += share;
      if (p.publicHolidays > before && span[parent] && cal.dates[i] >= span[parent].from && cal.dates[i] <= span[parent].to) {
        p.publicHolidaysInLeave += p.publicHolidays - before;
      }
      if (share < low) low = share;
      if (share > high) high = share;
    }
    if (names.length === 2) bothHome += low;
    someoneHome += high;
  }

  const round = (n) => Math.round(n * 100) / 100;
  for (const p of Object.values(parents)) for (const k of Object.keys(p)) p[k] = round(p[k]);
  return {
    from,
    to,
    parents,
    // Weekdays at home because of the plan, summed over the parents: everything except public
    // holidays that fall outside a parent's leave (those are days off with any plan).
    planDays: round(Object.values(parents).reduce((s, p) => s + p.total - p.publicHolidays + p.publicHolidaysInLeave, 0)),
    // Sum over the parents: a day with both at home counts twice.
    householdDays: round(Object.values(parents).reduce((s, p) => s + p.total, 0)),
    // Weekdays on which at least one parent is at home, and on which both are.
    daysWithSomeoneHome: round(someoneHome),
    daysWithBothHome: round(bothHome),
  };
}
