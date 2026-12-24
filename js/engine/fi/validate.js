// Checks a Finnish plan against the rules. A plan that passes uses only what the rule data
// permits; every violation names the rule it breaks and the official page that rule comes from.
// Same result shape as the Norwegian validator: { ok, violations: [{ code, ruleId, sourceUrl, ... }], usage }.

import { SEGMENT_TYPES, PLAN_PARENTS, bucketOf, layout, benefitDaysUsed, segmentWeekdays } from './plan.js';
import { incomeOf } from './household.js';
import { addMonths, monthOf, lastDayOfMonth, nextPaymentDay } from './days.js';
import { addDays, isIsoDate, weekday } from '../core/dates.js';

const EPS = 1e-6;
const { benefit, holiday, careLeave } = SEGMENT_TYPES;
const PERCENTS = [50, 100];
const SHARES = new Set(['motherShare', 'partnerShare']);
const YEAR_MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

// Annual leave a parent has per year, in arkipäivät (Monday to Saturday): stated, or 2.5 days for
// each month of a full year for employees (holidays.annualLeaveAccrual). Parents without wages
// have none unless they say so.
export function holidayAllowance(ctx, parent) {
  const person = ctx.people[parent];
  if (person?.holidayDaysPerYear !== undefined) return person.holidayDaysPerYear;
  if (incomeOf(person).employee === 0) return 0;
  return ctx.rules.get('holidays.annualLeaveAccrual').value.daysPerMonthAfterOneYear * 12;
}

export const holidayCarriedOver = (ctx, parent) => ctx.people[parent]?.holidayDaysCarriedOver ?? 0;

// The months kotihoidon tuki can be paid in: whole calendar months from the first month starting
// when the child is at least 160 payment days old, to the last month ending before the 3rd
// birthday (kotihoidontuki.eligibility). Whole months are an approximation: Kela pays part months too.
export function homeCareWindow(ctx) {
  const { homeCareFrom, thirdBirthday } = ctx.marks;
  if (!homeCareFrom) return { months: [], ruleId: 'kotihoidontuki.eligibility' };
  const months = [];
  let m = homeCareFrom.endsWith('-01') ? monthOf(homeCareFrom) : addMonths(monthOf(homeCareFrom), 1);
  while (lastDayOfMonth(m) < thirdBirthday) {
    months.push(m);
    m = addMonths(m, 1);
  }
  return { months, ruleId: 'kotihoidontuki.eligibility' };
}

// Who receives kotihoidon tuki: the plan says, or the only parent.
export const homeCareParentOf = (plan, ctx) => plan.homeCareParent ?? (ctx.isSole ? (ctx.people.mother ? 'mother' : 'partner') : undefined);

// One date after another: calendar month arithmetic for 'at least one month' rules.
const addMonthsToDate = (date, n) => {
  const ym = addMonths(monthOf(date), n);
  const day = Math.min(Number(date.slice(8)), Number(lastDayOfMonth(ym).slice(8)));
  return `${ym}-${String(day).padStart(2, '0')}`;
};

