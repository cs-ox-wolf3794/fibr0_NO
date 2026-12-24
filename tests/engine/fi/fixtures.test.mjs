// Finnish household fixtures. Every expected number is worked out by hand below from the rule
// values in data/rules/fi/, citing the rule ids. Daily amounts for a 2027 start use the 2026
// formulas (the 2027 ones are not published; paivaraha.dailyAmountFormula has only 2026), which
// the engine flags as a fallback.
//
// Daily amounts used throughout (paivaraha.insuranceContributionDeduction 9.07 %: wages × 0.9093):
//   42 000 wages -> 38 190.60; dailyAmountFormula row 13 713..45 744: 0.7 × 38 190.60 / 300 = 89.1114 -> 89.11
//                              firstDaysFormula row 10 665..70 379:     0.9 × 38 190.60 / 300 = 114.5718 -> 114.57
//   48 000 wages -> 43 646.40; 0.7 × 43 646.40 / 300 = 101.8416 -> 101.84; 0.9 × … / 300 = 130.9392 -> 130.94
//   30 000 wages -> 27 279.00; 0.7 × 27 279 / 300 = 63.651 -> 63.65;      0.9 × 27 279 / 300 = 81.837 -> 81.84
// The first 16 payment days of pregnancy allowance and the first 16 of each parent's parental
// allowance use the higher amount (paivaraha.higherRateDays).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FI, loadFiRules, fiHousehold, fiSingle, seg, other, nextPay, motherRun, nthPaymentDay } from './helpers-fi.mjs';
import { bucketDays } from '../helpers.mjs';

const rules = await loadFiRules();
const context = (h) => {
  assert.deepEqual(FI.validateHousehold(h).errors, []);
  return FI.createContext(h, rules);
};
const ok = (plan, ctx) => assert.deepEqual(FI.validatePlan(plan, ctx).violations.map((v) => v.code), []);
const codes = (plan, ctx) => FI.validatePlan(plan, ctx).violations.map((v) => v.code);
const basis = (ctx, role) => ctx.entitlement.parents.find((p) => p.role === role).basis;
const plan = (segments, extra = {}) => ({ rate: 'full', segments, ...extra });

test('1. two parents, birth: days, dates and Kela allowance', () => {
  const ctx = context(fiHousehold());
  // perhevapaat.pregnancyAllowanceDays 40; parentalAllowanceDaysPerParent 160; transferableDays 63;
  // simultaneousDays 18; useByAge 2 -> 10 March 2029.
  assert.deepEqual(bucketDays(ctx.quota.full), { pregnancy: 40, motherShare: 160, partnerShare: 160 });
  assert.equal(ctx.quota.full.buckets[1].transferableDays, 63);
  assert.equal(ctx.quota.full.simultaneousDays, 18);
  assert.equal(ctx.quota.full.latestUseDate, '2029-03-10');
  // perhevapaat.pregnancyAllowanceStartWindow: 30 and 14 payment days before Wed 10 March 2027.
  // 3 Feb (Wed) to 9 Mar: Feb 3-6 (4) + four Mon-Sat weeks (24) + Mar 8-9 (2) = 30.
  // 22 Feb to 9 Mar: Feb 22-27 (6) + Mar 1-6 (6) + Mar 8-9 (2) = 14.
  assert.equal(ctx.marks.earliestStart, '2027-02-03');
  assert.equal(ctx.marks.latestStart, '2027-02-22');
  assert.deepEqual([basis(ctx, 'mother').dailyAmount, basis(ctx, 'mother').higherDailyAmount], [89.11, 114.57]);
  assert.deepEqual([basis(ctx, 'father').dailyAmount, basis(ctx, 'father').higherDailyAmount], [101.84, 130.94]);
  assert.equal(basis(ctx, 'mother').fallback, true);

  const [pregnancy, own] = motherRun(ctx);
  // 40 payment days from 3 Feb: 30 to 9 Mar, then Mar 10-13 (4) and Mar 15-20 (6) -> Sat 20 March.
  assert.equal(pregnancy.to, '2027-03-20');
  const partner = seg(ctx, 'partner', 'partnerShare', nextPay(ctx, own.to), 160);
  const p = plan([pregnancy, own, partner]);
  ok(p, ctx);
  // Mother: 16 × 114.57 + 24 × 89.11 (pregnancy) + 16 × 114.57 + 144 × 89.11 (parental)
  //       = 32 × 114.57 + 168 × 89.11 = 3 666.24 + 14 970.48 = 18 636.72
  // Father: 16 × 130.94 + 144 × 101.84 = 2 095.04 + 14 664.96 = 16 760.00
  // Total 35 396.72
  assert.equal(FI.computePay(p, ctx).totals.navBenefit, 35_397);
  const r = FI.reconcilePlan(p, ctx);
  assert.deepEqual(r.totals, { entitledDays: 360, usedDays: 360, remainingDays: 0 });
  assert.equal(r.daysPerWeek, 6); // paivaraha.paidPerWeek
});

