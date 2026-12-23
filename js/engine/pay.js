// Household income under a plan, month by month, over whole calendar years.
//
// Whole years are used so that plans are compared on the same footing and tax can be
// estimated per income year. Any weekday without a segment is an ordinary working day. A year
// of ordinary work pays exactly the yearly income, whether it has 260, 261 or 262 weekdays;
// NAV's daily rate is always 1/260 of the basis.

import { SEGMENT_TYPES, PLAN_PARENTS, layout, firstBenefitDay } from './plan.js';
import { defaultStartDate } from './entitlement.js';
import { taxEstimator } from './tax.js';

const { benefit, holiday, careLeave } = SEGMENT_TYPES;
const PARTS = ['salary', 'navBenefit', 'employerTopUp', 'holiday', 'careLeave'];
const [SALARY, NAV, TOPUP, HOLIDAY, CARE] = [0, 1, 2, 3, 4];

// Tax functions per context, year and kind of income, with the year's rates looked up once.
const estimators = new WeakMap();
function taxFor(ctx, year, selfEmployedOnly) {
  if (!estimators.has(ctx)) estimators.set(ctx, new Map());
  const cache = estimators.get(ctx);
  const key = `${year}|${selfEmployedOnly}`;
  if (!cache.has(key)) cache.set(key, taxEstimator({ year, selfEmployedOnly, taxZone: ctx.household.taxZone }, ctx.rules));
  return cache.get(key);
}

