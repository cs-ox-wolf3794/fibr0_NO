// Other benefits, deductions and entitlements a household with a small child can have, apart
// from what a plan contains. They are the same whichever plan is chosen, so they are listed
// for information and are not part of the plan totals.
//
// Every figure comes from the rule data (data/rules/no/stotte.json). An item is left out when
// the rule data has no value for the date, rather than shown with a guess.

import { PLAN_PARENTS } from './plan.js';
import { defaultStartDate } from './entitlement.js';
import { expectedKindergartenStart } from './kindergarten.js';

export function otherBenefits(ctx, { kindergartenDate = expectedKindergartenStart(ctx).date } = {}) {
  const { household, rules } = ctx;
  const date = ctx.arrival;
  const when = { ...ctx.when, date, incomeYear: Number(date.slice(0, 4)) };
  const children = household.event.children;
  const single = household.householdType === 'single';
  const north = household.taxZone === 'finnmarkAndNordTroms';

  const items = [];
  // Looks up the rules an item needs; the item is added only when all of them have a value.
  const add = (code, ids, build, appliesOn = when) => {
    const found = {};
    const refs = [];
    let usesEarlierYear = false;
    for (const [name, id] of Object.entries(ids)) {
      let r;
      try { r = rules.get(id, appliesOn); } catch { return; }
      if (r?.value === undefined || r.value === null) return;
      found[name] = r.value;
      refs.push({ ruleId: r.id, sourceUrl: r.sourceUrl });
      if (r.fallback) usesEarlierYear = true;
    }
    const item = build(found);
    if (item) items.push({ code, ...item, usesEarlierYear, rules: refs });
  };

  add('barnetrygd', {
    amount: 'stotte.barnetrygd.monthlyAmount', fromMonthAfter: 'stotte.barnetrygd.fromMonthAfterBirth',
    automatic: 'stotte.barnetrygd.automatic', taxFree: 'stotte.barnetrygd.taxFree',
    ...(north ? { supplement: 'stotte.barnetrygd.northSupplement' } : {}),
  }, (v) => ({
    children,
    monthly: v.amount * children,
    yearly: v.amount * children * 12,
    possibleSupplementMonthly: v.supplement ? v.supplement * children : 0,
  }));

  if (single) {
    add('utvidetBarnetrygd', { amount: 'stotte.utvidetBarnetrygd.monthlyAmount' }, (v) => ({ monthly: v.amount, yearly: v.amount * 12 }));
    add('overgangsstonad', { months: 'stotte.overgangsstonad.youngestChildUnderMonths' }, (v) => ({ months: v.months }));
  }

  add('foreldrefradrag', { limits: 'stotte.foreldrefradrag.maxDeduction', rate: 'tax.generalIncomeRatePercent', kontantstotte: 'stotte.foreldrefradrag.kontantstotteDoesNotReduce' }, (v) => {
    const limit = v.limits.firstChild + (children - 1) * v.limits.eachAdditionalChild;
    const rate = v.rate[north ? 'finnmarkAndNordTroms' : 'standard'];
    return { children, limit, taxValue: Math.round(limit * rate / 100) };
  });

  // Pension earning for care: only adds something for a parent who earns less than the guaranteed basis.
  add('omsorgsopptjening', { basisG: 'stotte.omsorgsopptjening.basisG', automatic: 'stotte.omsorgsopptjening.toBarnetrygdRecipient', transferable: 'stotte.omsorgsopptjening.transferable' }, (v) => {
    const below = [];
    let amount = null;
    for (const parent of PLAN_PARENTS) {
      const person = ctx.people[parent];
      if (!person) continue;
      const basis = ctx.basisFor(parent, defaultStartDate(household, person));
      amount = Math.round(v.basisG * basis.g);
      if (basis.usualIncome < amount) below.push({ parent, role: person.role });
    }
    return amount === null ? null : { amount, parentsBelow: below, twoParents: !single };
  });

  add('barnehage', {
    fee: 'stotte.barnehage.maxMonthlyFee', capPercent: 'stotte.barnehage.incomeCapPercent',
    ...(children > 1 ? { sibling: 'stotte.barnehage.siblingDiscount' } : {}),
  }, (v) => ({ monthlyFee: v.fee, capPercent: v.capPercent, siblingDiscountPercent: v.sibling?.secondChildPercent ?? null }),
  { ...when, date: kindergartenDate });

  add('skattekort', { automatic: 'stotte.skattekort.navGetsItAutomatically', change: 'stotte.skattekort.changeWhenIncomeChanges' }, () => ({}));

  return items;
}
