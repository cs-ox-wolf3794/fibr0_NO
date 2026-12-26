// The optimizer: builds candidate plans from a handful of choices, keeps the ones the validator
// accepts, scores each on household pay and on days at home, and returns the best trade-offs.
//
// It only ever combines what the rule data permits and what the household has stated. Every
// candidate passes through validatePlan, so nothing here can produce a plan that breaks a rule.

import { SEGMENT_TYPES } from './plan.js';
import { validatePlan, kontantstotteWindow, holidayAllowance, holidayCarriedOver } from './validate.js';
import { expectedKindergartenStart } from './kindergarten.js';
import { computePay } from './pay.js';
import { countDaysOff } from './daysoff.js';
import { addDays, isBenefitDay, isIsoDate } from '../core/dates.js';

const { benefit, holiday, unpaidLeave, careLeave } = SEGMENT_TYPES;

// Choices the optimizer varies.
const SHARED_SPLITS = [1, 0.875, 0.75, 0.625, 0.5, 0.375, 0.25, 0.125, 0]; // share of the shared period the mother takes
const UNPAID_WEEKS = [0, 4, 13, 26];
const AROUND_BIRTH = ['none', 'quota', 'careLeave'];
// Ways the parents can be at home at the same time, besides the weeks around the birth:
// handover: the partner starts when the mother's benefit ends, during her holiday or unpaid leave;
// simultaneous: from week 7 the partner's quota runs alongside the mother's graded shared period;
// unpaidEnd: after the last benefit day both parents take unpaid leave together.
const TOGETHER = ['none', 'handover', 'simultaneous', 'unpaidEnd'];
const UNPAID_TOGETHER_WEEKS = [2, 4];

const nextWeekday = (date) => {
  let d = date;
  while (!isBenefitDay(d)) d = addDays(d, 1);
  return d;
};

// One parent's sequence of segments, laid end to end on the calendar from a start date.
// If a block would run past the planning window the lane is marked as overflowed.
class Lane {
  constructor(ctx, parent, start) {
    this.cal = ctx.cal;
    this.parent = parent;
    this.overflow = start < this.cal.from || start > this.cal.to;
    this.i = this.overflow ? 0 : this.cal.weekdayFrom(this.cal.idx(start));
    this.segments = [];
    this.gap = null;
  }

  // Unpaid leave inside the benefit period: after `after` weekdays the benefit is paused for
  // `weekdays` weekdays, and then goes on where it left off.
  unpaidAfter(after, weekdays) {
    if (this.overflow) return this;
    const last = this.cal.lastOfWeekdays(this.i, after);
    if (last < 0) this.overflow = true;
    else this.gap = { at: last + 1, weekdays };
    return this;
  }

  // First weekday after everything laid so far.
  get cursor() { return this.cal.dates[Math.min(this.i, this.cal.length - 1)]; }

  push(type, last, extra) {
    if (last < 0 || this.i >= this.cal.length) { this.overflow = true; return this; }
    this.segments.push({ parent: this.parent, type, ...extra, from: this.cal.dates[this.i], to: this.cal.dates[last] });
    this.i = this.cal.weekdayFrom(last + 1);
    return this;
  }

  // pauseFrom: calendar index from which the benefit is paused on public holidays (free
  // postponement). The benefit day is then not used and moves to the end of the block.
  benefit(bucket, days, percent = 100, pauseFrom = Infinity) {
    // A graded segment lasts longer; round down so the bucket is never overdrawn.
    let left = Math.floor(days * 100 / percent + 1e-9);
    if (left < 1 || this.overflow) return this;
    const { cal } = this;
    const extra = { bucket, benefitPercent: percent };
    if (pauseFrom === Infinity && !this.gap) return this.push(benefit, cal.lastOfWeekdays(this.i, left), extra);
    let runStart = -1;
    let runEnd = -1;
    let resuming = false;
    for (let k = this.i; k < cal.length && left > 0; k += 1) {
      if (!cal.isWeekday[k]) continue;
      if (this.gap && k >= this.gap.at) {
        if (runStart >= 0) { this.i = runStart; this.push(benefit, runEnd, extra); runStart = -1; }
        const { weekdays } = this.gap;
        this.gap = null;
        this.block(unpaidLeave, weekdays);
        if (this.overflow) return this;
        resuming = true;
        k = this.i - 1;
        continue;
      }
      // Right after unpaid leave the benefit starts at once, also on a public holiday: there is
      // no work to be paid for on that day.
      if (cal.red[k] && k >= pauseFrom && !resuming) {
        if (runStart >= 0) { this.i = runStart; this.push(benefit, runEnd, extra); runStart = -1; }
        continue;
      }
      resuming = false;
      if (runStart < 0) runStart = k;
      runEnd = k;
      left -= 1;
    }
    if (left > 0) { this.overflow = true; return this; }
    this.i = runStart;
    return this.push(benefit, runEnd, extra);
  }

