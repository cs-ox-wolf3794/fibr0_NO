import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContext } from '../../js/engine/plan.js';
import { validatePlan } from '../../js/engine/validate.js';
import { optimize, buildPlan, paretoFrontier, rank, selectPlans } from '../../js/engine/optimize.js';
import { loadTestRules, household, single, notEarned } from './helpers.mjs';
import { FIXTURES } from './optimize-fixtures.mjs';

const rules = await loadTestRules();
const run = (h, options) => optimize(createContext(h, rules), options);
const results = Object.fromEntries(Object.entries(FIXTURES).map(([name, h]) => [name, run(h)]));

const lastDay = (plan, parent) => plan.segments.filter((s) => s.parent === parent).map((s) => s.to).sort().at(-1);

for (const [name, result] of Object.entries(results)) {
  test(`${name}: no plan on the frontier is beaten by another on both pay and time`, () => {
    const { frontier } = result;
    assert.ok(frontier.length >= 1);
    for (const a of frontier) {
      for (const b of frontier) {
        if (a === b) continue;
        assert.ok(!(b.money >= a.money && b.time >= a.time), `${JSON.stringify(b.recipe)} beats ${JSON.stringify(a.recipe)}`);
      }
    }
    for (let i = 1; i < frontier.length; i += 1) {
      assert.ok(frontier[i].money < frontier[i - 1].money);
      assert.ok(frontier[i].time > frontier[i - 1].time);
    }
  });

  test(`${name}: every returned plan passes the validator`, () => {
    const ctx = createContext(FIXTURES[name], rules);
    for (const c of [...result.frontier, ...result.picks]) {
      const checked = validatePlan(c.plan, ctx);
      assert.deepEqual(checked.violations, []);
    }
  });

  test(`${name}: one to five labelled picks, most pay and most time at the ends`, () => {
    const { picks, frontier } = result;
    assert.ok(picks.length >= 1 && picks.length <= 5);
    assert.ok(picks.length >= Math.min(3, frontier.length));
    assert.equal(new Set(picks.map((p) => p.label)).size, picks.length);
    const mostPay = picks.find((p) => p.label === 'mostPay');
    assert.ok(mostPay);
    for (const p of picks) assert.ok(mostPay.money >= p.money);
    for (const c of frontier) assert.ok(mostPay.money >= c.money);
    if (frontier.length > 1) {
      const mostTime = picks.find((p) => p.label === 'mostTime');
      assert.ok(mostTime);
      for (const p of picks) assert.ok(mostTime.time >= p.time);
      for (const c of frontier) assert.ok(mostTime.time >= c.time);
    }
    for (const p of picks) {
      assert.equal(p.money, p.pay.gross);
      assert.equal(typeof p.costVersusWorking, 'number');
    }
  });

  test(`${name}: the same household gives the same result`, () => {
    assert.equal(JSON.stringify(run(FIXTURES[name])), JSON.stringify(result));
  });
}

test('the default household gets five different picks', () => {
  assert.deepEqual(results.twoParents.picks.map((p) => p.label), ['mostPay', 'morePay', 'bestBalance', 'moreTime', 'mostTime']);
});

test('a household with no right to foreldrepenger still gets a plan, without benefit', () => {
  const { picks } = results.neitherEntitled;
  assert.equal(results.neitherEntitled.case, 'none');
  for (const p of picks) assert.ok(p.plan.segments.every((s) => s.type !== 'benefit'));
});

test('no sick leave or other absence type is ever generated', () => {
  const allowed = new Set(['benefit', 'holiday', 'unpaidLeave', 'careLeave']);
  for (const result of Object.values(results)) {
    for (const c of result.frontier) for (const s of c.plan.segments) assert.ok(allowed.has(s.type));
  }
});

test('rank orders the frontier for the slider', () => {
  const { frontier } = results.twoParents;
  assert.equal(rank(frontier, 1)[0], frontier[0]);
  assert.equal(rank(frontier, 0)[0], frontier.at(-1));
  assert.equal(rank(frontier, 7)[0], frontier[0]);
  assert.equal(rank(frontier, -3)[0], frontier.at(-1));
  assert.equal(rank(frontier, 0.5).length, frontier.length);
  const one = [{ money: 5, time: 5 }];
  assert.deepEqual(rank(one, 0.3), one);
});

