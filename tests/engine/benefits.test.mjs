import { test } from 'node:test';
import assert from 'node:assert/strict';
import { otherBenefits } from '../../js/engine/no/benefits.js';
import { createContext } from '../../js/engine/no/plan.js';
import { loadTestRules } from './helpers.mjs';

const rules = await loadTestRules();
const parent = (role, income) => ({ role, monthsWithIncomeLast10: 10, income: { employee: income } });
const household = (change = {}) => ({
  event: { type: 'birth', dueDate: '2027-03-10', children: 1 },
  householdType: 'twoParents',
  parents: [parent('mother', 400_000), parent('father', 900_000)],
  taxZone: 'standard',
  ...change,
});
const valueOf = (id, when) => rules.get(id, when).value;
const when = { date: '2027-03-10', incomeYear: 2027 };

test('two parents: barnetrygd, foreldrefradrag, pension earning, barnehage and tax card, each with sources', () => {
  const items = otherBenefits(createContext(household(), rules));
  assert.deepEqual(items.map((i) => i.code), ['barnetrygd', 'foreldrefradrag', 'omsorgsopptjening', 'barnehage', 'skattekort']);
  for (const item of items) {
    assert.ok(item.rules.length > 0, item.code);
    for (const ref of item.rules) assert.match(ref.sourceUrl, /^https:\/\/(www\.)?(nav|skatteetaten|udir|lovdata)\.no\//);
  }
  const byCode = Object.fromEntries(items.map((i) => [i.code, i]));
  const monthly = valueOf('stotte.barnetrygd.monthlyAmount', when);
  assert.equal(byCode.barnetrygd.monthly, monthly);
  assert.equal(byCode.barnetrygd.yearly, monthly * 12);
  assert.equal(byCode.barnetrygd.possibleSupplementMonthly, 0);

  const limits = valueOf('stotte.foreldrefradrag.maxDeduction', when);
  assert.equal(byCode.foreldrefradrag.limit, limits.firstChild);
  assert.equal(byCode.foreldrefradrag.taxValue, Math.round(limits.firstChild * valueOf('tax.generalIncomeRatePercent', when).standard / 100));

  // Only the parent who earns less than the guaranteed basis gains from the pension earning.
  assert.deepEqual(byCode.omsorgsopptjening.parentsBelow.map((p) => p.role), ['mother']);
  assert.ok(byCode.omsorgsopptjening.amount > 400_000 && byCode.omsorgsopptjening.amount < 900_000);
  assert.equal(byCode.barnehage.siblingDiscountPercent, null);
});

test('twins in the north: amounts per child, the supplement and the sibling discount', () => {
  const items = otherBenefits(createContext(household({ event: { type: 'birth', dueDate: '2027-03-10', children: 2 }, taxZone: 'finnmarkAndNordTroms' }), rules));
  const byCode = Object.fromEntries(items.map((i) => [i.code, i]));
  assert.equal(byCode.barnetrygd.monthly, 2 * valueOf('stotte.barnetrygd.monthlyAmount', when));
  assert.equal(byCode.barnetrygd.possibleSupplementMonthly, 2 * valueOf('stotte.barnetrygd.northSupplement', when));
  const limits = valueOf('stotte.foreldrefradrag.maxDeduction', when);
  assert.equal(byCode.foreldrefradrag.limit, limits.firstChild + limits.eachAdditionalChild);
  assert.equal(byCode.barnehage.siblingDiscountPercent, valueOf('stotte.barnehage.siblingDiscount', when).secondChildPercent);
});

test('a parent alone also gets the items for single parents', () => {
  const items = otherBenefits(createContext(household({ householdType: 'single', parents: [parent('mother', 400_000)] }), rules));
  const codes = items.map((i) => i.code);
  assert.ok(codes.includes('utvidetBarnetrygd') && codes.includes('overgangsstonad'));
  const extended = items.find((i) => i.code === 'utvidetBarnetrygd');
  assert.equal(extended.monthly, valueOf('stotte.utvidetBarnetrygd.monthlyAmount', when));
  assert.equal(items.find((i) => i.code === 'omsorgsopptjening').twoParents, false);
});

test('the kindergarten fee follows the start date rather than the birth date', () => {
  const ctx = createContext(household(), rules);
  const fee = (kindergartenDate) => otherBenefits(ctx, { kindergartenDate })
    .find((item) => item.code === 'barnehage').monthlyFee;
  assert.equal(fee('2027-07-31'), 1200);
  assert.equal(fee('2027-08-01'), 1000);
  assert.equal(fee(), 1000);
});
