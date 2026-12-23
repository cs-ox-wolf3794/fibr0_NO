// A reconciliation of a plan: what the household is entitled to, what the plan uses and what
// is left, in benefit days (five per week), together with public holidays and paid holiday
// per year. Everything here is counted from the plan; nothing is estimated.

import { SEGMENT_TYPES, PLAN_PARENTS, benefitDaysUsed, segmentWeekdays, pausedPublicHolidays } from './plan.js';
import { validatePlan, holidayAllowance, holidayCarriedOver } from './validate.js';

const { benefit, holiday, unpaidLeave, careLeave } = SEGMENT_TYPES;
const round = (n) => Math.round(n * 100) / 100;

export function reconcilePlan(plan, ctx) {
  const { cal, rules } = ctx;
  const quota = ctx.quota[plan.rate];
  const ref = (id) => rules.ref(id, { ...ctx.when, date: ctx.arrival });
  const { usage } = validatePlan(plan, ctx);

  const buckets = quota.buckets.map((b) => {
    const used = round(usage?.[b.id] ?? 0);
    return { bucket: b.id, owner: b.owner, entitledDays: b.days, usedDays: used, remainingDays: round(b.days - used) };
  });
  const sum = (key) => round(buckets.reduce((n, b) => n + b[key], 0));

  const paused = pausedPublicHolidays(plan, ctx);
  const carryLimit = rules.get('holidays.carryOverDays');
  const parents = {};
  for (const parent of PLAN_PARENTS) {
    const person = ctx.people[parent];
    if (!person) continue;
    const own = plan.segments.filter((s) => s.parent === parent).sort((a, b) => a.from.localeCompare(b.from));
    const benefits = own.filter((s) => s.type === benefit);
    const weekdaysOf = (type) => own.filter((s) => s.type === type).reduce((n, s) => n + segmentWeekdays(s, cal), 0);
    const benefitWeekdays = benefits.reduce((n, s) => n + segmentWeekdays(s, cal), 0);
    const benefitDays = round(benefits.reduce((n, s) => n + benefitDaysUsed(s, cal), 0));

    // Public holidays on weekdays that fall inside a benefit period use a benefit day.
    let publicHolidaysOnBenefit = 0;
    const holidayUsed = new Map(); // year -> holiday days used (public holidays in a holiday block use none)
    let publicHolidaysInHoliday = 0;
    for (const s of own) {
      if (s.type !== benefit && s.type !== holiday) continue;
      for (let i = cal.idx(s.from); i <= cal.idx(s.to); i += 1) {
        if (!cal.isWeekday[i]) continue;
        if (s.type === benefit) publicHolidaysOnBenefit += cal.red[i];
        else if (cal.red[i]) publicHolidaysInHoliday += 1;
        else holidayUsed.set(cal.year[i], (holidayUsed.get(cal.year[i]) ?? 0) + 1);
      }
    }

    // Paid holiday year by year, from the year the plan starts to the year it ends. What is not
    // used in the plan is shown as left for the next year; whether it may be moved depends on
    // the holiday rules and the agreement with the employer.
    const holidayByYear = [];
    if (own.length) {
      const entitlement = holidayAllowance(ctx, parent);
      let carriedIn = holidayCarriedOver(ctx, parent);
      for (let year = Number(own[0].from.slice(0, 4)); year <= Number(own.at(-1).to.slice(0, 4)); year += 1) {
        const used = holidayUsed.get(year) ?? 0;
        const left = Math.max(0, carriedIn + entitlement - used);
        holidayByYear.push({ year, entitlement, carriedIn, usedInPlan: used, leftForNextYear: left });
        carriedIn = left;
      }
    }

    parents[parent] = {
      role: person.role,
      firstDay: own[0]?.from ?? null,
      lastDay: own.at(-1)?.to ?? null,
      benefitDays,
      benefitWeekdays,
      // Average share of full benefit over the days with benefit: 100 when nothing is graded.
      averageBenefitPercent: benefitWeekdays ? round(benefitDays / benefitWeekdays * 100) : null,
      gradedWeekdays: benefits.filter((s) => s.benefitPercent < 100).reduce((n, s) => n + segmentWeekdays(s, cal), 0),
      holidayWeekdays: weekdaysOf(holiday),
      unpaidWeekdays: weekdaysOf(unpaidLeave),
      careLeaveWeekdays: weekdaysOf(careLeave),
      publicHolidaysPaused: paused[parent].map((p) => p.date),
      publicHolidaysOnBenefit,
      publicHolidaysInHoliday,
      holidayByYear,
    };
  }

  return {
    rate: plan.rate,
    coveragePercent: quota.coveragePercent,
    daysPerWeek: rules.get('foreldrepenger.daysPerWeek').value,
    latestUseDate: quota.latestUseDate ?? null,
    lastBenefitDay: plan.segments.filter((s) => s.type === benefit).map((s) => s.to).sort().at(-1) ?? null,
    buckets,
    totals: { entitledDays: sum('entitledDays'), usedDays: sum('usedDays'), remainingDays: sum('remainingDays') },
    parents,
    holidayCarryOverLimitByAgreement: { days: carryLimit.value, unit: carryLimit.unit, ...ref('holidays.carryOverDays') },
    refs: [
      ref(ctx.isBirth ? 'foreldrepenger.totalDays.birth' : 'foreldrepenger.totalDays.adoption'),
      ref('foreldrepenger.latestUseYears'),
      ref('foreldrepenger.publicHolidaysUseBenefitDays'),
      ref('uttak.postponement.free'),
      ref('holidays.statutoryHolidayDays'),
      ref('holidays.carryOverDays'),
      ref('holidays.carryOverAfterParentalLeave'),
    ],
  };
}
