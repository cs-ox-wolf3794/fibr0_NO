// Changing a plan by hand. Every function returns a new plan and leaves the one given alone.
// None of them checks the rules: the result goes through validatePlan like any other plan.
//
// The functions work on periods: the plan's segments, with benefit segments that are only apart
// because of a public-holiday pause joined into one. A period is named by its index in
// toPeriods(plan, ctx), which is the same before and after moving its dates.

import { SEGMENT_TYPES, pausedPublicHolidays, splitAtPublicHolidays, segmentWeekdays } from './plan.js';
import { validatePlan } from './validate.js';
import { addDays, weekday } from '../core/dates.js';

const { benefit } = SEGMENT_TYPES;
const isWeekday = (d) => weekday(d) <= 5;

// The weekday `steps` weekdays from `date` (which may itself be a weekend day).
export function moveWeekdays(date, steps) {
  let d = date;
  const dir = steps < 0 ? -1 : 1;
  for (let left = Math.abs(steps); left > 0;) {
    d = addDays(d, dir);
    if (isWeekday(d)) left -= 1;
  }
  return d;
}
// The nearest weekday: forwards for a first day, backwards for a last day.
export function snapToWeekday(date, edge) {
  let d = date;
  while (!isWeekday(d)) d = addDays(d, edge === 'from' ? 1 : -1);
  return d;
}
// Weekdays from a up to and including b; negative when b is before a.
function weekdaysBetween(a, b) {
  if (b < a) return -weekdaysBetween(addDays(b, 1), addDays(a, -1));
  let n = 0;
  for (let d = a; d <= b; d = addDays(d, 1)) if (isWeekday(d)) n += 1;
  return n;
}
const weekdaysIn = (p) => weekdaysBetween(p.from, p.to);

// The periods of a plan, in the order of its segments. `paused` marks a benefit period that
// pauses on the public holidays inside it.
export function toPeriods(plan, ctx) {
  const joins = new Map(); // later segment -> the segment before the pause
  for (const list of Object.values(pausedPublicHolidays(plan, ctx))) {
    for (const p of list) {
      if (p.after.bucket === p.before.bucket && p.after.benefitPercent === p.before.benefitPercent) joins.set(p.before, p.after);
    }
  }
  const byFirst = new Map();
  const out = [];
  for (const seg of [...plan.segments].sort((a, b) => a.from.localeCompare(b.from))) {
    const previous = joins.get(seg);
    const period = previous && byFirst.get(previous);
    if (period) {
      period.to = seg.to;
      period.paused = true;
      byFirst.set(seg, period);
    } else {
      const fresh = { ...seg, paused: false, order: plan.segments.indexOf(seg) };
      byFirst.set(seg, fresh);
      out.push(fresh);
    }
  }
  return out.sort((a, b) => a.order - b.order).map(({ order, ...period }) => period);
}

// The plan with these periods.
export function fromPeriods(periods, plan, ctx) {
  const segments = periods.flatMap(({ paused, ...seg }) => (paused ? splitAtPublicHolidays(seg, ctx) : [seg]));
  return { rate: plan.rate, segments, ...(plan.kontantstotteMonths ? { kontantstotteMonths: plan.kontantstotteMonths } : {}) };
}

const copy = (periods) => periods.map((p) => ({ ...p }));
// Moves every period of the parent that starts after `after` by a number of weekdays.
function shiftLater(periods, parent, after, steps, skip) {
  if (!steps) return;
  for (const p of periods) {
    if (p === skip || p.parent !== parent || p.from <= after) continue;
    const length = weekdaysIn(p);
    p.from = moveWeekdays(snapToWeekday(p.from, 'from'), steps);
    p.to = moveWeekdays(p.from, length - 1);
  }
}
const change = (plan, ctx, fn) => {
  const periods = copy(toPeriods(plan, ctx));
  const result = fn(periods);
  return result === false ? plan : fromPeriods(result ?? periods, plan, ctx);
};

// Moves the first ('from') or last ('to') day of a period. With reflow, moving the last day
// moves the parent's later periods by the same number of weekdays.
export function moveEdge(plan, index, edge, date, ctx, { reflow = false } = {}) {
  return change(plan, ctx, (periods) => {
    const p = periods[index];
    const next = snapToWeekday(date, edge);
    if (!p || (edge === 'from' ? next > p.to : next < p.from)) return false;
    const before = p.to;
    p[edge] = next;
    if (reflow && edge === 'to') shiftLater(periods, p.parent, before, weekdaysBetween(addDays(before, 1), next), p);
    return undefined;
  });
}

