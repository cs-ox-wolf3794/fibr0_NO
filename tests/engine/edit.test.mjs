import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContext, benefitDaysUsed } from '../../js/engine/no/plan.js';
import { validatePlan } from '../../js/engine/no/validate.js';
import { optimize } from '../../js/engine/no/optimize.js';
import { toPeriods, fromPeriods, moveEdge, setWorkPercent, splitSegment, removeSegment, insertSegment, nearestValid, periodLength, moveWeekdays, snapToWeekday } from '../../js/engine/no/edit.js';
import { weekday } from '../../js/engine/core/dates.js';
import { NO } from '../../js/engine/no/index.js';
import { loadTestRules } from './helpers.mjs';
import { FIXTURES } from './optimize-fixtures.mjs';

const rules = await loadTestRules();
const contexts = Object.entries(FIXTURES).map(([name, h]) => ({ name, ctx: createContext(h, rules) }));
const { ctx } = contexts[0];
const result = optimize(ctx);
const plan = result.picks.find((p) => p.label === 'mostPay').plan;
const used = (p, bucket) => p.segments.filter((s) => s.bucket === bucket).reduce((n, s) => n + benefitDaysUsed(s, ctx.cal), 0);
const ok = (p) => validatePlan(p, ctx).ok;
const sorted = (p) => JSON.stringify([...p.segments].sort((a, b) => `${a.parent}${a.from}`.localeCompare(`${b.parent}${b.from}`)));

test('weekday helpers step over weekends', () => {
  assert.equal(moveWeekdays('2027-03-12', 1), '2027-03-15'); // Friday to Monday
  assert.equal(moveWeekdays('2027-03-15', -1), '2027-03-12');
  assert.equal(moveWeekdays('2027-03-13', 1), '2027-03-15'); // from a Saturday
  assert.equal(snapToWeekday('2027-03-13', 'from'), '2027-03-15');
  assert.equal(snapToWeekday('2027-03-14', 'to'), '2027-03-12');
  assert.equal(snapToWeekday('2027-03-10', 'to'), '2027-03-10');
});

for (const { name, ctx: c } of contexts) {
  test(`${name}: periods turn back into the same plan`, () => {
    for (const candidate of optimize(c).plans) {
      const again = fromPeriods(toPeriods(candidate.plan, c), candidate.plan, c);
      assert.deepEqual(again.segments, candidate.plan.segments);
      assert.deepEqual(again.kontantstotteMonths, candidate.plan.kontantstotteMonths);
    }
  });
}

test('a benefit period that pauses on public holidays is one period', () => {
  const household = structuredClone(FIXTURES[contexts[0].name]);
  for (const parent of household.parents) parent.paidOnPublicHolidays = true;
  const c = createContext(household, rules);
  const paused = optimize(c).plans.map((x) => x.plan).find((p) => toPeriods(p, c).some((x) => x.paused));
  assert.ok(paused, 'a plan with pauses');
  assert.ok(toPeriods(paused, c).length < paused.segments.length);
  assert.deepEqual(fromPeriods(toPeriods(paused, c), paused, c).segments, paused.segments);
  // A paused period that is made longer still pauses on the public holidays inside it.
  const i = toPeriods(paused, c).findIndex((x) => x.paused);
  const longer = moveEdge(paused, i, 'to', moveWeekdays(toPeriods(paused, c)[i].to, 3), c);
  assert.ok(toPeriods(longer, c)[i].paused);
});

test('the pack offers the editing functions', () => {
  for (const fn of ['toPeriods', 'fromPeriods', 'moveEdge', 'setWorkPercent', 'splitSegment', 'removeSegment', 'insertSegment', 'nearestValid', 'periodLength']) assert.equal(typeof NO[fn], 'function', fn);
});

test('moving an edge changes one date, lands on a weekday and leaves the plan given alone', () => {
  const before = JSON.stringify(plan);
  const periods = toPeriods(plan, ctx);
  const i = periods.length - 1;
  const moved = moveEdge(plan, i, 'to', moveWeekdays(periods[i].to, -5), ctx);
  assert.equal(JSON.stringify(plan), before);
  const after = toPeriods(moved, ctx);
  assert.equal(after[i].to, moveWeekdays(periods[i].to, -5));
  assert.equal(after[i].from, periods[i].from);
  assert.ok(weekday(after[i].to) <= 5);
  // A weekend day is moved to the weekday inside the period.
  const saturday = moveEdge(plan, i, 'to', '2027-06-05', ctx);
  assert.ok(weekday(toPeriods(saturday, ctx)[i].to) <= 5);
  // An end before the start is not a move.
  assert.equal(moveEdge(plan, i, 'to', moveWeekdays(periods[i].from, -1), ctx), plan);
  assert.equal(moveEdge(plan, 99, 'to', '2027-06-01', ctx), plan);
});

test('with reflow, a longer period pushes the same parent\'s later periods and no one else\'s', () => {
  const periods = toPeriods(plan, ctx);
  const i = periods.findIndex((p) => periods.some((q) => q.parent === p.parent && q.from > p.to));
  assert.ok(i >= 0);
  const moved = toPeriods(moveEdge(plan, i, 'to', moveWeekdays(periods[i].to, 5), ctx, { reflow: true }), ctx);
  moved.forEach((p, n) => {
    if (n === i) return;
    const later = periods[n].parent === periods[i].parent && periods[n].from > periods[i].to;
    assert.equal(p.from, later ? moveWeekdays(periods[n].from, 5) : periods[n].from);
    assert.equal(periodLength(p, ctx).weekdays, periodLength(periods[n], ctx).weekdays);
  });
});