test('16. public holidays inside periods are not payment days (holidays.publicHolidays)', () => {
  const ctx = context(fiHousehold());
  const [, own] = motherRun(ctx);
  // 160 payment days from Mon 22 Mar 2027: Mon 22 Mar to Sat 25 Sep is 27 weeks = 162 Mon-Sat days,
  // plus Mon 27 - Wed 29 Sep = 165, less Good Friday 26 Mar, Easter Monday 29 Mar (Easter Sunday
  // 28 Mar 2027), May Day Sat 1 May, Ascension Thu 6 May, Midsummer Day Sat 26 Jun = 160.
  assert.equal(own.from, '2027-03-22');
  assert.equal(own.to, '2027-09-29');
  // The partner from Thu 30 Sep 2027: Sep 30 - Oct 2 (3) + 26 weeks to Sat 1 Apr 2028 (156) less
  // All Saints' Sat 6 Nov, Independence Day Mon 6 Dec, Christmas Sat 25 Dec, New Year Sat 1 Jan,
  // Epiphany Thu 6 Jan (151 -> 154), + Apr 3-8 (6) = 160 -> Sat 8 April 2028.
  const partner = seg(ctx, 'partner', 'partnerShare', nextPay(ctx, own.to), 160);
  assert.equal(partner.to, '2028-04-08');
  const r = FI.reconcilePlan(plan([...motherRun(ctx), partner]), ctx);
  assert.equal(r.parents.mother.publicHolidaysOnBenefit, 5);
  assert.equal(r.parents.partner.publicHolidaysOnBenefit, 5);
  assert.equal(r.parents.partner.benefitDays, 160);
});

test('2. mother alone: 320 days (perhevapaat.singleParentDays) after 40 days of pregnancy allowance', () => {
  const ctx = context(fiSingle({ role: 'mother' }));
  assert.equal(ctx.case, 'soleMother');
  assert.deepEqual(bucketDays(ctx.quota.full), { pregnancy: 40, soleShare: 320 });
  assert.equal(ctx.quota.full.buckets[1].transferableDays, 126);
  const pregnancy = seg(ctx, 'mother', 'pregnancy', ctx.marks.earliestStart, 40);
  const p = plan([pregnancy, seg(ctx, 'mother', 'soleShare', nextPay(ctx, pregnancy.to), 320)]);
  ok(p, ctx);
  // 32 × 81.84 + 328 × 63.65 = 2 618.88 + 20 877.20 = 23 496.08
  assert.equal(FI.computePay(p, ctx).totals.navBenefit, 23_496);
});

test('3. father alone: 320 days from the birth, no pregnancy allowance', () => {
  const ctx = context(fiSingle({ role: 'father' }));
  assert.equal(ctx.case, 'solePartner');
  assert.deepEqual(bucketDays(ctx.quota.full), { soleShare: 320 });
  const p = plan([seg(ctx, 'partner', 'soleShare', '2027-03-10', 320)]);
  ok(p, ctx);
  // 16 × 81.84 + 304 × 63.65 = 1 309.44 + 19 349.60 = 20 659.04
  assert.equal(FI.computePay(p, ctx).totals.navBenefit, 20_659);
  assert.deepEqual(codes(plan([seg(ctx, 'partner', 'soleShare', '2027-03-08', 10)]), ctx), ['parentalBeforeBirth']);
});

