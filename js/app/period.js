// The leave period: the dates the plans are shown and paid over, and a plan's income in it as a
// share of what the household would have had in ordinary work over the same dates. No DOM.
import { countryPack, countryOf } from '../engine/countries.js';
import { addDays } from '../engine/core/dates.js';

const packOf = (ctx) => countryPack(countryOf(ctx.household));
const EMPTY = { rate: 'full', segments: [] };

// { from, until }: from the first day of leave in any of the plans (never later than the day the
// child arrives) up to, but not including, the use-by date. Without a use-by date, up to the day
// after the last day of leave in any of the plans.
export function leavePeriod(plans, ctx, useBy) {
  const starts = plans.flatMap((plan) => plan.segments.map((s) => s.from));
  const ends = plans.flatMap((plan) => plan.segments.map((s) => s.to));
  const from = [ctx.arrival, ...starts].sort()[0];
  const lastEnd = [ctx.arrival, ...ends].sort().at(-1);
  const wanted = useBy?.date && useBy.date > lastEnd ? useBy.date : addDays(lastEnd, 1);
  const until = wanted > ctx.window.to ? ctx.window.to : wanted;
  return { from, until, to: addDays(until, -1) };
}

const cache = new WeakMap();
function between(plan, ctx, period) {
  const key = `${period.from}|${period.until}`;
  if (!cache.has(ctx)) cache.set(ctx, new WeakMap());
  const byPlan = cache.get(ctx);
  if (byPlan.get(plan)?.key !== key) byPlan.set(plan, { key, value: packOf(ctx).incomeBetween(plan, ctx, period.from, period.until) });
  return byPlan.get(plan).value;
}

// A plan's income in the period next to ordinary work. shareOfNormalNet is 1 when the plan pays
// the same after estimated tax as working throughout.
export function periodFigures(plan, ctx, period) {
  const pay = between(plan, ctx, period);
  const working = between(EMPTY, ctx, period);
  const share = (a, b) => (b > 0 ? a / b : null);
  return {
    period, pay, working,
    net: pay.net, gross: pay.gross, workingNet: working.net, workingGross: working.gross,
    shareOfNormalNet: share(pay.net, working.net), shareOfNormalGross: share(pay.gross, working.gross),
    lastLeaveDay: plan.segments.map((s) => s.to).sort().at(-1) ?? null,
  };
}
