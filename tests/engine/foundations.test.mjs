// Tests for the engine's foundations: dates, rule lookup and input validation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as d from '../../js/engine/core/dates.js';
import { createRules, hasStaleRules, RuleError } from '../../js/engine/core/rules.js';
import { validateHousehold, eventDate } from '../../js/engine/no/household.js';
import { loadTestRules, household, single } from './helpers.mjs';

const rules = await loadTestRules();
const codes = (h) => validateHousehold(h).errors.map((e) => `${e.path}:${e.code}`);

test('dates: validation, arithmetic and weekdays', () => {
  assert.equal(d.isIsoDate('2027-02-28'), true);
  assert.equal(d.isIsoDate('2027-02-30'), false);
  assert.equal(d.isIsoDate('27-02-28'), false);
  assert.equal(d.isIsoDate(20270228), false);
  assert.equal(d.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(d.daysBetween('2027-01-01', '2027-03-01'), 59);
  assert.equal(d.addYears('2028-02-29', 3), '2031-02-28');
  assert.equal(d.addYears('2027-03-10', 3), '2030-03-10');
  assert.equal(d.weekday('2027-03-10'), 3);
  assert.equal(d.weekday('2027-03-14'), 7);
  assert.equal(d.isBenefitDay('2027-03-13'), false);
});

test('dates: benefit days are Monday to Friday', () => {
  assert.equal(d.benefitDaysBetween('2027-03-08', '2027-03-15'), 5);
  assert.equal(d.benefitDaysBetween('2027-03-10', '2027-03-10'), 0);
  assert.equal(d.benefitDaysBetween('2027-03-10', '2027-03-01'), 0);
  assert.equal(d.benefitDaysBetween('2027-03-12', '2027-03-16'), 2); // Fri, Mon
  // 49 weeks from a Monday is 245 benefit days.
  assert.equal(d.benefitDaysBetween('2027-03-01', d.addDays('2027-03-01', 49 * 7)), 245);
  assert.equal(d.addBenefitDays('2027-03-12', 2), '2027-03-16'); // Fri + Mon used, next day is Tue
  assert.equal(d.addBenefitDays('2027-03-13', 1), '2027-03-16'); // starts on a Saturday
  assert.equal(d.addBenefitDays('2027-03-10', 0), '2027-03-10');
  const end = d.addBenefitDays('2027-03-01', 245);
  assert.equal(d.benefitDaysBetween('2027-03-01', end), 245);
});

test('rules: values come with their source and the right version for the date', () => {
  const quota = rules.get('foreldrepenger.quotaDays', { birthOrTakeover: '2027-03-10' });
  assert.equal(quota.value.mother.full, 75);
  assert.match(quota.sourceUrl, /^https:\/\/lovdata\.no\//);
  assert.ok(quota.sourceQuote.length > 20);
  assert.equal(rules.g('2025-06-01').value, 130_160);
  assert.equal(rules.g('2026-04-30').value, 130_160);
  assert.equal(rules.g('2026-05-01').value, 136_549);
  assert.equal(rules.g('2029-01-01').value, 136_549); // the latest known G until a new one is published
  assert.deepEqual(rules.ref('grunnbelop.amount', { date: '2026-06-01' }), { ruleId: 'grunnbelop.amount', sourceUrl: 'https://www.nav.no/grunnbelopet' });
  assert.equal(rules.has('grunnbelop.amount'), true);
  assert.equal(rules.has('nope.nope'), false);
  assert.ok(rules.ids().length >= 80);
  // A rule with one open-ended version needs no date.
  assert.equal(rules.get('foreldrepenger.daysPerWeek').value, 5);
});

test('rules: errors are explicit', () => {
  const code = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof RuleError); return e.code; } return 'noError'; };
  assert.equal(code(() => rules.get('nope.nope')), 'unknownRule');
  assert.equal(code(() => rules.get('foreldrepenger.quotaDays')), 'missingDate');
  assert.equal(code(() => rules.get('foreldrepenger.quotaDays', { birthOrTakeover: '2020-01-01' })), 'noVersionForDate');
  assert.equal(code(() => rules.g('2020-01-01')), 'noVersionForDate');
  assert.equal(code(() => rules.get('tax.personalAllowance', { incomeYear: 2025 })), 'noVersionForDate');
  const file = { rules: [{ id: 'a.b', label: {}, appliesBy: 'calendarDate', versions: [] }] };
  assert.equal(code(() => createRules([file, file])), 'duplicateRule');
});

