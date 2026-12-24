// Turns a Finnish plan into lines a person can check: what, when, how much, which rule allows it
// and where that rule is published. Also lists what has to be applied for or agreed.
// Same result shape as the Norwegian explainPlan: { lines, checklist }.

import { SEGMENT_TYPES, PLAN_PARENTS, bucketOf, benefitDaysUsed, segmentWeekdays } from './plan.js';
import { homeCareWindow, homeCareParentOf } from './validate.js';
import { homeCareAmount } from './pay.js';
import { addMonths, monthOf, lastDayOfMonth } from './days.js';

const { benefit, holiday, careLeave } = SEGMENT_TYPES;

const BUCKET_RULE = {
  pregnancy: 'perhevapaat.pregnancyAllowanceDays',
  motherShare: 'perhevapaat.parentalAllowanceDaysPerParent',
  partnerShare: 'perhevapaat.parentalAllowanceDaysPerParent',
  soleShare: 'perhevapaat.singleParentDays',
};

// The same day `n` calendar months earlier (later when n is negative).
const monthsBefore = (date, n) => {
  const ym = addMonths(monthOf(date), -n);
  const day = Math.min(Number(date.slice(8)), Number(lastDayOfMonth(ym).slice(8)));
  return `${ym}-${String(day).padStart(2, '0')}`;
};

export function explainPlan(plan, ctx) {
  const { rules } = ctx;
  const quota = ctx.quota.full;
  const source = (ruleId, date = ctx.arrival) => ({ ruleId, sourceUrl: rules.get(ruleId, { ...ctx.when, date, incomeYear: Number(date.slice(0, 4)) }).sourceUrl });
  const lines = [];

  lines.push({
    kind: 'coverageRate',
    rate: plan.rate,
    coveragePercent: quota.coveragePercent,
    totalBenefitDays: quota.totalDays,
    rules: [source(ctx.isSole ? 'perhevapaat.singleParentDays' : 'perhevapaat.parentalAllowanceDaysTotal'), source('paivaraha.dailyAmountFormula')],
  });

  const ordered = [...plan.segments].sort((a, b) => a.from.localeCompare(b.from) || a.parent.localeCompare(b.parent));
  for (const s of ordered) {
    const base = { kind: s.type, parent: s.parent, role: ctx.people[s.parent].role, from: s.from, to: s.to, weekdays: segmentWeekdays(s, ctx.cal) };
    if (s.type === benefit) {
      const b = bucketOf(ctx, plan, s.bucket);
      const ruleIds = [BUCKET_RULE[s.bucket], 'perhevapaat.paymentWeekdays'];
      if (b.owner !== s.parent) ruleIds.push('perhevapaat.transferableDays');
      if (s.benefitPercent < 100) ruleIds.push('perhevapaat.partialParentalAllowance');
      if (s.bucket === 'pregnancy') ruleIds.push('perhevapaat.pregnancyAllowanceStartWindow');
      if (ctx.household.event.children > 1 && s.bucket !== 'pregnancy') ruleIds.push('perhevapaat.multipleBirthExtraDays');
      if (!ctx.isBirth) ruleIds.push('perhevapaat.adoption');
      lines.push({ ...base, bucket: s.bucket, benefitPercent: s.benefitPercent, workPercent: 100 - s.benefitPercent, benefitDaysUsed: benefitDaysUsed(s, ctx.cal), pausedOn: [], rules: ruleIds.map((id) => source(id)) });
    } else if (s.type === holiday) {
      lines.push({ ...base, rules: [source('holidays.annualLeaveAccrual'), source('tyosuhde.annualLeaveAccrual')] });
    } else if (s.type === careLeave) {
      // Hoitovapaa is unpaid; the employer pays nothing by law.
      lines.push({ ...base, paidByEmployer: false, rules: [source('tyosuhde.childCareLeave'), source('tyosuhde.noAccrualOnChildCareLeave')] });
    }
  }

  const ks = [...(plan.kontantstotteMonths ?? [])].sort();
  const carer = homeCareParentOf(plan, ctx);
  if (ks.length && carer) {
    const amounts = ks.map((m) => homeCareAmount(ctx, m, carer).amount);
    lines.push({
      kind: 'kontantstotte', months: ks, parent: carer, monthlyAmount: amounts[0], total: Math.round(amounts.reduce((a, b) => a + b, 0) * 100) / 100,
      rules: [source(homeCareWindow(ctx).ruleId), source('kotihoidontuki.careAllowanceAmounts', `${ks[0]}-01`), source('kotihoidontuki.careSupplementIncomeTest', `${ks[0]}-01`), source('kotihoidontuki.taxable'),
        ...(ks.at(-1) >= '2027-01' ? [source('kotihoidontuki.conditions2027', `${ks.at(-1)}-01`)] : [])],
    });
  }

  // --- what to do ------------------------------------------------------------------------------
  const checklist = [];
  const todo = (code, ruleIds, detail = {}) => checklist.push({ code, ...detail, rules: ruleIds.map((id) => source(id)) });
  const benefits = plan.segments.filter((s) => s.type === benefit);
  if (benefits.length) {
    const first = benefits.map((s) => s.from).sort()[0];
    todo('applyForAllowanceAtKela', ['perhevapaat.applicationDeadline'], { firstBenefitDay: first, latestApplicationDate: monthsBefore(first, -2) });
  }
  const notice = rules.get('tyosuhde.noticeToEmployer', ctx.when).value;
  for (const parent of PLAN_PARENTS) {
    const own = plan.segments.filter((s) => s.parent === parent && s.type !== holiday);
    if (own.length === 0) continue;
    const start = own.map((s) => s.from).sort()[0];
    const short = own.every((s) => segmentWeekdays(s, ctx.cal) <= notice.shortLeaveMaxWorkingDays);
    const months = short ? notice.shortLeaveMonths : notice.standardMonths;
    todo('notifyEmployer', ['tyosuhde.noticeToEmployer'], { parent, leaveStarts: start, noticeMonths: months, latestNoticeDate: monthsBefore(start, months) });
    if (own.some((s) => s.type === benefit && s.benefitPercent < 100)) todo('writtenAgreementOnPartTimeWork', ['perhevapaat.partialParentalAllowance', 'tyosuhde.partialLeaveRefusal'], { parent });
    if (plan.segments.some((s) => s.parent === parent && s.type === holiday)) todo('agreeHolidayWithEmployer', ['holidays.annualLeaveAccrual'], { parent });
    if (ctx.people[parent].employerLimitsPeriods) todo('keepToEmployerPeriodLimit', ['perhevapaat.employerPeriodLimit'], { parent });
    if ((ctx.people[parent].employerPaidDays ?? 0) > 0 && own.some((s) => s.type === benefit)) todo('confirmEmployerPayDuringLeave', ['tyosuhde.noStatutoryPay'], { parent, days: ctx.people[parent].employerPaidDays });
  }
  if (ks.length) todo('applyForHomeCareAllowanceAtKela', ['kotihoidontuki.eligibility', 'kotihoidontuki.minimumPeriod'], { firstMonth: ks[0] });
  if (ctx.household.barnehageStart) {
    const lead = rules.get('varhaiskasvatus.applicationLeadTime', { date: ctx.arrival }).value;
    todo('applyForDaycarePlace', ['varhaiskasvatus.applicationLeadTime'], { startMonth: ctx.household.barnehageStart, latestApplicationDate: monthsBefore(`${ctx.household.barnehageStart}-01`, lead.months) });
  }

  return { lines, checklist };
}