  // `days` of holiday. Public holidays inside the block do not use holiday days, so the block
  // runs on until the days are spent.
  holiday(days) {
    if (days < 1 || this.overflow) return this;
    const { cal } = this;
    let left = days;
    let last = -1;
    for (let k = this.i; k < cal.length && left > 0; k += 1) {
      if (!cal.isWeekday[k]) continue;
      last = k;
      if (!cal.red[k]) left -= 1;
    }
    return this.push(holiday, left > 0 ? -1 : last);
  }

  block(type, weekdays) {
    if (weekdays < 1 || this.overflow) return this;
    return this.push(type, this.cal.lastOfWeekdays(this.i, weekdays));
  }
}

// The benefit percentages a parent may use for the flexible part of their leave: always 100,
// plus part-time options inside the range of work percentages the parent has said they want.
// An exact share is the only one tried.
function gradeOptions(person) {
  if (person?.leavePercent !== undefined) return [person.leavePercent];
  const range = person?.partTime;
  if (!range) return [100];
  const options = new Set();
  if (range.minWorkPercent === 0) options.add(100);
  for (const work of [20, 40, 50, 60]) {
    if (work >= range.minWorkPercent && work <= range.maxWorkPercent) options.add(100 - work);
  }
  if (options.size === 0) options.add(100 - range.maxWorkPercent);
  return [...options].sort((a, b) => b - a);
}

// The amounts of unpaid leave to try for a parent. `after` is set when it goes inside the leave,
// and says how many weeks into it.
function unpaidOptions(person) {
  const wish = person?.unpaidLeave;
  if (!wish) return { weeks: UNPAID_WEEKS, first: 0 };
  const weeks = wish.placement === 'none' ? 0 : wish.weeks;
  return { weeks: [weeks], first: weeks, ...(wish.placement === 'during' ? { after: wish.afterWeeks } : {}) };
}

