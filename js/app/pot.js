// What is in the pot of days: the days NAV gives, and the extra days a plan adds to them.
// No DOM here, so the counting can be tested on its own.
//
// "Extra" is counted strictly. A public holiday is extra only when pausing the benefit on it
// saved a benefit day; other public holidays inside the leave are days off with any plan.
import { pausedPublicHolidays } from '../engine/plan.js';
import { assessEntitlement } from '../engine/entitlement.js';
import { quotaFor } from '../engine/quota.js';
import { validateHousehold } from '../engine/household.js';
import { steps, toHousehold } from './model.js';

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
  const paused = pausedPublicHolidays(plan, ctx);
  return pot(Object.entries(daysOff.parents).map(([parent, d]) => ({
    parent,
    role: ctx.people[parent].role,
    nav: d.paidByNav,
    anyway: round(d.publicHolidaysInLeave - paused[parent].length),
    extras: { paused: paused[parent].length, holiday: d.holiday, careLeave: d.careLeave, unpaid: d.unpaid },
  })));
}

// Answers that are still blank get a stand-in, so that the rights settled so far can be counted.
function draft(a) {
  const d = structuredClone(a);
  if (!d.date) d.date = '2027-01-01';
  if (!d.birthDate) d.born = false;
  d.barnehageMode = 'unknown';
  for (const p of [d.p0, d.p1]) {
    p.returnMode = 'none';
    for (const key of ['employee', 'self0', 'self1', 'self2', 'freelance', 'benefit']) p[key] ??= 600_000;
  }
  return d;
}

// The days the household can plan with after the first `reached` questions. A part of the
// period enters the pot only when the questions that decide it have been answered.
export function collectedPot(a, reached, rules) {
  const single = a.householdType === 'single';
  const answered = new Set(steps(a).slice(0, reached).filter((s) => s.valid()).map((s) => `${s.parent ?? ''}:${s.id}`));
  const household = toHousehold(draft(a));
  const people = (single ? ['p0'] : ['p0', 'p1']).map((key, i) => {
    const role = household.parents[i].role;
    return { key, role, parent: role === 'mother' ? 'mother' : 'partner', stated: household.parents[i], nav: 0, anyway: 0, extras: { paused: 0, holiday: 0, careLeave: 0, unpaid: 0 } };
  });
  const finish = (shared) => pot(people.map(({ key, stated, ...p }) => p), shared);

  const dated = answered.has(a.eventType === 'birth' ? ':dueDate' : ':takeoverDate');
  if (!dated || !validateHousehold(household).ok) return finish(0);

  const rate = answered.has(':rate') && a.rate === 'reduced' ? 'reduced' : 'full';
  const quota = quotaFor(assessEntitlement(household, rules).case, household, rules, rate);
  const settled = (key) => answered.has(`${key}:months`) || (a[key].work === 'none' && answered.has(`${key}:work`));
  const daysOf = (owner) => sum(quota.buckets.filter((b) => b.owner === owner).map((b) => b.days));

  for (const p of people) {
    if (!settled(p.key)) continue;
    p.nav = daysOf(p.parent);
    if (p.nav > 0 && answered.has(`${p.key}:holiday`)) p.extras.holiday += p.stated.holidayDaysPerYear;
    if (p.nav > 0 && answered.has(`${p.key}:carryOver`)) p.extras.holiday += p.stated.holidayDaysCarriedOver;
    if (answered.has(`${p.key}:carePaid`)) p.extras.careLeave = rules.get('permisjon.careLeaveWeeks').value * 5;
  }
  return finish(people.every((p) => settled(p.key)) ? daysOf('either') : 0);
}

// The chapters of the questionnaire, each with how many of its questions are behind you.
export function chapters(list, step) {
  const out = [];
  list.forEach((s, i) => {
    const id = s.parent ?? (out.some((c) => c.id.startsWith('p')) ? 'choices' : 'child');
    let chapter = out.find((c) => c.id === id);
    if (!chapter) out.push(chapter = { id, count: 0, behind: 0, current: false });
    chapter.count += 1;
    if (i < step) chapter.behind += 1;
    if (i === step) chapter.current = true;
  });
  return out;
}
