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
import { calculationBasis } from './basis.js';
import { quotaFor } from './quota.js';
import { holidaysForYear } from './holidays.js';
import { addDays, addYears, addBenefitDays, createCalendar } from './dates.js';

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
  const when = { birthOrTakeover };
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
  const isPublicHoliday = (date) => publicHolidays(Number(date.slice(0, 4))).has(date);
  const quota = { full: quotaFor(entitlement.case, household, rules, 'full'), reduced: quotaFor(entitlement.case, household, rules, 'reduced') };
  const dueDate = household.event.dueDate;
  const arrival = birthOrTakeover;

  // The planning window: whole calendar years from the year leave can first start to the year
  // the benefit must be used by. Plans are laid out, paid and compared inside it.
  const firstDay = isBirth ? addDays(dueDate < arrival ? dueDate : arrival, -84) : arrival;
  const lastDay = quota.full.latestUseDate ?? addDays(addYears(arrival, 3), -1);
  const years = { fromYear: Number(firstDay.slice(0, 4)), toYear: Number(lastDay.slice(0, 4)) };
  const window = { from: `${years.fromYear}-01-01`, to: `${years.toYear}-12-31` };
  const cal = createCalendar(window.from, window.to, isPublicHoliday);

  // Dates and limits the validator needs for every plan.
  const supported = entitlement.case !== 'unsupported';
  const marks = {};
  if (supported) {
    const reserved = rules.get('foreldrepenger.motherReservedDays', when).value;
    const around = rules.get('uttak.fatherAroundBirth', when).value;
    marks.sixWeeksEnd = isBirth ? addBenefitDays(arrival, reserved.afterBirth) : arrival; // first day after
    marks.aroundBirth = around;
    marks.aroundFrom = isBirth ? addDays(dueDate, -7 * around.fromWeeksBeforeDueDate) : arrival;
    marks.aroundTo = addDays(arrival, 7 * around.toWeeksAfterBirth); // exclusive
    if (isBirth) {
      const start = rules.get('foreldrepenger.startBeforeBirthDays', when).value;
      marks.earliestStart = addDays(dueDate, -7 * (start.earliest / 5));
      marks.latestStart = addDays(dueDate, -7 * (start.latest / 5));
    }
    marks.activityThreshold = rules.get('uttak.activityRequirement.motherFullTimeThresholdPercent', when).value;
    marks.simultaneous = rules.get('uttak.simultaneous.quotaWithGradedSharedPeriod', when).value;
    marks.maxMultiples = rules.get('uttak.simultaneous.multiplesMaxPercent', when).value;
  }

  const basisCache = new Map();
  return {
    household,
    rules,
    when,
    entitlement,
    case: entitlement.case,
    quota,
    isBirth,
    dueDate,
    // The date the child arrives, as far as known: birth date, else due date, else takeover date.
    arrival,
    people,
    isSole: Boolean(sole),
    isPublicHoliday,
    years,
    window,
    cal,
    marks,
    // A parent's calculation basis for a given first day of benefit (the G on that day applies).
    basisFor(parent, startDate) {
      const key = `${parent}|${startDate}`;
      if (!basisCache.has(key)) basisCache.set(key, calculationBasis(people[parent], rules, { birthOrTakeover, startDate }));
      return basisCache.get(key);
    },
  };
}

export const bucketOf = (ctx, plan, id) => ctx.quota[plan.rate]?.buckets.find((b) => b.id === id);

// Lays the plan out on the context's calendar: for each parent, the segment covering each day.
// Parts of a segment outside the calendar are ignored.
export function layout(plan, cal) {
  const lanes = { mother: new Array(cal.length), partner: new Array(cal.length) };
  for (const seg of plan.segments) {
    const lane = lanes[seg.parent];
    if (!lane || seg.to < cal.from || seg.from > cal.to) continue;
    const start = seg.from < cal.from ? 0 : cal.idx(seg.from);
    const end = seg.to > cal.to ? cal.length - 1 : cal.idx(seg.to);
    for (let i = start; i <= end; i += 1) lane[i] = seg;
  }
  return lanes;
}

// Weekdays a segment covers (inside the calendar).
export function segmentWeekdays(seg, cal) {
  if (seg.to < cal.from || seg.from > cal.to) return 0;
  return cal.weekdays(seg.from < cal.from ? 0 : cal.idx(seg.from), seg.to > cal.to ? cal.length - 1 : cal.idx(seg.to));
}

// Benefit days a segment draws from its bucket.
export const benefitDaysUsed = (seg, cal) => segmentWeekdays(seg, cal) * (seg.benefitPercent / 100);

export const firstBenefitDay = (plan, parent) => {
  let first;
  for (const s of plan.segments) {
    if (s.parent === parent && s.type === SEGMENT_TYPES.benefit && (first === undefined || s.from < first)) first = s.from;
  }
  return first;
};
