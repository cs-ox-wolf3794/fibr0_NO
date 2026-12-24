// Turns a plan into lines a person can check: what, when, how much, which rule allows it and
// where that rule is published. Also lists what has to be applied for or agreed.

import { SEGMENT_TYPES, bucketOf, benefitDaysUsed, segmentWeekdays, pausedPublicHolidays } from './plan.js';
import { addDays, daysBetween } from '../core/dates.js';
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

  const paused = pausedPublicHolidays(plan, ctx);
  const pausedBefore = (s) => paused[s.parent].filter((p) => p.before === s);
  // Unpaid leave with more of the parent's benefit to come: the benefit is paused meanwhile.
  const pausesBenefit = (s) => s.type === unpaidLeave && plan.segments.some((b) => b.type === benefit && b.parent === s.parent && b.from > s.to);
  const lastBenefitLine = {};
  // Benefit taken by both parents on the same days, outside the partner's weeks around the birth.
  const overlapOf = (s) => (s.type !== benefit ? null : plan.segments.find((o) => o.type === benefit && o.parent !== s.parent
    && o.from <= s.to && s.from <= o.to && !(ctx.marks.aroundFrom && [o, s].some((x) => x.parent === 'partner' && x.from >= ctx.marks.aroundFrom && x.to < ctx.marks.aroundTo))) ?? null);
  const isSimultaneous = (s) => overlapOf(s) !== null;
  const simultaneousRule = (s) => ([s, overlapOf(s)].some((x) => x.bucket === 'multiples') ? 'uttak.simultaneous.multiplesMaxPercent' : 'uttak.simultaneous.quotaWithGradedSharedPeriod');
  // Holiday or unpaid leave on days the other parent receives the benefit: at home together.
  const alongsideBenefit = (s) => plan.segments.some((o) => o.type === benefit && o.parent !== s.parent && o.from <= s.to && s.from <= o.to);
  const togetherRules = (s) => (alongsideBenefit(s) ? [source('uttak.simultaneous.holidayOrUnpaidAlongsideBenefit')] : []);
  const ordered = [...plan.segments].sort((a, b) => a.from.localeCompare(b.from) || a.parent.localeCompare(b.parent));
  for (const s of ordered) {
    const base = { kind: s.type, parent: s.parent, role: ctx.people[s.parent].role, from: s.from, to: s.to, weekdays: segmentWeekdays(s, ctx.cal) };
    // A benefit period that continues after a pause on public holidays stays one line.
    const previous = lastBenefitLine[s.parent];
    if (s.type === benefit && previous && pausedBefore(s).length && previous.to === pausedBefore(s)[0].after.to
      && previous.bucket === s.bucket && previous.benefitPercent === s.benefitPercent) {
      previous.to = s.to;
      previous.weekdays += base.weekdays;
      previous.benefitDaysUsed += benefitDaysUsed(s, ctx.cal);
      previous.pausedOn.push(...pausedBefore(s).map((p) => p.date));
      continue;
    }
    lastBenefitLine[s.parent] = null;
    if (s.type === benefit) {
      const b = bucketOf(ctx, plan, s.bucket);
      const ruleIds = [BUCKET_RULE[s.bucket] ?? (ctx.case === 'solePartner' ? 'uttak.soleCare.fatherGetsPeriodAfterBirth' : ctx.case === 'soleMother' ? 'uttak.soleCare.getsRemainingPeriod' : 'uttak.motherOnly.getsWholePeriod')];
      if (s.bucket === 'withoutActivityRequirement' && ctx.household.motherReceivesDisability) {
        ruleIds.splice(0, 1, 'uttak.fatherOnly.motherOnDisabilityBenefit', 'foreldrepenger.quotaDays');
      }
      if (s.bucket === 'multiples' && ctx.household.event.children > 2) ruleIds[0] = 'foreldrepenger.multiples.threeOrMoreExtraDays';
      if (s.benefitPercent < 100) ruleIds.push('uttak.graded.extendsPeriod', 'uttak.graded.requiresWrittenAgreement');
      if (b.activityRequirement && s.parent === 'partner') ruleIds.push(ctx.case === 'onlyPartner' ? 'uttak.activityRequirement.daysLostWhenNotMet' : 'uttak.activityRequirement.appliesToSharedPeriod');
      if (isSimultaneous(s)) ruleIds.push(simultaneousRule(s));
      const line = { ...base, bucket: s.bucket, benefitPercent: s.benefitPercent, workPercent: Math.round((100 - s.benefitPercent) * 100) / 100, benefitDaysUsed: benefitDaysUsed(s, ctx.cal), pausedOn: [], rules: ruleIds.map(source) };
      lines.push(line);
      lastBenefitLine[s.parent] = line;
    } else if (s.type === holiday) {
      lines.push({ ...base, rules: [source('uttak.holiday.options'), source('holidays.employeeMayTakeHolidayDuringPaidLeave'), ...togetherRules(s)] });
    } else if (s.type === unpaidLeave) {
      const during = pausesBenefit(s);
      lines.push({ ...base, during, rules: [
        source(ctx.isSole ? 'permisjon.additionalLeaveSoleCarerYears' : 'permisjon.additionalLeaveMonthsPerParent'),
        ...(during ? [source('uttak.postponement.free')] : []),
        ...(during && ctx.isBirth ? [source('uttak.postponement.earliestWeekAfterBirth')] : []),
        ...togetherRules(s),
      ] });
    } else if (s.type === careLeave) {
      lines.push({ ...base, paidByEmployer: ctx.people[s.parent].employerPaysCareLeave === true, rules: [source('permisjon.careLeaveWeeks'), source('permisjon.careLeavePay')] });
    }
  }

  // Public holidays on which the benefit is paused: the benefit day is kept for later.
  for (const parent of ['mother', 'partner']) {
    if (paused[parent].length === 0) continue;
    lines.push({
      kind: 'publicHolidayPause', parent, role: ctx.people[parent].role, dates: paused[parent].map((p) => p.date), count: paused[parent].length,
      rules: [source('uttak.postponement.free'), source('foreldrepenger.publicHolidaysUseBenefitDays')],
    });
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
    if (paused[parent].length) {
      todo('includePausesInNavApplication', ['uttak.postponement.free'], { parent, count: paused[parent].length });
      todo('confirmSalaryOnPublicHolidays', ['foreldrepenger.publicHolidaysUseBenefitDays'], { parent });
    }
    if (own.some((s) => s.type === unpaidLeave)) todo('notifyEmployerOfUnpaidLeave', ['permisjon.additionalLeaveMonthsPerParent', 'permisjon.noticeToEmployer'], { parent });
    if (own.some(pausesBenefit)) todo('leaveUnpaidPeriodOutOfNavApplication', ['uttak.postponement.free'], { parent });
  }
  if (benefits.some((s) => s.parent === 'partner' && bucketOf(ctx, plan, s.bucket).activityRequirement)) {
    todo('documentMothersActivity', ['uttak.activityRequirement.activities', 'uttak.activityRequirement.motherFullTimeThresholdPercent']);
  }
  const together = benefits.filter(isSimultaneous);
  if (together.length) todo('markSimultaneousLeave', [...new Set(together.map(simultaneousRule))]);
  if (ks.length) todo('applyForKontantstotteAtNav', ['kontantstotte.membershipYears', 'kontantstotte.maxMonths']);
  if (ctx.household.barnehageStart) todo('applyForBarnehagePlace', ['barnehage.applicationDeadline', 'barnehage.rightFromAugust']);

  return { lines, checklist };
}
