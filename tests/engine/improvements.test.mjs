// Public-holiday pauses, the choice of coverage rate, carried-over holiday and the reconciliation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContext, pausedPublicHolidays } from '../../js/engine/no/plan.js';
import { validatePlan } from '../../js/engine/no/validate.js';
import { validateHousehold } from '../../js/engine/no/household.js';
import { optimize, buildPlan } from '../../js/engine/no/optimize.js';
import { explainPlan } from '../../js/engine/no/explain.js';
import { reconcilePlan } from '../../js/engine/no/reconcile.js';
import { countDaysOff } from '../../js/engine/no/daysoff.js';
import { computePay } from '../../js/engine/no/pay.js';
import { loadTestRules, household, single } from './helpers.mjs';

const rules = await loadTestRules();
const paid = { paidOnPublicHolidays: true };
const base = { rate: 'full', motherShare: 1, motherGrade: 100, partnerGrade: 100, aroundBirth: 'none', motherHoliday: 0, partnerHoliday: 0, motherUnpaidWeeks: 0, partnerUnpaidWeeks: 0 };

test('the period lengths in the rule data: 49 weeks at full rate, 61 weeks and 1 day at reduced rate, to be used within three years', () => {
  const ctx = createContext(household(), rules);
  const perWeek = rules.get('foreldrepenger.daysPerWeek').value;
  assert.equal(ctx.quota.full.totalDays / perWeek, 49);
  assert.equal(Math.floor(ctx.quota.reduced.totalDays / perWeek), 61);
  assert.equal(ctx.quota.reduced.totalDays % perWeek, 1);
  assert.equal(rules.get('foreldrepenger.latestUseYears', ctx.when).value, 3);
  // Due 10 March 2027: the last day to use the benefit is the day before the child turns three.
  assert.equal(ctx.quota.full.latestUseDate, '2030-03-09');
  const adoption = createContext(household({ event: { type: 'adoption', dueDate: undefined, takeoverDate: '2027-03-10' } }), rules);
  assert.equal(adoption.quota.full.totalDays / perWeek, 46);
  assert.equal(adoption.quota.reduced.totalDays, 58 * perWeek + 1);
});

test('pausing the benefit on public holidays keeps the pay, uses the same benefit days and gives more days at home', () => {
  const ctx = createContext(household({ mother: paid, partner: paid }), rules);
  const plain = buildPlan(ctx, base);
  const paused = buildPlan(ctx, { ...base, pausePublicHolidays: true });
  assert.deepEqual(validatePlan(paused, ctx).violations, []);
  assert.deepEqual(validatePlan(paused, ctx).usage, validatePlan(plain, ctx).usage);

  const dates = pausedPublicHolidays(paused, ctx);
  const count = dates.mother.length + dates.partner.length;
  // With a due date of 10 March 2027 few public holidays fall on weekdays outside the reserved
  // weeks: Ascension Day and 17 May (which is also Whit Monday that year).
  assert.deepEqual(dates.mother.map((p) => p.date), ['2027-05-06', '2027-05-17']);
  assert.equal(count, 2);
  for (const p of [...dates.mother, ...dates.partner]) assert.equal(ctx.isPublicHoliday(p.date), true);
  // Nothing is paused in the weeks after the birth that are reserved for the mother.
  for (const p of dates.mother) assert.ok(p.date >= ctx.marks.sixWeeksEnd);
  assert.deepEqual(pausedPublicHolidays(plain, ctx), { mother: [], partner: [] });

  const days = (plan) => countDaysOff(plan, ctx).planDays;
  assert.equal(days(paused) - days(plain), count);
  // The pay is the same: the same number of benefit days is paid, and the saved day replaces a
  // working day at the end. What the household gains is the public holidays as extra days at home.
  // A few kroner differ when a day moves between years with 260 and 261 weekdays.
  const samePay = (a, b) => assert.ok(Math.abs(computePay(a, ctx).gross - computePay(b, ctx).gross) <= 50);
  samePay(paused, plain);
  const reduced = { ...base, rate: 'reduced' };
  samePay(buildPlan(ctx, { ...reduced, pausePublicHolidays: true }), buildPlan(ctx, reduced));
});