test('rules: a later income year falls back to the latest adopted rates and says so', () => {
  const y2026 = rules.get('tax.personalAllowance', { incomeYear: 2026 });
  assert.equal(y2026.value, 114_540);
  assert.equal(y2026.fallback, false);
  const y2027 = rules.get('tax.personalAllowance', { incomeYear: 2027 });
  assert.equal(y2027.value, 121_155);
  assert.equal(y2027.fallback, false);
  const y2028 = rules.get('tax.personalAllowance', { incomeYear: 2028 });
  assert.equal(y2028.value, 121_155);
  assert.equal(y2028.fallback, true);
});

test('rules: proposed values are listed separately and never returned by get', () => {
  const catalog = createRules([{ rules: [{
    id: 'grant.amount', appliesBy: 'birthOrTakeover', versions: [
      { value: 100, validFrom: null, validTo: null },
      { value: 90, validFrom: '2027-07-01', validTo: null, status: 'proposed' },
    ],
  }] }]);
  const proposed = catalog.proposed('grant.amount');
  assert.equal(proposed.length, 1);
  assert.equal(proposed[0].value, 90);
  assert.equal(catalog.get('grant.amount', { birthOrTakeover: '2028-01-01' }).value, 100);
  assert.deepEqual(rules.proposed('engangsstonad.amount'), []);
});

test('rule freshness warns after 45 days, excluding proposals and irrelevant history', () => {
  const current = { validFrom: '2026-01-01', validTo: null, checkedOn: '2026-12-01' };
  const old = { validFrom: '2025-01-01', validTo: '2025-12-31', checkedOn: '2025-01-01' };
  const proposed = { ...old, validTo: null, status: 'proposed' };
  const files = [{ rules: [{ appliesBy: 'calendarDate', versions: [current, old, proposed] }] }];
  assert.equal(hasStaleRules(files, '2027-01-15'), false);
  assert.equal(hasStaleRules(files, '2027-01-16'), true);
  assert.equal(hasStaleRules(files, '2027-01-15', '2025-12-31'), true);
  assert.equal(hasStaleRules([{ rules: [{ appliesBy: 'incomeYear', versions: [old] }] }], '2027-01-15'), true);
});

test('household: a complete, valid household passes', () => {
  const h = household({
    barnehageStart: '2028-08',
    taxZone: 'standard',
    mother: {
      employerTopUpAbove6G: true, employerPaysCareLeave: false, holidayDaysPerYear: 25, holidayPayPercent: 12,
      partTime: { minWorkPercent: 0, maxWorkPercent: 50 }, returnToWork: { earliest: '2027-10-01', latest: '2028-03-01' },
      incomeLast12Months: 590_000, militaryServiceInEarningPeriod: false,
    },
    partner: { income: { employee: 300_000, freelance: 100_000, selfEmployedLastThreeYears: [1, 2, 3] } },
  });
  assert.deepEqual(codes(h), []);
  assert.equal(eventDate(h), '2027-03-10');
  assert.equal(eventDate(household({ event: { birthDate: '2027-03-01' } })), '2027-03-01');
  assert.deepEqual(codes(single({ role: 'father' })), []);
});

test('household: identifying or free-text fields have nowhere to go', () => {
  assert.deepEqual(codes({ ...household(), name: 'x' }), ['name:unknownField']);
  assert.deepEqual(codes(household({ mother: { fodselsnummer: '0' } })), ['parents[0].fodselsnummer:unknownField']);
  assert.deepEqual(codes(household({ mother: { income: { employee: 1, employerName: 'x' } } })), ['parents[0].income.employerName:unknownField']);
  assert.deepEqual(codes(household({ event: { phone: 1 } })), ['event.phone:unknownField']);
  assert.deepEqual(codes(household({ mother: { income: { employee: '600000' } } })), ['parents[0].income.employee:invalidAmount']);
});

