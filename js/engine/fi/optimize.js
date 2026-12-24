// The Finnish optimizer: builds candidate plans from a handful of choices, keeps the ones the
// validator accepts, scores each on household pay and on days at home, and returns the best
// trade-offs. Same approach and result shape as the Norwegian optimizer (frontier, rank, picks).
//
// The choices (levers):
//   transfer       days moved between the parents' shares, up to the transferable limit
//                  (perhevapaat.transferableDays)
//   grade          full or partial allowance when the parent has a part-time agreement
//                  (perhevapaat.partialParentalAllowance)
//   aroundBirth    the other parent takes days of their own share together with the birthing
//                  parent right after the birth, up to the simultaneous limit (perhevapaat.simultaneousDays)
//   pregnancyStart raskausraha from the earliest or the latest start (perhevapaat.pregnancyAllowanceStartWindow)
//   holiday        annual leave straight after the allowance (holidays.annualLeaveAccrual)
//   careLeave      unpaid hoitovapaa after the allowance, with kotihoidon tuki for the whole months
//                  it covers, instead of an earlier start in early childhood education
// The employer's pay during leave (employerPaidDays) is what the household stated and applies to
// every plan. Every candidate passes through validatePlan, so nothing here breaks a rule.

import { SEGMENT_TYPES, PLAN_PARENTS } from './plan.js';
import { validatePlan, holidayAllowance, holidayCarriedOver, homeCareWindow } from './validate.js';
import { computePay } from './pay.js';
import { countDaysOff } from './daysoff.js';
import { incomeOf } from './household.js';
import { addMonths, lastDayOfMonth, monthOf } from './days.js';
import { addDays, weekday } from '../core/dates.js';

const { benefit, holiday, careLeave } = SEGMENT_TYPES;

const TRANSFERS = [-1, -0.5, 0, 0.5, 1]; // share of the transferable days moved to the mother (+) or partner (-)
const CARE_MONTHS = [3, 6, 12, 'max'];

const nextWorkday = (date) => {
  let d = date;
  while (weekday(d) > 5) d = addDays(d, 1);
  return d;
};

// One parent's sequence of segments, laid end to end on payment days from a start date.
class Lane {
  constructor(ctx, parent, start) {
    this.cal = ctx.cal;
    this.parent = parent;
    this.overflow = start < this.cal.from || start > this.cal.to;
    this.i = this.overflow ? 0 : this.cal.payFrom(this.cal.idx(start));
    this.segments = [];
  }

  get cursor() { return this.cal.dates[Math.min(this.i, this.cal.length - 1)]; }

  push(type, last, extra) {
    if (last < 0 || this.i >= this.cal.length) { this.overflow = true; return this; }
    this.segments.push({ parent: this.parent, type, ...extra, from: this.cal.dates[this.i], to: this.cal.dates[last] });
    this.i = this.cal.payFrom(last + 1);
    return this;
  }

  // `days` allowance days from a bucket; a partial day uses half a day, so it lasts twice as long.
  benefit(bucket, days, percent = 100) {
    const n = Math.floor(days * 100 / percent + 1e-9);
    if (n < 1 || this.overflow) return this;
    return this.push(benefit, this.cal.lastOfPayDays(this.i, n), { bucket, benefitPercent: percent });
  }

  holiday(days) {
    if (days < 1 || this.overflow) return this;
    return this.push(holiday, this.cal.lastOfPayDays(this.i, days));
  }

  // Child-care leave from the cursor up to and including `to`.
  careLeave(to) {
    if (this.overflow || to < this.cursor) return this;
    return this.push(careLeave, this.cal.idx(to));
  }
}

function gradeOptions(person) {
  if (person?.leavePercent !== undefined) return [person.leavePercent];
  return person?.partialAllowanceAgreed ? [100, 50] : [100];
}

// The calendar date `n` months after `date`, the day before: the end of an n-month period.
function monthsEnd(date, n) {
  const ym = addMonths(monthOf(date), n);
  const day = Math.min(Number(date.slice(8)), Number(lastDayOfMonth(ym).slice(8)));
  return addDays(`${ym}-${String(day).padStart(2, '0')}`, -1);
}

// Whole months of kotihoidon tuki the plan allows: the parent at home on every Monday to Friday
// (child-care leave, annual leave, or no work at all), no parental allowance in the month,
// before early childhood education starts, and from 2027 three years' residence (or a run that
// started before 2027).
function homeCareMonths(ctx, segments, carer) {
  const { cal } = ctx;
  const person = ctx.people[carer];
  const noWork = incomeOf(person).employee + incomeOf(person).selfEmployed === 0;
  const home = new Uint8Array(cal.length);
  for (const s of segments) {
    if (s.parent !== carer) continue;
    for (let i = cal.idx(s.from), end = cal.idx(s.to); i <= end; i += 1) home[i] = 1;
  }
  const benefits = segments.filter((s) => s.type === benefit);
  const daycare = ctx.household.barnehageStart;
  const residence = person.residenceYearsInFinland >= 3;
  const months = [];
  let legacy = false;
  for (const m of homeCareWindow(ctx).months) {
    if (daycare && m >= daycare) break;
    const first = `${m}-01`;
    const last = lastDayOfMonth(m);
    let ok = !benefits.some((s) => s.from <= last && s.to >= first);
    for (let i = cal.idx(first), end = cal.idx(last); ok && i <= end; i += 1) {
      if (cal.work[i] && !home[i] && !noWork) ok = false;
    }
    if (!ok) { legacy = false; continue; }
    legacy = m < '2027-01' || (legacy && months.at(-1) === addMonths(m, -1));
    if (!legacy && !residence) continue;
    months.push(m);
  }
  return months;
}

