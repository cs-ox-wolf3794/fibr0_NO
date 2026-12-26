import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContext } from '../../js/engine/no/plan.js';
import { optimize, resolveUseBy } from '../../js/engine/no/optimize.js';
import { expectedKindergartenStart } from '../../js/engine/no/kindergarten.js';
import { loadTestRules } from './helpers.mjs';
import { FIXTURES } from './optimize-fixtures.mjs';

const rules = await loadTestRules();
const name = Object.keys(FIXTURES)[0];
const ctx = createContext(FIXTURES[name], rules);
const lastDay = (plan) => plan.segments.map((s) => s.to).sort().at(-1);
const free = optimize(ctx);

test('without a use-by date the plans are the same as with "limit"', () => {
  const limit = optimize(ctx, { useBy: 'limit' });
  assert.deepEqual(free.useBy, { mode: 'limit', date: null });
  assert.deepEqual(limit.plans.map((c) => c.plan), free.plans.map((c) => c.plan));
});

test('"kindergarten" keeps only plans that end before the child starts in barnehage', () => {
  const start = expectedKindergartenStart(ctx).date;
  const result = optimize(ctx, { useBy: 'kindergarten' });
  assert.deepEqual(result.useBy, { mode: 'kindergarten', date: start });
  assert.ok(result.plans.length > 0);
  for (const c of [...result.plans, ...result.picks]) assert.ok(lastDay(c.plan) < start, `${lastDay(c.plan)} is not before ${start}`);
});

test('a date of one\'s own is a hard limit for every plan', () => {
  const ends = free.plans.map((c) => lastDay(c.plan)).sort();
  assert.ok(ends[0] < ends.at(-1), 'the fixture needs plans of different lengths');
  const date = ends.at(-1); // rules out at least the longest plan
  const result = optimize(ctx, { useBy: date });
  assert.equal(result.useBy.mode, 'date');
  assert.ok(result.plans.length > 0);
  for (const c of result.plans) assert.ok(lastDay(c.plan) < date);
});

test('a date no plan can meet gives no plans and the earliest date that works', () => {
  const tooEarly = ctx.arrival;
  const result = optimize(ctx, { useBy: tooEarly });
  assert.equal(result.plans.length, 0);
  assert.equal(result.picks.length, 0);
  assert.ok(result.useBy.earliest > tooEarly);
  const again = optimize(ctx, { useBy: result.useBy.earliest });
  assert.ok(again.plans.length > 0, 'the earliest date gives at least one plan');
  assert.equal(again.useBy.earliest, undefined);
  for (const c of again.plans) assert.ok(lastDay(c.plan) < result.useBy.earliest);
});

test('an unknown use-by value is refused', () => {
  for (const bad of ['soon', '2027-13-40', 5, {}]) assert.throws(() => optimize(ctx, { useBy: bad }), RangeError);
  assert.throws(() => resolveUseBy(ctx, 'never'), RangeError);
});