test('4. adoption: 160 days each from the takeover (perhevapaat.adoption), no pregnancy allowance', () => {
  const ctx = context(fiHousehold({ event: { type: 'adoption', dueDate: undefined, takeoverDate: '2027-05-03' } }));
  assert.deepEqual(bucketDays(ctx.quota.full), { motherShare: 160, partnerShare: 160 });
  assert.equal(ctx.quota.full.latestUseDate, '2029-05-03');
  const m = seg(ctx, 'mother', 'motherShare', '2027-05-03', 160);
  const p = plan([m, seg(ctx, 'partner', 'partnerShare', nextPay(ctx, m.to), 160)]);
  ok(p, ctx);
  // 16 × 114.57 + 144 × 89.11 = 14 664.96; 16 × 130.94 + 144 × 101.84 = 16 760.00; total 31 424.96
  assert.equal(FI.computePay(p, ctx).totals.navBenefit, 31_425);
  assert.deepEqual(codes(plan([seg(ctx, 'mother', 'motherShare', '2027-04-30', 10)]), ctx), ['beforeTakeover']);
});

test('5. twins: 84 more days, 42 more transferable each, 90 more together (perhevapaat.multipleBirthExtraDays)', () => {
  const ctx = context(fiHousehold({ event: { children: 2 } }));
  // 160 + 84 / 2 = 202 each; 63 + 42 = 105; 18 + 90 = 108
  assert.deepEqual(bucketDays(ctx.quota.full), { pregnancy: 40, motherShare: 202, partnerShare: 202 });
  assert.equal(ctx.quota.full.buckets[2].transferableDays, 105);
  assert.equal(ctx.quota.full.simultaneousDays, 108);
  const [pregnancy, own] = motherRun(ctx, 202);
  const p = plan([pregnancy, own, seg(ctx, 'partner', 'partnerShare', nextPay(ctx, own.to), 202)]);
  ok(p, ctx);
  // Mother 32 × 114.57 + 210 × 89.11 = 3 666.24 + 18 713.10 = 22 379.34
  // Father 16 × 130.94 + 186 × 101.84 = 2 095.04 + 18 942.24 = 21 037.28; total 43 416.62
  assert.equal(FI.computePay(p, ctx).totals.navBenefit, 43_417);
  const together = (n) => plan([pregnancy, own, seg(ctx, 'partner', 'partnerShare', '2027-03-22', n)]);
  ok(together(108), ctx);
  assert.deepEqual(codes(together(109), ctx), ['simultaneousDaysExceeded']);
});

test('6. triplets: 2 × 84 more days', () => {
  const ctx = context(fiHousehold({ event: { children: 3 } }));
  // 160 + 168 / 2 = 244; 63 + 2 × 42 = 147; 18 + 2 × 90 = 198
  assert.deepEqual(bucketDays(ctx.quota.full), { pregnancy: 40, motherShare: 244, partnerShare: 244 });
  assert.equal(ctx.quota.full.buckets[1].transferableDays, 147);
  assert.equal(ctx.quota.full.simultaneousDays, 198);
});

test('7. transfers: at most 63 days to the other parent, whole days only (perhevapaat.transferableDays)', () => {
  const ctx = context(fiHousehold());
  const [pregnancy, own] = motherRun(ctx);
  const given = (n) => {
    const moved = seg(ctx, 'mother', 'partnerShare', nextPay(ctx, own.to), n);
    return plan([pregnancy, own, moved, seg(ctx, 'partner', 'partnerShare', nextPay(ctx, moved.to), 160 - n)]);
  };
  ok(given(63), ctx);
  // Mother 32 × 114.57 + 231 × 89.11 = 3 666.24 + 20 584.41 = 24 250.65
  // Father 16 × 130.94 + 81 × 101.84 = 2 095.04 + 8 249.04 = 10 344.08; total 34 594.73
  assert.equal(FI.computePay(given(63), ctx).totals.navBenefit, 34_595);
  assert.deepEqual(codes(given(64), ctx), ['transferTooLarge']);
});

test('8. partial allowance: half a day used and half the amount (perhevapaat.partialParentalAllowance)', () => {
  const ctx = context(fiHousehold({ mother: { partialAllowanceAgreed: true } }));
  const [pregnancy, full] = motherRun(ctx, 100);
  const half = seg(ctx, 'mother', 'motherShare', nextPay(ctx, full.to), 60, 50);
  const p = plan([pregnancy, full, half]);
  ok(p, ctx);
  // 120 payment days at 50 % use 60 days; 100 + 60 = 160 days of the mother's share.
  assert.equal(FI.validatePlan(p, ctx).usage.motherShare, 160);
  // Pregnancy 16 × 114.57 + 24 × 89.11 = 3 971.76; full 16 × 114.57 + 84 × 89.11 = 9 318.36;
  // half 120 × 89.11 × 0.5 = 5 346.60; total 18 636.72
  assert.equal(FI.computePay(p, ctx).totals.navBenefit, 18_637);
  assert.equal(FI.reconcilePlan(p, ctx).parents.mother.gradedWeekdays, 120);
  const notAgreed = context(fiHousehold());
  assert.deepEqual(codes(p, notAgreed), ['partialNotAgreed']);
});