test('the pause is only used for a parent whose employer pays salary on public holidays', () => {
  const none = createContext(household(), rules);
  assert.equal(buildPlan(none, { ...base, pausePublicHolidays: true }), null);
  for (const c of optimize(none).frontier) assert.equal(c.recipe.pausePublicHolidays, false);

  // Due 10 March 2028: the partner's quota then runs over Christmas 2028, which falls on weekdays.
  const onlyPartner = createContext(household({ event: { dueDate: '2028-03-10' }, partner: paid }), rules);
  const plan = buildPlan(onlyPartner, { ...base, pausePublicHolidays: true });
  const dates = pausedPublicHolidays(plan, onlyPartner);
  assert.equal(dates.mother.length, 0);
  assert.deepEqual(dates.partner.map((p) => p.date), ['2028-12-25', '2028-12-26', '2029-01-01']);

  const result = optimize(createContext(household({ mother: paid, partner: paid }), rules));
  assert.ok(result.frontier.length >= 3);
  for (const c of result.frontier) {
    assert.equal(c.recipe.pausePublicHolidays, true);
    assert.deepEqual(validatePlan(c.plan, createContext(household({ mother: paid, partner: paid }), rules)).violations, []);
  }
  const alone = createContext(single({ role: 'mother', ...paid }), rules);
  for (const c of optimize(alone).frontier) assert.deepEqual(validatePlan(c.plan, alone).violations, []);
});

test('the coverage rate can be fixed', () => {
  const ctx = createContext(household(), rules);
  for (const c of optimize(ctx, { rates: ['full'] }).frontier) assert.equal(c.recipe.rate, 'full');
  for (const c of optimize(ctx, { rates: ['reduced'] }).frontier) assert.equal(c.recipe.rate, 'reduced');
  const both = optimize(ctx).frontier.map((c) => c.recipe.rate);
  assert.ok(both.includes('full') && both.includes('reduced'));
});

test('holiday carried over from last year can be used with the leave', () => {
  assert.equal(validateHousehold(household({ mother: { holidayDaysCarriedOver: 10, paidOnPublicHolidays: true } })).ok, true);
  assert.deepEqual(validateHousehold(household({ mother: { holidayDaysCarriedOver: 41 } })).errors.map((e) => e.code), ['outOfRange']);
  assert.deepEqual(validateHousehold(household({ mother: { paidOnPublicHolidays: 'yes' } })).errors.map((e) => e.code), ['notYesNo']);

  const ctx = createContext(household({ mother: { holidayDaysPerYear: 25, holidayDaysCarriedOver: 10 } }), rules);
  const ok = buildPlan(ctx, { ...base, motherHoliday: 35 });
  assert.deepEqual(validatePlan(ok, ctx).violations, []);
  const tooMany = buildPlan(ctx, { ...base, motherHoliday: 36 });
  assert.deepEqual(validatePlan(tooMany, ctx).violations.map((v) => v.code), ['holidayDaysExceeded']);
  // The optimizer uses this year's days and the carried-over days.
  const best = optimize(ctx).frontier[0];
  assert.equal(best.recipe.motherHoliday, 35);
});

