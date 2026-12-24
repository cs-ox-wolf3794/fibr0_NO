// The Finnish plan model.
//
// Same shape as the Norwegian plan, so the interface can show both:
//
//   plan = {
//     rate: 'full',
//     segments: [{ parent: 'mother' | 'partner', type, from, to, bucket?, benefitPercent? }],
//     kontantstotteMonths?: ['YYYY-MM', ...],     months with kotihoidon tuki (home care allowance)
//     homeCareParent?: 'mother' | 'partner',      who receives it and cares for the child
//   }
//
// A benefit segment draws on one quota bucket at 100 % (full allowance) or 50 % (partial
// allowance: half a day used, half the amount, part-time work). Days are payment days, Monday to
// Saturday; public holidays inside a segment are not paid and use no days
// (perhevapaat.publicHolidaysNotPaymentDays), so there is nothing to pause.
// There is deliberately no segment type for sickness allowance, special pregnancy allowance or any
// other health-based benefit: a plan cannot contain one.

import { eventDate, motherOf, partnerOf } from './household.js';
import { assessEntitlement } from './entitlement.js';
import { calculationBasis } from './basis.js';
import { quotaFor } from './quota.js';
import { createFiCalendar, holidayChecker, paymentDaysBefore, nextPaymentDay } from './days.js';
import { addDays, addYears } from '../core/dates.js';

export const SEGMENT_TYPES = Object.freeze({
  benefit: 'benefit', // raskausraha or vanhempainraha from Kela
  holiday: 'holiday', // annual leave (vuosiloma) paid by the employer
  careLeave: 'careLeave', // hoitovapaa: unpaid child-care leave, with or without kotihoidon tuki
});

export const PLAN_PARENTS = ['mother', 'partner'];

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
  const isPublicHoliday = holidayChecker(rules);
  const full = quotaFor(entitlement.case, household, rules, 'full');
  const quota = { full };
  const dueDate = household.event.dueDate;
  const arrival = birthOrTakeover;

  // The planning window: whole years from the year leave can first start to the year the child
  // turns three, the last month home care allowance and child-care leave can reach.
  const firstDay = isBirth ? addDays(dueDate < arrival ? dueDate : arrival, -84) : arrival;
  const lastDay = addDays(addYears(arrival, 3), -1);
  const years = { fromYear: Number(firstDay.slice(0, 4)), toYear: Number(lastDay.slice(0, 4)) };
  const window = { from: `${years.fromYear}-01-01`, to: `${years.toYear}-12-31` };
  const cal = createFiCalendar(window.from, window.to, isPublicHoliday);

  const marks = {};
  if (entitlement.case !== 'unsupported') {
    marks.latestUseDate = full.latestUseDate;
    marks.thirdBirthday = addYears(arrival, 3);
    if (isBirth) {
      const w = rules.get('perhevapaat.pregnancyAllowanceStartWindow', when).value;
      marks.earliestStart = paymentDaysBefore(dueDate, w.earliestWorkingDaysBeforeDueDate, isPublicHoliday);
      marks.latestStart = paymentDaysBefore(dueDate, w.latestWorkingDaysBeforeDueDate, isPublicHoliday);
      // Born before the leave started: raskausraha starts on the next payment day after the birth.
      marks.afterBirthStart = household.event.birthDate ? nextPaymentDay(household.event.birthDate, isPublicHoliday) : null;
    }
    const age = rules.get('kotihoidontuki.eligibility', { date: arrival }).value;
    // Home care allowance: from the day the child is 160 payment days old.
    let d = arrival;
    for (let n = 0; n < age.fromChildAgeWorkingDays;) {
      d = nextPaymentDay(d, isPublicHoliday);
      n += 1;
    }
    marks.homeCareFrom = d;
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
    arrival,
    people,
    isSole: Boolean(sole),
    isPublicHoliday,
    years,
    window,
    cal,
    marks,
    basisFor(parent, startDate) {
      const key = `${parent}|${startDate}`;
      if (!basisCache.has(key)) basisCache.set(key, calculationBasis(people[parent], rules, { birthOrTakeover, startDate }));
      return basisCache.get(key);
    },
  };
}

export const bucketOf = (ctx, plan, id) => ctx.quota[plan.rate]?.buckets.find((b) => b.id === id);

// For each parent, the segment covering each day of the calendar.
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

// Payment days a segment covers (inside the calendar): Monday to Saturday less public holidays.
export function segmentWeekdays(seg, cal) {
  if (seg.to < cal.from || seg.from > cal.to) return 0;
  return cal.payDays(seg.from < cal.from ? 0 : cal.idx(seg.from), seg.to > cal.to ? cal.length - 1 : cal.idx(seg.to));
}

// Allowance days a segment draws from its bucket: a partial day uses half a day.
export const benefitDaysUsed = (seg, cal) => segmentWeekdays(seg, cal) * (seg.benefitPercent / 100);

export const firstBenefitDay = (plan, parent) => {
  let first;
  for (const s of plan.segments) {
    if (s.parent === parent && s.type === SEGMENT_TYPES.benefit && (first === undefined || s.from < first)) first = s.from;
  }
  return first;
};

// Public holidays are simply not payment days in Finland, so the allowance is never paused on
// them and a period is never split. Kept for the shared interface.
export const pausedPublicHolidays = () => ({ mother: [], partner: [] });
export const splitAtPublicHolidays = (seg) => [seg];
