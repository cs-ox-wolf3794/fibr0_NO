import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateHousehold } from '../../js/engine/no/household.js';
import { assessEntitlement } from '../../js/engine/no/entitlement.js';
import { calculationBasis, selfEmployedCountedIncome } from '../../js/engine/no/basis.js';
import { quotaFor } from '../../js/engine/no/quota.js';
import { loadTestRules, household, single, notEarned, bucketDays, G_2026 } from './helpers.mjs';

const rules = await loadTestRules();
const SIX_G = 6 * G_2026; // 819 294, the figure on nav.no/foreldrepenger
const when = { birthOrTakeover: '2027-03-10', startDate: '2027-03-10' };

const run = (h) => {
  assert.deepEqual(validateHousehold(h).errors, []);
  const e = assessEntitlement(h, rules);
  return { e, full: quotaFor(e.case, h, rules, 'full'), reduced: quotaFor(e.case, h, rules, 'reduced') };
};
const weeks = (days) => `${Math.floor(days / 5)}w${days % 5}d`;

test('both-entitled: quotas, shared period and totals at both rates', () => {
  const { e, full, reduced } = run(household());
  assert.equal(e.case, 'bothEntitled');
  assert.equal(e.engangsstonad, null);
  assert.deepEqual(bucketDays(full), { beforeBirth: 15, motherQuota: 75, partnerQuota: 75, shared: 80 });
  assert.deepEqual(bucketDays(reduced), { beforeBirth: 15, motherQuota: 95, partnerQuota: 95, shared: 101 });
  assert.equal(weeks(full.totalDays), '49w0d');
  assert.equal(weeks(reduced.totalDays), '61w1d');
  assert.equal(full.coveragePercent, 100);
  assert.equal(reduced.coveragePercent, 80);
  assert.equal(full.buckets.find((b) => b.id === 'shared').activityRequirement, true);
  assert.equal(full.buckets.find((b) => b.id === 'partnerQuota').activityRequirement, false);
  assert.equal(full.buckets.find((b) => b.id === 'motherQuota').reservedAfterBirthDays, 30);
  assert.equal(full.latestUseDate, '2030-03-09');
  assert.equal(full.earliestStartBenefitDaysBeforeBirth, 60);
  assert.ok(full.refs.every((r) => r.ruleId && r.sourceUrl.startsWith('https://')));
});

test('only-mother: she gets the whole period', () => {
  const { e, full, reduced } = run(household({ partner: notEarned }));
  assert.equal(e.case, 'onlyMother');
  assert.equal(e.engangsstonad, null);
  assert.deepEqual(bucketDays(full), { beforeBirth: 15, wholePeriod: 230 });
  assert.equal(weeks(reduced.totalDays), '61w1d');
  assert.ok(full.buckets.every((b) => b.owner === 'mother'));
});

test('only-father: 40 weeks, ten of them without activity requirement, and the mother gets engangsstønad', () => {
  const { e, full, reduced } = run(household({ mother: notEarned }));
  assert.equal(e.case, 'onlyPartner');
  // NAV: "Ett barn: 30 uker med aktivitetskrav, 10 uker uten aktivitetskrav"
  assert.deepEqual(bucketDays(full), { withoutActivityRequirement: 50, withActivityRequirement: 150 });
  // NAV: "Ett barn: 42 uker og 1 dag med aktivitetskrav, 10 uker uten aktivitetskrav"
  assert.deepEqual(bucketDays(reduced), { withoutActivityRequirement: 50, withActivityRequirement: 211 });
  assert.equal(weeks(reduced.buckets[1].days), '42w1d');
  assert.equal(full.buckets[1].activityRequirement, true);
  assert.equal(full.buckets[1].lostWhileRequirementNotMet, true);
  assert.equal(e.engangsstonad.toRole, 'mother');
  assert.equal(e.engangsstonad.total, 92_648);
  assert.equal(e.engangsstonad.taxFree, true);
});

test('only-partner when the mother receives disability benefit: the exempt days match the partner quota', () => {
  const { e, full, reduced } = run(household({ mother: notEarned, motherReceivesDisability: true, event: { children: 2 } }));
  assert.equal(e.case, 'onlyPartner');
  assert.deepEqual(bucketDays(full), { withoutActivityRequirement: 75, withActivityRequirement: 125, multiples: 85 });
  assert.deepEqual(bucketDays(reduced), { withoutActivityRequirement: 95, withActivityRequirement: 166, multiples: 106 });
  assert.ok(full.refs.some((r) => r.ruleId === 'uttak.fatherOnly.motherOnDisabilityBenefit'));
});

