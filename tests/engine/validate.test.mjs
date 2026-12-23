import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContext, SEGMENT_TYPES } from '../../js/engine/no/plan.js';
import { validatePlan, kontantstotteWindow, holidayAllowance } from '../../js/engine/no/validate.js';
import { loadTestRules, household, single, notEarned, standardPlan, benefitSeg, other, after } from './helpers.mjs';

const rules = await loadTestRules();
const ctx = createContext(household(), rules);
const codes = (plan, c = ctx) => validatePlan(plan, c).violations.map((v) => v.code);
const withSegs = (fn, rate = 'full') => { const p = standardPlan(rate); fn(p.segments, p); return p; };
const [BEFORE, MQ, SH, PQ] = [0, 1, 2, 3];

test('there is no segment type for sick leave, and a plan cannot smuggle one in', () => {
  assert.deepEqual(Object.keys(SEGMENT_TYPES).sort(), ['benefit', 'careLeave', 'holiday', 'unpaidLeave']);
  assert.ok(!Object.keys(SEGMENT_TYPES).some((k) => /sick|syk/i.test(k)));
  for (const type of ['sickLeave', 'sykepenger', 'svangerskapspenger']) {
    const plan = withSegs((s) => s.push({ parent: 'mother', type, from: '2028-06-01', to: '2028-06-30' }));
    assert.deepEqual(validatePlan(plan, ctx).violations.map((v) => `${v.code}:${v.why}`), ['malformedSegment:unknownType']);
  }
});

test('the standard plan is valid at both rates and uses every bucket exactly', () => {
  const full = validatePlan(standardPlan('full'), ctx);
  assert.deepEqual(full.violations, []);
  assert.deepEqual(full.usage, { beforeBirth: 15, motherQuota: 75, shared: 80, partnerQuota: 75 });
  const reduced = validatePlan(standardPlan('reduced'), ctx);
  assert.equal(reduced.ok, true);
  assert.deepEqual(reduced.usage, { beforeBirth: 15, motherQuota: 95, shared: 101, partnerQuota: 95 });
});