export function validatePlan(plan, ctx) {
  const { rules } = ctx;
  const violations = [];
  // date: the day the rule is looked up for, when it is not the birth or takeover.
  const add = (code, ruleId, detail = {}, date = ctx.arrival) => {
    const r = rules.get(ruleId, { ...ctx.when, date });
    violations.push({ code, ruleId, sourceUrl: r.sourceUrl, ...detail });
  };
  const result = (usage = {}) => ({ ok: violations.length === 0, violations, usage });

  // --- structure ---------------------------------------------------------------------------
  if (!plan || plan.rate !== 'full' || !Array.isArray(plan.segments) || ctx.case === 'unsupported') {
    violations.push({ code: 'malformedPlan', ruleId: null, sourceUrl: null });
    return result();
  }
  const quota = ctx.quota.full;
  for (const [i, s] of plan.segments.entries()) {
    const bad = (why) => violations.push({ code: 'malformedSegment', why, index: i, ruleId: null, sourceUrl: null });
    if (!s || typeof s !== 'object') { bad('notAnObject'); continue; }
    if (!Object.values(SEGMENT_TYPES).includes(s.type)) bad('unknownType');
    if (!PLAN_PARENTS.includes(s.parent) || !ctx.people[s.parent]) bad('unknownParent');
    if (!isIsoDate(s.from) || !isIsoDate(s.to) || s.from > s.to) bad('invalidDates');
    if (s.type === benefit) {
      if (!PERCENTS.includes(s.benefitPercent)) bad('invalidBenefitPercent');
      if (!bucketOf(ctx, plan, s.bucket)) bad('unknownBucket');
    } else if (s.bucket !== undefined || s.benefitPercent !== undefined) bad('bucketOnlyForBenefit');
  }
  const hc = plan.kontantstotteMonths ?? [];
  const hcParent = homeCareParentOf(plan, ctx);
  if (!Array.isArray(hc) || hc.some((m) => typeof m !== 'string' || !YEAR_MONTH.test(m)) || new Set(hc).size !== hc.length
    || (plan.homeCareParent !== undefined && (!PLAN_PARENTS.includes(plan.homeCareParent) || !ctx.people[plan.homeCareParent]))
    || (hc.length > 0 && !hcParent)) {
    violations.push({ code: 'malformedKontantstotteMonths', ruleId: null, sourceUrl: null });
  }
  if (violations.length) return result();

  for (const parent of PLAN_PARENTS) {
    const own = plan.segments.filter((s) => s.parent === parent).sort((a, b) => a.from.localeCompare(b.from));
    for (let i = 1; i < own.length; i += 1) {
      if (own[i].from <= own[i - 1].to) violations.push({ code: 'overlappingSegments', parent, date: own[i].from, ruleId: null, sourceUrl: null });
    }
  }
  if (violations.length) return result();

  const cal = ctx.cal;
  for (const s of plan.segments) {
    if (s.from < cal.from || s.to > cal.to) add('outsidePlanningWindow', 'perhevapaat.useByAge', { parent: s.parent, from: s.from, to: s.to });
  }
  if (violations.length) return result();

  const benefits = plan.segments.filter((s) => s.type === benefit);
  const { arrival } = ctx;

  // --- who may use which bucket, and how much -----------------------------------------------
  const usage = {};
  const transferred = {};
  for (const s of benefits) {
    const b = bucketOf(ctx, plan, s.bucket);
    const used = benefitDaysUsed(s, cal);
    usage[s.bucket] = (usage[s.bucket] ?? 0) + used;
    if (b.owner === s.parent) continue;
    if (SHARES.has(b.id)) transferred[b.id] = (transferred[b.id] ?? 0) + used;
    else add('bucketNotForThisParent', b.id === 'pregnancy' ? 'perhevapaat.pregnancyAllowanceDays' : 'perhevapaat.singleParentDays', { parent: s.parent, bucket: s.bucket });
  }
  const bucketRule = { pregnancy: 'perhevapaat.pregnancyAllowanceDays', soleShare: 'perhevapaat.singleParentDays' };
  for (const b of quota.buckets) {
    if ((usage[b.id] ?? 0) > b.days + EPS) add('bucketOverused', bucketRule[b.id] ?? 'perhevapaat.parentalAllowanceDaysPerParent', { bucket: b.id, used: usage[b.id], available: b.days });
    const moved = transferred[b.id] ?? 0;
    if (moved > b.transferableDays + EPS) add('transferTooLarge', 'perhevapaat.transferableDays', { bucket: b.id, transferred: moved, max: b.transferableDays });
    // Only whole days can be given away, so the days the other parent uses must add up to whole days.
    if (Math.abs(moved - Math.round(moved)) > EPS) add('transferNotWholeDays', 'perhevapaat.transferWholeDaysOnly', { bucket: b.id, transferred: moved });
  }

  // --- timing --------------------------------------------------------------------------------
  for (const s of benefits) {
    if (s.to > quota.latestUseDate) add('afterLatestUseDate', 'perhevapaat.useByAge', { parent: s.parent, date: s.to });
  }
  const pregnancy = benefits.filter((s) => s.bucket === 'pregnancy');
  if (pregnancy.length) {
    const days = bucketOf(ctx, plan, 'pregnancy').days;
    // 40 payment days in a row at the full amount.
    if (pregnancy.length > 1 || pregnancy[0].benefitPercent !== 100 || Math.abs(usage.pregnancy - days) > EPS) {
      add('pregnancyAllowanceNotOneRun', 'perhevapaat.pregnancyAllowanceDays', { used: usage.pregnancy, required: days });
    }
    const { earliestStart, latestStart, afterBirthStart } = ctx.marks;
    const birth = ctx.household.event.birthDate;
    const from = pregnancy[0].from;
    const inWindow = from >= earliestStart && from <= latestStart && (!birth || from <= birth);
    const afterEarlyBirth = Boolean(birth) && birth < latestStart && from === afterBirthStart;
    if (!inWindow && !afterEarlyBirth) add('pregnancyStartOutsideWindow', 'perhevapaat.pregnancyAllowanceStartWindow', { date: from, earliest: earliestStart, latest: latestStart });
  }
  const pregnancyEnd = pregnancy.map((s) => s.to).sort().at(-1);
  for (const s of benefits) {
    if (s.bucket === 'pregnancy') continue;
    if (!ctx.isBirth) {
      if (s.from < arrival) add('beforeTakeover', 'perhevapaat.adoption', { parent: s.parent, date: s.from });
    } else if (s.parent === 'mother' && ctx.people.mother?.role === 'mother') {
      // The birthing parent's parental allowance starts after the pregnancy allowance, or at the birth.
      if (s.from < arrival || (pregnancyEnd && s.from <= pregnancyEnd)) add('parentalBeforePregnancyEnds', 'perhevapaat.parentalAllowanceEarliestStart', { parent: s.parent, date: s.from });
    } else if (s.from < arrival) add('parentalBeforeBirth', 'perhevapaat.parentalAllowanceEarliestStart', { parent: s.parent, date: s.from });
  }

  // --- partial allowance ---------------------------------------------------------------------
  for (const s of benefits) {
    if (s.benefitPercent === 50 && !ctx.people[s.parent].partialAllowanceAgreed) {
      add('partialNotAgreed', 'perhevapaat.partialParentalAllowance', { parent: s.parent, date: s.from });
    }
  }

  // --- days both parents are paid ------------------------------------------------------------
  if (benefits.some((s) => s.parent === 'mother') && benefits.some((s) => s.parent === 'partner')) {
    const lanes = layout(plan, cal);
    let together = 0;
    let first;
    for (let i = 0; i < cal.length; i += 1) {
      if (!cal.pay[i]) continue;
      const m = lanes.mother[i];
      const p = lanes.partner[i];
      if (m?.type !== benefit || p?.type !== benefit) continue;
      // Both on partial allowance: these days do not count towards the 18.
      if (m.benefitPercent === 50 && p.benefitPercent === 50) continue;
      together += 1;
      first ??= cal.dates[i];
    }
    if (together > quota.simultaneousDays) add('simultaneousDaysExceeded', 'perhevapaat.simultaneousDays', { days: together, max: quota.simultaneousDays, date: first });
  }

  // --- the employer's limit on leave periods --------------------------------------------------
  const limit = rules.get('perhevapaat.employerPeriodLimit', ctx.when).value;
  for (const parent of PLAN_PARENTS) {
    if (!ctx.people[parent]?.employerLimitsPeriods) continue;
    const segs = benefits.filter((s) => s.parent === parent && s.bucket !== 'pregnancy').sort((a, b) => a.from.localeCompare(b.from));
    const periods = [];
    for (const s of segs) {
      const last = periods.at(-1);
      if (last && nextPaymentDay(last.to, ctx.isPublicHoliday) >= s.from) {
        last.to = s.to;
        last.days += segmentWeekdays(s, cal);
      } else periods.push({ from: s.from, to: s.to, days: segmentWeekdays(s, cal) });
    }
    if (periods.length > limit.maxPeriods) add('tooManyLeavePeriods', 'perhevapaat.employerPeriodLimit', { parent, periods: periods.length, max: limit.maxPeriods });
    const short = periods.find((p) => p.days < limit.minPeriodWorkingDays);
    if (short) add('leavePeriodTooShort', 'perhevapaat.employerPeriodLimit', { parent, date: short.from, days: short.days, min: limit.minPeriodWorkingDays });
  }

  // --- annual leave ---------------------------------------------------------------------------
  for (const parent of PLAN_PARENTS) {
    const segs = plan.segments.filter((s) => s.parent === parent && s.type === holiday);
    if (segs.length === 0) continue;
    const perYear = new Map();
    for (const s of segs) {
      const to = cal.idx(s.to);
      for (let i = cal.idx(s.from); i <= to; i += 1) if (cal.pay[i]) perYear.set(cal.year[i], (perYear.get(cal.year[i]) ?? 0) + 1);
    }
    const allowance = holidayAllowance(ctx, parent);
    const years = [...perYear.keys()].sort();
    let used = 0;
    for (let y = years[0]; y <= years.at(-1); y += 1) {
      used += perYear.get(y) ?? 0;
      const available = holidayCarriedOver(ctx, parent) + allowance * (y - years[0] + 1);
      if (used > available) { add('holidayDaysExceeded', 'holidays.annualLeaveAccrual', { parent, year: y, used, available }); break; }
    }
  }

  // --- child-care leave (hoitovapaa) ----------------------------------------------------------
  const care = plan.segments.filter((s) => s.type === careLeave);
  if (care.length) {
    const rule = 'tyosuhde.childCareLeave';
    const c = rules.get(rule, ctx.when).value;
    const until = ctx.marks.thirdBirthday;
    for (const parent of PLAN_PARENTS) {
      const own = care.filter((s) => s.parent === parent);
      if (own.length > c.periods) add('careLeaveTooManyPeriods', rule, { parent, periods: own.length, max: c.periods });
    }
    for (const s of care) {
      if (s.to >= until) add('careLeaveAfterAgeLimit', rule, { parent: s.parent, date: s.to });
      if (s.from < arrival) add('careLeaveBeforeArrival', rule, { parent: s.parent, date: s.from });
      if (s.to < addDays(addMonthsToDate(s.from, c.minPeriodMonths), -1)) add('careLeaveTooShort', rule, { parent: s.parent, date: s.from });
    }
    const m = care.filter((s) => s.parent === 'mother');
    const p = care.filter((s) => s.parent === 'partner');
    const both = m.find((a) => p.some((b) => a.from <= b.to && b.from <= a.to));
    if (both) add('careLeaveBothParents', rule, { date: both.from });
  }

  // --- kotihoidon tuki ------------------------------------------------------------------------
  if (hc.length) {
    const window = homeCareWindow(ctx);
    const months = [...hc].sort();
    const parentLanes = layout(plan, cal)[hcParent];
    const carer = ctx.people[hcParent];
    const noWork = incomeOf(carer).employee + incomeOf(carer).selfEmployed === 0;
    const daycare = ctx.household.barnehageStart;
    // A run of months that started before 2027 continues under the old rules (kotihoidontuki.conditions2027).
    const oldRules = new Set();
    for (const [i, m] of months.entries()) {
      if (m < '2027-01' || (i > 0 && oldRules.has(months[i - 1]) && addMonths(months[i - 1], 1) === m)) oldRules.add(m);
    }
    for (const m of months) {
      if (!window.months.includes(m)) {
        add(`${m}-01` < ctx.marks.homeCareFrom ? 'homeCareChildTooYoung' : 'homeCareAfterAgeThree', window.ruleId, { month: m });
        continue;
      }
      if (daycare && m >= daycare) add('homeCareAfterDaycareStart', 'kotihoidontuki.eligibility', { month: m, barnehageStart: daycare });
      const a = Math.max(0, cal.idx(`${m}-01`));
      const z = cal.idx(lastDayOfMonth(m));
      let away = false;
      // The carer looks after the child: on child-care leave or annual leave every Monday to
      // Friday of the month, or without work at all. Not paid in a month with parental allowance.
      for (let i = a; i <= z; i += 1) {
        const own = parentLanes[i];
        if (!own && !noWork && weekday(cal.dates[i]) <= 5) away = true;
      }
      const withBenefit = benefits.some((s) => s.from <= lastDayOfMonth(m) && s.to >= `${m}-01`);
      if (withBenefit) add('homeCareWithParentalAllowance', 'kotihoidontuki.notWithParentalAllowance', { month: m });
      if (away) {
        if (oldRules.has(m)) add('homeCareCarerNotHome', 'kotihoidontuki.eligibility', { month: m, parent: hcParent });
        else add('homeCareCarerNotHome', 'kotihoidontuki.conditions2027', { month: m, parent: hcParent }, `${m}-01`);
      }
      if (!oldRules.has(m) && !(carer.residenceYearsInFinland >= 3)) {
        add('homeCareResidenceNotMet', 'kotihoidontuki.conditions2027', { month: m, parent: hcParent }, `${m}-01`);
      }
    }
  }

  return result(usage);
}
