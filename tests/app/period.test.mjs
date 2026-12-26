import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leavePeriod, periodFigures } from '../../js/app/period.js';
import { defaultAnswers, toHousehold, optionsFor, steps, isComplete } from '../../js/app/model.js';
import { createContext } from '../../js/engine/no/plan.js';
import { optimize } from '../../js/engine/no/optimize.js';
import { addDays } from '../../js/engine/core/dates.js';
import { loadTestRules } from '../engine/helpers.mjs';

const rules = await loadTestRules();
function answers(change = () => {}) {
  const a = defaultAnswers();
  a.date = '2027-03-10';
  a.p0.employee = 600_000;
  a.p1.employee = 600_000;
  change(a);
  return a;
}
const run = (a) => {
  const ctx = createContext(toHousehold(a), rules);
  return { ctx, result: optimize(ctx, optionsFor(a)) };
};

test('the leave is to be used before barnehage starts unless something else is chosen', () => {
  const a = answers();
  assert.equal(optionsFor(a).useBy, 'kindergarten');
  assert.equal(optionsFor(answers((x) => { x.useBy = 'limit'; })).useBy, 'limit');
  assert.equal(optionsFor(answers((x) => { x.useBy = 'date'; x.useByDate = '2028-06-01'; })).useBy, '2028-06-01');
  assert.ok(steps(a).some((s) => s.id === 'useBy'));
});

test('a use-by date of one\'s own must be after the child arrives and within three years', () => {
  const ok = (date) => isComplete(answers((x) => { x.useBy = 'date'; x.useByDate = date; }));
  assert.equal(ok(''), false);
  assert.equal(ok('2027-03-10'), false);
  assert.equal(ok('2027-03-11'), true);
  assert.equal(ok('2030-03-10'), true);
  assert.equal(ok('2030-03-11'), false);
});

test('the period starts three weeks before the due date and ends the day before the use-by date', () => {
  const { ctx, result } = run(answers());
  const period = leavePeriod(result.plans.map((c) => c.plan), ctx, result.useBy);
  assert.equal(period.from, addDays('2027-03-10', -21));
  assert.equal(period.until, result.useBy.date);
  assert.equal(period.to, addDays(result.useBy.date, -1));
});

test('without a use-by date the period ends with the longest plan', () => {
  const { ctx, result } = run(answers((x) => { x.useBy = 'limit'; }));
  const plans = result.plans.map((c) => c.plan);
  const last = plans.flatMap((p) => p.segments.map((s) => s.to)).sort().at(-1);
  assert.equal(leavePeriod(plans, ctx, result.useBy).to, last);
});

test('working throughout is 100 % of normal pay, and leave at 80 % is less than leave at 100 %', () => {
  const { ctx, result } = run(answers());
  const period = leavePeriod(result.plans.map((c) => c.plan), ctx, result.useBy);
  const none = periodFigures({ rate: 'full', segments: [] }, ctx, period);
  assert.equal(none.shareOfNormalNet, 1);
  assert.equal(none.lastLeaveDay, null);
  const share = (rate) => Math.max(...result.plans.filter((c) => c.plan.rate === rate).map((c) => periodFigures(c.plan, ctx, period).shareOfNormalNet));
  assert.ok(share('full') > share('reduced'));
  for (const c of result.plans) {
    const f = periodFigures(c.plan, ctx, period);
    assert.ok(f.shareOfNormalNet > 0.5 && f.shareOfNormalNet < 1.2, String(f.shareOfNormalNet));
    assert.ok(f.lastLeaveDay < period.until);
    // What is counted before the birth is part of the total.
    assert.ok(Math.abs(f.pay.months.reduce((n, m) => n + m.gross, 0) - f.gross) < 1);
  }
});

test('answers saved before the use-by question keep the plans they had', () => {
  const a = answers();
  delete a.useBy;
  delete a.useByDate;
  assert.equal(optionsFor(a).useBy, 'limit');
});
