import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContext } from '../../js/engine/no/plan.js';
import { validatePlan } from '../../js/engine/no/validate.js';
import { explainPlan } from '../../js/engine/no/explain.js';
import { computePay } from '../../js/engine/no/pay.js';
import { countDaysOff } from '../../js/engine/no/daysoff.js';
import { optimize } from '../../js/engine/no/optimize.js';
import { benefitSeg, household, single, notEarned, loadTestRules, other, after } from './helpers.mjs';

const rules = await loadTestRules();
const arrival = '2027-03-10';
const before = benefitSeg('mother', 'beforeBirth', '2027-02-17', 15);
const mother = (bucket) => [before, benefitSeg('mother', bucket, arrival, 30)];
const partner = (bucket, fraction = 100) => [benefitSeg('partner', bucket, arrival, 5, fraction)];
const adoption = (changes = {}) => {
  const h = household({ ...changes, event: { type: 'adoption', takeoverDate: arrival, ...changes.event } });
  delete h.event.dueDate;
  return h;
};

// Independently account for the stated fixture's normal salary, replaced workdays and holiday pay.
// In 2027 there are 261 weekdays; NAV divides by 260, and all fixture leave is inside the first
// holiday-pay-earning weeks. Amounts paid in the first year are counted in 2028.
function gross({ usual, annualBasis, days, employee = 0, topUp = 0, navHoliday = false, rate = 1, unpaid = 0 }) {
  const nav = annualBasis / 260 * days * rate;
  const top = topUp / 261 * days * rate;
  const lostHolidayPay = (Math.max(0, employee / 261 * days - top) + employee / 261 * unpaid) * 0.102;
  return nav + top - usual / 261 * (days + unpaid) + (navHoliday ? nav * 0.102 : 0) - lostHolidayPay;
}

const motherPay = (overrides = {}) => ({ usual: 600_000, annualBasis: 600_000, days: 45, employee: 600_000, navHoliday: true, ...overrides });
const partnerPay = (overrides = {}) => ({ usual: 650_000, annualBasis: 650_000, days: 5, employee: 650_000, navHoliday: true, ...overrides });
const fixtures = [
  ['two employees', household(), [245, 306], mother('motherQuota'), 1_250_000, motherPay()],
  ['two employees, reduced rate', household(), [245, 306], mother('motherQuota'), 1_250_000, motherPay({ rate: 0.8 })],
  ['only mother entitled', household({ partner: notEarned }), [245, 306], mother('wholePeriod'), 640_000, motherPay()],
  ['only father, no activity', household({ mother: { ...notEarned, activityPercent: 0 } }), [200, 261], partner('withoutActivityRequirement'), 690_000, partnerPay(), 92_648],
  ['only co-mother, graded', household({ mother: notEarned, partner: { role: 'coMother' } }), [200, 261], partner('withoutActivityRequirement', 50), 690_000, partnerPay(), 92_648],
  ['disability benefit exemption', household({ mother: notEarned, motherReceivesDisability: true }), [200, 261], partner('withoutActivityRequirement'), 690_000, partnerPay(), 92_648],
  ['sole mother', single({ role: 'mother' }), [245, 306], mother('wholePeriod'), 500_000, motherPay({ usual: 500_000, annualBasis: 500_000, employee: 500_000 })],
  ['sole father', single({ role: 'father' }), [230, 291], partner('wholePeriod'), 500_000, partnerPay({ usual: 500_000, annualBasis: 500_000, employee: 500_000 })],
  ['sole co-mother', single({ role: 'coMother' }), [230, 291], partner('wholePeriod'), 500_000, partnerPay({ usual: 500_000, annualBasis: 500_000, employee: 500_000 })],
  ['no entitled parent', household({ mother: notEarned, partner: notEarned }), [0, 0], [], 80_000, null, 92_648],
  ['joint adoption', adoption(), [230, 291], partner('partnerQuota'), 1_250_000, partnerPay()],
  ['joint adoption of twins', adoption({ event: { children: 2 } }), [315, 397], partner('multiples'), 1_250_000, partnerPay()],
  ['twins at birth', household({ event: { children: 2 } }), [330, 412], mother('motherQuota'), 1_250_000, motherPay()],
  ['triplets at birth', household({ event: { children: 3 } }), [475, 594], mother('motherQuota'), 1_250_000, motherPay()],
  ['premature birth', household({ event: { birthDate: '2027-01-05' } }), [276, 337], [benefitSeg('mother', 'motherQuota', '2027-01-05', 30)], 1_250_000, motherPay({ days: 30 })],
  ['self-employed with G adjustment', household({ mother: { income: { selfEmployedLastThreeYears: [512_464, 488_900, 464_956], selfEmployedLatestYear: 2025 } } }), [245, 306], mother('motherQuota'), 1_138_773, { usual: 488_773, annualBasis: 546_196, days: 45 }],
  ['freelancer', household({ mother: { income: { freelance: 550_000 } } }), [245, 306], mother('motherQuota'), 1_200_000, { usual: 550_000, annualBasis: 550_000, days: 45 }],
  ['mixed employment and freelance', household({ mother: { income: { employee: 400_000, freelance: 200_000 } } }), [245, 306], mother('motherQuota'), 1_250_000, { usual: 600_000, annualBasis: 600_000, employee: 400_000, days: 45 }],
  ['unemployment benefit', household({ mother: { income: { dagpenger: 300_000 } } }), [245, 306], mother('motherQuota'), 950_000, { usual: 300_000, annualBasis: 300_000, days: 45 }],
  ['work assessment allowance', household({ mother: { income: { aap: 280_000 } } }), [245, 306], mother('motherQuota'), 930_000, { usual: 280_000, annualBasis: 280_000, days: 45 }],
  ['6G cap without top-up', household({ mother: { income: { employee: 900_000 } } }), [245, 306], mother('motherQuota'), 1_550_000, motherPay({ usual: 900_000, annualBasis: 819_294, employee: 900_000 })],
  ['6G cap with top-up', household({ mother: { income: { employee: 900_000 }, employerTopUpAbove6G: true } }), [245, 306], mother('motherQuota'), 1_550_000, motherPay({ usual: 900_000, annualBasis: 819_294, employee: 900_000, topUp: 80_706 })],
  ['unpaid leave after the mandatory weeks', household(), [245, 306], [...mother('motherQuota'), other('mother', 'unpaidLeave', '2027-04-21', 5)], 1_250_000, motherPay({ unpaid: 5 })],
];

