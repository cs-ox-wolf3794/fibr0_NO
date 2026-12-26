import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planPot } from '../../js/app/pot.js';
import { defaultAnswers, toHousehold } from '../../js/app/model.js';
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