test('9. self-employed: YEL income without the wage-earner deduction (paivaraha.selfEmployedIncome)', () => {
  const ctx = context(fiHousehold({ mother: { income: { selfEmployed: 30_000 } } }));
  // 0.7 × 30 000 / 300 = 70.00; 0.9 × 30 000 / 300 = 90.00
  assert.deepEqual([basis(ctx, 'mother').dailyAmount, basis(ctx, 'mother').higherDailyAmount], [70, 90]);
  const p = plan(motherRun(ctx));
  // 32 × 90 + 168 × 70 = 2 880 + 11 760 = 14 640
  assert.equal(FI.computePay(p, ctx).totals.navBenefit, 14_640);
});

test('10. low income: the minimum amount, and the higher formula above it (paivaraha.minimumDailyAmount)', () => {
  const ctx = context(fiHousehold({ mother: { income: { employee: 12_000 } } }));
  // 12 000 × 0.9093 = 10 911.60: below 13 712 -> 31.99; firstDaysFormula 0.9 × 10 911.60 / 300 = 32.7348 -> 32.73
  assert.deepEqual([basis(ctx, 'mother').dailyAmount, basis(ctx, 'mother').higherDailyAmount], [31.99, 32.73]);
  // 32 × 32.73 + 168 × 31.99 = 1 047.36 + 5 374.32 = 6 421.68
  assert.equal(FI.computePay(plan(motherRun(ctx)), ctx).totals.navBenefit, 6_422);
});

test('11. no income: the minimum amount on every day', () => {
  const ctx = context(fiHousehold({ mother: { income: {} } }));
  assert.deepEqual([basis(ctx, 'mother').dailyAmount, basis(ctx, 'mother').higherDailyAmount], [31.99, 31.99]);
  assert.equal(ctx.entitlement.parents[0].reasons[0].code, 'minimumDailyAmount');
  // 200 × 31.99 = 6 398
  assert.equal(FI.computePay(plan(motherRun(ctx)), ctx).totals.navBenefit, 6_398);
});

test('12. income in the second bracket of the formula', () => {
  const ctx = context(fiHousehold({ mother: { income: { employee: 60_000 } } }));
  // 60 000 × 0.9093 = 54 558; 106.74 + 0.4 × (54 558 − 45 744) / 300 = 106.74 + 11.752 = 118.49
  // firstDaysFormula: 0.9 × 54 558 / 300 = 163.674 -> 163.67
  assert.deepEqual([basis(ctx, 'mother').dailyAmount, basis(ctx, 'mother').higherDailyAmount], [118.49, 163.67]);
  // 32 × 163.67 + 168 × 118.49 = 5 237.44 + 19 906.32 = 25 143.76
  assert.equal(FI.computePay(plan(motherRun(ctx)), ctx).totals.navBenefit, 25_144);
});

test('13. income in the top bracket of both formulas', () => {
  const ctx = context(fiHousehold({ mother: { income: { employee: 100_000 } } }));
  // 100 000 × 0.9093 = 90 930; 139.58 + 0.25 × 20 551 / 300 = 156.7058 -> 156.71
  // 211.14 + 0.325 × 20 551 / 300 = 233.4036 -> 233.40
  assert.deepEqual([basis(ctx, 'mother').dailyAmount, basis(ctx, 'mother').higherDailyAmount], [156.71, 233.4]);
  // 32 × 233.40 + 168 × 156.71 = 7 468.80 + 26 327.28 = 33 796.08
  assert.equal(FI.computePay(plan(motherRun(ctx)), ctx).totals.navBenefit, 33_796);
});

