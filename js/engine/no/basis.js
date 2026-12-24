// The calculation basis (beregningsgrunnlag) for one parent: the annual income that
// foreldrepenger are calculated from, for each type of income, capped at 6G.
//
// Inputs are annual amounts the user states. NAV works from reported income (the last three
// calendar months for employees and freelancers), so the result is an estimate of NAV's figure.

import { RuleError } from '../core/rules.js';

const round = (n) => Math.round(n);

// One year of self-employed income as it counts toward the basis: everything up to 6G,
// one third of the part between 6G and 12G, nothing above 12G.
export function selfEmployedCountedIncome(income, g) {
  const upTo6 = Math.min(income, 6 * g);
  const between = Math.max(0, Math.min(income, 12 * g) - 6 * g);
  return upTo6 + between / 3;
}

// when: { birthOrTakeover, startDate } where startDate is the parent's first day of benefit
// (the G on that day applies for the parent's whole period).
export function calculationBasis(parent, rules, when) {
  const ctx = { birthOrTakeover: when.birthOrTakeover };
  const refs = [];
  const cite = (id, w = ctx) => {
    const r = rules.get(id, w);
    refs.push({ ruleId: r.id, sourceUrl: r.sourceUrl });
    return r.value;
  };
  const warnings = [];
  const notes = [];

  const gRule = rules.g(when.startDate);
  const g = gRule.value;
  refs.push({ ruleId: gRule.id, sourceUrl: gRule.sourceUrl });
  cite('beregning.gAtStartApplies');

  const capG = cite('beregning.capG');
  const cap = capG * g;
  const inc = parent.income ?? {};
  const employee = inc.employee ?? 0;
  const freelance = inc.freelance ?? 0;
  const benefit = inc.dagpenger ?? inc.aap ?? 0;
  const hasSelfEmployed = Array.isArray(inc.selfEmployedLastThreeYears);

  // What the parent actually earns in a year. NAV's limits decide the benefit, not the income.
  let usualIncome = employee + freelance + benefit;

  const components = [];
  if (employee > 0) {
    cite('beregning.employee.basisMonths');
    cite('beregning.employee.excludedIncome');
    components.push({ source: 'employee', annual: employee });
  }
  if (freelance > 0) {
    cite('beregning.freelancer.basisMonths');
    if (employee > 0) cite('beregning.combined.employeeAndFreelancer');
    components.push({ source: 'freelance', annual: freelance });
  }
  if (inc.dagpenger !== undefined) {
    cite('beregning.basisFromDagpenger');
    components.push({ source: 'dagpenger', annual: inc.dagpenger });
    if (parent.role === 'mother') {
      cite('beregning.motherOnDagpengerBestSixOfTen');
      notes.push('motherOnDagpengerMayGetHigherBasis');
    }
  }
  if (inc.aap !== undefined) {
    cite('beregning.basisFromAap');
    components.push({ source: 'aap', annual: inc.aap });
  }

  if (hasSelfEmployed) {
    cite('beregning.selfEmployed.basisYears');
    cite('beregning.selfEmployed.incomeAbove6G');
    cite('beregning.selfEmployed.coveragePercent');
    let historical = [];
    if (Number.isInteger(inc.selfEmployedLatestYear) && inc.selfEmployedLatestYear < Number(when.startDate.slice(0, 4))) {
      try {
        historical = [0, 1, 2].map((offset) => rules.get('grunnbelop.annualAverage', { incomeYear: inc.selfEmployedLatestYear - offset }));
      } catch (error) {
        if (!(error instanceof RuleError && error.code === 'noVersionForDate')) throw error;
      }
    }
    const adjusted = historical.length === 3 && historical.every((record) => !record.fallback);
    if (adjusted) {
      cite('beregning.selfEmployed.adjustForG');
      refs.push({ ruleId: historical[0].id, sourceUrl: historical[0].sourceUrl });
    } else {
      notes.push('selfEmployedYearsNotAdjustedForG');
    }
    const counted = inc.selfEmployedLastThreeYears.map((income, i) =>
      selfEmployedCountedIncome(adjusted ? round(income * g / historical[i].value) : income, g));
    const average = counted.reduce((a, b) => a + b, 0) / 3;
    const earned = inc.selfEmployedLastThreeYears.reduce((a, b) => a + b, 0) / 3;
    usualIncome += Math.max(0, earned - (employee + freelance));
    let selfEmployed = average;
    if (employee + freelance > 0) {
      // Combined with employment: the three-year figures are all pensionable income, and the
      // self-employed part is what exceeds the income as employee or freelancer.
      cite('beregning.combined.employeeAndSelfEmployed');
      selfEmployed = Math.max(0, average - (employee + freelance));
    }
    components.push({ source: 'selfEmployed', annual: round(selfEmployed) });
  }

  let total = components.reduce((sum, c) => sum + c.annual, 0);

  if (parent.militaryServiceInEarningPeriod) {
    const minimum = cite('beregning.militaryServiceMinimumG') * g;
    if (total < minimum) {
      total = minimum;
      notes.push('raisedToMilitaryServiceMinimum');
    }
  }

  const deviation = cite('beregning.employee.deviationThresholdPercent');
  if (parent.incomeLast12Months !== undefined && parent.incomeLast12Months > 0 && (employee + freelance) > 0) {
    const diff = Math.abs(employee + freelance - parent.incomeLast12Months) / parent.incomeLast12Months * 100;
    if (diff > deviation) warnings.push({ code: 'incomeDeviatesFromLast12Months', percent: Math.round(diff), thresholdPercent: deviation });
  }

  const annualBasis = round(Math.min(total, cap));
  const aboveCap = round(Math.max(0, total - cap));

  // What the employer adds on top of NAV's 6G when the parent says the employer tops up.
  // Only salary as an employee can be topped up.
  let employerTopUpAnnual = 0;
  if (aboveCap > 0 && parent.employerTopUpAbove6G === true && employee > 0) {
    cite('beregning.employerRefundCapG', { date: when.startDate });
    employerTopUpAnnual = round(Math.max(0, employee - Math.min(employee, cap)));
  }

  const divisor = cite('beregning.dailyDivisor', { date: when.startDate });
  cite('beregning.basisFixedDuringPeriod');

  // Holiday pay from NAV goes to employees only.
  const excluded = rules.get('uttak.holidayPayFromNav.excluded', ctx);
  const holidayPayFromNav = employee > 0 && !hasSelfEmployed && freelance === 0 && benefit === 0;
  if (!holidayPayFromNav) refs.push({ ruleId: excluded.id, sourceUrl: excluded.sourceUrl });

  return {
    g,
    gValidFrom: gRule.validFrom,
    totalIncome: round(total),
    usualIncome: round(usualIncome),
    annualBasis,
    cappedAt6G: aboveCap > 0,
    incomeAbove6G: aboveCap,
    employerTopUpAnnual,
    dailyBasis: annualBasis / divisor,
    components,
    holidayPayFromNav,
    selfEmployedOnly: hasSelfEmployed && employee + freelance + benefit === 0,
    warnings,
    notes,
    refs,
  };
}
