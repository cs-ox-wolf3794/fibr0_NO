import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContext } from '../../js/engine/no/plan.js';
import { validatePlan } from '../../js/engine/no/validate.js';
import { computePay } from '../../js/engine/no/pay.js';
import { expectedKindergartenStart } from '../../js/engine/no/kindergarten.js';
import { incomeDates, incomeBetween, benefitSpans } from '../../js/engine/no/income-dates.js';
import { estimateTax } from '../../js/engine/no/tax.js';
import { countDaysOff } from '../../js/engine/no/daysoff.js';
import { explainPlan } from '../../js/engine/no/explain.js';
import { benefitDaysBetween } from '../../js/engine/core/dates.js';
import { loadTestRules, household, single, notEarned, standardPlan, benefitSeg, other, after, G_2026 } from './helpers.mjs';

const rules = await loadTestRules();
const ctx = createContext(household(), rules);
const YEARS = { fromYear: 2027, toYear: 2028 };
const near = (actual, expected, tolerance = 15) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is within ${tolerance} of ${expected}`);
const weekdaysIn = (year) => benefitDaysBetween(`${year}-01-01`, `${year + 1}-01-01`);
const M = 600_000 / 260; // the mother's daily benefit
const P = 650_000 / 260; // the partner's
// What an employer pays for the weekdays of a segment: the yearly pay spread over each year's weekdays.
const employerPay = (yearly, { from, to }) => [2027, 2028].reduce((sum, year) => {
  const start = from > `${year}-01-01` ? from : `${year}-01-01`;
  const end = after({ to }) < `${year + 1}-01-01` ? after({ to }) : `${year + 1}-01-01`;
  return sum + (start < end ? benefitDaysBetween(start, end) : 0) * yearly / weekdaysIn(year);
}, 0);

test('pay: a year without leave pays exactly the yearly income entered, for every kind of work', () => {
  const none = { rate: 'full', segments: [] };
  for (const [income, yearly] of [
    [{ employee: 600_000 }, 600_000], [{ employee: 1_000_000 }, 1_000_000], [{ freelance: 700_000 }, 700_000],
    [{ selfEmployedLastThreeYears: [1_500_000, 1_500_000, 1_500_000] }, 1_500_000], // above NAV's limits
    [{ employee: 500_000, selfEmployedLastThreeYears: [700_000, 700_000, 700_000] }, 700_000],
  ]) {
    const c = createContext(household({ mother: { income } }), rules);
    for (const year of [2027, 2028]) assert.equal(computePay(none, c, { fromYear: year, toYear: year }).parents.mother.gross, yearly);
  }
});

test('tax: a worked example on the adopted 2026 rates', () => {
  // 600 000 kr: bracket tax 1 567.40 + 11 268.00, national insurance 7.6 %, 22 % of income after
  // minstefradrag 95 700 and personfradrag 114 540.
  const t = estimateTax(600_000, { year: 2026 }, rules);
  assert.deepEqual(t.parts, { bracketTax: 12_835, nationalInsurance: 45_600, generalIncomeTax: 85_747 });
  assert.equal(t.tax, 144_183);
  assert.equal(t.net, 455_817);
  assert.equal(t.estimate, true);
  assert.equal(t.usesEarlierYearRates, false);
  assert.ok(t.refs.every((r) => r.sourceUrl.startsWith('https://')));
});

test('tax: thresholds, the self-employed rate, the northern zone and later years', () => {
  assert.equal(estimateTax(90_000, { year: 2026 }, rules).tax, 0);
  assert.equal(estimateTax(-5, { year: 2026 }, rules).tax, 0);
  // Just above the lower limit the contribution is capped at 25 % of the excess: 25 % of 350.
  assert.equal(estimateTax(100_000, { year: 2026 }, rules).tax, 88);
  assert.equal(estimateTax(600_000, { year: 2026, selfEmployedOnly: true }, rules).tax, 184_437);
  assert.equal(estimateTax(600_000, { year: 2026, taxZone: 'finnmarkAndNordTroms' }, rules).tax, 130_541);
  // Top bracket reached.
  assert.equal(estimateTax(2_000_000, { year: 2026 }, rules).parts.bracketTax, Math.round(92_200 * 0.017 + 406_750 * 0.04 + 255_050 * 0.137 + 487_100 * 0.168 + 532_800 * 0.178));
  const adopted = estimateTax(600_000, { year: 2027 }, rules);
  assert.equal(adopted.tax, 140_833);
  assert.equal(adopted.usesEarlierYearRates, false);
  const later = estimateTax(600_000, { year: 2028 }, rules);
  assert.equal(later.tax, adopted.tax);
  assert.equal(later.usesEarlierYearRates, true);
});

test('pay: at 100 % below 6G every weekday pays benefit or salary, so leave costs only holiday pay', () => {
  const pay = computePay(standardPlan('full'), ctx, YEARS);
  // 245 benefit days: 170 for the mother, 75 for the partner.
  near(pay.totals.navBenefit, 170 * M + 75 * P);
  assert.equal(pay.totals.employerTopUp, 0);
  const mother = pay.parents.mother;
  near(mother.navHolidayPay, 60 * M * 0.102, 1); // the first 12 weeks are all hers
  const salary = 170 * 600_000 / 261; // her 170 days are all in 2027, which has 261 weekdays
  near(mother.employerHolidayPayLost, salary * 0.102, 1);
  assert.equal(pay.parents.partner.navHolidayPay, 0);
  near(mother.byYear[0].gross, 600_000 - salary + 170 * M, 1);
  near(mother.gross, 2 * 600_000 - salary + 170 * M + 60 * M * 0.102 - salary * 0.102, 2);
  assert.equal(pay.gross, mother.gross + pay.parents.partner.gross);
  assert.ok(pay.estimatedNet < pay.gross);
  assert.equal(pay.netIsEstimate, true);
  assert.equal(pay.usesEarlierYearTaxRates, true); // 2028 rates are not adopted
  assert.equal(pay.monthly.length, 24);
  assert.equal(pay.monthly[0].month, '2027-01');
  near(pay.monthly.reduce((s, m) => s + m.total, 0), pay.totals.navBenefit + pay.totals.salary, 30);
  assert.ok(pay.refs.length > 10 && pay.refs.every((r) => r.ruleId && r.sourceUrl.startsWith('https://')));
});

test('pay: 80 % pays less per day over more days', () => {
  const full = computePay(standardPlan('full'), ctx, YEARS);
  const reduced = computePay(standardPlan('reduced'), ctx, YEARS);
  near(reduced.totals.navBenefit, (211 * M + 95 * P) * 0.8);
  assert.ok(reduced.gross < full.gross);
  // Holiday pay from NAV covers the first 15 weeks at the reduced rate.
  near(reduced.parents.mother.navHolidayPay, 75 * M * 0.8 * 0.102, 1);
});

test('pay: above 6G the employer\'s top-up decides whether leave costs money', () => {
  const plan = standardPlan('full');
  const high = (extra) => createContext(household({ partner: { income: { employee: 1_000_000 }, ...extra } }), rules);
  const without = computePay(plan, high({}), YEARS);
  const withTop = computePay(plan, high({ employerTopUpAbove6G: true }), YEARS);
  const topUp = employerPay(1_000_000 - 6 * G_2026, plan.segments[3]); // everything above the cap
  assert.equal(without.totals.employerTopUp, 0);
  near(withTop.totals.employerTopUp, topUp, 5);
  near(without.totals.navBenefit, withTop.totals.navBenefit, 1);
  assert.equal(without.parents.partner.annualBasis, 819_294);
  assert.ok(withTop.notes.includes('employerTopUpAssumedToFollowCoverageRate'));
  // With the top-up the employer keeps paying everything above 6G, so less holiday pay is lost.
  assert.ok(withTop.parents.partner.employerHolidayPayLost < without.parents.partner.employerHolidayPayLost);
  near(withTop.gross - without.gross, topUp * (1 + 0.102), 10);
});

test('pay: part-time, holiday, unpaid leave, care leave and kontantstøtte', () => {
  const base = standardPlan('full');
  const [, , sh] = base.segments;
  // The mother takes half the shared period at 50 %: same benefit in total, salary for the other half.
  const graded = { rate: 'full', segments: [...base.segments] };
  graded.segments[2] = benefitSeg('mother', 'shared', sh.from, 80, 50);
  graded.segments[3] = benefitSeg('partner', 'partnerQuota', '2028-06-05', 75);
  assert.equal(validatePlan(graded, createContext(household(), rules)).ok, true);
  near(computePay(graded, ctx, YEARS).totals.navBenefit, 170 * M + 75 * P);

  const extras = {
    rate: 'full',
    segments: [
      ...base.segments,
      other('partner', 'careLeave', '2027-03-10', 10),
      other('mother', 'holiday', after(sh), 10),
      other('partner', 'unpaidLeave', after(base.segments[3]), 20),
    ],
    kontantstotteMonths: ['2028-04', '2028-05'],
  };
  assert.deepEqual(validatePlan(extras, ctx).violations, []);
  const unpaidCare = computePay(extras, ctx, YEARS);
  near(unpaidCare.totals.holiday, employerPay(600_000, extras.segments.find((s) => s.type === 'holiday')), 2);
  assert.equal(unpaidCare.totals.careLeave, 0);
  assert.equal(unpaidCare.totals.kontantstotte, 15_000);
  assert.equal(unpaidCare.monthly.find((m) => m.month === '2028-04').kontantstotte, 7_500);
  const paidCare = computePay(extras, createContext(household({ partner: { employerPaysCareLeave: true } }), rules), YEARS);
  const partner = (type) => employerPay(650_000, extras.segments.find((s) => s.type === type && s.parent === 'partner'));
  near(paidCare.totals.careLeave, partner('careLeave'), 2);
  // Unpaid days earn nothing and also cost holiday pay.
  near(paidCare.parents.partner.employerHolidayPayLost, (partner('benefit') + partner('unpaidLeave')) * 0.102, 1);
  near(unpaidCare.parents.partner.employerHolidayPayLost, (partner('benefit') + partner('unpaidLeave') + partner('careLeave')) * 0.102, 1);
  // Kontantstøtte is tax-free: it adds the same to gross and to net.
  const noKs = computePay({ ...extras, kontantstotteMonths: [] }, ctx, YEARS);
  assert.equal(unpaidCare.gross - noKs.gross, 15_000);
  assert.equal(unpaidCare.estimatedNet - noKs.estimatedNet, 15_000);
  // Months outside the years asked for are left out.
  assert.equal(computePay(extras, ctx, { fromYear: 2027, toYear: 2027 }).totals.kontantstotte, 0);
});

test('pay: self-employed and benefit-based parents get no holiday pay from NAV; engangsstønad is added when certain', () => {
  const se = createContext(household({ mother: { income: { selfEmployedLastThreeYears: [500_000, 500_000, 500_000] } } }), rules);
  const pay = computePay(standardPlan('full'), se, YEARS);
  assert.equal(pay.parents.mother.navHolidayPay, 0);
  assert.equal(pay.parents.mother.employerHolidayPayLost, 0);
  assert.ok(pay.notes.includes('selfEmployedYearsNotAdjustedForG'));

  const none = createContext(household({ mother: notEarned, partner: notEarned }), rules);
  const grant = computePay({ rate: 'full', segments: [] }, none, YEARS);
  assert.equal(grant.totals.engangsstonad, 92_648);
  assert.equal(grant.gross, 92_648 + 2 * 2 * 40_000);
  assert.equal(computePay({ rate: 'full', segments: [] }, none, { fromYear: 2028, toYear: 2028 }).totals.engangsstonad, 0);
  const uncertain = createContext(single({ role: 'father', ...notEarned }), rules);
  assert.equal(computePay({ rate: 'full', segments: [] }, uncertain, YEARS).totals.engangsstonad, 0);
});

test('days off: counted in weekdays, with part-time days counted by share', () => {
  const window = { from: '2027-01-01', to: '2028-12-31' };
  const d = countDaysOff(standardPlan('full'), ctx, window);
  assert.equal(d.parents.mother.paidByNav, 170);
  assert.equal(d.parents.partner.paidByNav, 75);
  assert.equal(d.daysWithBothHome > 0, true); // public holidays while both work
  assert.equal(d.householdDays, d.parents.mother.total + d.parents.partner.total);
  // Public holidays that fall inside full benefit give no extra day off.
  const redInLeave = d.parents.mother.publicHolidays;
  const noLeave = countDaysOff({ rate: 'full', segments: [] }, ctx, window).parents.mother.publicHolidays;
  assert.ok(redInLeave < noLeave);

  const base = standardPlan('full');
  const plan = {
    rate: 'full',
    segments: [
      base.segments[0], base.segments[1],
      benefitSeg('mother', 'shared', base.segments[2].from, 80, 50),
      benefitSeg('partner', 'partnerQuota', '2028-06-05', 75),
      other('partner', 'careLeave', '2027-03-10', 10),
      other('partner', 'holiday', '2027-07-05', 15),
      other('partner', 'unpaidLeave', '2028-09-18', 10),
    ],
  };
  const g = countDaysOff(plan, ctx, window);
  assert.equal(g.parents.mother.paidByNav, 170); // 160 half days count as 80
  assert.equal(g.parents.partner.careLeave, 10);
  assert.equal(g.parents.partner.holiday, 15);
  assert.equal(g.parents.partner.unpaid, 10);
  assert.equal(g.daysWithBothHome >= 10, true);
  assert.ok(g.daysWithSomeoneHome <= g.householdDays);
  assert.ok(g.householdDays > d.householdDays);
  // A single parent has one lane.
  const solo = createContext(single({ role: 'mother' }), rules);
  const s = countDaysOff({ rate: 'full', segments: [benefitSeg('mother', 'wholePeriod', '2027-03-10', 230)] }, solo, window);
  assert.deepEqual(Object.keys(s.parents), ['mother']);
  assert.equal(s.daysWithBothHome, 0);
});

test('explain: every line cites a rule with an official link, and the checklist says what to do', () => {
  const base = standardPlan('full');
  const plan = {
    rate: 'full',
    segments: [
      base.segments[0], base.segments[1],
      benefitSeg('mother', 'shared', base.segments[2].from, 40),
      benefitSeg('partner', 'shared', '2027-08-18', 40, 50),
      benefitSeg('partner', 'partnerQuota', '2028-01-10', 75),
      other('partner', 'careLeave', '2027-03-10', 10),
      other('mother', 'holiday', '2028-07-03', 10),
      other('mother', 'unpaidLeave', '2028-07-17', 10),
    ],
    kontantstotteMonths: ['2028-04'],
  };
  const c = createContext(household({ barnehageStart: '2028-08' }), rules);
  assert.deepEqual(validatePlan(plan, c).violations, []);
  const { lines, checklist } = explainPlan(plan, c);
  assert.equal(lines.length, 1 + plan.segments.length + 1);
  for (const item of [...lines, ...checklist]) {
    assert.ok(item.rules.length > 0, `${item.kind ?? item.code} cites a rule`);
    for (const r of item.rules) {
      assert.ok(rules.has(r.ruleId), r.ruleId);
      assert.match(r.sourceUrl, /^https:\/\/(www\.)?(nav|lovdata|skatteetaten|regjeringen)\.no\//);
    }
  }
  assert.deepEqual(lines[0], { kind: 'coverageRate', rate: 'full', coveragePercent: 100, totalBenefitDays: 245, rules: lines[0].rules });
  const graded = lines.find((l) => l.kind === 'benefit' && l.benefitPercent === 50);
  assert.equal(graded.workPercent, 50);
  assert.equal(graded.benefitDaysUsed, 40);
  assert.deepEqual(graded.rules.map((r) => r.ruleId), ['foreldrepenger.sharedPeriodDays', 'uttak.graded.extendsPeriod', 'uttak.graded.requiresWrittenAgreement', 'uttak.activityRequirement.appliesToSharedPeriod']);
  assert.equal(lines.find((l) => l.kind === 'kontantstotte').total, 7_500);
  assert.equal(lines.find((l) => l.kind === 'careLeave').paidByEmployer, false);
  const codes = checklist.map((x) => x.code);
  for (const code of ['applyForForeldrepengerAtNav', 'notifyEmployer', 'writtenAgreementOnPartTimeWork', 'agreeHolidayWithEmployer', 'notifyEmployerOfUnpaidLeave', 'documentMothersActivity', 'applyForKontantstotteAtNav', 'applyForBarnehagePlace']) {
    assert.ok(codes.includes(code), code);
  }
  // The mother is away more than twelve weeks: four weeks' notice before her first day.
  const notice = checklist.find((x) => x.code === 'notifyEmployer' && x.parent === 'mother');
  assert.equal(notice.noticeWeeks, 12);
  assert.equal(notice.latestNoticeDate, '2026-11-25');
});

test('explain: the other cases cite their own rules', () => {
  const none = createContext(household({ mother: notEarned, partner: notEarned, event: { children: 3 } }), rules);
  const e = explainPlan({ rate: 'full', segments: [] }, none);
  assert.equal(e.lines.find((l) => l.kind === 'engangsstonad').total, 3 * 92_648);
  assert.deepEqual(e.checklist.map((x) => x.code), ['applyForEngangsstonadAtNav']);

  const dad = createContext(single({ role: 'father' }, { children: 3 }), rules);
  const plan = { rate: 'full', segments: [benefitSeg('partner', 'wholePeriod', '2027-03-10', 10), benefitSeg('partner', 'multiples', '2027-03-24', 10), other('partner', 'unpaidLeave', '2027-04-07', 5)] };
  const lines = explainPlan(plan, dad).lines;
  assert.equal(lines[1].rules[0].ruleId, 'uttak.soleCare.fatherGetsPeriodAfterBirth');
  assert.equal(lines[2].rules[0].ruleId, 'foreldrepenger.multiples.threeOrMoreExtraDays');
  assert.equal(lines[3].rules[0].ruleId, 'permisjon.additionalLeaveSoleCarerYears');

  const mum = createContext(single({ role: 'mother' }), rules);
  assert.equal(explainPlan({ rate: 'full', segments: [benefitSeg('mother', 'wholePeriod', '2027-03-10', 10)] }, mum).lines[1].rules[0].ruleId, 'uttak.soleCare.getsRemainingPeriod');
  const onlyMum = createContext(household({ partner: notEarned }), rules);
  assert.equal(explainPlan({ rate: 'full', segments: [benefitSeg('mother', 'wholePeriod', '2027-03-10', 10)] }, onlyMum).lines[1].rules[0].ruleId, 'uttak.motherOnly.getsWholePeriod');
  const onlyDad = createContext(household({ mother: notEarned }), rules);
  const d = explainPlan({ rate: 'full', segments: [benefitSeg('partner', 'withActivityRequirement', '2027-06-01', 10)] }, onlyDad);
  assert.ok(d.lines[1].rules.some((r) => r.ruleId === 'uttak.activityRequirement.daysLostWhenNotMet'));
  assert.ok(d.checklist.some((x) => x.code === 'documentMothersActivity'));
});

test('income dates: every year adds up to the pay, each day is covered once, and holiday pay comes the year after', () => {
  const base = standardPlan('full');
  const plan = { rate: 'full', segments: [...base.segments, other('partner', 'unpaidLeave', after(base.segments[3]), 20)], kontantstotteMonths: ['2028-04', '2028-05'] };
  const years = { fromYear: 2027, toYear: 2029 };
  const pay = computePay(plan, ctx, years);
  const dated = incomeDates(plan, ctx, years);
  for (const { year, total } of dated) {
    const ks = pay.monthly.filter((m) => m.month.startsWith(String(year))).reduce((n, m) => n + m.kontantstotte, 0);
    near(total, Object.values(pay.parents).reduce((n, p) => n + p.byYear.find((y) => y.year === year).gross, ks), 8);
  }
  for (const parent of ['mother', 'partner']) {
    for (const { year, rows } of dated) {
      const periods = rows.filter((r) => r.parent === parent && r.from);
      assert.equal(periods[0].from, `${year}-01-01`);
      assert.equal(periods.at(-1).to, `${year}-12-31`);
      for (let i = 1; i < periods.length; i += 1) assert.equal(periods[i].from, after(periods[i - 1]));
    }
  }
  const nav = dated.flatMap((y) => y.rows.map((r) => ({ year: y.year, ...r }))).find((r) => r.kind === 'navHolidayPay');
  assert.deepEqual([nav.year, nav.to, nav.laterYear], [2028, '2028-05-31', false]);
  assert.deepEqual(dated[1].rows.find((r) => r.kind === 'kontantstotte'), { kind: 'kontantstotte', parent: null, from: '2028-04-01', to: '2028-05-31', amount: 15_000 });
  const spans = benefitSpans(dated, ctx);
  assert.deepEqual([spans.partner.from, spans.partner.to], [base.segments[3].from, base.segments[3].to]);
  near(spans.mother.amount, 170 * M, 3);

  // With only 2027 shown the holiday pay is paid too late to be in a year of its own, and says so.
  const short = incomeDates(plan, ctx, { fromYear: 2027, toYear: 2027 })[0].rows.find((r) => r.kind === 'navHolidayPay');
  assert.deepEqual([short.to, short.laterYear], ['2028-05-31', true]);
});

test('kindergarten start: the statutory right by birth month, a stated month, and adoption', () => {
  const start = (event, extra = {}) => expectedKindergartenStart(createContext(household({ event, ...extra }), rules));
  const birth = (dueDate) => ({ type: 'birth', dueDate, children: 1 });
  assert.deepEqual([start(birth('2027-03-10')).date, start(birth('2027-03-10')).basis], ['2028-08-01', 'right']);
  assert.equal(start(birth('2027-08-31')).date, '2028-08-01');
  assert.equal(start(birth('2027-09-01')).date, '2028-09-30');
  assert.equal(start(birth('2027-11-30')).date, '2028-11-30');
  assert.equal(start(birth('2027-12-01')).date, '2029-08-01'); // no right until the next August
  assert.deepEqual([start(birth('2027-03-10'), { barnehageStart: '2028-04' }).date, start(birth('2027-03-10'), { barnehageStart: '2028-04' }).basis], ['2028-04-01', 'stated']);
  assert.equal(start({ type: 'adoption', takeoverDate: '2027-03-10', children: 1 }).basis, 'takeover');
});

test('income between two dates: only the days inside count, and the parts add up', () => {
  const plan = { ...standardPlan('full'), kontantstotteMonths: ['2028-04', '2028-05', '2028-06', '2028-07', '2028-08'] };
  const got = incomeBetween(plan, ctx, '2027-03-10', '2028-08-01');
  assert.equal(got.to, '2028-07-31');
  assert.equal(got.months.length, 17);
  const source = (kind) => got.sources.find((s) => s.kind === kind);
  assert.equal(source('kontantstotte').shared, 4 * 7_500); // not August, when the child has started
  // The mother has had 15 of her 170 benefit days when the child is born.
  near(source('benefit').mother, 155 * M, 1);
  near(source('navHolidayPay').mother, 60 * M * 0.102, 1); // paid by 31 May 2028
  near(got.gross, got.sources.reduce((n, s) => n + s.mother + s.partner + s.shared, 0), 1);
  near(got.gross, got.byParent.mother.gross + got.byParent.partner.gross + got.taxFree, 1);
  assert.ok(got.net < got.gross);

  // Up to 1 May the holiday pay has not been paid yet.
  assert.equal(incomeBetween(plan, ctx, '2027-03-10', '2028-05-01').sources.some((s) => s.kind === 'navHolidayPay'), false);
  // Two whole calendar years are the two yearly figures, before and after tax.
  const none = { rate: 'full', segments: [] };
  const whole = incomeBetween(none, ctx, '2027-01-01', '2029-01-01');
  const pay = computePay(none, ctx, YEARS);
  near(whole.gross, pay.gross, 1);
  near(whole.net, pay.estimatedNet, 3);
});