test('14. employer pay during leave: salary instead of allowance for the stated days', () => {
  const ctx = context(fiHousehold({ mother: { employerPaidDays: 60 } }));
  const p = plan(motherRun(ctx));
  const pay = FI.computePay(p, ctx);
  // The first 60 payment days: pregnancy 3 Feb - 20 Mar (40, of which 33 Mon-Fri) and parental
  // 22 Mar - 15 Apr (20, of which 19 Mon-Fri, including Good Friday and Easter Monday).
  // Salary 42 000 / 261 Mon-Fri days in 2027 = 160.9195 a day:
  // 52 × 160.9195 = 8 367.82. Kela pays the remaining 140 days: 140 × 89.11 = 12 475.40
  // (the 16 + 16 higher days were in the employer's period).
  assert.equal(pay.totals.employerTopUp, 8_368);
  assert.equal(pay.totals.navBenefit, 12_475);
  assert.ok(pay.notes.includes('employerPaidDaysAsStated'));
});

test('15. home care allowance from the end of parental allowance until daycare (kotihoidontuki.*)', () => {
  const ctx = context(fiHousehold({ partner: { income: {}, residenceYearsInFinland: 5 }, barnehageStart: '2028-08' }));
  const [pregnancy, own] = motherRun(ctx);
  const partner = seg(ctx, 'partner', 'partnerShare', nextPay(ctx, own.to), 160); // to 8 April 2028
  const months = ['2028-05', '2028-06', '2028-07'];
  const p = plan([pregnancy, own, partner], { kontantstotteMonths: months, homeCareParent: 'partner' });
  ok(p, ctx);
  const pay = FI.computePay(p, ctx);
  // careAllowanceAmounts 377.68 for the child; careSupplementIncomeTest family of 3: the mother's
  // 42 000 / 12 = 3 500 a month, 202.12 − (3 500 − 1 430) × 9.4 % = 202.12 − 194.58 = 7.54;
  // 377.68 + 7.54 = 385.22 a month × 3 = 1 155.66 (2028 uses the 2027 amounts).
  assert.equal(pay.totals.kontantstotte, 1_155.66);
  // Kela allowance: mother 18 636.72 + partner 160 × 31.99 = 5 118.40 -> 23 755.12
  assert.equal(pay.totals.navBenefit, 23_755);
  assert.deepEqual(codes({ ...p, kontantstotteMonths: [...months, '2028-08'] }, ctx), ['homeCareAfterDaycareStart']);
  assert.deepEqual(codes({ ...p, kontantstotteMonths: ['2028-04'] }, ctx), ['homeCareWithParentalAllowance']);
  // The optimizer finds the same three months for the parent without work.
  const best = FI.optimize(ctx).picks.find((c) => c.plan.kontantstotteMonths);
  assert.ok(best);
  assert.equal(best.plan.homeCareParent, 'partner');
});

test('17. the two-year deadline (perhevapaat.useByAge)', () => {
  const ctx = context(fiHousehold());
  const late = (to) => plan([{ parent: 'partner', type: 'benefit', bucket: 'partnerShare', benefitPercent: 100, from: '2029-03-01', to }]);
  ok(late('2029-03-10'), ctx);
  assert.deepEqual(codes(late('2029-03-12'), ctx), ['afterLatestUseDate']);
  assert.equal(nthPaymentDay(ctx, '2029-03-01', 9), '2029-03-10');
  assert.deepEqual(FI.expectedKindergartenStart(ctx), {
    date: '2029-03-11', basis: 'useByAge', refs: [{ ruleId: 'perhevapaat.useByAge', sourceUrl: rules.get('perhevapaat.useByAge', ctx.when).sourceUrl }],
  });
});

test('annual leave after the allowance and the days off it gives', () => {
  const ctx = context(fiHousehold());
  const [pregnancy, own] = motherRun(ctx);
  const leave = other(ctx, 'mother', 'holiday', nextPay(ctx, own.to), 30);
  assert.equal(leave.from, '2027-09-30');
  assert.equal(leave.to, '2027-11-03');
  const p = plan([pregnancy, own, leave]);
  ok(p, ctx);
  const r = FI.reconcilePlan(p, ctx);
  assert.equal(r.parents.mother.holidayWeekdays, 30);
  assert.deepEqual(r.parents.mother.holidayByYear[0], { year: 2027, entitlement: 30, carriedIn: 0, usedInPlan: 30, leftForNextYear: 0 });
  assert.equal(r.parents.mother.holidayByYear.at(-1).year, 2027);
  assert.ok(FI.countDaysOff(p, ctx).parents.mother.holiday > 0);
});
