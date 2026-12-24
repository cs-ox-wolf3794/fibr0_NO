// Household income under a Finnish plan, month by month, over whole calendar years.
//
// Same result shape as the Norwegian computePay, so the interface can show both. The shared key
// names keep their Norwegian spelling; in Finland they mean:
//   navBenefit     Kela's raskausraha and vanhempainraha
//   employerTopUp  salary the employer pays during leave (employerPaidDays); Kela then pays the
//                  allowance to the employer, so the household gets the salary instead
//   kontantstotte  kotihoidon tuki (home care allowance), taxable income of the parent at home
//   engangsstonad  always 0: Finland has no lump-sum grant in its place
//
// Salary is earned on Monday to Friday: a year of ordinary work pays exactly the yearly income.
// Allowance is paid on payment days, Monday to Saturday less public holidays
// (perhevapaat.paymentWeekdays, perhevapaat.publicHolidaysNotPaymentDays).

import { SEGMENT_TYPES, PLAN_PARENTS, layout, firstBenefitDay } from './plan.js';
import { defaultStartDate } from './entitlement.js';
import { incomeOf } from './household.js';
import { taxEstimator } from './tax.js';
import { yearRule } from './days.js';
import { homeCareParentOf } from './validate.js';

const { benefit, holiday, careLeave } = SEGMENT_TYPES;
const PARTS = ['salary', 'navBenefit', 'employerTopUp', 'holiday', 'careLeave'];
const [SALARY, NAV, TOPUP, HOLIDAY] = [0, 1, 2, 3];

const estimators = new WeakMap();
function taxFor(ctx, year) {
  if (!estimators.has(ctx)) estimators.set(ctx, new Map());
  const cache = estimators.get(ctx);
  if (!cache.has(year)) {
    const h = ctx.household;
    cache.set(year, taxEstimator({
      year,
      municipalTaxPercent: h.municipalTaxPercent,
      churchTaxPercent: h.churchMember ? h.churchTaxPercent : undefined,
      children: h.event.children,
      single: ctx.isSole,
    }, ctx.rules));
  }
  return cache.get(year);
}

// Kotihoidon tuki for one month: the care allowance for the child (and each further child under
// 3 born together) plus the income-tested care supplement (kotihoidontuki.careAllowanceAmounts,
// kotihoidontuki.careSupplementIncomeTest). Family income is the other parent's usual monthly
// income; the parent at home is taken to earn nothing. Municipal supplements are not modelled.
export function homeCareAmount(ctx, month, carer) {
  const year = Number(month.slice(0, 4));
  const amounts = yearRule(ctx.rules, 'kotihoidontuki.careAllowanceAmounts', year);
  const test = yearRule(ctx.rules, 'kotihoidontuki.careSupplementIncomeTest', year);
  const children = ctx.household.event.children;
  const base = amounts.value.firstChildUnder3 + amounts.value.eachOtherChildUnder3 * (children - 1);
  const other = carer === 'mother' ? ctx.people.partner : ctx.people.mother;
  const { employee, selfEmployed } = incomeOf(other);
  const familyIncome = (employee + selfEmployed) / 12;
  const size = (ctx.isSole ? 1 : 2) + children;
  const rows = test.value;
  const row = rows.find((r) => r.familySize === size) ?? rows.reduce((a, b) => (b.familySize > a.familySize ? b : a));
  const supplement = Math.max(0, amounts.value.careSupplementMax - Math.max(0, familyIncome - row.fullSupplementUpToGrossMonthly) * row.reductionPercent / 100);
  return {
    amount: Math.round((base + supplement) * 100) / 100,
    careAllowance: base,
    careSupplement: Math.round(supplement * 100) / 100,
    fallback: amounts.fallback || test.fallback,
    refs: [{ ruleId: amounts.id, sourceUrl: amounts.sourceUrl }, { ruleId: test.id, sourceUrl: test.sourceUrl }],
  };
}