// Builds the plan for one combination of choices, or null when the combination makes no sense.
export function buildPlan(ctx, recipe) {
  const { rate, motherShare, motherGrade, partnerGrade, aroundBirth, motherHoliday, partnerHoliday, motherUnpaidWeeks, partnerUnpaidWeeks, motherUnpaidAfter, partnerUnpaidAfter, pausePublicHolidays = false, together = 'none' } = recipe;
  if (!TOGETHER.includes(together)) return null;
  const quota = ctx.quota[rate];
  const days = Object.fromEntries(quota.buckets.map((b) => [b.id, b.days]));
  const kase = ctx.case;
  const arrival = ctx.arrival;
  const segments = [];
  const lanes = [];
  const lay = (parent, start) => { const lane = new Lane(ctx, parent, start); lanes.push(lane); return lane; };

  // Pausing the benefit on public holidays only makes sense for a parent whose employer pays
  // salary on those days. The mother's reserved weeks after the birth cannot be postponed.
  const pauses = (parent) => pausePublicHolidays && ctx.people[parent]?.paidOnPublicHolidays === true;
  if (pausePublicHolidays && !pauses('mother') && !pauses('partner')) return null;
  const motherPause = pauses('mother') ? (ctx.isBirth ? ctx.cal.idx(ctx.marks.sixWeeksEnd) : 0) : Infinity;
  const partnerPause = pauses('partner') ? 0 : Infinity;

  // Unpaid leave under § 12-5 (2) is not available to someone on partial leave.
  if (motherUnpaidWeeks > 0 && motherGrade < 100) return null;
  if (partnerUnpaidWeeks > 0 && partnerGrade < 100) return null;

  const unpaidDays = (weeks) => Math.round(weeks * 5);
  const startUnpaid = (lane, weeks, after) => { if (weeks > 0 && after !== undefined) lane.unpaidAfter(unpaidDays(after), unpaidDays(weeks)); };
  const endUnpaid = (lane, weeks, after) => { if (after === undefined) lane.block(unpaidLeave, unpaidDays(weeks)); };

  // What the partner may draw per day from buckets with activity requirement.
  const motherActivity = ctx.people.mother?.activityPercent ?? (kase === 'onlyPartner' ? 0 : 100);
  const threshold = ctx.rules.get('uttak.activityRequirement.motherFullTimeThresholdPercent', ctx.when).value;
  const allowed = motherActivity >= threshold ? 100 : motherActivity;
  const withRequirement = (grade) => Math.min(grade, allowed);

  // An exact split, in whole weeks the partner takes of the shared period, is kept as asked at
  // either rate (never more than there is); the other shared buckets follow the same proportion.
  const sharedTotal = days.shared ?? 0;
  const exactPartner = recipe.partnerSharedWeeks === undefined ? null : Math.min(sharedTotal, Math.round(recipe.partnerSharedWeeks * 5));
  const share = exactPartner === null ? motherShare : (sharedTotal ? (sharedTotal - exactPartner) / sharedTotal : 1);
  const split = (id) => {
    const total = days[id] ?? 0;
    const mother = id === 'shared' && exactPartner !== null ? total - exactPartner : Math.round(total * share);
    return [mother, total - mother];
  };

  // Time together beyond the weeks around the birth needs both parents to have leave to arrange.
  if (together !== 'none' && kase !== 'bothEntitled') return null;
  const simultaneous = together === 'simultaneous';
  if (simultaneous && (motherGrade !== 100 || partnerGrade !== 100 || motherUnpaidWeeks || motherUnpaidAfter !== undefined
    || partnerUnpaidAfter !== undefined || ctx.people.mother.leavePercent !== undefined)) return null;
  if (together === 'unpaidEnd' && (motherUnpaidWeeks || !partnerUnpaidWeeks || motherUnpaidAfter !== undefined || partnerUnpaidAfter !== undefined)) return null;
  if (together === 'handover' && !motherHoliday && !(motherUnpaidWeeks && motherUnpaidAfter === undefined)) return null;
  const birthQuota = aroundBirth === 'quota' && kase === 'bothEntitled' && ctx.isBirth ? ctx.rules.get('uttak.fatherAroundBirth', ctx.when).value.days : 0;

  // --- the mother ----------------------------------------------------------------------------
  let motherEnd = arrival;
  let motherBenefitEnd = arrival;
  let simStart = null;
  if (ctx.people.mother && ['bothEntitled', 'onlyMother', 'soleMother'].includes(kase)) {
    if (days.beforeBirth) {
      segments.push(...lay('mother', addDays(ctx.dueDate, -21)).benefit('beforeBirth', days.beforeBirth).segments);
    }
    const lane = lay('mother', arrival);
    startUnpaid(lane, motherUnpaidWeeks, motherUnpaidAfter);
    if (kase === 'bothEntitled') {
      // Her quota is taken in full, unless she has asked for an exact share: then everything
      // after the six weeks reserved for her follows it.
      const reserved = ctx.people.mother.leavePercent < 100 ? quota.buckets.find((b) => b.id === 'motherQuota').reservedAfterBirthDays : days.motherQuota;
      lane.benefit('motherQuota', reserved, 100, motherPause);
      lane.benefit('motherQuota', days.motherQuota - reserved, motherGrade, motherPause);
      if (simultaneous) {
        // Her graded shared days run alongside the partner's quota, ending early enough for her
        // holiday to fall inside his quota too (his shared days need her to be in activity).
        const { otherParentMaxPercent } = ctx.rules.get('uttak.simultaneous.quotaWithGradedSharedPeriod', ctx.when).value;
        const [mine] = split('shared');
        const room = days.partnerQuota - birthQuota - motherHoliday - 5;
        const simDays = Math.min(mine, Math.floor(room * otherParentMaxPercent / 100));
        if (simDays < 5) return null;
        lane.benefit('shared', mine - simDays, 100, motherPause);
        for (const id of ['multiples', 'premature']) lane.benefit(id, split(id)[0], 100, motherPause);
        simStart = lane.cursor;
        lane.benefit('shared', simDays, otherParentMaxPercent);
      } else {
        for (const id of ['shared', 'multiples', 'premature']) lane.benefit(id, split(id)[0], motherGrade, motherPause);
      }
    } else {
      const reserved = quota.buckets.find((b) => b.id === 'wholePeriod').reservedAfterBirthDays ?? 0;
      lane.benefit('wholePeriod', reserved);
      lane.benefit('wholePeriod', days.wholePeriod - reserved, motherGrade, motherPause);
      for (const id of ['multiples', 'premature']) lane.benefit(id, days[id] ?? 0, motherGrade, motherPause);
    }
    if (lane.gap) return null; // the leave is over before the unpaid leave would start
    motherBenefitEnd = lane.cursor;
    lane.holiday(motherHoliday);
    endUnpaid(lane, motherUnpaidWeeks, motherUnpaidAfter);
    segments.push(...lane.segments);
    motherEnd = lane.cursor;
  } else if (motherShare !== 1 || recipe.partnerSharedWeeks !== undefined || motherGrade !== 100 || motherHoliday || motherUnpaidWeeks) {
    return null; // the mother has no leave to vary in this case
  }

  // --- the partner ---------------------------------------------------------------------------
  const partnerLeave = ctx.people.partner && ['bothEntitled', 'solePartner', 'onlyPartner'].includes(kase);
  let quotaAtBirth = 0;
  if (ctx.people.partner && aroundBirth !== 'none') {
    if (!ctx.isBirth) return null;
    const lane = lay('partner', arrival);
    if (aroundBirth === 'careLeave') lane.block(careLeave, ctx.rules.get('permisjon.careLeaveWeeks').value * 5);
    else if (kase === 'bothEntitled') {
      quotaAtBirth = ctx.rules.get('uttak.fatherAroundBirth', ctx.when).value.days;
      lane.benefit('partnerQuota', quotaAtBirth, 100, partnerPause);
    } else return null; // without a quota of his own there is nothing to take "at the same time"
    segments.push(...lane.segments);
  } else if (!ctx.people.partner && aroundBirth !== 'none') return null;

  if (partnerLeave) {
    let start = kase === 'bothEntitled' ? motherEnd : (segments.at(-1) ? addDays(segments.at(-1).to, 1) : arrival);
    if (simultaneous) start = simStart;
    else if (together === 'handover') start = motherBenefitEnd;
    const lane = lay('partner', start);
    startUnpaid(lane, partnerUnpaidWeeks, partnerUnpaidAfter);
    if (kase === 'bothEntitled') {
      const sharedPart = () => {
        for (const id of ['shared', 'premature']) {
          const part = split(id)[1];
          if (part > 0 && withRequirement(partnerGrade) < 1) return false; // the mother is not in activity
          lane.benefit(id, part, withRequirement(partnerGrade), partnerPause);
        }
        return true;
      };
      const ownPart = () => {
        lane.benefit('partnerQuota', days.partnerQuota - quotaAtBirth, partnerGrade, partnerPause);
        lane.benefit('multiples', split('multiples')[1], partnerGrade, partnerPause);
      };
      // While the mother is at home too, the partner uses his own quota, which has no activity
      // requirement; the shared days follow once she is back at work.
      if (together === 'handover' || simultaneous) {
        ownPart();
        if (!sharedPart()) return null;
      } else {
        if (!sharedPart()) return null;
        ownPart();
      }
    } else if (kase === 'solePartner') {
      for (const id of ['wholePeriod', 'multiples', 'premature']) lane.benefit(id, days[id] ?? 0, partnerGrade, partnerPause);
    } else {
      lane.benefit('withoutActivityRequirement', days.withoutActivityRequirement, partnerGrade, partnerPause);
      lane.benefit('multiples', days.multiples ?? 0, partnerGrade, partnerPause);
      if (withRequirement(partnerGrade) >= 1) {
        lane.benefit('withActivityRequirement', days.withActivityRequirement, withRequirement(partnerGrade), partnerPause);
        lane.benefit('premature', days.premature ?? 0, withRequirement(partnerGrade), partnerPause);
      }
    }
    if (lane.gap) return null;
    lane.holiday(partnerHoliday);
    endUnpaid(lane, partnerUnpaidWeeks, partnerUnpaidAfter);
    segments.push(...lane.segments);
    // Unpaid leave together: the mother, back at work after her own leave, takes unpaid leave
    // from the household's last benefit day until the partner's unpaid leave ends.
    if (together === 'unpaidEnd') {
      const lastBenefit = segments.filter((s) => s.type === benefit).map((s) => s.to).sort().at(-1);
      const partnerTo = lane.segments.at(-1)?.to;
      if (!lastBenefit || !partnerTo || lane.segments.at(-1).type !== unpaidLeave || motherEnd > addDays(lastBenefit, 1)) return null;
      const mine = lay('mother', addDays(lastBenefit, 1));
      mine.push(unpaidLeave, ctx.cal.idx(partnerTo));
      segments.push(...mine.segments);
    }
  } else if (partnerGrade !== 100 || partnerHoliday || partnerUnpaidWeeks) {
    return null;
  }

  if (lanes.some((l) => l.overflow)) return null; // would run past the planning window

  const plan = { rate, segments };

  // Kontantstøtte for the months the child is not in barnehage: before the stated start, or,
  // when no start is stated, the months a parent is at home at least half the weekdays.
  const window = kontantstotteWindow(ctx);
  const start = ctx.household.barnehageStart;
  const cal = ctx.cal;
  let covered = null;
  const months = window.months.filter((month) => {
    if (start) return month < start;
    const m = cal.months.indexOf(month);
    if (m < 0) return false;
    if (!covered) {
      covered = new Uint8Array(cal.length);
      for (const seg of segments) for (let i = cal.idx(seg.from), end = cal.idx(seg.to); i <= end; i += 1) covered[i] = 1;
    }
    let weekdays = 0;
    let home = 0;
    for (let i = cal.idx(`${month}-01`); i < cal.length && cal.month[i] === m; i += 1) {
      if (!cal.isWeekday[i]) continue;
      weekdays += 1;
      home += covered[i];
    }
    return home * 2 >= weekdays;
  }).slice(0, window.max);
  if (months.length) plan.kontantstotteMonths = months;
  return plan;
}