test('assessed business income is rebased to start-date G without inflating usual earnings', () => {
  const amounts = [512_464, 488_900, 464_956]; // Four times published average G in 2025, 2024 and 2023.
  const basisFor = (year, startDate = when.startDate) => calculationBasis({
    role: 'mother',
    income: { selfEmployedLastThreeYears: amounts, selfEmployedLatestYear: year },
  }, rules, { ...when, startDate });
  const adjusted = basisFor(2025);
  assert.equal(adjusted.annualBasis, 546_196); // Four times G of 136,549 at the start of leave.
  assert.equal(adjusted.usualIncome, 488_773);
  assert.ok(adjusted.refs.some((r) => r.ruleId === 'beregning.selfEmployed.adjustForG'));
  const unavailable = basisFor(2027, '2028-03-10');
  assert.equal(unavailable.annualBasis, 488_773);
  assert.ok(unavailable.notes.includes('selfEmployedYearsNotAdjustedForG'));
});

test('single-parent: a mother alone gets the whole period, a father alone the period after birth', () => {
  const mum = run(single({ role: 'mother' }));
  assert.equal(mum.e.case, 'soleMother');
  assert.equal(mum.full.totalDays, 245);
  assert.equal(mum.reduced.totalDays, 306);

  const dad = run(single({ role: 'father' }));
  assert.equal(dad.e.case, 'solePartner');
  assert.equal(weeks(dad.full.totalDays), '46w0d');
  assert.equal(weeks(dad.reduced.totalDays), '58w1d');
  assert.ok(dad.full.buckets.every((b) => b.owner === 'partner' && !b.activityRequirement));
});

test('engangsstonad: nobody has earned the right', () => {
  const { e, full } = run(household({ mother: notEarned, partner: notEarned, event: { children: 2 } }));
  assert.equal(e.case, 'none');
  assert.equal(full.totalDays, 0);
  assert.deepEqual(full.buckets, []);
  assert.equal(e.engangsstonad.perChild, 92_648);
  assert.equal(e.engangsstonad.total, 185_296);
  assert.equal(e.engangsstonad.certain, true);
  assert.equal(e.parents[0].reasons[0].code, 'tooFewMonthsWithIncome');
  assert.equal(e.parents[0].reasons[1].code, 'incomeBelowMinimum');
  assert.equal(e.parents[0].reasons[1].minimum, 68_275); // nav.no: "68 275 kroner"
});

test('engangsstonad: a father alone without the right is flagged as uncertain, not counted as certain', () => {
  const { e } = run(single({ role: 'father', ...notEarned }));
  assert.equal(e.case, 'none');
  assert.equal(e.engangsstonad.certain, false);
  assert.ok(e.warnings.some((w) => w.code === 'engangsstonadForPartnerNotCertain'));
});

test('engangsstonad: the adopted 2027 budget retains the amount without the obsolete proposal warning', () => {
  const { e } = run(household({ mother: notEarned, partner: notEarned, event: { dueDate: '2027-08-02' } }));
  assert.equal(e.engangsstonad.perChild, 92_648);
  assert.ok(!e.warnings.some((x) => x.code === 'engangsstonadProposedChange'));
});

test('adoption: no days before birth and no reserved weeks', () => {
  const event = { type: 'adoption', takeoverDate: '2027-03-10', dueDate: undefined };
  const h = household({ event });
  delete h.event.dueDate;
  const { e, full, reduced } = run(h);
  assert.equal(e.case, 'bothEntitled');
  assert.deepEqual(bucketDays(full), { motherQuota: 75, partnerQuota: 75, shared: 80 });
  assert.equal(weeks(full.totalDays), '46w0d');
  assert.equal(weeks(reduced.totalDays), '58w1d');
  assert.equal(full.buckets[0].reservedAfterBirthDays, 0);
  assert.equal(full.earliestStartBenefitDaysBeforeBirth, 0);

  const twoFathers = structuredClone(h);
  twoFathers.parents[0].role = 'father';
  assert.equal(assessEntitlement(twoFathers, rules).case, 'unsupported');
});

test('twins: 17 weeks extra at 100 %, 21 weeks and 1 day at 80 %, without activity requirement', () => {
  const { full, reduced } = run(household({ event: { children: 2 } }));
  assert.equal(bucketDays(full).multiples, 85);
  assert.equal(bucketDays(reduced).multiples, 106);
  assert.equal(weeks(full.totalDays), '66w0d'); // NAV table: 66 uker
  assert.equal(weeks(reduced.totalDays), '82w2d'); // NAV table: 82 uker og 2 dager
  assert.equal(full.buckets.find((b) => b.id === 'multiples').activityRequirement, false);

  const fatherOnly = run(household({ mother: notEarned, event: { children: 2 } }));
  assert.equal(fatherOnly.full.totalDays, 200 + 85);
});