for (const [name, input, days, segments, baseline, pay, grant = 0] of fixtures) {
  test(`Norway release fixture: ${name}`, () => {
    const ctx = createContext(input, rules);
    assert.deepEqual([ctx.quota.full.totalDays, ctx.quota.reduced.totalDays], days);
    const plan = { rate: pay?.rate === 0.8 ? 'reduced' : 'full', segments };
    const validation = validatePlan(plan, ctx);
    assert.equal(validation.ok, true, JSON.stringify(validation.violations));
    const expected = Math.round(2 * baseline + (pay ? gross(pay) : 0) + grant);
    assert.equal(computePay(plan, ctx, { fromYear: 2027, toYear: 2028 }).gross, expected);
    const explanation = explainPlan(plan, ctx);
    for (const line of explanation.lines) {
      assert.ok(line.rules.length > 0);
      assert.ok(line.rules.every((ref) => rules.has(ref.ruleId) && ref.sourceUrl.startsWith('https://')));
    }
  });
}

// Joint time off: weeks with both parents at home, counted by hand over windows without public
// holidays. A simultaneous day counts by the smaller share (the mother at 50 % is half a day).
const mq = benefitSeg('mother', 'motherQuota', arrival, 75);
const sh = benefitSeg('mother', 'shared', after(mq), 80);
const joint = [
  // Wed 10 to Tue 23 March: 10 weekdays, both at 100 %.
  ['partner quota during the two weeks at birth', [before, benefitSeg('mother', 'motherQuota', arrival, 30), benefitSeg('partner', 'partnerQuota', arrival, 10)],
    ['2027-03-10', '2027-03-23'], { both: 10, someone: 10 }, null],
  // Wed 23 June to Tue 20 July: 20 weekdays, her shared period at 50 % next to his quota at 100 %.
  ['simultaneous leave from week 7', [before, mq, benefitSeg('mother', 'shared', after(mq), 10, 50), benefitSeg('partner', 'partnerQuota', after(mq), 20)],
    ['2027-06-23', '2027-07-20'], { both: 10, someone: 20 }, 'uttak.simultaneous.quotaWithGradedSharedPeriod'],
  // Wed 13 October to Tue 2 November: 15 weekdays of her holiday during his quota.
  ['holiday together', [before, mq, sh, benefitSeg('partner', 'partnerQuota', after(sh), 75), other('mother', 'holiday', after(sh), 15)],
    ['2027-10-13', '2027-11-02'], { both: 15, someone: 15 }, 'uttak.simultaneous.holidayOrUnpaidAlongsideBenefit'],
  // Wed 13 October to Tue 9 November: 20 weekdays of her unpaid leave during his quota.
  ['unpaid leave together', [before, mq, sh, benefitSeg('partner', 'partnerQuota', after(sh), 75), other('mother', 'unpaidLeave', after(sh), 20)],
    ['2027-10-13', '2027-11-09'], { both: 20, someone: 20 }, 'uttak.simultaneous.holidayOrUnpaidAlongsideBenefit'],
];

for (const [name, segments, [from, to], expected, rule] of joint) {
  test(`Norway release joint-time fixture: ${name}`, () => {
    const ctx = createContext(household(), rules);
    const plan = { rate: 'full', segments };
    const validation = validatePlan(plan, ctx);
    assert.equal(validation.ok, true, JSON.stringify(validation.violations));
    const days = countDaysOff(plan, ctx, { from, to });
    assert.deepEqual([days.daysWithBothHome, days.daysWithSomeoneHome], [expected.both, expected.someone]);
    const cited = explainPlan(plan, ctx).lines.flatMap((line) => line.rules.map((ref) => ref.ruleId));
    if (rule) assert.ok(cited.includes(rule), `${rule} is cited`);
  });
}

test('Norway release: overlap above 150 % or a shared period without the mother in activity is refused', () => {
  const ctx = createContext(household(), rules);
  const tooHigh = { rate: 'full', segments: [before, mq, benefitSeg('mother', 'shared', after(mq), 15, 75), benefitSeg('partner', 'partnerQuota', after(mq), 20)] };
  assert.ok(validatePlan(tooHigh, ctx).violations.some((v) => v.code === 'simultaneousTooHigh'));
  const onHoliday = { rate: 'full', segments: [before, mq, sh, benefitSeg('partner', 'shared', after(sh), 10), other('mother', 'holiday', after(sh), 10)] };
  assert.ok(validatePlan(onHoliday, ctx).violations.some((v) => v.code === 'activityRequirementNotMet'));
});

test('Norway release: two fathers are on the roadmap, not planned', () => {
  const ctx = createContext(household({ mother: { role: 'father' } }), rules);
  assert.deepEqual([ctx.entitlement.case, ctx.entitlement.reason], ['unsupported', 'twoParentsWithoutMotherRole']);
  assert.equal(optimize(ctx).plans?.length ?? 0, 0);
});
