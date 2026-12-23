// Randomised check: whatever plan is thrown at the validator, a plan it accepts never uses more
// than the household has, never contains anything but the four known segment types, and can be
// explained line by line with a rule and an official link.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContext, SEGMENT_TYPES } from '../../js/engine/no/plan.js';
import { validatePlan } from '../../js/engine/no/validate.js';
import { explainPlan } from '../../js/engine/no/explain.js';
import { computePay } from '../../js/engine/no/pay.js';
import { addDays } from '../../js/engine/core/dates.js';
import { loadTestRules, household, notEarned, benefitSeg, other, after } from './helpers.mjs';

const rules = await loadTestRules();

// Deterministic pseudo-random numbers (mulberry32), so a failure can be reproduced from its seed.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HOUSEHOLDS = [
  household(),
  household({ event: { children: 2 } }),
  household({ mother: { activityPercent: 50 } }),
  household({ mother: { ...notEarned, activityPercent: 100 } }),
  household({ partner: notEarned }),
  household({ barnehageStart: '2028-08', partner: { income: { employee: 1_000_000 }, employerTopUpAbove6G: true } }),
].map((h) => createContext(h, rules));

function randomPlan(r, ctx) {
  const pick = (list) => list[Math.floor(r() * list.length)];
  const int = (lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
  const rate = r() < 0.5 ? 'full' : 'reduced';
  const buckets = Object.fromEntries(ctx.quota[rate].buckets.map((b) => [b.id, b]));
  const segments = [];
  const take = (parent, id, from, share = 1, percent = 100) => {
    const b = buckets[id];
    if (!b) return from;
    const days = Math.max(1, Math.round(b.days * share) + (r() < 0.08 ? int(1, 5) : 0)); // sometimes too many
    const seg = benefitSeg(parent, id, from, days, percent);
    segments.push(seg);
    return after(seg);
  };
  const percent = () => (r() < 0.75 ? 100 : pick([50, 60, 80, 40]));
  const gap = (from) => (r() < 0.25 ? addDays(from, 7 * int(1, 6)) : from);

  // Start from a sensible layout, then let chance distort it.
  let m = r() < 0.9 ? '2027-02-17' : addDays('2027-02-17', int(-30, 10));
  m = take('mother', 'beforeBirth', m);
  if (r() < 0.9) m = '2027-03-10';
  m = take('mother', buckets.motherQuota ? 'motherQuota' : 'wholePeriod', m, 1, r() < 0.9 ? 100 : 50);
  const motherShare = pick([0, 0.25, 0.5, 0.75, 1]);
  if (motherShare > 0) m = take('mother', 'shared', gap(m), motherShare, percent());
  if (r() < 0.3) { const h = other('mother', 'holiday', gap(m), int(3, 25)); segments.push(h); m = after(h); }
  if (r() < 0.2) { const u = other('mother', 'unpaidLeave', r() < 0.7 ? m : gap(m), int(5, 60)); segments.push(u); m = after(u); }

  let p = r() < 0.85 ? gap(m) : addDays('2027-03-10', int(-40, 200));
  if (r() < 0.2) segments.push(other('partner', 'careLeave', addDays('2027-03-10', int(-20, 50)), int(3, 12)));
  if (motherShare < 1) p = take('partner', 'shared', p, 1 - motherShare, percent());
  p = take('partner', 'partnerQuota', gap(p), 1, percent());
  p = take('partner', 'withoutActivityRequirement', p);
  p = take('partner', 'withActivityRequirement', gap(p), pick([0.5, 1]), percent());
  if (buckets.multiples) p = take(pick(['mother', 'partner']), 'multiples', gap(p), 1, percent());
  if (r() < 0.2) segments.push(other('partner', 'holiday', gap(p), int(3, 30)));
  if (r() < 0.05) segments.push({ parent: 'mother', type: pick(['sickLeave', 'work', 'benefit']), from: '2029-01-01', to: '2029-01-05' });

  const plan = { rate, segments };
  if (r() < 0.3) plan.kontantstotteMonths = [...new Set(Array.from({ length: int(1, 5) }, () => `2028-${String(int(2, 12)).padStart(2, '0')}`))];
  return plan;
}

test('1 000 random plans: accepted plans stay within the rules and can be fully explained', () => {
  const random = rng(20261207);
  const allowedTypes = new Set(Object.values(SEGMENT_TYPES));
  let accepted = 0;
  let rejected = 0;
  for (let n = 0; n < 1000; n += 1) {
    const ctx = HOUSEHOLDS[n % HOUSEHOLDS.length];
    const plan = randomPlan(random, ctx);
    const result = validatePlan(plan, ctx);
    if (!result.ok) {
      rejected += 1;
      for (const v of result.violations) assert.equal(typeof v.code, 'string');
      continue;
    }
    accepted += 1;
    const label = `plan ${n}`;
    for (const b of ctx.quota[plan.rate].buckets) {
      assert.ok((result.usage[b.id] ?? 0) <= b.days + 1e-6, `${label}: ${b.id} within quota`);
    }
    const total = Object.values(result.usage).reduce((a, b) => a + b, 0);
    assert.ok(total <= ctx.quota[plan.rate].totalDays + 1e-6, `${label}: total within the period`);
    for (const s of plan.segments) assert.ok(allowedTypes.has(s.type), `${label}: only known segment types`);
    const { lines, checklist } = explainPlan(plan, ctx);
    for (const item of [...lines, ...checklist]) {
      assert.ok(item.rules.length > 0, `${label}: ${item.kind ?? item.code} cites a rule`);
      for (const ref of item.rules) {
        assert.ok(rules.has(ref.ruleId), `${label}: ${ref.ruleId} exists`);
        assert.ok(ref.sourceUrl.startsWith('https://'), `${label}: ${ref.ruleId} has a link`);
      }
    }
    const pay = computePay(plan, ctx, { fromYear: 2027, toYear: 2029 });
    assert.ok(Number.isFinite(pay.gross) && pay.gross > 0 && pay.estimatedNet <= pay.gross, `${label}: pay is sane`);
  }
  // The generator must exercise both outcomes for this test to mean anything.
  assert.ok(accepted >= 100, `accepted ${accepted}`);
  assert.ok(rejected >= 100, `rejected ${rejected}`);
  console.log(`property test: ${accepted} accepted, ${rejected} rejected`);
});