// Work beside the benefit in one period: the benefit is paid at 100 − percent, and the period
// becomes as long as it takes to use the same number of benefit days.
export function setWorkPercent(plan, index, percent, ctx, { reflow = true } = {}) {
  return change(plan, ctx, (periods) => {
    const p = periods[index];
    if (!p || p.type !== benefit || !(percent >= 0 && percent < 100)) return false;
    const used = weekdaysIn(p) * (p.benefitPercent / 100);
    const benefitPercent = Math.round((100 - percent) * 100) / 100;
    const length = Math.max(1, Math.round(used / (benefitPercent / 100)));
    const before = p.to;
    p.benefitPercent = benefitPercent;
    p.to = moveWeekdays(snapToWeekday(p.from, 'from'), length - 1);
    if (reflow) shiftLater(periods, p.parent, before, weekdaysBetween(addDays(before, 1), p.to), p);
    return undefined;
  });
}

// Splits a period in two; `date` becomes the first day of the second part, which comes right
// after the first in the list.
export function splitSegment(plan, index, date, ctx) {
  return change(plan, ctx, (periods) => {
    const p = periods[index];
    const first = snapToWeekday(date, 'from');
    if (!p || first <= p.from || first > p.to) return false;
    const second = { ...p, from: first };
    p.to = moveWeekdays(first, -1);
    periods.splice(index + 1, 0, second);
    return undefined;
  });
}

// Removes a period. With reflow the parent's later periods move up to close the gap.
export function removeSegment(plan, index, ctx, { reflow = false } = {}) {
  return change(plan, ctx, (periods) => {
    const [p] = periods.splice(index, 1);
    if (!p) return false;
    if (reflow) shiftLater(periods, p.parent, p.from, -weekdaysIn(p));
    return undefined;
  });
}

// Adds a period of `weeks` weeks from `from`, last in the list. With reflow, a period of the
// same parent that it lands in is split there, and the parent's later periods move back.
export function insertSegment(plan, { parent, type, from, weeks, bucket, benefitPercent = 100 }, ctx, { reflow = false } = {}) {
  return change(plan, ctx, (periods) => {
    const days = Math.round(weeks * 5);
    if (!(days >= 1) || !Object.values(SEGMENT_TYPES).includes(type) || (type === benefit && !bucket)) return false;
    const first = snapToWeekday(from, 'from');
    if (reflow) {
      const inside = periods.findIndex((p) => p.parent === parent && p.from < first && p.to >= first);
      if (inside >= 0) {
        const second = { ...periods[inside], from: first };
        periods[inside].to = moveWeekdays(first, -1);
        periods.splice(inside + 1, 0, second);
      }
      shiftLater(periods, parent, addDays(first, -1), days);
    }
    periods.push({ parent, type, from: first, to: moveWeekdays(first, days - 1), ...(type === benefit ? { bucket, benefitPercent } : {}), paused: false });
    return undefined;
  });
}

// The valid plan nearest to `plan` on the way back to `lastValid`: every date that differs moves
// one weekday at a time towards where it was, until the rules are met. When the two plans do not
// have the same periods, or nothing on the way is valid, the answer is `lastValid` itself.
export function nearestValid(plan, lastValid, ctx, maxSteps = 400) {
  if (validatePlan(plan, ctx).ok) return plan;
  const now = copy(toPeriods(plan, ctx));
  const goal = toPeriods(lastValid, ctx);
  const same = now.length === goal.length && now.every((p, i) => p.parent === goal[i].parent && p.type === goal[i].type && p.bucket === goal[i].bucket && p.benefitPercent === goal[i].benefitPercent);
  if (!same) return lastValid;
  for (let step = 0; step < maxSteps; step += 1) {
    let moved = false;
    now.forEach((p, i) => {
      for (const edge of ['from', 'to']) {
        if (p[edge] === goal[i][edge]) continue;
        const next = moveWeekdays(p[edge], p[edge] < goal[i][edge] ? 1 : -1);
        // Stepping over a weekend may pass the goal.
        p[edge] = (p[edge] < goal[i][edge]) === (next < goal[i][edge]) || next === goal[i][edge] ? next : goal[i][edge];
        moved = true;
      }
    });
    if (!moved) break;
    if (now.every((p) => p.from <= p.to)) {
      const candidate = fromPeriods(now, plan, ctx);
      if (validatePlan(candidate, ctx).ok) return candidate;
    }
  }
  return lastValid;
}

// Weeks and weekdays of a period, and for a benefit period the benefit days it uses.
export function periodLength(period, ctx) {
  const weekdays = segmentWeekdays(period, ctx.cal);
  return { weekdays, weeks: weekdays / 5, benefitDays: period.type === benefit ? weekdays * (period.benefitPercent / 100) : 0 };
}
