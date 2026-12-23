// Decides who has earned the right to foreldrepenger and which case the household is in.

import { eventDate, motherOf, partnerOf } from './household.js';
import { calculationBasis } from './basis.js';
import { addDays } from '../core/dates.js';
import { RuleError } from '../core/rules.js';

export const CASES = ['bothEntitled', 'onlyMother', 'onlyPartner', 'soleMother', 'solePartner', 'none', 'unsupported'];

// A reasonable first day of benefit before a plan exists: three weeks before the due date for
// the birth mother, the birth or takeover date for everyone else. Phase 4 passes real dates.
export function defaultStartDate(household, parent) {
  const e = household.event;
  if (e.type === 'birth' && parent.role === 'mother') return addDays(e.dueDate, -21);
  return eventDate(household);
}

function assessParent(parent, household, rules, startDate) {
  const birthOrTakeover = eventDate(household);
  const ctx = { birthOrTakeover };
  const basis = calculationBasis(parent, rules, { birthOrTakeover, startDate });
  const earning = rules.get('beregning.earning.months', ctx);
  const minBasis = rules.get('beregning.minBasisG', ctx);
  const reasons = [];

  const monthsOk = parent.monthsWithIncomeLast10 >= earning.value.months;
  reasons.push({
    code: monthsOk ? 'enoughMonthsWithIncome' : 'tooFewMonthsWithIncome',
    months: parent.monthsWithIncomeLast10,
    required: earning.value.months,
    ruleId: earning.id,
    sourceUrl: earning.sourceUrl,
  });

  const minimum = minBasis.value * basis.g;
  const incomeOk = basis.totalIncome >= minimum;
  reasons.push({
    code: incomeOk ? 'incomeAboveMinimum' : 'incomeBelowMinimum',
    income: basis.totalIncome,
    minimum: Math.round(minimum),
    ruleId: minBasis.id,
    sourceUrl: minBasis.sourceUrl,
  });

  return { role: parent.role, entitled: monthsOk && incomeOk, reasons, basis, startDate };
}

// startDates: optional { mother, partner } ISO dates for each parent's first day of benefit.
export function assessEntitlement(household, rules, startDates = {}) {
  const birthOrTakeover = eventDate(household);
  const ctx = { birthOrTakeover };
  const warnings = [];

  // Rules are verified for children born or taken over from a given date; older cohorts differ.
  try {
    rules.get('uttak.fatherOnly.daysWithoutActivityRequirement', ctx);
  } catch (err) {
    if (err instanceof RuleError && err.code === 'noVersionForDate') {
      return { case: 'unsupported', reason: 'eventDateBeforeSupportedRules', parents: [], engangsstonad: null, warnings };
    }
    throw err;
  }

  const isAdoption = household.event.type === 'adoption';
  const mother = motherOf(household);
  const partner = partnerOf(household);

  // Two fathers: NAV splits the period differently for surrogacy with stepchild adoption and
  // for joint adoption, and those rules are not in the rule data.
  if (household.householdType === 'twoParents' && !mother) {
    return { case: 'unsupported', reason: 'twoParentsWithoutMotherRole', parents: [], engangsstonad: null, warnings };
  }

  const assess = (p, key) => p && assessParent(p, household, rules, startDates[key] ?? defaultStartDate(household, p));
  const m = assess(mother, 'mother');
  const o = assess(partner, 'partner');
  const parents = [m, o].filter(Boolean);

  let kase;
  if (household.householdType === 'single') {
    const sole = parents[0];
    if (!sole.entitled) kase = 'none';
    else kase = sole.role === 'mother' ? 'soleMother' : 'solePartner';
  } else if (m.entitled && o.entitled) kase = 'bothEntitled';
  else if (m.entitled) kase = 'onlyMother';
  else if (o.entitled) kase = 'onlyPartner';
  else kase = 'none';

  // Engangsstønad goes to a parent without the right to foreldrepenger: first and foremost the mother.
  let engangsstonad = null;
  const amount = rules.get('engangsstonad.amount', ctx);
  const taxFree = rules.get('tax.engangsstonadTaxFree');
  const grant = (toRole, certain) => ({
    toRole,
    certain,
    perChild: amount.value,
    children: household.event.children,
    total: amount.value * household.event.children,
    taxFree: taxFree.value,
    refs: [{ ruleId: amount.id, sourceUrl: amount.sourceUrl }, { ruleId: taxFree.id, sourceUrl: taxFree.sourceUrl }],
  });
  if (m && !m.entitled) engangsstonad = grant('mother', true);
  else if (!m && household.householdType === 'single' && !parents[0].entitled) {
    // A father or co-mother alone can get it "in some cases"; NAV decides, so it is not counted.
    engangsstonad = grant(parents[0].role, false);
    warnings.push({ code: 'engangsstonadForPartnerNotCertain', sourceUrl: amount.sourceUrl });
  }
  if (engangsstonad) {
    for (const p of rules.proposed('engangsstonad.amount')) {
      if (birthOrTakeover >= p.validFrom) warnings.push({ code: 'engangsstonadProposedChange', proposedAmount: p.value, from: p.validFrom, sourceUrl: p.sourceUrl });
    }
  }

  for (const p of parents) for (const w of p.basis.warnings) warnings.push({ ...w, role: p.role });

  return { case: kase, isAdoption, parents, engangsstonad, warnings };
}
