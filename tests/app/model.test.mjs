import { test } from 'node:test';
import assert from 'node:assert/strict';
import { steps, defaultAnswers, toHousehold, isComplete, optionsFor, isCustomized, withoutCustom, WORK, getPath, setPath } from '../../js/app/model.js';
import { validateHousehold } from '../../js/engine/no/household.js';
import { createContext } from '../../js/engine/no/plan.js';
import { loadTestRules } from '../engine/helpers.mjs';

const rules = await loadTestRules();

// Fills in everything a person would have to type, the way the questions ask for it.
function filled(change) {
  const a = defaultAnswers();
  a.date = '2027-03-10';
  change(a);
  for (let guard = 0; guard < 5; guard += 1) {
    for (const step of steps(a)) {
      for (const field of step.fields) {
        if (step.id === 'income' && field.type === 'amount' && getPath(a, field.path) === null) setPath(a, field.path, 480_000);
        if (field.type === 'date' && !getPath(a, field.path)) setPath(a, field.path, field.path.endsWith('returnDate') ? '2028-06-01' : '2027-03-01');
        if (field.type === 'month' && !getPath(a, field.path)) setPath(a, field.path, '2028-08');
      }
    }
  }
  return a;
}

test('a new set of answers is not complete until the date and incomes are given', () => {
  const a = defaultAnswers();
  assert.equal(isComplete(a), false);
  a.date = '2027-03-10';
  assert.equal(isComplete(a), false);
  a.p0.employee = 500_000;
  a.p1.employee = 500_000;
  assert.equal(isComplete(a), true);
});

test('the optional assessment year applies only to business income and precedes arrival', () => {
  const a = filled((answers) => { answers.p0.work = 'selfEmployed'; answers.p0.selfYear = 2025; });
  assert.equal(toHousehold(a).parents[0].income.selfEmployedLatestYear, 2025);
  a.p0.selfYear = 2027;
  assert.equal(isComplete(a), false);
  a.p0.work = 'employee';
  a.p0.employee = 480_000;
  assert.equal(isComplete(a), true);
  assert.equal(toHousehold(a).parents[0].income.selfEmployedLatestYear, undefined);
});

test('Finland has an installed engine but is unavailable in the questionnaire', () => {
  const a = filled((answers) => { answers.country = 'FI'; });
  const country = steps(a)[0];
  assert.ok(country.fields[0].disabled.includes('FI'));
  assert.equal(country.valid(), false);
  assert.equal(isComplete(a), false);
});

test('every combination of answers gives a household the engine accepts', () => {
  let count = 0;
  for (const eventType of ['birth', 'adoption']) {
    for (const householdType of ['twoParents', 'single']) {
      for (const work0 of WORK) {
        for (const work1 of WORK) {
          for (const extras of [false, true]) {
            const a = filled((x) => {
              Object.assign(x, { eventType, householdType });
              x.p0.work = work0;
              x.p1.work = work1;
              x.p1.role = extras ? 'coMother' : 'father';
              if (extras) {
                Object.assign(x, { born: eventType === 'birth', barnehageMode: 'month', taxZone: 'finnmarkAndNordTroms', children: 2 });
                Object.assign(x.p0, { partTime: 50, returnMode: 'date', topUp: true, months: 4, activity: 50, role: householdType === 'single' ? 'father' : 'mother' });
                Object.assign(x.p1, { partTime: 20, carePaid: true });
              }
            });
            assert.equal(isComplete(a), true);
            const household = toHousehold(a);
            assert.deepEqual(validateHousehold(household).errors, []);
            assert.notEqual(createContext(household, rules).case, 'unsupported');
            count += 1;
          }
        }
      }
    }
  }
  assert.equal(count, 2 * 2 * 7 * 7 * 2);
});

test('the household holds nothing but numbers, dates, yes/no and fixed choices', () => {
  const a = filled((x) => { x.p0.partTime = 40; x.p0.returnMode = 'date'; x.barnehageMode = 'month'; });
  const allowedText = /^(\d{4}-\d{2}(-\d{2})?|birth|adoption|twoParents|single|mother|father|coMother|standard|finnmarkAndNordTroms|NO)$/;
  const walk = (value) => {
    if (typeof value === 'string') assert.match(value, allowedText);
    else if (value && typeof value === 'object') Object.values(value).forEach(walk);
    else assert.ok(['number', 'boolean'].includes(typeof value));
  };
  walk(toHousehold(a));
});