// Hard limits the household has stated: when each parent wants to be back at work.
function meetsWishes(plan, ctx) {
  for (const parent of ['mother', 'partner']) {
    const wish = ctx.people[parent]?.returnToWork;
    if (!wish) continue;
    const own = plan.segments.filter((s) => s.parent === parent);
    if (own.length === 0) continue;
    const back = nextWeekday(addDays(own.map((s) => s.to).sort().at(-1), 1));
    if (wish.earliest && back < wish.earliest) return false;
    if (wish.latest && back > wish.latest) return false;
  }
  return true;
}

// The date all the leave is to be used before. 'kindergarten': the day the child is expected to
// start in barnehage. 'limit' (or nothing): only the limit in the rules. Or a date of one's own.
export function resolveUseBy(ctx, option) {
  if (option === undefined || option === null || option === 'limit') return { mode: 'limit', date: null };
  if (option === 'kindergarten') return { mode: 'kindergarten', date: expectedKindergartenStart(ctx).date };
  if (isIsoDate(option)) return { mode: 'date', date: option };
  throw new RangeError('useBy must be "kindergarten", "limit" or a date (YYYY-MM-DD)');
}

// At most n items, evenly spaced, always keeping the first and the last.
function spread(list, n) {
  if (list.length <= n) return list;
  return Array.from({ length: n }, (_, k) => list[Math.round(k * (list.length - 1) / (n - 1))]);
}