test('part-time in one period keeps the benefit days used and makes the period longer', () => {
  const periods = toPeriods(plan, ctx);
  const i = periods.findIndex((p) => p.type === 'benefit' && p.parent === 'partner' && p.benefitPercent === 100 && periodLength(p, ctx).weekdays >= 20);
  assert.ok(i >= 0);
  const bucket = periods[i].bucket;
  const half = setWorkPercent(plan, i, 50, ctx);
  const p = toPeriods(half, ctx)[i];
  assert.equal(p.benefitPercent, 50);
  assert.equal(periodLength(p, ctx).weekdays, periodLength(periods[i], ctx).weekdays * 2);
  assert.ok(Math.abs(used(half, bucket) - used(plan, bucket)) < 0.01);
  // Back to full leave gives the original length.
  const back = toPeriods(setWorkPercent(half, i, 0, ctx), ctx)[i];
  assert.equal(back.to, periods[i].to);
  assert.equal(setWorkPercent(plan, i, 100, ctx), plan);
  const holiday = periods.findIndex((x) => x.type !== 'benefit');
  if (holiday >= 0) assert.equal(setWorkPercent(plan, holiday, 50, ctx), plan);
});

test('splitting a period gives two that cover the same days, and the plan is still valid', () => {
  const periods = toPeriods(plan, ctx);
  const i = periods.findIndex((p) => periodLength(p, ctx).weekdays >= 20);
  const at = moveWeekdays(periods[i].from, 10);
  const split = splitSegment(plan, i, at, ctx);
  const after = toPeriods(split, ctx);
  assert.equal(after.length, periods.length + 1);
  assert.equal(after[i].to, moveWeekdays(at, -1));
  assert.equal(after[i + 1].from, at);
  assert.equal(after[i + 1].to, periods[i].to);
  assert.ok(ok(split));
  assert.equal(splitSegment(plan, i, periods[i].from, ctx), plan);
});

test('removing a period that was just added gives the plan back', () => {
  const periods = toPeriods(plan, ctx);
  const last = periods.filter((p) => p.parent === 'partner').map((p) => p.to).sort().at(-1);
  for (const weeks of [1, 2.2, 4]) {
    const added = insertSegment(plan, { parent: 'partner', type: 'unpaidLeave', from: moveWeekdays(last, 1), weeks }, ctx);
    const list = toPeriods(added, ctx);
    assert.equal(list.length, periods.length + 1);
    assert.equal(periodLength(list.at(-1), ctx).weekdays, Math.round(weeks * 5));
    assert.equal(sorted(removeSegment(added, list.length - 1, ctx)), sorted(plan));
  }
  assert.equal(insertSegment(plan, { parent: 'partner', type: 'benefit', from: last, weeks: 1 }, ctx), plan); // no bucket
  assert.equal(insertSegment(plan, { parent: 'partner', type: 'sickLeave', from: last, weeks: 1 }, ctx), plan);
  assert.equal(removeSegment(plan, 99, ctx), plan);
});

test('with reflow, a period added in the middle splits the one it lands in and moves the rest back', () => {
  const periods = toPeriods(plan, ctx);
  const i = periods.findIndex((p) => p.parent === 'partner' && p.type === 'benefit' && periodLength(p, ctx).weekdays >= 20);
  const at = moveWeekdays(periods[i].from, 10);
  const added = insertSegment(plan, { parent: 'partner', type: 'holiday', from: at, weeks: 1 }, ctx, { reflow: true });
  const list = toPeriods(added, ctx);
  assert.equal(list.length, periods.length + 2);
  const total = (ps) => ps.filter((p) => p.parent === 'partner' && p.type === 'benefit').reduce((n, p) => n + periodLength(p, ctx).weekdays, 0);
  assert.equal(total(list), total(periods));
  assert.equal(validatePlan(added, ctx).violations.filter((v) => v.code === 'overlappingSegments').length, 0);
  // Removing it with reflow closes the gap again.
  const closed = toPeriods(removeSegment(added, list.length - 1, ctx, { reflow: true }), ctx);
  assert.equal(closed.filter((p) => p.parent === 'partner').map((p) => p.to).sort().at(-1), periods.filter((p) => p.parent === 'partner').map((p) => p.to).sort().at(-1));
});

test('the nearest valid plan is found on the way back from a change the rules do not allow', () => {
  // The mother back at work inside the six weeks after the birth that are hers.
  const periods = toPeriods(plan, ctx);
  const i = periods.findIndex((p) => p.parent === 'mother' && p.type === 'benefit' && p.from <= ctx.arrival && p.to >= ctx.arrival)
    >= 0 ? periods.findIndex((p) => p.parent === 'mother' && p.type === 'benefit' && p.to >= ctx.arrival) : 0;
  const broken = moveEdge(plan, i, 'to', moveWeekdays(ctx.arrival, 5), ctx);
  assert.equal(ok(broken), false);
  const fixed = nearestValid(broken, plan, ctx);
  assert.ok(ok(fixed));
  const end = toPeriods(fixed, ctx)[i].to;
  assert.ok(end > toPeriods(broken, ctx)[i].to && end <= periods[i].to);
  // A valid plan is returned as it is; a plan with other periods goes back to the last valid one.
  assert.equal(nearestValid(plan, plan, ctx), plan);
  const other = insertSegment(broken, { parent: 'mother', type: 'unpaidLeave', from: '2027-01-04', weeks: 60 }, ctx);
  assert.equal(nearestValid(other, plan, ctx), plan);
});
