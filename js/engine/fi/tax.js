// Estimated Finnish income tax and employee contributions for one person and one income year.
//
// An estimate by design: standard deductions only, no capital income, no other deductions.
// Results carry `estimate: true`. Pension and unemployment contributions are not deducted from
// taxable income here (no sourced rule for it), which slightly overstates tax.
//
// income: a number (all wages) or { wages, selfEmployed, benefits } in euros a year. Kela's
// allowances and home care allowance are taxable earned income (tax.benefitsAreEarnedIncome).
// options: { year, municipalTaxPercent?, churchTaxPercent?, children?, single? }

import { yearRule } from './days.js';

const parts = (income) => (typeof income === 'number'
  ? { wages: Math.max(0, income), selfEmployed: 0, benefits: 0 }
  : { wages: Math.max(0, income.wages ?? 0), selfEmployed: Math.max(0, income.selfEmployed ?? 0), benefits: Math.max(0, income.benefits ?? 0) });

export function taxEstimator(options, rules) {
  const refs = [];
  const notes = [];
  let fallback = false;
  const cite = (id) => {
    const r = yearRule(rules, id, options.year);
    refs.push({ ruleId: r.id, sourceUrl: r.sourceUrl });
    if (r.fallback) fallback = true;
    return r.value;
  };
  cite('tax.benefitsAreEarnedIncome');
  const scale = cite('tax.stateIncomeTaxScale');
  const acquisition = cite('tax.incomeAcquisitionDeduction');
  const basic = cite('tax.basicDeduction');
  const health = cite('tax.healthCareContribution');
  const daily = cite('tax.dailyAllowanceContribution');
  const pension = cite('tax.employeePensionContribution');
  const unemployment = cite('tax.employeeUnemploymentContribution');
  const credit = cite('tax.earnedIncomeTaxCredit');
  let municipalRate = options.municipalTaxPercent;
  if (municipalRate === undefined) {
    municipalRate = cite('tax.averageMunicipalTaxRate');
    notes.push('averageMunicipalTaxRate');
  }
  // Church tax only when the user gives the parish rate: no official average is sourced.
  const churchRate = options.churchTaxPercent ?? 0;
  const children = options.children ?? 0;
  const creditMax = credit.max + credit.perChildIncrease * children * (options.single ? credit.singleParentChildIncreaseMultiplier : 1);

  return (income) => {
    const { wages, selfEmployed, benefits } = parts(income);
    const gross = wages + selfEmployed + benefits;
    const work = wages + selfEmployed;
    // Net earned income: the income acquisition deduction is made from wages.
    const net = Math.max(0, gross - Math.min(acquisition, wages));
    let row = scale[0];
    for (const r of scale) if (net >= r.from) row = r;
    const stateTax = row.taxAtLowerLimit + (net - row.from) * row.ratePercent / 100;
    // Basic deduction (perusvähennys), municipal taxation only.
    const basicDeduction = net >= basic.zeroAbove ? 0 : Math.max(0, basic.max - Math.max(0, net - basic.max) * basic.reductionPercent / 100);
    const municipalBase = Math.max(0, net - basicDeduction);
    const municipalTax = municipalBase * municipalRate / 100;
    const churchTax = municipalBase * churchRate / 100;
    // Medical care contribution: the wage rate on work income, the benefit rate on benefits.
    const workShare = gross > 0 ? work / gross : 0;
    const healthCare = municipalBase * (workShare * health.wageAndWorkIncomePercent + (1 - workShare) * health.pensionAndBenefitIncomePercent) / 100;
    // Earned income tax credit (työtulovähennys) on work income, reduced by 2 % of net earned
    // income between the two limits, and at most the taxes it is deducted from.
    const reduction = Math.max(0, Math.min(net, credit.phaseOutTo) - credit.phaseOutFrom) * credit.phaseOutRatePercent / 100;
    const creditAmount = Math.min(stateTax + municipalTax + churchTax + healthCare, Math.max(0, Math.min(work * credit.ratePercent / 100, creditMax) - reduction));
    const dailyAllowance = wages >= daily.annualIncomeThreshold ? wages * daily.ratePercent / 100 : 0;
    const pensionContribution = wages * pension / 100;
    const unemploymentContribution = wages * unemployment / 100;
    const tax = Math.round(stateTax + municipalTax + churchTax + healthCare - creditAmount + dailyAllowance + pensionContribution + unemploymentContribution);
    const amount = Math.round(gross);
    return {
      estimate: true,
      year: options.year,
      usesEarlierYearRates: fallback,
      income: amount,
      tax,
      net: amount - tax,
      parts: {
        stateTax: Math.round(stateTax),
        municipalTax: Math.round(municipalTax),
        churchTax: Math.round(churchTax),
        healthCareContribution: Math.round(healthCare),
        earnedIncomeTaxCredit: Math.round(creditAmount),
        dailyAllowanceContribution: Math.round(dailyAllowance),
        pensionContribution: Math.round(pensionContribution),
        unemploymentContribution: Math.round(unemploymentContribution),
      },
      notes,
      refs,
    };
  };
}

export const estimateTax = (income, options, rules) => taxEstimator(options, rules)(income);
