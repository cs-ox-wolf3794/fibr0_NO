// Turns a plan into lines a person can check: what, when, how much, which rule allows it and
// where that rule is published. Also lists what has to be applied for or agreed.

import { SEGMENT_TYPES, bucketOf, benefitDaysUsed } from './plan.js';
import { addDays, daysBetween, isBenefitDay } from './dates.js';
import { kontantstotteWindow } from './validate.js';

const { benefit, holiday, unpaidLeave, careLeave } = SEGMENT_TYPES;

// The rule that gives the right to each bucket.
const BUCKET_RULE = {
  beforeBirth: 'foreldrepenger.motherReservedDays',
  motherQuota: 'foreldrepenger.quotaDays',
  partnerQuota: 'foreldrepenger.quotaDays',
  shared: 'foreldrepenger.sharedPeriodDays',
  multiples: 'foreldrepenger.multiples.twinsExtraDays',
  premature: 'foreldrepenger.premature',
  withoutActivityRequirement: 'uttak.fatherOnly.daysWithoutActivityRequirement',
  withActivityRequirement: 'uttak.fatherOnly.totalDays',
};

const weekdaysIn = (from, to) => {
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) if (isBenefitDay(d)) n += 1;
  return n;
};

export function explainPlan(plan, ctx) {
  const { rules } = ctx;
  const quota = ctx.quota[plan.rate];
  const source = (ruleId) => ({ ruleId, sourceUrl: rules.get(ruleId, { ...ctx.when, date: ctx.arrival }).sourceUrl });
  const lines = [];

  lines.push({
    kind: 'coverageRate',
    rate: plan.rate,
    coveragePercent: quota.coveragePercent,
    totalBenefitDays: quota.totalDays,
    rules: [source('foreldrepenger.coverageRate'), source(ctx.isBirth ? 'foreldrepenger.totalDays.birth' : 'foreldrepenger.totalDays.adoption')],
  });

  const ordered = [...plan.segments].sort((a, b) => a.from.localeCompare(b.from) || a.parent.localeCompare(b.parent));
  for (const s of ordered) {
    const base = { kind: s.type, parent: s.parent, role: ctx.people[s.parent].role, from: s.from, to: s.to, weekdays: weekdaysIn(s.from, s.to) };
    if (s.type === benefit) {
      const b = bucketOf(ctx, plan, s.bucket);
      const ruleIds = [BUCKET_RULE[s.bucket] ?? (ctx.case === 'solePartner' ? 'uttak.soleCare.fatherGetsPeriodAfterBirth' : ctx.case === 'soleMother' ? 'uttak.soleCare.getsRemainingPeriod' : 'uttak.motherOnly.getsWholePeriod')];
      if (s.bucket === 'multiples' && ctx.household.event.children > 2) ruleIds[0] = 'foreldrepenger.multiples.threeOrMoreExtraDays';
      if (s.benefitPercent < 100) ruleIds.push('uttak.graded.extendsPeriod', 'uttak.graded.requiresWrittenAgreement');
      if (b.activityRequirement && s.parent === 'partner') ruleIds.push(ctx.case === 'onlyPartner' ? 'uttak.activityRequirement.daysLostWhenNotMet' : 'uttak.activityRequirement.appliesToSharedPeriod');
      lines.push({ ...base, bucket: s.bucket, benefitPercent: s.benefitPercent, workPercent: 100 - s.benefitPercent, benefitDaysUsed: benefitDaysUsed(s), rules: ruleIds.map(source) });
    } else if (s.type === holiday) {
      lines.push({ ...base, rules: [source('uttak.holiday.options'), source('holidays.employeeMayTakeHolidayDuringPaidLeave')] });
    } else if (s.type === unpaidLeave) {
      lines.push({ ...base, rules: [source(ctx.isSole ? 'permisjon.additionalLeaveSoleCarerYears' : 'permisjon.additionalLeaveMonthsPerParent')] });
    } else if (s.type === careLeave) {
      lines.push({ ...base, paidByEmployer: ctx.people[s.parent].employerPaysCareLeave === true, rules: [source('permisjon.careLeaveWeeks'), source('permisjon.careLeavePay')] });
    }
  }

  const ks = [...(plan.kontantstotteMonths ?? [])].sort();
  if (ks.length) {
    const amount = rules.get('kontantstotte.monthlyAmountByHours', { date: `${ks[0]}-01` }).value[0].amount * ctx.household.event.children;
    lines.push({
      kind: 'kontantstotte', months: ks, monthlyAmount: amount, total: amount * ks.length,
      rules: [source(kontantstotteWindow(ctx).ruleId), source('kontantstotte.monthlyAmountByHours'), source('tax.kontantstotteTaxFree')],
    });
  }
  const grant = ctx.entitlement.engangsstonad;
  if (grant) lines.push({ kind: 'engangsstonad', toRole: grant.toRole, total: grant.total, certain: grant.certain, rules: grant.refs });

  // --- what to do ------------------------------------------------------------------------------
  const checklist = [];
  const todo = (code, ruleIds, detail = {}) => checklist.push({ code, ...detail, rules: ruleIds.map(source) });
  const benefits = plan.segments.filter((s) => s.type === benefit);
  if (benefits.length) {
    const first = benefits.map((s) => s.from).sort()[0];
    todo('applyForForeldrepengerAtNav', ['uttak.applicationDeadlineMonths'], { firstBenefitDay: first });
  }
  if (grant) todo('applyForEngangsstonadAtNav', ['engangsstonad.amount']);
  for (const parent of ['mother', 'partner']) {
    const own = plan.segments.filter((s) => s.parent === parent);
    if (own.length === 0) continue;
    const start = own.map((s) => s.from).sort()[0];
    const end = own.map((s) => s.to).sort().at(-1);
    const weeksAway = (daysBetween(start, end) + 1) / 7;
    const notice = rules.get('permisjon.noticeToEmployer').value.filter((n) => weeksAway > n.absenceLongerThanWeeks).at(-1);
    if (notice) todo('notifyEmployer', ['permisjon.noticeToEmployer'], { parent, leaveStarts: start, noticeWeeks: notice.noticeWeeks, latestNoticeDate: addDays(start, -7 * notice.noticeWeeks) });
    if (own.some((s) => s.type === benefit && s.benefitPercent < 100)) todo('writtenAgreementOnPartTimeWork', ['uttak.graded.requiresWrittenAgreement'], { parent });
    if (own.some((s) => s.type === holiday)) todo('agreeHolidayWithEmployer', ['holidays.employeeMayTakeHolidayDuringPaidLeave'], { parent });
    if (own.some((s) => s.type === unpaidLeave)) todo('notifyEmployerOfUnpaidLeave', ['permisjon.additionalLeaveMonthsPerParent', 'permisjon.noticeToEmployer'], { parent });
  }
  if (benefits.some((s) => s.parent === 'partner' && bucketOf(ctx, plan, s.bucket).activityRequirement)) {
    todo('documentMothersActivity', ['uttak.activityRequirement.activities', 'uttak.activityRequirement.motherFullTimeThresholdPercent']);
  }
  if (ks.length) todo('applyForKontantstotteAtNav', ['kontantstotte.membershipYears', 'kontantstotte.maxMonths']);
  if (ctx.household.barnehageStart) todo('applyForBarnehagePlace', ['barnehage.applicationDeadline', 'barnehage.rightFromAugust']);

  return { lines, checklist };
}
