import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContext, segmentWeekdays, benefitDaysUsed } from '../../js/engine/no/plan.js';
import { countDaysOff } from '../../js/engine/no/daysoff.js';
import { addDays } from '../../js/engine/core/dates.js';
import { explainPlan } from '../../js/engine/no/explain.js';
import { validateHousehold } from '../../js/engine/no/household.js';
import { validatePlan } from '../../js/engine/no/validate.js';
import { optimize, buildPlan, paretoFrontier, rank, selectPlans } from '../../js/engine/no/optimize.js';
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
    for (const c of [...result.plans, ...result.picks]) {
      const checked = validatePlan(c.plan, ctx);
      assert.deepEqual(checked.violations, []);
    }
  });

  test(`${name}: one to five labelled picks, most pay and most time at the ends`, () => {
    const { picks, frontier, plans } = result;
    // Up to five picks along the slider, plus at most one plan with the most time together.
    const ordinary = picks.filter((p) => p.label !== 'mostTogether');
    assert.ok(ordinary.length >= 1 && ordinary.length <= 5);
    assert.ok(ordinary.length >= Math.min(3, frontier.length));
    assert.ok(picks.length - ordinary.length <= 1);
    assert.deepEqual(plans.slice(0, frontier.length), frontier);
    assert.ok(plans.length - frontier.length <= 1);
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

test('the default household gets five different picks, and a plan with the most time together', () => {
  assert.deepEqual(results.twoParents.picks.map((p) => p.label), ['mostPay', 'morePay', 'bestBalance', 'moreTime', 'mostTime', 'mostTogether']);
});

const bothHome = (c) => c.daysOff.daysWithBothHome;
const benefitOf = (plan, parent, bucket) => plan.segments.filter((s) => s.parent === parent && s.type === 'benefit' && (!bucket || s.bucket === bucket));
const addDaysIso = addDays;
// Weekdays strictly between two dates.
const weekdaysBetween = (cal, before, after) => (addDays(before, 1) > addDays(after, -1) ? 0 : segmentWeekdays({ from: addDays(before, 1), to: addDays(after, -1) }, cal));

test('most time together: more weekdays with both parents at home than any other pick, outside the slider', () => {
  for (const name of ['twoParents', 'twins', 'highIncomeWithTopUp', 'selfEmployedMother']) {
    const { picks, plans, frontier } = results[name];
    const together = picks.find((p) => p.label === 'mostTogether');
    assert.ok(together, name);
    for (const p of picks) if (p !== together) assert.ok(bothHome(together) >= bothHome(p) + 1, name);
    const index = plans.findIndex((c) => c.recipe === together.recipe);
    assert.ok(index >= 0);
    // A plan that is not on the money-and-time frontier is placed after it, so slider places do not move.
    if (index >= frontier.length) assert.equal(index, frontier.length);
    assert.ok(rank(frontier, 0.5).every((c) => frontier.includes(c)));
  }
  // One parent alone, or only one parent with leave: nothing to arrange together.
  for (const name of ['motherAlone', 'fatherAlone', 'neitherEntitled']) {
    assert.ok(!results[name].picks.some((p) => p.label === 'mostTogether'), name);
    assert.ok(results[name].plans.every((c) => (c.recipe.together ?? 'none') === 'none'), name);
  }
});

test('handover: the partner starts with his own quota as soon as the mother\'s benefit ends, during her holiday', () => {
  const ctx = createContext(household(), rules);
  const base = { rate: 'full', motherShare: 0.5, motherGrade: 100, partnerGrade: 100, aroundBirth: 'none', motherHoliday: 21, partnerHoliday: 21, motherUnpaidWeeks: 0, partnerUnpaidWeeks: 0 };
  const apart = buildPlan(ctx, base);
  const handover = buildPlan(ctx, { ...base, together: 'handover' });
  assert.deepEqual(validatePlan(handover, ctx).violations, []);
  const motherLast = benefitOf(handover, 'mother').map((s) => s.to).sort().at(-1);
  const [first] = benefitOf(handover, 'partner').sort((a, b) => a.from.localeCompare(b.from));
  assert.equal(first.bucket, 'partnerQuota');
  assert.ok(first.from > motherLast);
  assert.equal(weekdaysBetween(ctx.cal, motherLast, first.from), 0);
  const [holiday] = ofParent({ plan: handover }, 'mother', 'holiday');
  assert.ok(holiday.from >= first.from && holiday.to <= first.to, 'her holiday falls inside his quota');
  // His shared days come after her holiday, when she is back at work.
  for (const s of benefitOf(handover, 'partner', 'shared')) assert.ok(s.from > holiday.to);
  const together = countDaysOff(handover, ctx).daysWithBothHome - countDaysOff(apart, ctx).daysWithBothHome;
  assert.equal(together, segmentWeekdays(holiday, ctx.cal));
  // Without holiday or unpaid leave after her benefit there is nothing to overlap.
  assert.equal(buildPlan(ctx, { ...base, motherHoliday: 0, together: 'handover' }), null);
});

test('simultaneous leave: from week 7 his quota at 100 % runs alongside her shared days at 50 %, and nothing more', () => {
  const ctx = createContext(household(), rules);
  const base = { rate: 'full', motherShare: 1, motherGrade: 100, partnerGrade: 100, aroundBirth: 'quota', motherHoliday: 21, partnerHoliday: 21, motherUnpaidWeeks: 0, partnerUnpaidWeeks: 0 };
  const plan = buildPlan(ctx, { ...base, together: 'simultaneous' });
  assert.deepEqual(validatePlan(plan, ctx).violations, []);
  const hers = benefitOf(plan, 'mother', 'shared').find((s) => s.benefitPercent === 50);
  const his = benefitOf(plan, 'partner', 'partnerQuota').find((s) => s.from === hers.from);
  assert.ok(hers && his);
  assert.equal(his.benefitPercent, 100);
  assert.ok(hers.from >= ctx.marks.sixWeeksEnd);
  assert.ok(hers.to <= his.to);
  // Her holiday also falls inside his quota.
  const [holiday] = ofParent({ plan }, 'mother', 'holiday');
  assert.ok(holiday.to <= his.to);
  const explained = explainPlan(plan, ctx);
  for (const s of [hers, his]) {
    const line = explained.lines.find((l) => l.kind === 'benefit' && l.parent === s.parent && l.from === s.from);
    assert.ok(line.rules.some((r) => r.ruleId === 'uttak.simultaneous.quotaWithGradedSharedPeriod'));
  }
  assert.ok(explained.checklist.some((c) => c.code === 'markSimultaneousLeave'));
  // Above the limits the validator names the rule.
  const tooMuch = structuredClone(plan);
  tooMuch.segments.find((s) => s.parent === 'mother' && s.from === hers.from).benefitPercent = 60;
  assert.ok(validatePlan(tooMuch, ctx).violations.some((v) => v.code === 'simultaneousTooHigh'));
  // Not tried when a parent has asked for an exact part-time share.
  const exact = createContext(household({ mother: { leavePercent: 80 } }), rules);
  assert.equal(buildPlan(exact, { ...base, motherGrade: 80, together: 'simultaneous' }), null);
});

test('unpaid leave together: after the last benefit day both parents are on unpaid leave until the same day', () => {
  const ctx = createContext(household(), rules);
  const base = { rate: 'full', motherShare: 0.5, motherGrade: 100, partnerGrade: 100, aroundBirth: 'none', motherHoliday: 21, partnerHoliday: 21, motherUnpaidWeeks: 0, partnerUnpaidWeeks: 4 };
  const plan = buildPlan(ctx, { ...base, together: 'unpaidEnd' });
  assert.deepEqual(validatePlan(plan, ctx).violations, []);
  const last = plan.segments.filter((s) => s.type === 'benefit').map((s) => s.to).sort().at(-1);
  const [hers] = ofParent({ plan }, 'mother', 'unpaidLeave');
  const [his] = ofParent({ plan }, 'partner', 'unpaidLeave');
  assert.equal(weekdaysBetween(ctx.cal, last, hers.from), 0);
  assert.equal(hers.to, his.to);
  assert.equal(segmentWeekdays(his, ctx.cal), 20);
  const line = explainPlan(plan, ctx).lines.find((l) => l.kind === 'unpaidLeave' && l.parent === 'mother');
  assert.ok(line.rules.some((r) => r.ruleId === 'permisjon.additionalLeaveMonthsPerParent'));
  // Only when nobody has said how much unpaid leave they want.
  const stated = run(household({ partner: { unpaidLeave: { placement: 'none' } } }));
  assert.ok(stated.plans.every((c) => c.recipe.together !== 'unpaidEnd'));
});

test('time together never comes from shared days while the mother is away from activity', () => {
  const ctx = createContext(household(), rules);
  const base = { rate: 'full', motherShare: 0.5, motherGrade: 100, partnerGrade: 100, aroundBirth: 'none', motherHoliday: 21, partnerHoliday: 0, motherUnpaidWeeks: 0, partnerUnpaidWeeks: 0 };
  const plan = buildPlan(ctx, { ...base, together: 'handover' });
  // Swap his quota and his shared days: the shared days would fall in her holiday.
  const swapped = structuredClone(plan);
  const [quotaSeg] = benefitOf(swapped, 'partner', 'partnerQuota');
  const [sharedSeg] = benefitOf(swapped, 'partner', 'shared');
  sharedSeg.from = quotaSeg.from;
  sharedSeg.to = addDaysIso(quotaSeg.from, 6 * 7 - 3);
  swapped.segments = swapped.segments.filter((s) => s !== quotaSeg);
  assert.ok(validatePlan(swapped, ctx).violations.some((v) => v.code === 'activityRequirementNotMet'));
});

test('an exact split of the shared period: the partner takes exactly those weeks, the mother the rest', () => {
  const ctx = createContext(household(), rules);
  for (const weeks of [0, 6, 16]) {
    const result = optimize(ctx, { partnerSharedWeeks: weeks });
    assert.ok(result.plans.length > 0);
    for (const c of result.plans) {
      const total = ctx.quota[c.plan.rate].buckets.find((b) => b.id === 'shared').days;
      const used = (parent) => benefitOf(c.plan, parent, 'shared').reduce((n, s) => n + benefitDaysUsed(s, ctx.cal), 0);
      assert.equal(Math.round(used('partner')), Math.min(total, weeks * 5));
      assert.equal(Math.round(used('mother') + used('partner')), total);
    }
  }
  // More weeks than there are: the partner takes the whole shared period.
  const all = optimize(ctx, { partnerSharedWeeks: 40, rates: ['full'] });
  for (const c of all.plans) assert.equal(benefitOf(c.plan, 'mother', 'shared').length, 0);
  assert.throws(() => optimize(ctx, { partnerSharedWeeks: 2.5 }), RangeError);
  assert.throws(() => optimize(ctx, { partnerSharedWeeks: -1 }), RangeError);
});

test('a household with no right to foreldrepenger still gets a plan, without benefit', () => {
  const { picks } = results.neitherEntitled;
  assert.equal(results.neitherEntitled.case, 'none');
  for (const p of picks) assert.ok(p.plan.segments.every((s) => s.type !== 'benefit'));
});

test('no sick leave or other absence type is ever generated', () => {
  const allowed = new Set(['benefit', 'holiday', 'unpaidLeave', 'careLeave']);
  for (const result of Object.values(results)) {
    for (const c of result.plans) for (const s of c.plan.segments) assert.ok(allowed.has(s.type));
  }
});

test('joint time never moves a quota to the other parent', () => {
  // Quota transfers need illness or similar grounds, which the planner never assumes.
  const othersQuota = { mother: new Set(['partnerQuota']), partner: new Set(['motherQuota', 'beforeBirth']) };
  for (const result of Object.values(results)) {
    for (const c of result.plans) {
      for (const s of c.plan.segments) if (s.type === 'benefit') assert.ok(!othersQuota[s.parent].has(s.bucket), `${s.parent} uses ${s.bucket}`);
    }
  }
});

test('optimizer recommendations retain the disclosed household and cite their rules', () => {
  const input = household({
    mother: { income: { employee: 930_000 } },
    partner: { leavePercent: 62.5, unpaidLeave: { placement: 'none' } },
  });
  const original = structuredClone(input);
  const ctx = createContext(input, rules);
  const { frontier } = optimize(ctx);
  assert.ok(frontier.length > 0);
  for (const { plan } of frontier) {
    for (const segment of plan.segments) {
      if (segment.parent === 'partner' && segment.type === 'benefit' && segment.from > ctx.arrival) {
        assert.equal(segment.benefitPercent, 62.5);
      }
      assert.ok(segment.parent !== 'partner' || segment.type !== 'unpaidLeave');
    }
    for (const line of explainPlan(plan, ctx).lines) {
      assert.ok(line.rules.length > 0);
      assert.ok(line.rules.every(({ ruleId }) => rules.has(ruleId)));
    }
  }
  assert.deepEqual(input, original);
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

const ofParent = (c, parent, type) => c.plan.segments.filter((s) => s.parent === parent && s.type === type);

test('an exact share in decimals: only that share is used, and the days last accordingly', () => {
  const partner = run(household({ partner: { leavePercent: 37.5 } }));
  assert.ok(partner.frontier.length >= 1);
  for (const c of partner.frontier) {
    // His two weeks at the birth are taken in full; the rest at the share asked for.
    for (const s of ofParent(c, 'partner', 'benefit')) assert.equal(s.benefitPercent, s.from < '2027-03-24' ? 100 : 37.5);
    assert.equal(ofParent(c, 'partner', 'unpaidLeave').length, 0);
  }
  const mother = run(household({ mother: { leavePercent: 62.5 } }));
  assert.ok(mother.frontier.length >= 1);
  for (const c of mother.frontier) {
    // Six weeks from Wednesday 10 March 2027 are reserved for full leave.
    for (const s of ofParent(c, 'mother', 'benefit')) assert.equal(s.benefitPercent, s.from < '2027-04-21' ? 100 : 62.5);
  }
  // So low a share that the days cannot be used within three years.
  assert.deepEqual(run(household({ partner: { leavePercent: 5 } })).frontier, []);
});

test('unpaid leave during the leave: the benefit is paused, then every day left is used', () => {
  const during = (extra) => household({ mother: { unpaidLeave: { placement: 'during', weeks: 4.4, afterWeeks: 10 }, ...extra } });
  const usedDays = (c, ctx) => ofParent(c, 'mother', 'benefit').reduce((n, s) => n + segmentWeekdays(s, ctx.cal), 0);
  for (const extra of [{}, { paidOnPublicHolidays: true }]) {
    const ctx = createContext(during(extra), rules);
    const { frontier } = optimize(ctx);
    assert.ok(frontier.length >= 1);
    for (const c of frontier) {
      const [unpaid, ...more] = ofParent(c, 'mother', 'unpaidLeave');
      assert.equal(more.length, 0);
      assert.equal(unpaid.from, '2027-05-19');
      assert.equal(segmentWeekdays(unpaid, ctx.cal), 22);
      const resumed = ofParent(c, 'mother', 'benefit').find((s) => s.from > unpaid.to);
      assert.equal(resumed.from, '2027-06-18');
      const plain = buildPlan(ctx, { ...c.recipe, motherUnpaidWeeks: 0, motherUnpaidAfter: undefined });
      assert.equal(usedDays(c, ctx), usedDays({ plan: plain }, ctx));
      const { lines, checklist } = explainPlan(c.plan, ctx);
      assert.equal(lines.find((l) => l.kind === 'unpaidLeave' && l.parent === 'mother').during, true);
      assert.ok(checklist.some((x) => x.code === 'leaveUnpaidPeriodOutOfNavApplication'));
    }
  }
  // Inside the first six weeks, or after the leave is over, there is nothing to pause.
  for (const afterWeeks of [5.8, 120]) {
    assert.deepEqual(run(household({ mother: { unpaidLeave: { placement: 'during', weeks: 4, afterWeeks } } })).frontier, []);
  }
});

test('unpaid leave as asked for: that amount and no other, while the other parent still varies', () => {
  const after = run(household({ mother: { unpaidLeave: { placement: 'none' } }, partner: { unpaidLeave: { placement: 'after', weeks: 8 } } }));
  assert.ok(after.frontier.length >= 1);
  for (const c of after.frontier) assert.deepEqual([c.recipe.motherUnpaidWeeks, c.recipe.partnerUnpaidWeeks], [0, 8]);
  const other = run(household({ mother: { unpaidLeave: { placement: 'none' } } }));
  assert.ok(new Set(other.frontier.map((c) => c.recipe.partnerUnpaidWeeks)).size > 1);
});

test('only the father is entitled: pausing for unpaid leave needs the mother in activity', () => {
  const h = (activityPercent) => household({ mother: { ...notEarned, activityPercent }, partner: { unpaidLeave: { placement: 'during', weeks: 4, afterWeeks: 5 } } });
  assert.deepEqual(run(h(0)).frontier, []);
  const ctx = createContext(h(100), rules);
  const { frontier } = optimize(ctx);
  assert.ok(frontier.length >= 1);
  const { violations } = validatePlan(frontier[0].plan, createContext(h(0), rules));
  assert.ok(violations.some((v) => v.code === 'postponementNeedsMotherActivity'));
});

test('exact choices outside their limits are refused', () => {
  const codes = (mother) => validateHousehold(household({ mother })).errors.map((e) => e.path.split('.').slice(1).join('.'));
  for (const leavePercent of [0.5, 100.5, 33.333, '50']) assert.deepEqual(codes({ leavePercent }), ['leavePercent']);
  assert.deepEqual(codes({ unpaidLeave: { placement: 'before', weeks: 4 } }), ['unpaidLeave.placement']);
  assert.deepEqual(codes({ unpaidLeave: { placement: 'after' } }), ['unpaidLeave.weeks']);
  assert.deepEqual(codes({ unpaidLeave: { placement: 'during', weeks: 4 } }), ['unpaidLeave.afterWeeks']);
});
