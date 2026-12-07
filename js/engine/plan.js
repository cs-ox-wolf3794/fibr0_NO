// The plan model.
//
// A plan is a coverage rate plus dated segments per parent. Any weekday a parent has no
// segment for is an ordinary working day. There is deliberately no segment type for sick
// leave or any other health-based benefit: a plan cannot contain one.
//
//   plan = {
//     rate: 'full' | 'reduced',
//     segments: [{ parent: 'mother' | 'partner', type, from, to, bucket?, benefitPercent? }],
//     kontantstotteMonths?: ['YYYY-MM', ...],
//   }
//
// `from` and `to` are inclusive ISO dates. A benefit segment draws on one quota bucket;
// benefitPercent below 100 means graded benefit combined with work for the rest.

import { eventDate, motherOf, partnerOf } from './household.js';
import { assessEntitlement } from './entitlement.js';
import { quotaFor } from './quota.js';
import { holidaysForYear } from './holidays.js';
import { addDays, daysBetween, isBenefitDay } from './dates.js';

export const SEGMENT_TYPES = Object.freeze({
  benefit: 'benefit', // foreldrepenger
  holiday: 'holiday', // paid holiday from the employer, benefit paused
  unpaidLeave: 'unpaidLeave', // additional leave under arbeidsmiljøloven § 12-5 (2)
  careLeave: 'careLeave', // the partner's two weeks around the birth, § 12-3
});

export const PLAN_PARENTS = ['mother', 'partner'];

// Everything about a household that does not depend on the plan, computed once.
export function createContext(household, rules) {
  const birthOrTakeover = eventDate(household);
  const entitlement = assessEntitlement(household, rules);
  const isBirth = household.event.type === 'birth';
  const sole = household.householdType === 'single' ? household.parents[0] : null;
  const people = {
    mother: sole ? (sole.role === 'mother' ? sole : undefined) : motherOf(household),
    partner: sole ? (sole.role === 'mother' ? undefined : sole) : partnerOf(household),
  };
  const holidayCache = new Map();
  const definitions = [
    ...rules.get('holidays.publicHolidays').value,
    ...rules.get('holidays.nationalDays').value,
  ];
  const publicHolidays = (year) => {
    if (!holidayCache.has(year)) holidayCache.set(year, new Set(holidaysForYear(year, definitions).map((h) => h.date)));
    return holidayCache.get(year);
  };
  return {
    household,
    rules,
    when: { birthOrTakeover },
    entitlement,
    case: entitlement.case,
    quota: { full: quotaFor(entitlement.case, household, rules, 'full'), reduced: quotaFor(entitlement.case, household, rules, 'reduced') },
    isBirth,
    dueDate: household.event.dueDate,
    // The date the child arrives, as far as known: birth date, else due date, else takeover date.
    arrival: birthOrTakeover,
    people,
    isSole: Boolean(sole),
    isPublicHoliday: (date) => publicHolidays(Number(date.slice(0, 4))).has(date),
  };
}

export const bucketOf = (ctx, plan, id) => ctx.quota[plan.rate]?.buckets.find((b) => b.id === id);

// Lays the plan out day by day over [from, to] (inclusive).
// Returns { dates, mother: [segment | undefined], partner: [...] }, index-aligned with dates.
export function timeline(plan, from, to) {
  const length = Math.max(0, daysBetween(from, to) + 1);
  const dates = new Array(length);
  for (let i = 0; i < length; i += 1) dates[i] = addDays(from, i);
  const lanes = { dates, mother: new Array(length), partner: new Array(length) };
  for (const seg of plan.segments) {
    const lane = lanes[seg.parent];
    if (!lane) continue;
    const start = Math.max(0, daysBetween(from, seg.from));
    const end = Math.min(length - 1, daysBetween(from, seg.to));
    for (let i = start; i <= end; i += 1) lane[i] = seg;
  }
  return lanes;
}

// Share of a weekday the parent is away from work under this segment (0 when there is none).
export function awayShare(seg) {
  if (!seg) return 0;
  if (seg.type === SEGMENT_TYPES.benefit) return seg.benefitPercent / 100;
  return 1;
}

// Benefit days a segment draws from its bucket.
export function benefitDaysUsed(seg) {
  let weekdays = 0;
  for (let d = seg.from; d <= seg.to; d = addDays(d, 1)) if (isBenefitDay(d)) weekdays += 1;
  return weekdays * (seg.benefitPercent / 100);
}

// First and last date any segment touches, or null for an empty plan.
export function planSpan(plan) {
  if (plan.segments.length === 0) return null;
  let from = plan.segments[0].from;
  let to = plan.segments[0].to;
  for (const s of plan.segments) {
    if (s.from < from) from = s.from;
    if (s.to > to) to = s.to;
  }
  return { from, to };
}

export const firstBenefitDay = (plan, parent) =>
  plan.segments.filter((s) => s.parent === parent && s.type === SEGMENT_TYPES.benefit).map((s) => s.from).sort()[0];