// years: { fromYear, toYear } inclusive, inside the context's planning window.
// onDay(parent, dayIndex, segment, { salary, nav, topUp }) is called for every Monday to Saturday.
export function computePay(plan, ctx, years = ctx.years, onDay = null) {
  const { rules, household, cal } = ctx;
  if (years.fromYear < ctx.years.fromYear || years.toYear > ctx.years.toYear || years.fromYear > years.toYear) {
    throw new Error(`Years ${years.fromYear}-${years.toYear} are outside the planning window ${ctx.years.fromYear}-${ctx.years.toYear}`);
  }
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
  const hasBenefit = plan.segments.some((s) => s.type === benefit);
  if (hasBenefit) {
    cite('perhevapaat.paymentWeekdays', { date: ctx.arrival });
    cite('perhevapaat.publicHolidaysNotPaymentDays', { date: ctx.arrival });
  }
  const partial = plan.segments.some((s) => s.type === benefit && s.benefitPercent === 50)
    ? cite('perhevapaat.partialParentalAllowance') : null;

  // Monday-to-Friday days per year: a working day's share of the yearly income.
  const workdays = new Array(yearCount).fill(0);
  for (let i = i0; i <= i1; i += 1) if (cal.work[i]) workdays[cal.year[i] - years.fromYear] += 1;

  const people = {};
  for (const parent of PLAN_PARENTS) {
    const person = ctx.people[parent];
    if (!person) continue;
    const basis = ctx.basisFor(parent, firstBenefitDay(plan, parent) ?? defaultStartDate(household, person));
    const lane = lanes[parent];
    if (lane.some((s) => s?.type === benefit)) {
      refs.push(...basis.refs);
      for (const n of basis.notes) notes.add(n);
      if (basis.fallback) notes.add('dailyAmountUsesEarlierYear');
    }
    const { employee } = incomeOf(person);
    const usualDailyIn = workdays.map((n) => basis.usualIncome / n);
    const employeeDailyIn = workdays.map((n) => employee / n);
    const wageShare = basis.usualIncome > 0 ? employee / basis.usualIncome : 0;

    // The employer pays salary for the first employerPaidDays payment days of leave: find the last.
    let employerUntil = -1;
    const paidDays = employee > 0 ? person.employerPaidDays ?? 0 : 0;
    if (paidDays > 0) {
      notes.add('employerPaidDaysAsStated');
      let n = 0;
      for (let i = 0; i < cal.length && n < paidDays; i += 1) {
        if (cal.pay[i] && lane[i]?.type === benefit) { n += 1; employerUntil = i; }
      }
    }

    const byMonth = new Float64Array(monthCount * PARTS.length);
    const wages = new Float64Array(yearCount);
    const selfEmployed = new Float64Array(yearCount);
    const benefits = new Float64Array(yearCount);
    // The first 16 payment days of pregnancy allowance, and of the parent's parental allowance,
    // pay the higher amount (paivaraha.firstDaysFormula). Counted from the first day, also before
    // the years shown.
    let pregnancyDays = 0;
    let parentalDays = 0;
    const higherDays = basis.higherRateDays;
    for (let i = 0; i <= i1; i += 1) {
      const seg = lane[i];
      const inYears = i >= i0;
      if (!inYears && !(seg?.type === benefit && cal.pay[i])) continue;
      if (!cal.isWeekday[i]) continue; // Sunday
      const y = cal.year[i] - years.fromYear;
      const row = (cal.month[i] - m0) * PARTS.length;
      const usualDaily = cal.work[i] ? usualDailyIn[y] ?? 0 : 0;
      let parts = { salary: usualDaily, nav: 0, topUp: 0 };
      if (seg?.type === benefit) {
        const share = seg.benefitPercent / 100;
        let nav = 0;
        if (cal.pay[i]) {
          const counter = seg.bucket === 'pregnancy' ? (pregnancyDays += 1) : (parentalDays += 1);
          const daily = counter <= higherDays ? basis.higherDailyAmount : basis.dailyAmount;
          nav = i <= employerUntil ? 0 : daily * share;
        }
        const topUp = i <= employerUntil && cal.work[i] ? employeeDailyIn[y] * share : 0;
        parts = { salary: usualDaily * (1 - share), nav, topUp };
        if (inYears) {
          byMonth[row + NAV] += nav;
          byMonth[row + TOPUP] += topUp;
          byMonth[row + SALARY] += parts.salary;
        }
      } else if (seg?.type === holiday) {
        if (inYears) byMonth[row + HOLIDAY] += usualDaily;
      } else if (seg?.type === careLeave) {
        // Hoitovapaa is unpaid.
        parts = { salary: 0, nav: 0, topUp: 0 };
      } else if (inYears) byMonth[row + SALARY] += usualDaily;
      if (!inYears) continue;
      const earned = seg?.type === holiday ? usualDaily : parts.salary;
      wages[y] += earned * wageShare + parts.topUp;
      selfEmployed[y] += earned * (1 - wageShare);
      benefits[y] += parts.nav;
      onDay?.(parent, i, seg, seg?.type === holiday ? { salary: usualDaily, nav: 0, topUp: 0 } : parts);
    }
    if (partial && lane.some((s) => s?.type === benefit && s.benefitPercent === 50)) notes.add('partialAllowanceHalfSalary');
    people[parent] = { person, basis, byMonth, wages, selfEmployed, benefits };
  }

  // Kotihoidon tuki, for whole months, to the parent at home.
  const ksByMonth = new Float64Array(monthCount);
  let kontantstotte = 0;
  const ksMonths = plan.kontantstotteMonths ?? [];
  const carer = homeCareParentOf(plan, ctx);
  if (ksMonths.length && carer && people[carer]) {
    cite('kotihoidontuki.eligibility', { date: ctx.arrival });
    cite('kotihoidontuki.taxable', { date: ctx.arrival });
    notes.add('homeCareMunicipalSupplementNotModelled');
    for (const key of ksMonths) {
      const m = cal.months.indexOf(key) - m0;
      if (m < 0 || m >= monthCount) continue;
      const hc = homeCareAmount(ctx, key, carer);
      refs.push(...hc.refs);
      ksByMonth[m] += hc.amount;
      kontantstotte += hc.amount;
      people[carer].benefits[Number(key.slice(0, 4)) - years.fromYear] += hc.amount;
    }
  }

  const parents = {};
  let gross = 0;
  let net = 0;
  let usesEarlierYearRates = false;
  for (const parent of PLAN_PARENTS) {
    const p = people[parent];
    if (!p) continue;
    let earned = 0;
    let tax = 0;
    const byYear = [];
    for (let y = 0; y < yearCount; y += 1) {
      const t = taxFor(ctx, years.fromYear + y)({ wages: p.wages[y], selfEmployed: p.selfEmployed[y], benefits: p.benefits[y] });
      usesEarlierYearRates ||= t.usesEarlierYearRates;
      if (y === 0) { refs.push(...t.refs); for (const n of t.notes) notes.add(n); }
      byYear.push({ year: years.fromYear + y, gross: t.income, estimatedTax: t.tax, estimatedNet: t.net });
      earned += p.wages[y] + p.selfEmployed[y] + p.benefits[y];
      tax += t.tax;
    }
    parents[parent] = {
      role: p.person.role,
      annualBasis: p.basis.annualBasis,
      g: null,
      gross: Math.round(earned),
      estimatedNet: Math.round(earned - tax),
      // Holiday pay follows salary in Finland; nothing is paid by Kela or lost (kept for the shared shape).
      navHolidayPay: 0,
      employerHolidayPayLost: 0,
      holidayPay: [],
      byYear,
    };
    gross += earned;
    net += earned - tax;
  }

  const totals = Object.fromEntries(PARTS.map((k) => [k, 0]));
  const monthly = [];
  for (let m = 0; m < monthCount; m += 1) {
    const entry = { month: cal.months[m0 + m], kontantstotte: Math.round(ksByMonth[m] * 100) / 100, total: ksByMonth[m] };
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
    // Home care allowance is already in the carer's (taxable) income.
    gross: Math.round(gross),
    estimatedNet: Math.round(net),
    netIsEstimate: true,
    usesEarlierYearTaxRates: usesEarlierYearRates,
    totals: { ...totals, kontantstotte: Math.round(kontantstotte * 100) / 100, engangsstonad: 0 },
    parents,
    monthly,
    notes: [...notes],
    refs: refs.filter((r) => !seen.has(r.ruleId) && seen.add(r.ruleId)),
  };
}