// years: { fromYear, toYear } inclusive, inside the context's planning window.
// onDay(parent, dayIndex, segment, { salary, nav, topUp }) is called for every weekday when given.
export function computePay(plan, ctx, years = ctx.years, onDay = null) {
  const { rules, household, cal } = ctx;
  if (years.fromYear < ctx.years.fromYear || years.toYear > ctx.years.toYear || years.fromYear > years.toYear) {
    throw new Error(`Years ${years.fromYear}-${years.toYear} are outside the planning window ${ctx.years.fromYear}-${ctx.years.toYear}`);
  }
  const quota = ctx.quota[plan.rate];
  const coverage = quota.coveragePercent / 100;
  const from = `${years.fromYear}-01-01`;
  const to = `${years.toYear}-12-31`;
  const i0 = cal.idx(from);
  const i1 = cal.idx(to);
  const m0 = cal.month[i0];
  const monthCount = cal.month[i1] - m0 + 1;
  const yearCount = years.toYear - years.fromYear + 1;
  const lanes = layout(plan, cal);
  const refs = [];
  const notes = new Set();
  const cite = (id, when = ctx.when) => {
    const r = rules.get(id, when);
    refs.push({ ruleId: r.id, sourceUrl: r.sourceUrl });
    return r.value;
  };
  const divisor = cite('beregning.dailyDivisor', { date: from });

  const weekdays = new Array(yearCount).fill(0);
  for (let i = i0; i <= i1; i += 1) if (cal.isWeekday[i]) weekdays[cal.year[i] - years.fromYear] += 1;

  const people = {};
  const benefitDays = []; // { i, y, parent, amount } for holiday pay from NAV
  for (const parent of PLAN_PARENTS) {
    const person = ctx.people[parent];
    if (!person) continue;
    const basis = ctx.basisFor(parent, firstBenefitDay(plan, parent) ?? defaultStartDate(household, person));
    refs.push(...basis.refs);
    for (const n of basis.notes) notes.add(n);

    // What a normal working day earns, year by year.
    const usualDailyIn = weekdays.map((n) => basis.usualIncome / n);
    const employeeDailyIn = weekdays.map((n) => (person.income.employee ?? 0) / n);
    const benefitDaily = basis.dailyBasis * coverage;
    // The employer's top-up is assumed to follow the chosen coverage rate, like the benefit.
    const topUpDailyIn = weekdays.map((n) => basis.employerTopUpAnnual / n * coverage);
    if (basis.employerTopUpAnnual > 0) notes.add('employerTopUpAssumedToFollowCoverageRate');
    const carePaid = person.employerPaysCareLeave === true;

    const byMonth = new Float64Array(monthCount * PARTS.length);
    const byYear = new Float64Array(yearCount);
    const lane = lanes[parent];
    const salaryNotPaid = new Float64Array(yearCount);
    for (let i = i0; i <= i1; i += 1) {
      if (!cal.isWeekday[i]) continue;
      const seg = lane[i];
      const row = (cal.month[i] - m0) * PARTS.length;
      const y = cal.year[i] - years.fromYear;
      const usualDaily = usualDailyIn[y];
      let earned = usualDaily;
      if (!seg) byMonth[row + SALARY] += usualDaily;
      else if (seg.type === benefit) {
        const share = seg.benefitPercent / 100;
        const nav = benefitDaily * share;
        const top = topUpDailyIn[y] * share;
        const work = usualDaily * (1 - share);
        byMonth[row + NAV] += nav;
        byMonth[row + TOPUP] += top;
        byMonth[row + SALARY] += work;
        earned = nav + top + work;
        onDay?.(parent, i, seg, { salary: work, nav, topUp: top });
        salaryNotPaid[y] += Math.max(0, employeeDailyIn[y] * share - top);
        if (nav > 0) benefitDays.push({ i, y, parent, amount: nav });
      } else if (seg.type === holiday) {
        // A holiday day is paid like a working day (holiday pay earned the year before).
        byMonth[row + HOLIDAY] += usualDaily;
      } else if (seg.type === careLeave && carePaid) {
        byMonth[row + CARE] += usualDaily;
      } else {
        // Unpaid leave, or care leave the employer does not pay.
        earned = 0;
        salaryNotPaid[y] += employeeDailyIn[y];
      }
      byYear[y] += earned;
      if (onDay && seg?.type !== benefit) onDay(parent, i, seg, { salary: earned, nav: 0, topUp: 0 });
    }
    people[parent] = { person, basis, byMonth, byYear, salaryNotPaid, navHolidayPay: new Float64Array(yearCount) };
  }

  // Holiday pay from NAV: 10.2 % of the benefit paid for the first 12 (or 15) weeks of the
  // household's period, to employees only.
  const hp = cite('uttak.holidayPayFromNav');
  const firstDays = (plan.rate === 'full' ? hp.firstWeeksAtFullRate : hp.firstWeeksAtReducedRate) * 5;
  benefitDays.sort((a, b) => a.i - b.i);
  let counted = 0;
  let lastIndex = -1;
  for (const entry of benefitDays) {
    if (entry.i !== lastIndex) {
      if (counted >= firstDays) break;
      counted += 1;
      lastIndex = entry.i;
    }
    const p = people[entry.parent];
    if (p.basis.holidayPayFromNav) p.navHolidayPay[entry.y] += entry.amount * hp.percent / 100;
  }

  // Holiday pay from the employer is earned on what the employer pays. Salary not paid during
  // leave therefore lowers next year's holiday pay.
  const statutoryRate = cite('holidays.holidayPayRate', { date: from });
  const parents = {};
  let gross = 0;
  let net = 0;
  let usesEarlierYearRates = false;
  for (const parent of PLAN_PARENTS) {
    const p = people[parent];
    if (!p) continue;
    const rate = p.person.holidayPayPercent ?? statutoryRate;
    // Holiday pay is paid the year after it is earned (NAV pays by the end of May). What falls after
    // the last year is counted in the last year, so that no plan hides it.
    const holidayPay = [];
    const holidayPayEffect = new Float64Array(yearCount);
    for (let y = 0; y < yearCount; y += 1) {
      const fromNav = p.navHolidayPay[y];
      const lostFromEmployer = p.salaryNotPaid[y] * rate / 100;
      if (!fromNav && !lostFromEmployer) continue;
      const counted = Math.min(y + 1, yearCount - 1);
      holidayPayEffect[counted] += fromNav - lostFromEmployer;
      holidayPay.push({ earnedYear: years.fromYear + y, countedYear: years.fromYear + counted, fromNav, lostFromEmployer });
    }
    const sumOf = (key) => holidayPay.reduce((n, entry) => n + entry[key], 0);

    let earned = 0;
    let tax = 0;
    const byYear = [];
    for (let y = 0; y < yearCount; y += 1) {
      const income = p.byYear[y] + holidayPayEffect[y];
      const t = taxFor(ctx, years.fromYear + y, p.basis.selfEmployedOnly)(income);
      usesEarlierYearRates ||= t.usesEarlierYearRates;
      if (y === 0) refs.push(...t.refs);
      byYear.push({ year: years.fromYear + y, gross: t.income, estimatedTax: t.tax, estimatedNet: t.net });
      earned += income;
      tax += t.tax;
    }
    parents[parent] = {
      role: p.person.role,
      annualBasis: p.basis.annualBasis,
      g: p.basis.g,
      gross: Math.round(earned),
      estimatedNet: Math.round(earned - tax),
      navHolidayPay: Math.round(sumOf('fromNav')),
      employerHolidayPayLost: Math.round(sumOf('lostFromEmployer')),
      holidayPay,
      byYear,
    };
    gross += earned;
    net += earned - tax;
  }

  // Tax-free transfers.
  const ksByMonth = new Float64Array(monthCount);
  let kontantstotte = 0;
  const ksMonths = plan.kontantstotteMonths ?? [];
  if (ksMonths.length) {
    cite('tax.kontantstotteTaxFree');
    for (const key of ksMonths) {
      const m = cal.months.indexOf(key) - m0;
      if (m < 0 || m >= monthCount) continue;
      const amount = cite('kontantstotte.monthlyAmountByHours', { date: `${key}-01` })[0].amount * household.event.children;
      ksByMonth[m] += amount;
      kontantstotte += amount;
    }
  }
  const grant = ctx.entitlement.engangsstonad;
  const engangsstonad = grant?.certain && ctx.arrival >= from && ctx.arrival <= to ? grant.total : 0;
  if (engangsstonad) refs.push(...grant.refs);

  const totals = Object.fromEntries(PARTS.map((k) => [k, 0]));
  const monthly = [];
  for (let m = 0; m < monthCount; m += 1) {
    const entry = { month: cal.months[m0 + m], kontantstotte: ksByMonth[m], total: ksByMonth[m] };
    for (const parent of PLAN_PARENTS) {
      const p = people[parent];
      const row = {};
      PARTS.forEach((k, j) => {
        const value = p ? p.byMonth[m * PARTS.length + j] : 0;
        totals[k] += value;
        row[k] = Math.round(value);
        entry.total += row[k];
      });
      entry[parent] = row;
    }
    monthly.push(entry);
  }
  for (const k of PARTS) totals[k] = Math.round(totals[k]);

  const seen = new Set();
  return {
    years,
    gross: Math.round(gross + kontantstotte + engangsstonad),
    estimatedNet: Math.round(net + kontantstotte + engangsstonad),
    netIsEstimate: true,
    usesEarlierYearTaxRates: usesEarlierYearRates,
    totals: { ...totals, kontantstotte, engangsstonad },
    parents,
    monthly,
    notes: [...notes],
    refs: refs.filter((r) => !seen.has(r.ruleId) && seen.add(r.ruleId)),
  };
}