// Builds the plan for one combination of choices, or null when the combination makes no sense.
export function buildPlan(ctx, recipe) {
  const { transfer = 0, motherGrade = 100, partnerGrade = 100, aroundBirth = 'none', pregnancyStart = 'earliest', motherHoliday = 0, partnerHoliday = 0, careParent = null, careMonths = 0 } = recipe;
  const quota = ctx.quota.full;
  const days = Object.fromEntries(quota.buckets.map((b) => [b.id, b.days]));
  const kase = ctx.case;
  const { arrival } = ctx;
  const lanes = {};
  const lay = (parent, start) => { const lane = new Lane(ctx, parent, start); (lanes[parent] ??= []).push(lane); return lane; };
  const segments = [];

  // --- the mother (or the first parent at an adoption, or a single mother) --------------------
  let motherEnd = arrival;
  const motherLeave = ctx.people.mother && (kase === 'bothEntitled' || kase === 'soleMother');
  const moved = Math.round(Math.abs(transfer) * (quota.buckets.find((b) => b.transferableDays !== undefined)?.transferableDays ?? 0));
  const toMother = transfer > 0 ? moved : 0;
  const toPartner = transfer < 0 ? moved : 0;
  if (motherLeave) {
    let start = arrival;
    if (days.pregnancy) {
      const { earliestStart, latestStart, afterBirthStart } = ctx.marks;
      const birth = ctx.household.event.birthDate;
      let from = pregnancyStart === 'earliest' ? earliestStart : latestStart;
      if (birth && birth < from) {
        if (pregnancyStart === 'latest') return null; // born before either start: only one choice
        from = afterBirthStart;
      }
      const p = lay('mother', from).benefit('pregnancy', days.pregnancy);
      segments.push(...p.segments);
      start = p.cursor > arrival ? p.cursor : arrival;
    } else if (pregnancyStart !== 'earliest') return null;
    const lane = lay('mother', start);
    if (kase === 'bothEntitled') {
      lane.benefit('motherShare', days.motherShare - toPartner, motherGrade);
      lane.benefit('partnerShare', toMother, motherGrade);
    } else lane.benefit('soleShare', days.soleShare, motherGrade);
    lane.holiday(motherHoliday);
    segments.push(...lane.segments);
    motherEnd = lane.cursor;
  } else if (transfer || motherGrade !== 100 || motherHoliday || pregnancyStart !== 'earliest') return null;

  // --- the partner ------------------------------------------------------------------------------
  const partnerLeave = ctx.people.partner && (kase === 'bothEntitled' || kase === 'solePartner');
  let together = 0;
  if (aroundBirth === 'together') {
    if (kase !== 'bothEntitled') return null;
    together = quota.simultaneousDays;
    segments.push(...lay('partner', arrival).benefit('partnerShare', together).segments);
  }
  if (partnerLeave) {
    const lane = lay('partner', kase === 'bothEntitled' ? motherEnd : arrival);
    if (kase === 'bothEntitled') {
      lane.benefit('partnerShare', days.partnerShare - together - toMother, partnerGrade);
      lane.benefit('motherShare', toPartner, partnerGrade);
    } else lane.benefit('soleShare', days.soleShare, partnerGrade);
    lane.holiday(partnerHoliday);
    segments.push(...lane.segments);
  } else if (partnerGrade !== 100 || partnerHoliday) return null;

  // --- child-care leave with home care allowance, instead of early childhood education --------
  if (careMonths) {
    if (!ctx.people[careParent]) return null;
    const own = (lanes[careParent] ?? []).filter((l) => l.segments.length);
    const start = own.length ? own.at(-1).cursor : arrival;
    const latest = addDays(ctx.marks.thirdBirthday, -1);
    const daycare = ctx.household.barnehageStart;
    let to = careMonths === 'max' ? latest : monthsEnd(start, careMonths);
    if (daycare && `${daycare}-01` <= to) to = addDays(`${daycare}-01`, -1);
    if (to > latest) to = latest;
    const lane = lay(careParent, start);
    lane.careLeave(to);
    if (!lane.segments.length) return null;
    segments.push(...lane.segments);
  }

  if (Object.values(lanes).flat().some((l) => l.overflow)) return null;
  const plan = { rate: 'full', segments };

  // Home care allowance for the months the plan allows: to the parent on child-care leave, or
  // else to a parent without work.
  const carer = careMonths ? careParent : PLAN_PARENTS.find((p) => ctx.people[p] && incomeOf(ctx.people[p]).employee + incomeOf(ctx.people[p]).selfEmployed === 0);
  if (carer) {
    const months = homeCareMonths(ctx, segments, carer);
    if (months.length) {
      plan.kontantstotteMonths = months;
      plan.homeCareParent = carer;
    }
  }
  return plan;
}