test('reconciliation: entitled, used and left add up, in days that convert to NAV weeks', () => {
  const h = household({ mother: { ...paid, holidayDaysPerYear: 25, holidayDaysCarriedOver: 5 }, partner: { ...paid, holidayDaysPerYear: 25 } });
  const ctx = createContext(h, rules);
  for (const pick of optimize(ctx).picks) {
    const r = reconcilePlan(pick.plan, ctx);
    assert.equal(r.daysPerWeek, 5);
    assert.equal(r.totals.entitledDays, ctx.quota[pick.plan.rate].totalDays);
    assert.equal(r.totals.entitledDays, pick.plan.rate === 'full' ? 245 : 306);
    assert.equal(r.coveragePercent, pick.plan.rate === 'full' ? 100 : 80);
    assert.equal(r.latestUseDate, '2030-03-09');
    assert.ok(r.lastBenefitDay <= r.latestUseDate);
    for (const b of r.buckets) {
      assert.ok(Math.abs(b.entitledDays - b.usedDays - b.remainingDays) < 0.01);
      assert.ok(b.remainingDays >= 0);
    }
    assert.ok(Math.abs(r.totals.usedDays - (r.parents.mother.benefitDays + r.parents.partner.benefitDays)) < 0.01);
    assert.deepEqual(r.buckets.map((b) => b.bucket), ['beforeBirth', 'motherQuota', 'partnerQuota', 'shared']);

    for (const p of Object.values(r.parents)) {
      let carried = p === r.parents.mother ? 5 : 0;
      for (const y of p.holidayByYear) {
        assert.equal(y.carriedIn, carried);
        assert.equal(y.entitlement, 25);
        assert.equal(y.leftForNextYear, y.carriedIn + y.entitlement - y.usedInPlan);
        carried = y.leftForNextYear;
      }
      assert.equal(p.holidayByYear.reduce((n, y) => n + y.usedInPlan, 0) + p.publicHolidaysInHoliday, p.holidayWeekdays);
      assert.ok(p.averageBenefitPercent <= 100);
    }
    // The explanation names the same paused public holidays, and tells the parents what to do.
    const explained = explainPlan(pick.plan, ctx);
    for (const parent of ['mother', 'partner']) {
      const line = explained.lines.find((l) => l.kind === 'publicHolidayPause' && l.parent === parent);
      assert.deepEqual(line?.dates ?? [], r.parents[parent].publicHolidaysPaused);
      if (line) {
        assert.ok(line.rules.every((x) => x.sourceUrl.startsWith('https://')));
        assert.ok(explained.checklist.some((c) => c.code === 'includePausesInNavApplication' && c.parent === parent));
        assert.ok(explained.checklist.some((c) => c.code === 'confirmSalaryOnPublicHolidays' && c.parent === parent));
      }
    }
    // A period that only pauses on public holidays is explained as one line, with the days it uses.
    const benefitLines = explained.lines.filter((l) => l.kind === 'benefit');
    assert.ok(benefitLines.length <= 8, `too many lines: ${benefitLines.length}`);
    assert.ok(Math.abs(benefitLines.reduce((n, l) => n + l.benefitDaysUsed, 0) - r.totals.usedDays) < 0.01);
  }
  assert.equal(r0().holidayCarryOverLimitByAgreement.days, rules.get('holidays.carryOverDays').value);
  function r0() { return reconcilePlan(optimize(ctx).picks[0].plan, ctx); }
});

test('reconciliation without pauses: public holidays inside the benefit period use benefit days', () => {
  const ctx = createContext(household(), rules);
  const plan = buildPlan(ctx, base);
  const r = reconcilePlan(plan, ctx);
  // Maundy Thursday, Good Friday, Easter Monday, Ascension Day and 17 May 2027.
  assert.equal(r.parents.mother.publicHolidaysOnBenefit, 5);
  assert.deepEqual(r.parents.mother.publicHolidaysPaused, []);
  assert.equal(r.parents.mother.averageBenefitPercent, 100);
  assert.equal(r.parents.mother.gradedWeekdays, 0);
  const alone = createContext(single({ role: 'mother' }), rules);
  const one = reconcilePlan(buildPlan(alone, base), alone);
  assert.deepEqual(Object.keys(one.parents), ['mother']);
  const idle = reconcilePlan({ rate: 'full', segments: [] }, ctx);
  assert.equal(idle.totals.usedDays, 0);
  assert.equal(idle.parents.mother.firstDay, null);
  assert.equal(idle.parents.mother.averageBenefitPercent, null);
  assert.deepEqual(idle.parents.mother.holidayByYear, []);
});
