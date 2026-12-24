// Who gets Kela's pregnancy and parental allowance, and which case the household is in.
//
// Everyone insured in Finland gets the allowances; with little or no income the minimum daily
// amount applies (paivaraha.minimumDailyAmount). Residence and insurance are not asked for, so
// they are assumed. Children born or taken over before the family leave reform data
// (perhevapaat.*, from 2026) are 'unsupported'.

import { eventDate, motherOf, partnerOf } from './household.js';
import { calculationBasis } from './basis.js';
import { paymentDaysBefore } from './days.js';
import { RuleError } from '../core/rules.js';

export const CASES = ['bothEntitled', 'soleMother', 'solePartner', 'unsupported'];

// A reasonable first day of allowance before a plan exists: 30 payment days before the due date
// for the birthing parent (perhevapaat.pregnancyAllowanceStartWindow), the birth or takeover date
// for everyone else. Public holidays are not known here, so only Sundays are skipped.
export function defaultStartDate(household, parent) {
  const e = household.event;
  if (e.type === 'birth' && parent.role === 'mother') return paymentDaysBefore(e.dueDate, 30);
  return eventDate(household);
}

function assessParent(parent, household, rules, startDate) {
  const birthOrTakeover = eventDate(household);
  const basis = calculationBasis(parent, rules, { birthOrTakeover, startDate });
  const minimum = basis.refs.find((r) => r.ruleId === 'paivaraha.minimumDailyAmount');
  const reasons = [{
    code: basis.dailyAmount <= basis.minimumDailyAmount ? 'minimumDailyAmount' : 'earningsRelatedAmount',
    income: basis.annualBasis,
    dailyAmount: basis.dailyAmount,
    ...minimum,
  }];
  return { role: parent.role, entitled: true, reasons, basis, startDate };
}

// startDates: optional { mother, partner } ISO dates for each parent's first day of allowance.
export function assessEntitlement(household, rules, startDates = {}) {
  const birthOrTakeover = eventDate(household);
  const warnings = [];
  try {
    rules.get('perhevapaat.parentalAllowanceDaysPerParent', { birthOrTakeover });
  } catch (err) {
    if (err instanceof RuleError && err.code === 'noVersionForDate') {
      return { case: 'unsupported', reason: 'eventDateBeforeSupportedRules', isAdoption: household.event.type === 'adoption', parents: [], engangsstonad: null, warnings };
    }
    throw err;
  }
  const isAdoption = household.event.type === 'adoption';
  const mother = motherOf(household);
  const partner = partnerOf(household);
  const assess = (p, key) => p && assessParent(p, household, rules, startDates[key] ?? defaultStartDate(household, p));
  let kase;
  let parents;
  if (household.householdType === 'single') {
    const sole = household.parents[0];
    kase = sole.role === 'mother' ? 'soleMother' : 'solePartner';
    parents = [assess(sole, kase === 'soleMother' ? 'mother' : 'partner')];
  } else {
    kase = 'bothEntitled';
    parents = [assess(mother, 'mother'), assess(partner, 'partner')];
  }
  for (const p of parents) for (const w of p.basis.warnings) warnings.push({ ...w, role: p.role });
  // Finland has no lump-sum grant in place of the allowance; the key is kept for the shared interface.
  return { case: kase, isAdoption, parents, engangsstonad: null, warnings };
}