test('questions follow the answers', () => {
  const ids = (a) => steps(a).map((s) => `${s.parent ?? ''}:${s.id}`);
  const a = filled(() => {});
  assert.ok(ids(a).includes(':born'));
  assert.ok(ids(a).includes('p1:carePaid'));
  assert.ok(!ids(a).includes('p0:carePaid'));
  assert.ok(!ids(a).includes('p0:activity'));
  assert.ok(ids(a).includes(':sharing'));

  const adoption = filled((x) => { x.eventType = 'adoption'; });
  assert.ok(ids(adoption).includes(':takeoverDate'));
  assert.ok(!ids(adoption).includes(':born'));
  assert.ok(!ids(adoption).includes('p1:carePaid'));

  const alone = filled((x) => { x.householdType = 'single'; });
  assert.ok(ids(alone).includes('p0:role'));
  assert.ok(!ids(alone).some((id) => id.startsWith('p1:')));
  assert.ok(!ids(alone).includes(':sharing'));

  const noIncome = filled((x) => { x.p0.work = 'none'; });
  assert.ok(ids(noIncome).includes('p0:activity'));
  assert.ok(!ids(noIncome).includes('p0:income'));
  assert.equal(toHousehold(noIncome).parents[0].activityPercent, 100);
  assert.equal(toHousehold(noIncome).parents[0].monthsWithIncomeLast10, 0);
});

test('coverage rate, carried-over holiday and pay on public holidays reach the engine', () => {
  const a = filled((x) => { x.rate = 'full'; x.p0.carried = 7; x.p0.redPay = true; x.p1.work = 'selfEmployed'; });
  assert.deepEqual(optionsFor(a).rates, ['full']);
  assert.deepEqual(optionsFor({ ...a, rate: 'reduced' }).rates, ['reduced']);
  assert.deepEqual(optionsFor({ ...a, rate: 'both' }).rates, ['full', 'reduced']);
  assert.deepEqual(optionsFor({ ...a, rate: undefined }).rates, ['full', 'reduced']);
  const [mother, partner] = toHousehold(a).parents;
  assert.equal(mother.holidayDaysCarriedOver, 7);
  assert.equal(mother.paidOnPublicHolidays, true);
  // Without an employer there is no paid holiday and no salary on public holidays to plan with.
  assert.equal(partner.paidOnPublicHolidays, undefined);
  assert.equal(partner.holidayDaysCarriedOver, undefined);
  const ids = steps(a).map((s) => `${s.parent ?? ''}:${s.id}`);
  assert.ok(ids.includes('p0:carryOver') && ids.includes('p0:publicHolidays') && ids.includes(':rate'));
  assert.ok(!ids.includes('p1:carryOver') && !ids.includes('p1:publicHolidays'));
});

test('a job and a business: the business income is added to the salary, not swallowed by it', () => {
  const a = defaultAnswers();
  a.date = '2027-03-10';
  Object.assign(a.p0, { work: 'employeeAndSelf', employee: 500_000, self0: 200_000, self1: 100_000, self2: 0 });
  a.p1.employee = 600_000;
  assert.deepEqual(toHousehold(a).parents[0].income, { employee: 500_000, selfEmployedLastThreeYears: [700_000, 600_000, 500_000] });
  Object.assign(a.p0, { work: 'selfEmployed' });
  assert.deepEqual(toHousehold(a).parents[0].income, { selfEmployedLastThreeYears: [200_000, 100_000, 0] });
});

test('partial and unpaid leave from the plans page reach the engine, and can be taken away again', () => {
  const a = filled((x) => { x.p0.partTime = 40; x.p1.partTime = 40; });
  const before = toHousehold(a);
  Object.assign(a.p0, { leaveMode: 'exact', leavePercent: 62.5, unpaid: 'during' });
  Object.assign(a.p1, { unpaid: 'during', unpaidWeeks: 2.4, unpaidAfter: 5 });
  const [mother, partner] = toHousehold(a).parents;
  // The exact share replaces the answer about part-time work, and rules out unpaid leave.
  assert.equal(mother.leavePercent, 62.5);
  assert.equal(mother.partTime, undefined);
  assert.equal(mother.unpaidLeave, undefined);
  assert.deepEqual(partner.unpaidLeave, { placement: 'during', weeks: 2.4, afterWeeks: 5 });
  assert.deepEqual(validateHousehold(toHousehold(a)).errors, []);
  Object.assign(a.p0, { leavePercent: 100, unpaidAfter: 2 });
  assert.equal(toHousehold(a).parents[0].unpaidLeave.afterWeeks, 6);
  assert.equal(isCustomized(a), true);
  assert.equal(isCustomized(withoutCustom(a)), false);
  assert.deepEqual(toHousehold(withoutCustom(a)), before);
});