test('triplets: 46 weeks extra at 100 %, 57 weeks and 3 days at 80 %', () => {
  const { full, reduced } = run(household({ event: { children: 3 } }));
  assert.equal(weeks(full.totalDays), '95w0d'); // NAV table: 95 uker
  assert.equal(weeks(reduced.totalDays), '118w4d'); // NAV table: 118 uker og 4 dager
  assert.equal(run(household({ event: { children: 4 } })).full.totalDays, full.totalDays);
});

test('premature: born more than eight weeks early extends the period by the weekdays up to the due date', () => {
  // Due Wednesday 10 March 2027, born Tuesday 5 January 2027: 64 days early, 46 weekdays.
  const { full } = run(household({ event: { birthDate: '2027-01-05' } }));
  assert.equal(full.prematureDays, 46);
  // Born before the three weeks ahead of the due date: the days before birth lapse.
  assert.deepEqual(bucketDays(full), { motherQuota: 75, partnerQuota: 75, shared: 80, premature: 46 });
  assert.equal(full.latestUseDate, '2030-01-04');
  assert.ok(full.warnings.some((w) => w.code === 'prematureDaysTreatedAsShared'));

  // 52 days early: inside the week whose reading is uncertain. No extension, a warning instead.
  const borderline = run(household({ event: { birthDate: '2027-01-17' } }));
  assert.equal(borderline.full.prematureDays, 0);
  assert.ok(borderline.full.warnings.some((w) => w.code === 'prematureBorderline'));

  // Born a week early: only the days actually before the birth remain of the three weeks.
  const weekEarly = run(household({ event: { birthDate: '2027-03-03' } }));
  assert.equal(bucketDays(weekEarly.full).beforeBirth, 10);
  assert.equal(weekEarly.full.prematureDays, 0);

  const late = run(household({ event: { birthDate: '2027-03-15' } }));
  assert.equal(bucketDays(late.full).beforeBirth, 15);
  assert.ok(late.full.warnings.some((w) => w.code === 'bornAfterDueDate'));
});

test('self-employed: three-year average, one third between 6G and 12G, no holiday pay from NAV', () => {
  const b = calculationBasis({ role: 'father', income: { selfEmployedLastThreeYears: [600_000, 500_000, 400_000] } }, rules, when);
  assert.equal(b.annualBasis, 500_000);
  assert.equal(b.holidayPayFromNav, false);
  assert.equal(b.selfEmployedOnly, true);
  assert.ok(b.notes.includes('selfEmployedYearsNotAdjustedForG'));

  assert.equal(selfEmployedCountedIncome(500_000, G_2026), 500_000);
  assert.equal(selfEmployedCountedIncome(SIX_G + 300_000, G_2026), SIX_G + 100_000);
  assert.equal(selfEmployedCountedIncome(20 * G_2026, G_2026), 8 * G_2026);

  const high = calculationBasis({ role: 'father', income: { selfEmployedLastThreeYears: [1_000_000, 1_000_000, 1_000_000] } }, rules, when);
  assert.equal(high.annualBasis, SIX_G);
  assert.equal(high.cappedAt6G, true);
  assert.equal(high.employerTopUpAnnual, 0);
});

test('freelance: basis is the freelance income, without holiday pay from NAV', () => {
  const b = calculationBasis({ role: 'mother', income: { freelance: 480_000 } }, rules, when);
  assert.equal(b.annualBasis, 480_000);
  assert.equal(b.holidayPayFromNav, false);
  assert.equal(b.dailyBasis, 480_000 / 260);
});

test('mixed-income: NAV example of employee plus self-employed, and employee plus freelance', () => {
  // https://www.nav.no/foreldrepenger: "Vi har fastsatt inntekten som arbeidstaker til 200 000 kroner
  // i året, og gjennomsnittlig inntekt de siste tre kalenderårene er 500 000 kroner i året. Inntekten
  // som selvstendig næringsdrivende settes da til 300 000 kroner i året."
  const b = calculationBasis({
    role: 'mother', income: { employee: 200_000, selfEmployedLastThreeYears: [500_000, 500_000, 500_000] },
  }, rules, when);
  assert.deepEqual(b.components, [{ source: 'employee', annual: 200_000 }, { source: 'selfEmployed', annual: 300_000 }]);
  assert.equal(b.annualBasis, 500_000);
  assert.equal(b.holidayPayFromNav, false);

  const lower = calculationBasis({
    role: 'mother', income: { employee: 600_000, selfEmployedLastThreeYears: [500_000, 500_000, 500_000] },
  }, rules, when);
  assert.equal(lower.components[1].annual, 0);
  assert.equal(lower.annualBasis, 600_000);

  const both = calculationBasis({ role: 'mother', income: { employee: 500_000, freelance: 400_000 } }, rules, when);
  assert.equal(both.totalIncome, 900_000);
  assert.equal(both.annualBasis, SIX_G);
  assert.ok(both.refs.some((r) => r.ruleId === 'beregning.combined.employeeAndFreelancer'));
});