test('paretoFrontier and selectPlans on small inputs', () => {
  const a = { money: 10, time: 1 };
  const b = { money: 8, time: 5 };
  const c = { money: 7, time: 4 }; // beaten by b
  const d = { money: 10, time: 0 }; // beaten by a
  assert.deepEqual(paretoFrontier([c, d, b, a]), [a, b]);
  assert.deepEqual(selectPlans([]), []);
  assert.deepEqual(selectPlans([a]).map((p) => p.label), ['mostPay']);
  assert.deepEqual(selectPlans([a, b]).map((p) => p.label), ['mostPay', 'mostTime']);
});

test('ranking by estimated net uses the net figure', () => {
  const result = run(FIXTURES.twoParents, { rankBy: 'net' });
  assert.equal(result.rankBy, 'net');
  for (const c of result.frontier) assert.equal(c.money, c.pay.estimatedNet);
  assert.equal(results.twoParents.rankBy, 'gross');
});

test('equal sharing: the shared period is always split in half', () => {
  const result = run(FIXTURES.twoParents, { equalSharing: true });
  assert.ok(result.frontier.length >= 1);
  for (const c of result.frontier) assert.equal(c.recipe.motherShare, 0.5);
  assert.ok(results.twoParents.frontier.some((c) => c.recipe.motherShare !== 0.5));
});

test('part-time range: only the stated work percentages are used', () => {
  const h = household({ mother: { partTime: { minWorkPercent: 40, maxWorkPercent: 60 } } });
  const result = run(h);
  assert.ok(result.frontier.length >= 1);
  for (const c of result.frontier) {
    assert.ok([60, 50, 40].includes(c.recipe.motherGrade));
    assert.equal(c.recipe.partnerGrade, 100);
  }
  // A range that contains none of the standard steps falls back to its upper end.
  const odd = run(household({ mother: { partTime: { minWorkPercent: 25, maxWorkPercent: 30 } } }));
  for (const c of odd.frontier) assert.equal(c.recipe.motherGrade, 70);
});

test('return-to-work wishes are hard limits', () => {
  const free = results.twoParents.frontier.map((c) => lastDay(c.plan, 'partner')).sort();
  const latest = free[Math.floor(free.length / 2)];
  assert.ok(free.at(-1) > latest, 'the wish must exclude something');
  const limited = run(household({ partner: { returnToWork: { latest } } }));
  assert.ok(limited.frontier.length >= 1);
  for (const c of limited.frontier) assert.ok(lastDay(c.plan, 'partner') < latest);

  const earliest = free.at(-1);
  const late = run(household({ partner: { returnToWork: { earliest } } }));
  for (const c of late.frontier) assert.ok(lastDay(c.plan, 'partner') >= free[0]);
  for (const c of late.frontier) assert.ok(lastDay(c.plan, 'partner') > latest);

  // A wish nothing can meet gives no plans rather than a plan that ignores it.
  const impossible = run(household({ mother: { returnToWork: { latest: '2027-03-01' } } }));
  assert.deepEqual(impossible.frontier, []);
  assert.deepEqual(impossible.picks, []);
});

test('buildPlan refuses combinations that make no sense', () => {
  const base = { rate: 'full', motherShare: 1, motherGrade: 100, partnerGrade: 100, aroundBirth: 'none', motherHoliday: 0, partnerHoliday: 0, motherUnpaidWeeks: 0, partnerUnpaidWeeks: 0 };
  const both = createContext(household(), rules);
  assert.ok(buildPlan(both, base));
  // Unpaid leave cannot be combined with part-time benefit.
  assert.equal(buildPlan(both, { ...base, motherGrade: 50, motherUnpaidWeeks: 4 }), null);
  assert.equal(buildPlan(both, { ...base, partnerGrade: 50, partnerUnpaidWeeks: 4 }), null);
  // More unpaid leave than the planning window holds.
  assert.equal(buildPlan(both, { ...base, partnerUnpaidWeeks: 400 }), null);

  const alone = createContext(single({ role: 'mother' }), rules);
  assert.equal(buildPlan(alone, { ...base, aroundBirth: 'careLeave' }), null);
  assert.equal(buildPlan(alone, { ...base, partnerHoliday: 5 }), null);

  const onlyPartner = createContext(household({ mother: notEarned }), rules);
  assert.equal(buildPlan(onlyPartner, { ...base, motherHoliday: 5 }), null);
  assert.equal(buildPlan(onlyPartner, { ...base, aroundBirth: 'quota' }), null);

  const adoption = createContext(household({ event: { type: 'adoption', dueDate: undefined, takeoverDate: '2027-03-10' } }), rules);
  assert.equal(buildPlan(adoption, { ...base, aroundBirth: 'careLeave' }), null);
});
