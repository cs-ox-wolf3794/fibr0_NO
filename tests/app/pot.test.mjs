import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planPot, collectedPot, chapters } from '../../js/app/pot.js';
import { steps, defaultAnswers, toHousehold } from '../../js/app/model.js';
import { createContext } from '../../js/engine/no/plan.js';
import { optimize } from '../../js/engine/no/optimize.js';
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
const after = (a, parent, id) => steps(a).findIndex((s) => s.parent === parent && s.id === id) + 1;

test('the pot of every plan adds up to its time at home', () => {
  const variants = [answers(), answers((a) => { a.p0.redPay = true; a.p1.redPay = true; a.p1.partTime = 40; }), answers((a) => { a.householdType = 'single'; })];
  for (const a of variants) {
    const ctx = createContext(toHousehold(a), rules);
    const { frontier } = optimize(ctx);
    assert.ok(frontier.length > 0);
    for (const c of frontier) {
      const pot = planPot(c.plan, ctx, c.daysOff);
      assert.ok(Math.abs(pot.total - c.daysOff.planDays) < 0.05, `${pot.total} and ${c.daysOff.planDays}`);
      for (const p of pot.parents) assert.ok(p.anyway >= 0);
    }
  }
});

test('a public holiday is an extra day only when the benefit is paused on it', () => {
  const potFor = (redPay) => {
    const ctx = createContext(toHousehold(answers((a) => { a.p0.redPay = redPay; })), rules);
    const best = optimize(ctx, { rates: ['full'] }).frontier[0];
    return planPot(best.plan, ctx, best.daysOff).parents.find((p) => p.parent === 'mother');
  };
  assert.equal(potFor(false).extras.paused, 0);
  // Due 10 March 2027: Ascension Day and 17 May.
  assert.equal(potFor(true).extras.paused, 2);
  assert.equal(potFor(true).nav, potFor(false).nav);
});

test('the pot fills as the questions that settle each right are answered', () => {
  const a = answers();
  assert.equal(collectedPot(a, 0, rules).total, 0);
  assert.equal(collectedPot(a, after(a, 'p0', 'work'), rules).total, 0);

  const mother = collectedPot(a, after(a, 'p0', 'months'), rules);
  assert.deepEqual([mother.parents[0].nav, mother.parents[1].nav, mother.shared, mother.extra], [90, 0, 0, 0]);
  assert.equal(collectedPot(a, after(a, 'p0', 'holiday'), rules).extra, 25);

  const all = collectedPot(a, steps(a).length, rules);
  assert.equal(all.base, 245);
  assert.deepEqual(all.parents[1].extras, { paused: 0, holiday: 25, careLeave: 10, unpaid: 0 });
  assert.equal(collectedPot({ ...a, rate: 'reduced' }, steps(a).length, rules).base, 306);
});

test('the pot follows who has the right to the benefit', () => {
  const noRight = answers((a) => { a.p1.work = 'none'; });
  const pot = collectedPot(noRight, steps(noRight).length, rules);
  assert.equal(pot.parents[0].nav, 245);
  assert.equal(pot.parents[1].nav, 0);
  assert.equal(pot.shared, 0);

  const father = answers((a) => { a.householdType = 'single'; a.p0.role = 'father'; });
  const alone = collectedPot(father, steps(father).length, rules);
  assert.equal(alone.parents.length, 1);
  assert.equal(alone.parents[0].parent, 'partner');
  assert.ok(alone.parents[0].nav > 0);
});

test('unfinished answers never break the pot', () => {
  const a = defaultAnswers();
  for (let n = 0; n <= steps(a).length; n += 1) assert.equal(collectedPot(a, n, rules).total, 0);
});

test('the chapters cover every question once', () => {
  const list = steps(answers());
  const parts = chapters(list, 6);
  assert.deepEqual(parts.map((c) => c.id), ['child', 'p0', 'p1', 'choices']);
  assert.equal(parts.reduce((n, c) => n + c.count, 0), list.length);
  assert.equal(parts.reduce((n, c) => n + c.behind, 0), 6);
  assert.equal(parts.filter((c) => c.current).length, 1);
  assert.deepEqual(chapters(steps(answers((a) => { a.householdType = 'single'; })), 0).map((c) => c.id), ['child', 'p0', 'choices']);
});