test('every violation names its rule and the official page', () => {
  const plan = withSegs((s) => { s[PQ].bucket = 'motherQuota'; s[SH].to = '2030-12-02'; });
  const { violations } = validatePlan(plan, ctx);
  assert.ok(violations.length >= 2);
  for (const v of violations) {
    assert.match(v.ruleId, /^[a-z]+\./);
    assert.match(v.sourceUrl, /^https:\/\/(www\.)?(nav|lovdata)\.no\//);
  }
});

test('structure: malformed plans and segments are rejected before anything else', () => {
  assert.deepEqual(codes(null), ['malformedPlan']);
  assert.deepEqual(codes({ rate: 'half', segments: [] }), ['malformedPlan']);
  const why = (seg) => validatePlan({ rate: 'full', segments: [seg] }, ctx).violations.map((v) => v.why);
  assert.deepEqual(why(null), ['notAnObject']);
  assert.deepEqual(why({ parent: 'uncle', type: 'holiday', from: '2027-06-01', to: '2027-06-02' }), ['unknownParent']);
  assert.deepEqual(why({ parent: 'mother', type: 'holiday', from: '2027-06-02', to: '2027-06-01' }), ['invalidDates']);
  assert.deepEqual(why({ parent: 'mother', type: 'benefit', bucket: 'nope', benefitPercent: 0, from: '2027-06-01', to: '2027-06-02' }), ['invalidBenefitPercent', 'unknownBucket']);
  assert.deepEqual(why({ parent: 'mother', type: 'holiday', bucket: 'shared', from: '2027-06-01', to: '2027-06-02' }), ['bucketOnlyForBenefit']);
  assert.deepEqual(codes(withSegs((s) => { s[SH].from = s[MQ].to; })), ['overlappingSegments']);
  // A single father has no "mother" lane.
  const dad = createContext(single({ role: 'father' }), rules);
  assert.deepEqual(validatePlan({ rate: 'full', segments: [benefitSeg('mother', 'wholePeriod', '2027-03-10', 10)] }, dad).violations[0].why, 'unknownParent');
  assert.equal(validatePlan({ rate: 'full', segments: [benefitSeg('partner', 'wholePeriod', '2027-03-10', 230)] }, dad).ok, true);
});

test('buckets: only the owner may use a quota, and no bucket can be overdrawn', () => {
  assert.deepEqual(codes(withSegs((s) => { s[PQ].bucket = 'motherQuota'; })), ['bucketNotForThisParent', 'bucketOverused']);
  assert.deepEqual(codes(withSegs((s) => { s[PQ] = benefitSeg('partner', 'partnerQuota', s[PQ].from, 76); })), ['bucketOverused']);
  assert.deepEqual(codes(withSegs((s) => { s[SH] = benefitSeg('mother', 'shared', s[SH].from, 81); s[PQ] = benefitSeg('partner', 'partnerQuota', after(s[SH]), 75); })), ['bucketOverused']);
});

test('timing: three-year limit, earliest start, and the rules for days before the birth', () => {
  assert.deepEqual(codes(withSegs((s) => { s[PQ] = benefitSeg('partner', 'partnerQuota', '2030-03-01', 10); })), ['afterLatestUseDate']);
  assert.equal(validatePlan(withSegs((s) => { s[PQ] = benefitSeg('partner', 'partnerQuota', '2030-02-20', 10); }), ctx).ok, true);

  // Starting twelve weeks before the due date is allowed, drawn from the shared period.
  const early = withSegs((s) => {
    s.unshift(benefitSeg('mother', 'shared', '2026-12-16', 45));
    s[SH + 1] = benefitSeg('mother', 'shared', s[SH + 1].from, 35);
    s[PQ + 1] = benefitSeg('partner', 'partnerQuota', after(s[SH + 1]), 75);
  });
  assert.deepEqual(codes(early), []);
  assert.ok(codes(withSegs((s) => { s.unshift(benefitSeg('mother', 'shared', '2026-12-15', 1)); })).includes('tooEarlyBeforeBirth'));
  assert.ok(codes(withSegs((s) => { s.unshift(benefitSeg('mother', 'motherQuota', '2027-02-10', 5)); s[MQ + 1] = benefitSeg('mother', 'motherQuota', '2027-03-10', 70); s[SH + 1].from = after(s[MQ + 1]); })).includes('motherQuotaBeforeBirth'));
  assert.deepEqual(codes(withSegs((s) => { s[BEFORE] = benefitSeg('mother', 'beforeBirth', '2027-02-10', 15); s.splice(1, 0, other('mother', 'holiday', '2027-03-03', 5)); })), ['beforeBirthDaysTooEarly']);
  assert.deepEqual(codes(withSegs((s) => { s[BEFORE] = benefitSeg('mother', 'beforeBirth', '2027-02-24', 10); })), ['mustStartThreeWeeksBeforeDue']);
  assert.deepEqual(codes(withSegs((s) => { s[BEFORE] = benefitSeg('mother', 'beforeBirth', '2027-02-17', 15, 50); s[BEFORE].to = '2027-03-09'; })), ['gradedInReservedPart', 'mustStartThreeWeeksBeforeDue']);
  assert.deepEqual(codes(withSegs((s) => { s.push(benefitSeg('partner', 'partnerQuota', '2027-02-01', 1)); s[PQ] = benefitSeg('partner', 'partnerQuota', s[PQ].from, 74); })), ['partnerBeforeBirth']);
  assert.deepEqual(codes(withSegs((s) => { s[BEFORE] = benefitSeg('mother', 'beforeBirth', '2027-02-24', 10); s.push(benefitSeg('mother', 'beforeBirth', '2028-09-04', 5)); })), ['beforeBirthDaysAfterBirth']);
});

test('adoption: benefit cannot start before the takeover, and there are no reserved weeks', () => {
  const h = household({ event: { type: 'adoption', takeoverDate: '2027-03-10' } });
  delete h.event.dueDate;
  const c = createContext(h, rules);
  const mq = benefitSeg('mother', 'motherQuota', '2027-03-10', 75, 50);
  assert.deepEqual(codes({ rate: 'full', segments: [mq] }, c), []);
  assert.deepEqual(codes({ rate: 'full', segments: [benefitSeg('partner', 'partnerQuota', '2027-03-01', 5)] }, c), ['beforeTakeover']);
  assert.deepEqual(codes({ rate: 'full', segments: [other('partner', 'careLeave', '2027-03-10', 5)] }, c), ['careLeaveOnlyForPartnerAtBirth']);
});

test('the mother\'s first six weeks: full benefit from her own quota, no gap, holiday or part-time', () => {
  const split = (fn) => withSegs((s) => {
    const first = benefitSeg('mother', 'motherQuota', '2027-03-10', 20);
    const rest = benefitSeg('mother', 'motherQuota', '2027-04-21', 45);
    const filler = fn(after(first));
    s.splice(MQ, 1, first, ...(filler ? [filler] : []), rest);
    s[s.length - 2].from = after(rest);
  });
  assert.deepEqual(codes(split(() => null)), ['motherFirstSixWeeks']);
  assert.deepEqual(codes(split((from) => other('mother', 'holiday', from, 10))), ['holidayInFirstSixWeeks']);
  assert.deepEqual(codes(split((from) => other('mother', 'unpaidLeave', from, 10))), ['motherFirstSixWeeks']);
  assert.deepEqual(codes(split((from) => ({ ...benefitSeg('mother', 'motherQuota', from, 5, 50) }))), ['gradedInReservedPart']);
  assert.ok(codes(split((from) => benefitSeg('mother', 'shared', from, 10))).includes('firstSixWeeksFromWrongBucket'));
});

test('simultaneous use: the partner\'s two weeks at birth, quota with graded shared period, and the 100 % main rule', () => {
  const atBirth = (days) => withSegs((s) => {
    s.push(benefitSeg('partner', 'partnerQuota', '2027-03-10', days));
    s[PQ] = benefitSeg('partner', 'partnerQuota', s[PQ].from, 75 - days);
  });
  assert.deepEqual(codes(atBirth(10)), []);
  assert.deepEqual(codes(atBirth(11)), ['simultaneousTooHigh']);

  // From week 7: the mother on her quota at 100 %, the partner on the shared period at up to 50 %.
  const together = (percent, from = '2027-04-21') => withSegs((s) => {
    s[SH] = benefitSeg('mother', 'shared', s[SH].from, 60);
    s[PQ] = benefitSeg('partner', 'partnerQuota', after(s[SH]), 75);
    s.push({ ...benefitSeg('partner', 'shared', from, 10, percent) });
  });
  assert.deepEqual(codes(together(50)), ['activityRequirementNotMet']); // allowed together, but the mother is not in activity
  const v = validatePlan(together(60), ctx).violations.find((x) => x.code === 'simultaneousTooHigh');
  assert.equal(v.ruleId, 'uttak.simultaneous.maxPercent');
  assert.equal(v.percent, 160);
  assert.ok(codes(together(50, '2027-04-05')).includes('simultaneousTooHigh')); // before week 7

  // Extra days for twins may be taken together, up to 200 %.
  const twins = createContext(household({ event: { children: 2 } }), rules);
  const both = withSegs((s) => { s.push(benefitSeg('partner', 'multiples', '2027-04-21', 20)); });
  assert.deepEqual(codes(both, twins), []);
});

test('activity requirement: the partner may use shared days only while the mother works or studies', () => {
  // Mother back at work while the partner takes shared days: fine.
  const swap = (motherExtra) => withSegs((s) => {
    s[SH] = benefitSeg('mother', 'shared', s[SH].from, 40);
    const partnerShared = benefitSeg('partner', 'shared', after(s[SH]), 40);
    s[PQ] = benefitSeg('partner', 'partnerQuota', after(partnerShared), 75);
    s.push(partnerShared);
    if (motherExtra) s.push(motherExtra(partnerShared.from));
  });
  assert.deepEqual(codes(swap()), []);
  const onHoliday = validatePlan(swap((from) => other('mother', 'holiday', from, 5)), ctx).violations;
  assert.deepEqual(onHoliday.map((v) => v.code), ['activityRequirementNotMet']);
  assert.equal(onHoliday[0].ruleId, 'uttak.activityRequirement.appliesToSharedPeriod');

  // A mother working half time lets the partner take at most half benefit on those days.
  const halfTime = createContext(household({ mother: { activityPercent: 50 } }), rules);
  assert.deepEqual(codes(swap(), halfTime), ['activityRequirementNotMet']);
  assert.equal(validatePlan(swap(), halfTime).violations[0].allowedPercent, 50);
  const threeQuarter = createContext(household({ mother: { activityPercent: 75 } }), rules);
  assert.deepEqual(codes(swap(), threeQuarter), []);

  // Only the partner entitled: ten weeks are free, the rest need the mother's activity.
  const free = benefitSeg('partner', 'withoutActivityRequirement', '2027-03-10', 50);
  const rest = benefitSeg('partner', 'withActivityRequirement', after(free), 150);
  const idle = createContext(household({ mother: notEarned }), rules);
  assert.deepEqual(codes({ rate: 'full', segments: [free] }, idle), []);
  const lost = validatePlan({ rate: 'full', segments: [free, rest] }, idle).violations;
  assert.deepEqual(lost.map((v) => v.ruleId), ['uttak.activityRequirement.daysLostWhenNotMet']);
  const studying = createContext(household({ mother: { ...notEarned, activityPercent: 100 } }), rules);
  assert.deepEqual(codes({ rate: 'full', segments: [free, rest] }, studying), []);
});

test('holiday: limited by the yearly allowance, with unused days carried over', () => {
  assert.equal(holidayAllowance(ctx, 'mother'), 21); // 25 virkedager for a five-day week
  assert.equal(holidayAllowance(createContext(household({ mother: { holidayDaysPerYear: 30 } }), rules), 'mother'), 30);
  const hol = (from, days) => withSegs((s) => { s.push(other('mother', 'holiday', from, days)); });
  assert.deepEqual(codes(hol('2028-07-03', 21)), []);
  assert.deepEqual(codes(hol('2028-07-03', 22)), ['holidayDaysExceeded']);
  // Public holidays inside a holiday do not use holiday days: 17 May 2028 is a Wednesday.
  assert.deepEqual(codes(hol('2028-05-01', 23)), []);
  // Two years' allowance can be used once a year has passed without holiday.
  const twoYears = withSegs((s) => { s.push(other('mother', 'holiday', '2028-12-18', 5), other('mother', 'holiday', '2029-06-04', 37)); });
  assert.deepEqual(codes(twoYears), []);
  const tooMany = withSegs((s) => { s.push(other('mother', 'holiday', '2028-12-18', 5), other('mother', 'holiday', '2029-06-04', 38)); });
  assert.deepEqual(codes(tooMany), ['holidayDaysExceeded']);
});

test('unpaid leave: up to twelve months, directly after leave, not combined with part-time benefit', () => {
  const p = standardPlan();
  const afterMother = after(p.segments[SH]);
  const ok = withSegs((s) => { s.push(other('mother', 'unpaidLeave', afterMother, 100)); });
  assert.deepEqual(codes(ok), []);
  const afterAll = withSegs((s) => { s.push(other('mother', 'unpaidLeave', after(s[PQ]), 60)); });
  assert.deepEqual(codes(afterAll), []);
  assert.deepEqual(codes(withSegs((s) => { s.push(other('mother', 'unpaidLeave', '2028-06-05', 20)); })), ['unpaidLeaveNotDirectlyAfterLeave']);
  const long = withSegs((s) => { s.push({ parent: 'mother', type: 'unpaidLeave', from: afterMother, to: '2028-10-30' }); });
  assert.deepEqual(codes(long), ['unpaidLeaveTooLong']);
  const graded = withSegs((s) => {
    s[SH] = benefitSeg('mother', 'shared', s[SH].from, 80, 80);
    s[PQ] = benefitSeg('partner', 'partnerQuota', '2029-01-08', 75);
    s.push(other('mother', 'unpaidLeave', after(s[SH]), 20));
  });
  assert.deepEqual(codes(graded), ['unpaidLeaveNotWithPartialLeave']);
  // A sole carer may take up to two years.
  const solo = createContext(single({ role: 'mother' }), rules);
  const before = benefitSeg('mother', 'beforeBirth', '2027-02-17', 15);
  const whole = benefitSeg('mother', 'wholePeriod', '2027-03-10', 230);
  const twoYears = { parent: 'mother', type: 'unpaidLeave', from: after(whole), to: '2029-12-31' };
  assert.deepEqual(codes({ rate: 'full', segments: [before, whole, twoYears] }, solo), []);
});

test('care leave: the partner\'s two weeks around the birth', () => {
  const care = (parent, from, days) => withSegs((s) => { s.push(other(parent, 'careLeave', from, days)); });
  assert.deepEqual(codes(care('partner', '2027-03-10', 10)), []);
  assert.deepEqual(codes(care('partner', '2027-03-10', 11)), ['careLeaveTooLong']);
  assert.deepEqual(codes(care('partner', '2027-06-01', 5)), ['careLeaveNotAroundBirth']);
  assert.deepEqual(codes(care('mother', '2029-06-01', 5)), ['careLeaveOnlyForPartnerAtBirth']);
});

test('kontantstøtte: only in the months the child is 13 to 19 months old, and before barnehage starts', () => {
  assert.deepEqual(kontantstotteWindow(ctx).months, ['2028-04', '2028-05', '2028-06', '2028-07', '2028-08', '2028-09', '2028-10']);
  const ks = (months, c = ctx) => codes({ ...standardPlan(), kontantstotteMonths: months }, c);
  assert.deepEqual(ks(['2028-04', '2028-05', '2028-10']), []);
  assert.deepEqual(ks(['2028-03']), ['kontantstotteOutsideWindow']);
  assert.deepEqual(ks(['2028-11']), ['kontantstotteOutsideWindow']);
  assert.deepEqual(ks(['2028-04', '2028-04']), ['malformedKontantstotteMonths']);
  assert.deepEqual(ks(['April']), ['malformedKontantstotteMonths']);
  const withBarnehage = createContext(household({ barnehageStart: '2028-08' }), rules);
  assert.deepEqual(ks(['2028-07'], withBarnehage), []);
  assert.deepEqual(ks(['2028-08'], withBarnehage), ['kontantstotteAfterBarnehageStart']);

  // Adopted children: seven months from the month after the full-rate period would end.
  const h = household({ event: { type: 'adoption', takeoverDate: '2027-03-10' } });
  delete h.event.dueDate;
  const adoption = createContext(h, rules);
  const w = kontantstotteWindow(adoption);
  assert.equal(w.months.length, 7);
  assert.equal(w.months[0], '2028-02'); // 46 weeks from 10 March 2027 ends in January 2028
  assert.deepEqual(codes({ rate: 'full', segments: [], kontantstotteMonths: ['2028-02'] }, adoption), []);
  assert.deepEqual(codes({ rate: 'full', segments: [], kontantstotteMonths: [...w.months, '2028-09'] }, adoption), ['kontantstotteTooManyMonths', 'kontantstotteOutsideWindow']);
});

test('an empty plan is valid when nobody is entitled', () => {
  const none = createContext(household({ mother: notEarned, partner: notEarned }), rules);
  assert.equal(validatePlan({ rate: 'full', segments: [] }, none).ok, true);
  assert.deepEqual(codes({ rate: 'full', segments: [benefitSeg('mother', 'motherQuota', '2027-03-10', 5)] }, none), ['malformedSegment']);
});
