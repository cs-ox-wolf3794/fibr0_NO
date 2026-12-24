// The earnings-related daily amount of Kela's pregnancy and parental allowance.
//
// vuositulo = wages less the insurance contribution deduction (paivaraha.insuranceContributionDeduction)
// plus YEL/MYEL work income as is (paivaraha.selfEmployedIncome). The yearly income the household
// states stands in for the 12 months Kela looks at (paivaraha.incomePeriod).
// The daily amount follows the formula table of the year the allowance starts
// (paivaraha.dailyAmountFormula), the first 16 payment days the higher one
// (paivaraha.firstDaysFormula, paivaraha.higherRateDays), never below the minimum
// (paivaraha.minimumDailyAmount).

import { incomeOf } from './household.js';
import { yearRule } from './days.js';

const cents = (n) => Math.round(n * 100) / 100;

// The amount for an income from a formula table: rows { incomeFrom, incomeTo, fixed } or
// { incomeFrom, incomeTo, base, rate, over, divisor }. The row is the last one starting at or
// below the income (the tables list whole euros, so 13 712.50 still falls in the first row).
export function formulaAmount(rows, income) {
  let row = rows[0];
  for (const r of rows) if (Math.floor(income) >= r.incomeFrom) row = r;
  return row.fixed ?? row.base + row.rate * (income - row.over) / row.divisor;
}

export function calculationBasis(person, rules, { birthOrTakeover, startDate }) {
  const refs = [];
  const notes = [];
  const warnings = [];
  const year = Number(startDate.slice(0, 4));
  let fallback = false;
  const cite = (id, byYear = true) => {
    const r = byYear ? yearRule(rules, id, year) : rules.get(id, { birthOrTakeover, date: startDate });
    refs.push({ ruleId: r.id, sourceUrl: r.sourceUrl });
    if (r.fallback) fallback = true;
    return r.value;
  };
  const { employee, selfEmployed } = incomeOf(person);
  const deduction = cite('paivaraha.insuranceContributionDeduction');
  if (selfEmployed > 0) cite('paivaraha.selfEmployedIncome', false);
  cite('paivaraha.incomePeriod', false);
  const annualBasis = cents(employee * (1 - deduction / 100) + selfEmployed);
  const minimum = cite('paivaraha.minimumDailyAmount');
  const daily = cents(Math.max(minimum, formulaAmount(cite('paivaraha.dailyAmountFormula'), annualBasis)));
  const higherRateDays = cite('paivaraha.higherRateDays', false);
  const higher = cents(Math.max(minimum, formulaAmount(cite('paivaraha.firstDaysFormula'), annualBasis)));
  if (fallback) warnings.push({ code: 'dailyAmountUsesEarlierYear', year });
  if (daily <= minimum) notes.push('minimumDailyAmount');
  notes.push('incomeStandsInForLast12Months');

  return {
    usualIncome: employee + selfEmployed,
    employeeIncome: employee,
    selfEmployedIncome: selfEmployed,
    selfEmployedOnly: selfEmployed > 0 && employee === 0,
    annualBasis,
    // Kept for the shared interface: Finland has no grunnbeløp.
    g: null,
    dailyAmount: daily,
    higherDailyAmount: higher,
    higherRateDays,
    minimumDailyAmount: minimum,
    // Employer pay is entered as days, not as a yearly top-up (see pay.js).
    employerTopUpAnnual: 0,
    year,
    fallback,
    refs,
    notes,
    warnings,
  };
}
