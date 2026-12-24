// A reconciliation of a Finnish plan: what the household is entitled to, what the plan uses and
// what is left, in payment days (six per week), together with annual leave per year. Same result
// shape as the Norwegian reconcilePlan. Everything here is counted from the plan.

import { SEGMENT_TYPES, PLAN_PARENTS, benefitDaysUsed, segmentWeekdays } from './plan.js';
import { validatePlan, holidayAllowance, holidayCarriedOver } from './validate.js';

const { benefit, holiday, careLeave } = SEGMENT_TYPES;
const round = (n) => Math.round(n * 100) / 100;

export function reconcilePlan(plan, ctx) {
  const { cal, rules } = ctx;
  const quota = ctx.quota.full;
  const ref = (id) => rules.ref(id, { ...ctx.when, date: ctx.arrival });
  const { usage } = validatePlan(plan, ctx);

  const buckets = quota.buckets.map((b) => {
    const used = round(usage?.[b.id] ?? 0);
    return { bucket: b.id, owner: b.owner, entitledDays: b.days, usedDays: used, remainingDays: round(b.days - used) };
  });
  const sum = (key) => round(buckets.reduce((n, b) => n + b[key], 0));

  const parents = {};
  for (const parent of PLAN_PARENTS) {
    const person = ctx.people[parent];
    if (!person) continue;
    const own = plan.segments.filter((s) => s.parent === parent).sort((a, b) => a.from.localeCompare(b.from));
    const benefits = own.filter((s) => s.type === benefit);
    const daysOf = (type) => own.filter((s) => s.type === type).reduce((n, s) => n + segmentWeekdays(s, cal), 0);
    const benefitWeekdays = benefits.reduce((n, s) => n + segmentWeekdays(s, cal), 0);
    const benefitDays = round(benefits.reduce((n, s) => n + benefitDaysUsed(s, cal), 0));

    // Public holidays on Monday to Saturday inside a period: not payment days, nothing is used.
    let publicHolidaysOnBenefit = 0;
    let publicHolidaysInHoliday = 0;
    const holidayUsed = new Map();
    for (const s of own) {
      if (s.type !== benefit && s.type !== holiday) continue;
      for (let i = cal.idx(s.from); i <= cal.idx(s.to); i += 1) {
        if (!cal.isWeekday[i]) continue;
        if (cal.red[i]) {
          if (s.type === benefit) publicHolidaysOnBenefit += 1; else publicHolidaysInHoliday += 1;
        } else if (s.type === holiday) holidayUsed.set(cal.year[i], (holidayUsed.get(cal.year[i]) ?? 0) + 1);
      }
    }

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
      averageBenefitPercent: benefitWeekdays ? round(benefitDays / benefitWeekdays * 100) : null,
      gradedWeekdays: benefits.filter((s) => s.benefitPercent < 100).reduce((n, s) => n + segmentWeekdays(s, cal), 0),
      holidayWeekdays: daysOf(holiday),
      unpaidWeekdays: 0,
      careLeaveWeekdays: daysOf(careLeave),
      publicHolidaysPaused: [],
      publicHolidaysOnBenefit,
      publicHolidaysInHoliday,
      holidayByYear,
    };
  }

  return {
    rate: plan.rate,
    coveragePercent: quota.coveragePercent,
    daysPerWeek: rules.get('paivaraha.paidPerWeek', { date: ctx.arrival }).value,
    latestUseDate: quota.latestUseDate ?? null,
    lastBenefitDay: plan.segments.filter((s) => s.type === benefit).map((s) => s.to).sort().at(-1) ?? null,
    buckets,
    totals: { entitledDays: sum('entitledDays'), usedDays: sum('usedDays'), remainingDays: sum('remainingDays') },
    parents,
    // Finland's carry-over of annual leave is not in the rule data.
    holidayCarryOverLimitByAgreement: null,
    refs: [
      ref(ctx.isSole ? 'perhevapaat.singleParentDays' : 'perhevapaat.parentalAllowanceDaysTotal'),
      ref('perhevapaat.useByAge'),
      ref('perhevapaat.paymentWeekdays'),
      ref('perhevapaat.publicHolidaysNotPaymentDays'),
      ref('holidays.annualLeaveAccrual'),
      ref('tyosuhde.annualLeaveAccrual'),
    ],
  };
}