test('dagpenger-basis: the benefit is the basis, months on it count, and AAP works the same way', () => {
  const { e } = run(household({ mother: { income: { dagpenger: 300_000 } } }));
  const mother = e.parents[0];
  assert.equal(mother.entitled, true);
  assert.equal(mother.basis.annualBasis, 300_000);
  assert.equal(mother.basis.holidayPayFromNav, false);
  assert.ok(mother.basis.notes.includes('motherOnDagpengerMayGetHigherBasis'));

  const aap = calculationBasis({ role: 'father', income: { aap: 280_000, employee: 100_000 } }, rules, when);
  assert.equal(aap.annualBasis, 380_000);
  assert.equal(aap.holidayPayFromNav, false);

  const errors = validateHousehold(household({ mother: { income: { dagpenger: 1, aap: 1 } } })).errors;
  assert.deepEqual(errors, [{ path: 'parents[0].income', code: 'dagpengerAndAapTogether' }]);
});

test('above-6g-with-topup: NAV covers 6G and the employer the rest', () => {
  const b = calculationBasis({ role: 'father', income: { employee: 1_000_000 }, employerTopUpAbove6G: true }, rules, when);
  assert.equal(b.annualBasis, SIX_G);
  assert.equal(b.annualBasis, 819_294); // nav.no: "opptil 819 294 kroner (seks ganger grunnbeløpet)"
  assert.equal(b.incomeAbove6G, 180_706);
  assert.equal(b.employerTopUpAnnual, 180_706);
  assert.equal(b.holidayPayFromNav, true);
  assert.ok(b.refs.some((r) => r.ruleId === 'beregning.employerRefundCapG'));
});

test('above-6g-without-topup: income above 6G is not covered', () => {
  const b = calculationBasis({ role: 'father', income: { employee: 1_000_000 } }, rules, when);
  assert.equal(b.annualBasis, SIX_G);
  assert.equal(b.cappedAt6G, true);
  assert.equal(b.employerTopUpAnnual, 0);
  const no = calculationBasis({ role: 'father', income: { employee: 1_000_000 }, employerTopUpAbove6G: false }, rules, when);
  assert.equal(no.employerTopUpAnnual, 0);
});

test('the G on the first day of benefit decides the cap', () => {
  const before = calculationBasis({ role: 'father', income: { employee: 1_000_000 } }, rules, { birthOrTakeover: '2026-03-10', startDate: '2026-04-30' });
  assert.equal(before.g, 130_160);
  assert.equal(before.annualBasis, 780_960); // 6G before 1 May 2026, the figure in NAV's 2025 example
  const after = calculationBasis({ role: 'father', income: { employee: 1_000_000 } }, rules, { birthOrTakeover: '2026-03-10', startDate: '2026-05-01' });
  assert.equal(after.annualBasis, SIX_G);
});

test('military service lifts a low basis to 3G, and a large income change is flagged', () => {
  const b = calculationBasis({ role: 'father', income: { employee: 100_000 }, militaryServiceInEarningPeriod: true }, rules, when);
  assert.equal(b.annualBasis, 409_647); // nav.no: "minst 409 647 kroner (tre ganger grunnbeløpet)"
  assert.ok(b.notes.includes('raisedToMilitaryServiceMinimum'));

  const { e } = run(household({ partner: { incomeLast12Months: 400_000 } }));
  const w = e.warnings.find((x) => x.code === 'incomeDeviatesFromLast12Months');
  assert.equal(w.role, 'father');
  assert.equal(w.thresholdPercent, 25);
  assert.equal(run(household({ partner: { incomeLast12Months: 640_000 } })).e.warnings.length, 0);
});

test('children born before the supported rules are reported as unsupported, not calculated', () => {
  const h = household({ event: { dueDate: '2024-07-15' } });
  const e = assessEntitlement(h, rules);
  assert.equal(e.case, 'unsupported');
  assert.equal(e.reason, 'eventDateBeforeSupportedRules');
  assert.equal(quotaFor(e.case, household(), rules, 'full').totalDays, 0);
  assert.throws(() => quotaFor('bothEntitled', household(), rules, 'half'), /Unknown rate/);
});

test('a co-mother is treated as the partner', () => {
  const { e, full } = run(household({ partner: { role: 'coMother' } }));
  assert.equal(e.case, 'bothEntitled');
  assert.equal(e.parents[1].role, 'coMother');
  assert.equal(bucketDays(full).partnerQuota, 75);
});
