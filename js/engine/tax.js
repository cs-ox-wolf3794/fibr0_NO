// Estimated income tax for one person and one income year.
//
// This is an estimate by design: it uses the standard deductions only and knows nothing
// about other income, debt, wealth or other deductions. Results carry `estimate: true`.

// options: { year, selfEmployedOnly?, taxZone? }
// Returns a function income -> estimate, with the year's rates looked up once.
export function taxEstimator(options, rules) {
  const when = { incomeYear: options.year };
  const refs = [];
  let fallback = false;
  const cite = (id) => {
    const r = rules.get(id, when);
    refs.push({ ruleId: r.id, sourceUrl: r.sourceUrl });
    if (r.fallback) fallback = true;
    return r.value;
  };
  const brackets = cite('tax.bracketTax');
  // National insurance contribution. Benefit follows the income it replaces.
  cite('tax.nationalInsurance.benefitFollowsReplacedIncome');
  const rate = cite(options.selfEmployedOnly ? 'tax.nationalInsurance.businessRatePercent' : 'tax.nationalInsurance.wageRatePercent');
  const limit = cite('tax.nationalInsurance.lowerLimit');
  const deductionRate = options.selfEmployedOnly ? 0 : cite('tax.minimumDeduction.ratePercent');
  const deductionCap = options.selfEmployedOnly ? 0 : cite('tax.minimumDeduction.upperLimit');
  const personalAllowance = cite('tax.personalAllowance');
  const generalRate = cite('tax.generalIncomeRatePercent')[options.taxZone === 'finnmarkAndNordTroms' ? 'finnmarkAndNordTroms' : 'standard'];

  return (income) => {
    const amount = Math.max(0, income);
    // Bracket tax on personal income.
    let bracketTax = 0;
    for (let i = 0; i < brackets.length; i += 1) {
      const upper = brackets[i + 1]?.above ?? Infinity;
      bracketTax += Math.max(0, Math.min(amount, upper) - brackets[i].above) * brackets[i].ratePercent / 100;
    }
    let insurance = 0;
    if (amount > limit.noContributionUpTo) {
      insurance = Math.min(amount * rate / 100, (amount - limit.noContributionUpTo) * limit.maxPercentOfExcess / 100);
    }
    // Tax on general income after the standard deductions.
    const minimumDeduction = Math.min(amount * deductionRate / 100, deductionCap);
    const generalTax = Math.max(0, amount - minimumDeduction - personalAllowance) * generalRate / 100;
    const tax = Math.round(bracketTax + insurance + generalTax);
    return {
      estimate: true,
      year: options.year,
      // True when this year's rates are not adopted yet and the latest adopted year was used.
      usesEarlierYearRates: fallback,
      income: Math.round(amount),
      tax,
      net: Math.round(amount) - tax,
      parts: { bracketTax: Math.round(bracketTax), nationalInsurance: Math.round(insurance), generalIncomeTax: Math.round(generalTax) },
      refs,
    };
  };
}

export const estimateTax = (income, options, rules) => taxEstimator(options, rules)(income);
