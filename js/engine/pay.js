// Household income under a plan, month by month, over whole calendar years.
//
// Whole years are used so that plans are compared on the same footing and tax can be
// estimated per income year. Any weekday without a segment is an ordinary working day.

import { SEGMENT_TYPES, PLAN_PARENTS, timeline, firstBenefitDay } from './plan.js';
import { calculationBasis } from './basis.js';
import { defaultStartDate } from './entitlement.js';
import { estimateTax } from './tax.js';
import { isBenefitDay } from './dates.js';

const { benefit, holiday, unpaidLeave, careLeave } = SEGMENT_TYPES;
const PARTS = ['salary', 'navBenefit', 'employerTopUp', 'holiday', 'careLeave'];
const blank = () => Object.fromEntries(PARTS.map((k) => [k, 0]));

// years: { fromYear, toYear } inclusive.
export function computePay(plan, ctx, years) {
  const { rules, household } = ctx;
  const quota = ctx.quota[plan.rate];
  const coverage = quota.coveragePercent / 100;
  const from = `${years.fromYear}-01-01`;
  const to = `${years.toYear}-12-31`;
  const days = timeline(plan, from, to);
  const refs = [];
  const notes = new Set();
  const cite = (id, when = ctx.when) => {
    const r = rules.get(id, when);
    refs.push({ ruleId: r.id, sourceUrl: r.sourceUrl });
    return r.value;
  };
  const divisor = cite('beregning.dailyDivisor', { date: from });

  const months = new Map();
  const month = (date) => {
    const key = date.slice(0, 7);
    if (!months.has(key)) months.set(key, { month: key, mother: blank(), partner: blank(), kontantstotte: 0 });
    return months.get(key);
  };

  const people = {};
  const benefitByDate = []; // { date, parent, amount } for holiday pay from NAV
  for (const parent of PLAN_PARENTS) {
    const person = ctx.people[parent];
    if (!person) continue;
    const startDate = firstBenefitDay(plan, parent) ?? defaultStartDate(household, person);
    const basis = calculationBasis(person, rules, { birthOrTakeover: ctx.when.birthOrTakeover, startDate });
    refs.push(...basis.refs);
    for (const n of basis.notes) notes.add(n);

    const usualDaily = basis.totalIncome / divisor; // what a normal working day earns
    const employeeDaily = (person.income.employee ?? 0) / divisor;
    const benefitDaily = basis.dailyBasis * coverage;
    // The employer's top-up is assumed to follow the chosen coverage rate, like the benefit.
    const topUpDaily = basis.employerTopUpAnnual / divisor * coverage;
    if (topUpDaily > 0) notes.add('employerTopUpAssumedToFollowCoverageRate');
    const carePaid = person.employerPaysCareLeave === true;

    const perYear = new Map();
    let salaryNotPaidByEmployer = 0;
    for (let i = 0; i < days.dates.length; i += 1) {
      const date = days.dates[i];
      if (!isBenefitDay(date)) continue;
      const seg = days[parent][i];
      const m = month(date)[parent];
      const year = date.slice(0, 4);
      let earned = 0;
      if (!seg) {
        m.salary += usualDaily;
        earned = usualDaily;
      } else if (seg.type === benefit) {
        const share = seg.benefitPercent / 100;
        const nav = benefitDaily * share;
        const top = topUpDaily * share;
        const work = usualDaily * (1 - share);
        m.navBenefit += nav;
        m.employerTopUp += top;
        m.salary += work;
        earned = nav + top + work;
        salaryNotPaidByEmployer += Math.max(0, employeeDaily * share - top);
        if (nav > 0) benefitByDate.push({ date, parent, amount: nav });
      } else if (seg.type === holiday) {
        // A holiday day is paid like a working day (holiday pay earned the year before).
        m.holiday += usualDaily;
        earned = usualDaily;
      } else if (seg.type === careLeave) {
        if (carePaid) { m.careLeave += usualDaily; earned = usualDaily; } else salaryNotPaidByEmployer += employeeDaily;
      } else if (seg.type === unpaidLeave) {
        salaryNotPaidByEmployer += employeeDaily;
      }
      perYear.set(year, (perYear.get(year) ?? 0) + earned);
    }
    people[parent] = { person, basis, perYear, salaryNotPaidByEmployer };
  }

  // Holiday pay from NAV: 10.2 % of the benefit paid for the first 12 (or 15) weeks of the
  // household's period, to employees only.
  const hp = cite('uttak.holidayPayFromNav');
  const firstDays = (plan.rate === 'full' ? hp.firstWeeksAtFullRate : hp.firstWeeksAtReducedRate) * 5;
  const counted = new Set();
  benefitByDate.sort((a, b) => a.date.localeCompare(b.date));
  for (const entry of benefitByDate) {
    if (!counted.has(entry.date)) {
      if (counted.size >= firstDays) break;
      counted.add(entry.date);
    }
    const p = people[entry.parent];
    if (p.basis.holidayPayFromNav) p.navHolidayPay = (p.navHolidayPay ?? 0) + entry.amount * hp.percent / 100;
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
    const navHolidayPay = p.navHolidayPay ?? 0;
    const employerHolidayPayLost = p.salaryNotPaidByEmployer * rate / 100;
    const holidayPayEffect = navHolidayPay - employerHolidayPayLost;

    let earned = 0;
    let tax = 0;
    const byYear = [];
    const lastYear = String(years.toYear);
    for (let y = years.fromYear; y <= years.toYear; y += 1) {
      // The holiday-pay effect is paid out the following year; it is booked in the last year.
      const income = (p.perYear.get(String(y)) ?? 0) + (String(y) === lastYear ? holidayPayEffect : 0);
      const t = estimateTax(income, { year: y, selfEmployedOnly: p.basis.selfEmployedOnly, taxZone: household.taxZone }, rules);
      usesEarlierYearRates ||= t.usesEarlierYearRates;
      refs.push(...t.refs);
      byYear.push({ year: y, gross: t.income, estimatedTax: t.tax, estimatedNet: t.net });
      earned += income;
      tax += t.tax;
    }
    parents[parent] = {
      role: p.person.role,
      annualBasis: p.basis.annualBasis,
      g: p.basis.g,
      gross: Math.round(earned),
      estimatedNet: Math.round(earned - tax),
      navHolidayPay: Math.round(navHolidayPay),
      employerHolidayPayLost: Math.round(employerHolidayPayLost),
      byYear,
    };
    gross += earned;
    net += earned - tax;
  }

  // Tax-free transfers.
  let kontantstotte = 0;
  const ksMonths = plan.kontantstotteMonths ?? [];
  if (ksMonths.length) {
    cite('tax.kontantstotteTaxFree');
    for (const key of ksMonths) {
      if (key < from.slice(0, 7) || key > to.slice(0, 7)) continue;
      const table = cite('kontantstotte.monthlyAmountByHours', { date: `${key}-01` });
      const amount = table[0].amount * household.event.children;
      month(`${key}-01`).kontantstotte += amount;
      kontantstotte += amount;
    }
  }
  const grant = ctx.entitlement.engangsstonad;
  const engangsstonad = grant?.certain && ctx.arrival >= from && ctx.arrival <= to ? grant.total : 0;
  if (engangsstonad) refs.push(...grant.refs);

  const totals = Object.fromEntries(PARTS.map((k) => [k, 0]));
  const monthly = [...months.values()].sort((a, b) => a.month.localeCompare(b.month)).map((m) => {
    for (const parent of PLAN_PARENTS) for (const k of PARTS) { totals[k] += m[parent][k]; m[parent][k] = Math.round(m[parent][k]); }
    m.total = PLAN_PARENTS.reduce((s, parent) => s + PARTS.reduce((t, k) => t + m[parent][k], 0), 0) + m.kontantstotte;
    return m;
  });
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