test('household: structural mistakes are reported with their path', () => {
  assert.deepEqual(codes(null), [':notAnObject']);
  assert.deepEqual(codes({}), ['event:notAnObject', 'householdType:invalidChoice', 'parents:notAList']);
  assert.deepEqual(codes(household({ event: { type: 'other' } })), ['event.type:invalidChoice']);
  assert.deepEqual(codes(household({ event: { children: 0 } })), ['event.children:outOfRange']);
  assert.deepEqual(codes(household({ event: { dueDate: '2027-13-01' } })), ['event.dueDate:invalidDate']);
  assert.deepEqual(codes(household({ event: { birthDate: 'soon' } })), ['event.birthDate:invalidDate']);
  assert.deepEqual(codes(household({ event: { birthDate: '2026-06-01' } })), ['event.birthDate:tooFarFromDueDate']);
  assert.deepEqual(codes(household({ event: { takeoverDate: '2027-01-01' } })), ['event.takeoverDate:notForBirth']);
  assert.deepEqual(
    codes(household({ event: { type: 'adoption', birthDate: '2027-01-01' } })),
    ['event.takeoverDate:invalidDate', 'event.dueDate:notForAdoption', 'event.birthDate:notForAdoption'],
  );
  assert.deepEqual(codes({ ...household(), householdType: 'single' }), ['parents:wrongNumberOfParents']);
  assert.deepEqual(codes(household({ partner: { role: 'mother' } })), ['parents:birthNeedsOneMother']);
  assert.deepEqual(codes({ ...household(), parents: [household().parents[0], 'x'] }), ['parents[1]:notAnObject']);
  assert.deepEqual(codes({ ...household(), barnehageStart: '2028-8', taxZone: 'north' }), ['barnehageStart:invalidMonth', 'taxZone:invalidChoice']);
});

test('household: each parent field is range-checked', () => {
  const bad = (mother) => codes(household({ mother }));
  assert.deepEqual(bad({ role: 'uncle' }), ['parents[0].role:invalidChoice', 'parents:birthNeedsOneMother']);
  assert.deepEqual(bad({ monthsWithIncomeLast10: 11 }), ['parents[0].monthsWithIncomeLast10:outOfRange']);
  assert.deepEqual(bad({ income: 5 }), ['parents[0].income:notAnObject']);
  assert.deepEqual(bad({ income: { selfEmployedLastThreeYears: [1, 2] } }), ['parents[0].income.selfEmployedLastThreeYears:needsThreeAmounts']);
  assert.deepEqual(bad({ income: { employee: -1 } }), ['parents[0].income.employee:invalidAmount']);
  assert.deepEqual(bad({ incomeLast12Months: Infinity }), ['parents[0].incomeLast12Months:invalidAmount']);
  assert.deepEqual(bad({ employerTopUpAbove6G: 'yes' }), ['parents[0].employerTopUpAbove6G:notYesNo']);
  assert.deepEqual(bad({ holidayDaysPerYear: 60 }), ['parents[0].holidayDaysPerYear:outOfRange']);
  assert.deepEqual(bad({ holidayPayPercent: 50 }), ['parents[0].holidayPayPercent:outOfRange']);
  assert.deepEqual(bad({ partTime: 'half' }), ['parents[0].partTime:notAnObject']);
  assert.deepEqual(bad({ partTime: { minWorkPercent: 60, maxWorkPercent: 40 } }), ['parents[0].partTime:invalidRange']);
  assert.deepEqual(bad({ partTime: { minWorkPercent: 0, maxWorkPercent: 50, x: 1 } }), ['parents[0].partTime.x:unknownField']);
  assert.deepEqual(bad({ returnToWork: 5 }), ['parents[0].returnToWork:notAnObject']);
  assert.deepEqual(bad({ returnToWork: { earliest: 'x', latest: 'y' } }), ['parents[0].returnToWork.earliest:invalidDate', 'parents[0].returnToWork.latest:invalidDate']);
  assert.deepEqual(bad({ returnToWork: { earliest: '2028-01-01', latest: '2027-01-01' } }), ['parents[0].returnToWork:invalidRange']);
});