// The candidates no other candidate beats on both pay and time, sorted from most pay to most time.
export function paretoFrontier(scored) {
  const sorted = [...scored].sort((a, b) => b.money - a.money || b.time - a.time);
  const frontier = [];
  let bestTime = -Infinity;
  for (const c of sorted) {
    if (c.time > bestTime) {
      frontier.push(c);
      bestTime = c.time;
    }
  }
  return frontier;
}

// Orders the frontier for a slider position: weight 1 = most pay, 0 = most time.
export function rank(frontier, weight) {
  const w = Math.min(1, Math.max(0, weight));
  const span = (key) => {
    const values = frontier.map((c) => c[key]);
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    return (v) => (hi === lo ? 1 : (v - lo) / (hi - lo));
  };
  const money = span('money');
  const time = span('time');
  return frontier
    .map((c, index) => ({ c, index, score: w * money(c.money) + (1 - w) * time(c.time) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((x) => x.c);
}

// Three to five clearly different plans from the frontier, each with a label.
export function selectPlans(frontier) {
  if (frontier.length === 0) return [];
  const first = frontier[0];
  const last = frontier.at(-1);
  const moneySpan = first.money - last.money || 1;
  const timeSpan = last.time - first.time || 1;
  // Position of a plan along the frontier, 0 = most pay, 1 = most time, giving both axes equal weight.
  const position = (c) => ((first.money - c.money) / moneySpan + (c.time - first.time) / timeSpan) / 2;
  const nearest = (target) => frontier.reduce((best, c) => (Math.abs(position(c) - target) < Math.abs(position(best) - target) ? c : best));
  const picks = [];
  const add = (label, c) => {
    if (!picks.some((p) => p.candidate === c || Math.abs(position(p.candidate) - position(c)) < 0.1)) picks.push({ label, candidate: c });
  };
  add('mostPay', first);
  if (frontier.length > 1) add('mostTime', last);
  add('bestBalance', rank(frontier, 0.5)[0]);
  if (!picks.some((p) => p.label === 'bestBalance')) add('bestBalance', nearest(0.5));
  add('morePay', nearest(0.25));
  add('moreTime', nearest(0.75));
  return picks.sort((a, b) => b.candidate.money - a.candidate.money).map((p) => ({ label: p.label, ...p.candidate }));
}

// options: { rankBy?: 'gross' | 'net', equalSharing?: boolean, partnerSharedWeeks?: integer, rates?: ['full'] | ['reduced'] | ['full', 'reduced'],
//   useBy?: 'kindergarten' | 'limit' | 'YYYY-MM-DD' }
export function optimize(ctx, options = {}) {
  const rankBy = options.rankBy === 'net' ? 'estimatedNet' : 'gross';

  // Every candidate is measured over the same whole years: the context's planning window.
  const { years, window } = ctx;

  const useBy = ctx.case === 'unsupported' ? { mode: 'limit', date: null } : resolveUseBy(ctx, options.useBy);
  // The earliest last day of leave among the plans that only the use-by date ruled out.
  let earliestEnd = null;
  const stats = { tried: 0, built: 0, valid: 0 };
  // Households outside the supported rules (two fathers, early dates) get no plan at all.
  if (ctx.case === 'unsupported') {
    return { case: ctx.case, rankBy: options.rankBy === 'net' ? 'net' : 'gross', years, window, stats: { ...stats, frontier: 0, plans: 0 }, frontier: [], plans: [], picks: [], warnings: [...ctx.entitlement.warnings], useBy };
  }
  const seen = new Set();
  const evaluate = (recipe) => {
    stats.tried += 1;
    const plan = buildPlan(ctx, recipe);
    if (!plan) return null;
    const key = JSON.stringify(plan);
    if (seen.has(key)) return null;
    seen.add(key);
    stats.built += 1;
    if (!meetsWishes(plan, ctx) || !validatePlan(plan, ctx).ok) return null;
    if (useBy.date) {
      const end = plan.segments.map((s) => s.to).sort().at(-1);
      if (end && end >= useBy.date) {
        if (!earliestEnd || end < earliestEnd) earliestEnd = end;
        return null;
      }
    }
    stats.valid += 1;
    const pay = computePay(plan, ctx, years);
    const daysOff = countDaysOff(plan, ctx, window);
    // Time at home because of the plan. Public holidays outside a parent's leave are the same
    // for every plan and are left out; those inside the leave count.
    return { recipe, plan, money: pay[rankBy], time: daysOff.planDays, pay, daysOff };
  };

  const kase = ctx.case;
  const mother = ctx.people.mother;
  const partner = ctx.people.partner;
  const motherLeave = mother && ['bothEntitled', 'onlyMother', 'soleMother'].includes(kase);
  const partnerLeave = partner && ['bothEntitled', 'solePartner', 'onlyPartner'].includes(kase);
  const exactShared = options.partnerSharedWeeks !== undefined && options.partnerSharedWeeks !== null;
  if (exactShared && !(Number.isInteger(options.partnerSharedWeeks) && options.partnerSharedWeeks >= 0 && options.partnerSharedWeeks <= 60)) {
    throw new RangeError('partnerSharedWeeks must be a whole number of weeks from 0 to 60');
  }
  const splitChoices = options.equalSharing ? [0.5] : SHARED_SPLITS;
  const splits = kase === 'bothEntitled' ? (exactShared ? [null] : splitChoices) : [1];
  const exactSplit = exactShared && kase === 'bothEntitled' ? { partnerSharedWeeks: options.partnerSharedWeeks } : {};
  const motherGrades = motherLeave ? gradeOptions(mother) : [100];
  const partnerGrades = partnerLeave ? gradeOptions(partner) : [100];
  const around = partner && ctx.isBirth ? AROUND_BIRTH : ['none'];
  // Holiday next to the leave adds days at home without lowering pay, so a plan without it is
  // always beaten by the same plan with it. Leaving it out is only tried when a parent has said
  // when they want to be back at work, because then the shorter plan may be the only one that fits.
  // A use-by date is such a wish too.
  const anyWish = Boolean(mother?.returnToWork || partner?.returnToWork || useBy.date);
  const holidayChoices = (parent) => {
    // This year's days plus any brought along from last year.
    const allowance = holidayAllowance(ctx, parent) + holidayCarriedOver(ctx, parent);
    if (allowance < 1) return [0];
    return anyWish ? [allowance, 0] : [allowance];
  };
  const motherHolidays = motherLeave ? holidayChoices('mother') : [0];
  const partnerHolidays = partnerLeave ? holidayChoices('partner') : [0];

  // Pausing the benefit on public holidays keeps the pay and moves a benefit day to the end, so
  // a plan with it beats the same plan without it. As with holiday, the plain variant is only
  // tried when a return-to-work wish may rule the longer plan out.
  const canPause = [mother, partner].some((p) => p?.paidOnPublicHolidays === true);
  const pauseChoices = canPause ? (anyWish ? [true, false] : [true]) : [false];
  const rates = ['full', 'reduced'].filter((r) => (options.rates ?? ['full', 'reduced']).includes(r));

  // Stage 1: everything except unpaid leave, apart from what a parent has asked for exactly.
  const motherUnpaid = motherLeave ? unpaidOptions(mother) : { weeks: [0], first: 0 };
  const partnerUnpaid = partnerLeave ? unpaidOptions(partner) : { weeks: [0], first: 0 };
  const unpaidPlaces = {
    ...(motherUnpaid.after === undefined ? {} : { motherUnpaidAfter: motherUnpaid.after }),
    ...(partnerUnpaid.after === undefined ? {} : { partnerUnpaidAfter: partnerUnpaid.after }),
  };
  const core = [];
  for (const pausePublicHolidays of pauseChoices) for (const rate of rates) {
    for (const motherShare of splits) {
      for (const motherGrade of motherGrades) {
        for (const partnerGrade of partnerGrades) {
          for (const aroundBirth of around) {
            for (const motherHoliday of motherHolidays) {
              for (const partnerHoliday of partnerHolidays) {
                const c = evaluate({ rate, motherShare, ...exactSplit, motherGrade, partnerGrade, aroundBirth, motherHoliday, partnerHoliday, motherUnpaidWeeks: motherUnpaid.first, partnerUnpaidWeeks: partnerUnpaid.first, ...unpaidPlaces, pausePublicHolidays });
                if (c) core.push(c);
              }
            }
          }
        }
      }
    }
  }

  // Stage 2: unpaid leave trades pay for time. It is only added to plans that are already on
  // the frontier; adding it to a dominated plan would not make that plan better.
  const all = [...core];
  for (const base of spread(paretoFrontier(core), 12)) {
    for (const motherUnpaidWeeks of motherUnpaid.weeks) {
      for (const partnerUnpaidWeeks of partnerUnpaid.weeks) {
        if (motherUnpaidWeeks === motherUnpaid.first && partnerUnpaidWeeks === partnerUnpaid.first) continue;
        const c = evaluate({ ...base.recipe, motherUnpaidWeeks, partnerUnpaidWeeks });
        if (c) all.push(c);
      }
    }
  }

  // Stage 3: the same plans with the parents at home together. Only the household's own choices
  // are kept; the overlap changes when each parent is at home, not what they asked for.
  if (kase === 'bothEntitled') {
    const unpaidTogether = !mother.unpaidLeave && !partner.unpaidLeave;
    for (const base of spread(paretoFrontier(all), 12)) {
      const variants = [{ ...base.recipe, together: 'handover' }, { ...base.recipe, together: 'simultaneous' }];
      if (unpaidTogether) {
        for (const weeks of UNPAID_TOGETHER_WEEKS) variants.push({ ...base.recipe, together: 'unpaidEnd', motherUnpaidWeeks: 0, partnerUnpaidWeeks: weeks });
      }
      for (const recipe of variants) {
        const c = evaluate(recipe);
        if (c) all.push(c);
      }
    }
  }

  const frontier = paretoFrontier(all);
  // What the household would earn over the same years with no leave at all.
  const baseline = computePay({ rate: 'full', segments: [] }, ctx, years);
  const working = baseline[rankBy] - (baseline.totals.engangsstonad ?? 0);
  const picks = selectPlans(frontier);
  // The plan with the most weekdays with both parents at home, if it gives more of them than
  // the plans already picked. It sits after the frontier, so the slider is not affected.
  const plans = [...frontier];
  const both = (c) => c.daysOff.daysWithBothHome;
  const mostTogether = all.reduce((best, c) => (!best || both(c) > both(best) || (both(c) === both(best) && (c.money > best.money || (c.money === best.money && c.time > best.time))) ? c : best), null);
  if (mostTogether && both(mostTogether) >= Math.max(0, ...picks.map(both)) + 1) {
    if (!plans.includes(mostTogether)) plans.push(mostTogether);
    picks.push({ label: 'mostTogether', ...mostTogether });
  }
  for (const c of plans) c.costVersusWorking = Math.round(working - (c.money - (c.pay.totals.kontantstotte + c.pay.totals.engangsstonad)));
  for (const p of picks) p.costVersusWorking = plans.find((c) => c.recipe === p.recipe).costVersusWorking;

  return {
    case: kase,
    rankBy: options.rankBy === 'net' ? 'net' : 'gross',
    years,
    window,
    stats: { ...stats, frontier: frontier.length, plans: plans.length },
    frontier,
    plans,
    picks,
    warnings: [...ctx.entitlement.warnings, ...ctx.quota.full.warnings],
    // earliest: when no plan fits, the first date all the leave of some plan would be used before.
    useBy: { ...useBy, ...(plans.length === 0 && earliestEnd ? { earliest: addDays(earliestEnd, 1) } : {}) },
  };
}