// Hard limits the household has stated: when each parent wants to be back at work.
function meetsWishes(plan, ctx) {
  for (const parent of PLAN_PARENTS) {
    const wish = ctx.people[parent]?.returnToWork;
    if (!wish) continue;
    const own = plan.segments.filter((s) => s.parent === parent);
    if (own.length === 0) continue;
    const back = nextWorkday(addDays(own.map((s) => s.to).sort().at(-1), 1));
    if (wish.earliest && back < wish.earliest) return false;
    if (wish.latest && back > wish.latest) return false;
  }
  return true;
}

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

// options: { rankBy?: 'gross' | 'net', equalSharing?: boolean }
export function optimize(ctx, options = {}) {
  const rankBy = options.rankBy === 'net' ? 'estimatedNet' : 'gross';
  const { years, window } = ctx;
  const kase = ctx.case;
  const warnings = [...ctx.entitlement.warnings, ...(ctx.quota.full.warnings ?? [])];
  if (kase === 'unsupported') {
    return { case: kase, rankBy: options.rankBy === 'net' ? 'net' : 'gross', years, window, stats: { tried: 0, built: 0, valid: 0, frontier: 0 }, frontier: [], picks: [], warnings };
  }

  const stats = { tried: 0, built: 0, valid: 0 };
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
    stats.valid += 1;
    const pay = computePay(plan, ctx, years);
    const daysOff = countDaysOff(plan, ctx, window);
    return { recipe, plan, money: pay[rankBy], time: daysOff.planDays, pay, daysOff };
  };

  const { mother, partner } = ctx.people;
  const motherLeave = mother && (kase === 'bothEntitled' || kase === 'soleMother');
  const partnerLeave = partner && (kase === 'bothEntitled' || kase === 'solePartner');
  const transfers = kase === 'bothEntitled' && !options.equalSharing ? TRANSFERS : [0];
  const motherGrades = motherLeave ? gradeOptions(mother) : [100];
  const partnerGrades = partnerLeave ? gradeOptions(partner) : [100];
  const around = kase === 'bothEntitled' && ctx.isBirth ? ['none', 'together'] : ['none'];
  const starts = motherLeave && ctx.quota.full.buckets.some((b) => b.id === 'pregnancy') ? ['earliest', 'latest'] : ['earliest'];
  // Annual leave next to the allowance adds time without lowering pay; leaving it out is only
  // tried when a parent has said when they want to be back.
  const anyWish = Boolean(mother?.returnToWork || partner?.returnToWork);
  const holidayChoices = (parent) => {
    const allowance = holidayAllowance(ctx, parent) + holidayCarriedOver(ctx, parent);
    if (allowance < 1) return [0];
    return anyWish ? [allowance, 0] : [allowance];
  };
  const motherHolidays = motherLeave ? holidayChoices('mother') : [0];
  const partnerHolidays = partnerLeave ? holidayChoices('partner') : [0];

  // Stage 1: how the allowance is shared and taken.
  const core = [];
  for (const transfer of transfers) for (const motherGrade of motherGrades) for (const partnerGrade of partnerGrades) {
    for (const aroundBirth of around) for (const pregnancyStart of starts) {
      for (const motherHoliday of motherHolidays) for (const partnerHoliday of partnerHolidays) {
        const c = evaluate({ transfer, motherGrade, partnerGrade, aroundBirth, pregnancyStart, motherHoliday, partnerHoliday });
        if (c) core.push(c);
      }
    }
  }

  // Stage 2: child-care leave with home care allowance trades pay for time. Only added to plans
  // already on the frontier.
  const all = [...core];
  const carers = PLAN_PARENTS.filter((p) => ctx.people[p]);
  for (const base of spread(paretoFrontier(core), 12)) {
    for (const careParent of carers) for (const careMonths of CARE_MONTHS) {
      const c = evaluate({ ...base.recipe, careParent, careMonths });
      if (c) all.push(c);
    }
  }

  const frontier = paretoFrontier(all);
  const baseline = computePay({ rate: 'full', segments: [] }, ctx, years);
  const working = baseline[rankBy] - (baseline.totals.engangsstonad ?? 0);
  for (const c of frontier) c.costVersusWorking = Math.round(working - (c.money - (c.pay.totals.kontantstotte + c.pay.totals.engangsstonad)));

  return {
    case: kase,
    rankBy: options.rankBy === 'net' ? 'net' : 'gross',
    years,
    window,
    stats: { ...stats, frontier: frontier.length },
    frontier,
    picks: selectPlans(frontier),
    warnings,
  };
}
