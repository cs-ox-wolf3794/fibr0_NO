// Checks a plan against the rules. A plan that passes uses only what the rule data permits;
// every violation names the rule it breaks and the official page that rule comes from.

import { SEGMENT_TYPES, PLAN_PARENTS, bucketOf, layout, benefitDaysUsed, segmentWeekdays } from './plan.js';
import { addDays, addBenefitDays, daysBetween, isBenefitDay, isIsoDate } from '../core/dates.js';
import { isPercent } from './household.js';

const EPS = 1e-6;
const { benefit, holiday, unpaidLeave, careLeave } = SEGMENT_TYPES;
const OWN_QUOTA = new Set(['motherQuota', 'partnerQuota']);

const monthOf = (date) => date.slice(0, 7);
function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`;
}
const nextWeekday = (date) => {
  let d = addDays(date, 1);
  while (!isBenefitDay(d)) d = addDays(d, 1);
  return d;
};

// The calendar months in which kontantstøtte can be paid for this household.
export function kontantstotteWindow(ctx) {
  const { rules, household } = ctx;
  if (ctx.isBirth) {
    const w = rules.get('kontantstotte.ageWindow').value;
    const birthMonth = monthOf(ctx.arrival);
    const months = [];
    for (let age = w.fromMonth; age <= w.toMonth; age += 1) months.push(addMonths(birthMonth, age));
    return { months, max: rules.get('kontantstotte.maxMonths').value, ruleId: 'kontantstotte.ageWindow' };
  }
  // Adopted children: seven months from the month after the full-rate benefit period would end.
  const a = rules.get('kontantstotte.adoptedChildren').value;
  const fullRateEnd = addBenefitDays(household.event.takeoverDate, ctx.rules.get('foreldrepenger.totalDays.adoption', ctx.when).value.full);
  const first = addMonths(monthOf(addDays(fullRateEnd, -1)), 1);
  return { months: Array.from({ length: a.months }, (_, i) => addMonths(first, i)), max: a.months, ruleId: 'kontantstotte.adoptedChildren' };
}

// Working days of holiday a parent has per year (Monday to Friday).
export function holidayAllowance(ctx, parent) {
  const stated = ctx.people[parent]?.holidayDaysPerYear;
  if (stated !== undefined) return stated;
  // The statutory 25 virkedager count Saturdays: four weeks and one day for a Monday-to-Friday job.
  return Math.ceil(ctx.rules.get('holidays.statutoryHolidayDays').value * 5 / 6);
}

// Holiday days brought along from the year before the first holiday in the plan.
export const holidayCarriedOver = (ctx, parent) => ctx.people[parent]?.holidayDaysCarriedOver ?? 0;

export function validatePlan(plan, ctx) {
  const { rules } = ctx;
  const violations = [];
  const add = (code, ruleId, detail = {}) => {
    const r = rules.get(ruleId, { ...ctx.when, date: ctx.arrival });
    violations.push({ code, ruleId, sourceUrl: r.sourceUrl, ...detail });
  };
  const result = (usage = {}) => ({ ok: violations.length === 0, violations, usage });

  // --- structure ---------------------------------------------------------------------------
  if (!plan || !['full', 'reduced'].includes(plan.rate) || !Array.isArray(plan.segments)) {
    violations.push({ code: 'malformedPlan', ruleId: null, sourceUrl: null });
    return result();
  }
  const quota = ctx.quota[plan.rate];
  for (const [i, s] of plan.segments.entries()) {
    const bad = (why) => violations.push({ code: 'malformedSegment', why, index: i, ruleId: null, sourceUrl: null });
    if (!s || typeof s !== 'object') { bad('notAnObject'); continue; }
    if (!Object.values(SEGMENT_TYPES).includes(s.type)) bad('unknownType');
    if (!PLAN_PARENTS.includes(s.parent) || !ctx.people[s.parent]) bad('unknownParent');
    if (!isIsoDate(s.from) || !isIsoDate(s.to) || s.from > s.to) bad('invalidDates');
    if (s.type === benefit) {
      if (!isPercent(s.benefitPercent)) bad('invalidBenefitPercent');
      if (!bucketOf(ctx, plan, s.bucket)) bad('unknownBucket');
    } else if (s.bucket !== undefined || s.benefitPercent !== undefined) bad('bucketOnlyForBenefit');
  }
  if (violations.length) return result();

  for (const parent of PLAN_PARENTS) {
    const own = plan.segments.filter((s) => s.parent === parent).sort((a, b) => a.from.localeCompare(b.from));
    for (let i = 1; i < own.length; i += 1) {
      if (own[i].from <= own[i - 1].to) violations.push({ code: 'overlappingSegments', parent, date: own[i].from, ruleId: null, sourceUrl: null });
    }
  }
  if (violations.length) return result();

  // Everything is planned inside the window from the year leave can first start to the year
  // the benefit must be used by.
  const cal = ctx.cal;
  for (const s of plan.segments) {
    if (s.from < cal.from || s.to > cal.to) add('outsidePlanningWindow', 'foreldrepenger.latestUseYears', { parent: s.parent, from: s.from, to: s.to });
  }
  if (violations.length) return result();

  const benefits = plan.segments.filter((s) => s.type === benefit);
  const arrival = ctx.arrival;
  const { sixWeeksEnd, aroundBirth, aroundFrom, aroundTo } = ctx.marks;

  // --- who may use which bucket, and how much ---------------------------------------------------
  const usage = {};
  for (const s of benefits) {
    const b = bucketOf(ctx, plan, s.bucket);
    if (b.owner !== 'either' && b.owner !== s.parent) add('bucketNotForThisParent', 'foreldrepenger.quotaDays', { parent: s.parent, bucket: s.bucket });
    usage[s.bucket] = (usage[s.bucket] ?? 0) + benefitDaysUsed(s, cal);
  }
  for (const b of quota.buckets) {
    if ((usage[b.id] ?? 0) > b.days + EPS) add('bucketOverused', b.id === 'shared' ? 'foreldrepenger.sharedPeriodDays' : 'foreldrepenger.quotaDays', { bucket: b.id, used: usage[b.id], available: b.days });
  }

  // --- timing limits -------------------------------------------------------------------------
  for (const s of benefits) {
    if (s.to > quota.latestUseDate) add('afterLatestUseDate', 'foreldrepenger.latestUseYears', { parent: s.parent, date: s.to });
  }

  if (ctx.isBirth) {
    const { earliestStart: earliest, latestStart } = ctx.marks;
    for (const s of benefits) {
      if (s.from >= arrival) {
        if (s.bucket === 'beforeBirth') add('beforeBirthDaysAfterBirth', 'foreldrepenger.motherReservedDays', { date: s.from });
        continue;
      }
      // Benefit before the child is born.
      if (s.parent === 'partner') {
        if (s.from < aroundFrom) add('partnerBeforeBirth', 'uttak.fatherAroundBirth', { date: s.from });
        continue;
      }
      if (s.from < earliest) add('tooEarlyBeforeBirth', 'foreldrepenger.startBeforeBirthDays', { date: s.from });
      if (s.bucket === 'motherQuota') add('motherQuotaBeforeBirth', 'foreldrepenger.motherReservedDays', { date: s.from });
      if (s.bucket === 'beforeBirth' && s.from < latestStart) add('beforeBirthDaysTooEarly', 'foreldrepenger.startBeforeBirthDays', { date: s.from });
      if (s.benefitPercent < 100) add('gradedInReservedPart', 'uttak.graded.notInMotherReservedPart', { date: s.from });
    }
    // The three weeks before the due date must be taken: unused days lapse.
    const before = bucketOf(ctx, plan, 'beforeBirth');
    if (before && (usage.beforeBirth ?? 0) < before.days - EPS) {
      add('mustStartThreeWeeksBeforeDue', 'foreldrepenger.startBeforeBirthDays', { used: usage.beforeBirth ?? 0, required: before.days });
    }
  } else {
    for (const s of benefits) if (s.from < arrival) add('beforeTakeover', 'foreldrepenger.adoptionEarliestStart', { date: s.from });
  }

  // --- day-by-day checks -----------------------------------------------------------------------
  let first = arrival;
  let last = sixWeeksEnd;
  for (const s of plan.segments) {
    if (s.from < first) first = s.from;
    if (s.to > last) last = s.to;
  }
  const days = plan.segments.length ? layout(plan, cal) : null;
  const { activityThreshold: threshold, simultaneous, maxMultiples } = ctx.marks;
  const reservedBucket = quota.buckets.find((b) => b.reservedAfterBirthDays > 0);
  const motherEntitled = Boolean(reservedBucket);
  const motherStated = ctx.people.mother?.activityPercent;
  let aroundBirthUsed = 0;
  const once = new Set();
  const addOnce = (code, ruleId, detail) => { if (!once.has(code)) { once.add(code); add(code, ruleId, detail); } };

  if (days) {
    const end = cal.idx(last);
    for (let i = cal.idx(first); i <= end; i += 1) {
      if (!cal.isWeekday[i]) continue;
      const date = cal.dates[i];
      const m = days.mother[i];
      const p = days.partner[i];

      // The mother's first six weeks after the birth: full benefit, no work, no holiday.
      if (ctx.isBirth && motherEntitled && date >= arrival && date < sixWeeksEnd) {
        if (!m || m.type !== benefit) {
          addOnce(m?.type === holiday ? 'holidayInFirstSixWeeks' : 'motherFirstSixWeeks', m?.type === holiday ? 'uttak.holiday.notInFirstSixWeeks' : 'foreldrepenger.motherReservedDays', { date });
        } else if (m.benefitPercent < 100) addOnce('gradedInReservedPart', 'uttak.graded.notInMotherReservedPart', { date });
        else if (m.bucket !== reservedBucket.id) addOnce('firstSixWeeksFromWrongBucket', 'foreldrepenger.motherReservedDays', { date, bucket: m.bucket });
      }

      const mb = m?.type === benefit ? m : null;
      const pb = p?.type === benefit ? p : null;

      // Both parents on benefit the same day.
      if (mb && pb) {
        const sum = mb.benefitPercent + pb.benefitPercent;
        if (sum > 100) {
          const isMultiples = mb.bucket === 'multiples' || pb.bucket === 'multiples';
          const aroundOk = pb.bucket === 'partnerQuota' && date >= aroundFrom && date < aroundTo && aroundBirthUsed < aroundBirth.days;
          const [quotaSeg, otherSeg] = OWN_QUOTA.has(mb.bucket) ? [mb, pb] : [pb, mb];
          const quotaPlusShared = date >= sixWeeksEnd && OWN_QUOTA.has(quotaSeg.bucket) && otherSeg.bucket === 'shared'
            && otherSeg.benefitPercent <= simultaneous.otherParentMaxPercent && sum <= simultaneous.maxCombinedPercent;
          if (isMultiples) {
            if (sum > maxMultiples) addOnce('simultaneousTooHigh', 'uttak.simultaneous.multiplesMaxPercent', { date, percent: sum });
          } else if (aroundOk) aroundBirthUsed += 1;
          else if (!quotaPlusShared) addOnce('simultaneousTooHigh', 'uttak.simultaneous.maxPercent', { date, percent: sum });
        }
      }

      // The partner uses days that require the mother to be in an accepted activity.
      if (pb && bucketOf(ctx, plan, pb.bucket).activityRequirement) {
        let activity;
        if (mb) activity = 100 - mb.benefitPercent; // graded benefit: she works the rest
        else if (m) activity = 0; // holiday or unpaid leave is not counted as activity (strict reading)
        else activity = motherStated ?? (ctx.case === 'onlyPartner' ? 0 : 100);
        const allowed = activity >= threshold ? 100 : activity;
        if (pb.benefitPercent > allowed) {
          addOnce('activityRequirementNotMet', ctx.case === 'onlyPartner' ? 'uttak.activityRequirement.daysLostWhenNotMet' : 'uttak.activityRequirement.appliesToSharedPeriod', { date, motherActivityPercent: activity, allowedPercent: allowed });
        }
      }
    }
  }

  // --- holiday ---------------------------------------------------------------------------------
  for (const parent of PLAN_PARENTS) {
    const segs = plan.segments.filter((s) => s.parent === parent && s.type === holiday);
    if (segs.length === 0) continue;
    const perYear = new Map();
    for (const s of segs) {
      const to = cal.idx(s.to);
      for (let i = cal.idx(s.from); i <= to; i += 1) {
        if (cal.isWeekday[i] && !cal.red[i]) perYear.set(String(cal.year[i]), (perYear.get(String(cal.year[i])) ?? 0) + 1);
      }
    }
    // Holiday not taken because of leave carries over, so the limit is cumulative over the years.
    const allowance = holidayAllowance(ctx, parent);
    const years = [...perYear.keys()].sort();
    let used = 0;
    for (let y = Number(years[0]); y <= Number(years.at(-1)); y += 1) {
      used += perYear.get(String(y)) ?? 0;
      const available = holidayCarriedOver(ctx, parent) + allowance * (y - Number(years[0]) + 1);
      if (used > available) { add('holidayDaysExceeded', 'holidays.statutoryHolidayDays', { parent, year: y, used, available }); break; }
    }
  }

  // --- unpaid leave ----------------------------------------------------------------------------
  const lastBenefitDay = benefits.map((s) => s.to).sort().at(-1);
  for (const parent of PLAN_PARENTS) {
    const segs = plan.segments.filter((s) => s.parent === parent && s.type === unpaidLeave);
    if (segs.length === 0) continue;
    const limitRule = ctx.isSole ? 'permisjon.additionalLeaveSoleCarerYears' : 'permisjon.additionalLeaveMonthsPerParent';
    const limitDays = ctx.isSole ? rules.get(limitRule).value * 365 : Math.round(rules.get(limitRule).value / 12 * 365);
    const total = segs.reduce((n, s) => n + daysBetween(s.from, s.to) + 1, 0);
    if (total > limitDays) add('unpaidLeaveTooLong', limitRule, { parent, days: total, limit: limitDays });
    if (plan.segments.some((s) => s.parent === parent && s.type === benefit && s.benefitPercent < 100)) {
      add('unpaidLeaveNotWithPartialLeave', 'permisjon.additionalLeaveMonthsPerParent', { parent });
    }
    // It must follow directly after leave: the parent's own, or the end of the household's paid period.
    const ownEnds = plan.segments.filter((s) => s.parent === parent).map((s) => nextWeekday(s.to));
    for (const s of segs) {
      const start = isBenefitDay(s.from) ? s.from : nextWeekday(s.from);
      const follows = ownEnds.includes(start) || (lastBenefitDay && nextWeekday(lastBenefitDay) === start);
      if (!follows) add('unpaidLeaveNotDirectlyAfterLeave', 'permisjon.additionalLeaveMonthsPerParent', { parent, date: s.from });
    }
    // Unpaid leave with benefit left to take is a postponement. When only the partner is
    // entitled, the mother must be in activity then too, or the days are lost.
    if (ctx.case === 'onlyPartner' && !motherStated) {
      const paused = segs.find((s) => benefits.some((b) => b.parent === parent && b.from > s.to));
      if (paused) add('postponementNeedsMotherActivity', 'uttak.postponement.fatherOnlyNeedsMotherActivity', { parent, date: paused.from });
    }
  }

  // --- care leave around the birth -------------------------------------------------------------
  const care = plan.segments.filter((s) => s.type === careLeave);
  if (care.length) {
    const limit = rules.get('permisjon.careLeaveWeeks').value * 5;
    let used = 0;
    for (const s of care) {
      if (s.parent !== 'partner' || !ctx.isBirth) add('careLeaveOnlyForPartnerAtBirth', 'permisjon.careLeaveWeeks', { parent: s.parent });
      else if (s.from < aroundFrom || s.to >= aroundTo) add('careLeaveNotAroundBirth', 'permisjon.careLeaveWeeks', { date: s.from });
      used += segmentWeekdays(s, cal);
    }
    if (used > limit) add('careLeaveTooLong', 'permisjon.careLeaveWeeks', { days: used, limit });
  }

  // --- kontantstøtte ---------------------------------------------------------------------------
  const ks = plan.kontantstotteMonths ?? [];
  if (!Array.isArray(ks) || ks.some((m) => typeof m !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) || new Set(ks).size !== ks.length) {
    violations.push({ code: 'malformedKontantstotteMonths', ruleId: null, sourceUrl: null });
  } else if (ks.length) {
    const window = kontantstotteWindow(ctx);
    if (ks.length > window.max) add('kontantstotteTooManyMonths', ctx.isBirth ? 'kontantstotte.maxMonths' : 'kontantstotte.adoptedChildren', { months: ks.length, max: window.max });
    for (const m of ks) {
      if (!window.months.includes(m)) add('kontantstotteOutsideWindow', window.ruleId, { month: m });
      // From the month the child starts barnehage the amount depends on agreed hours; full
      // support is only counted for months before that.
      const start = ctx.household.barnehageStart;
      if (start && m >= start) add('kontantstotteAfterBarnehageStart', 'kontantstotte.monthlyAmountByHours', { month: m, barnehageStart: start });
    }
  }

  return result(usage);
}
