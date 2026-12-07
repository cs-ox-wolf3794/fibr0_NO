// Pieces used by both the results view and the plan view.
import { h } from '../dom.js';
import { t, language } from '../i18n.js';
import { state } from '../store.js';
import { toHousehold, isComplete, optionsFor } from '../model.js';
import { compute, loadEngine } from '../engine.js';
import { NAV_APPLY_URL } from '../config.js';
import { notice, linkButton } from '../components/controls.js';
import { computePay } from '../../engine/pay.js';
import { daysBetween } from '../../engine/dates.js';
import { estimateTax } from '../../engine/tax.js';
import { defaultStartDate } from '../../engine/entitlement.js';

// The same years with everyone in ordinary work and no leave: what the plans are measured against.
const baselines = new WeakMap();
export function workingBaseline(ctx, years = ctx.years) {
  if (!baselines.has(ctx)) baselines.set(ctx, new Map());
  const cache = baselines.get(ctx);
  const key = `${years.fromYear}-${years.toYear}`;
  if (!cache.has(key)) cache.set(key, computePay({ rate: 'full', segments: [] }, ctx, years));
  return cache.get(key);
}

// The calendar years the amounts are shown for: from the first year any of the plans has leave
// in to the last. The optimizer works on a longer window; the years outside these are ordinary
// working years in every plan and would only make the totals larger and harder to read.
export function yearsCovering(plans, ctx) {
  let from = Number(ctx.arrival.slice(0, 4));
  let to = from;
  for (const plan of plans) {
    for (const key of [...plan.segments.flatMap((s) => [s.from, s.to]), ...(plan.kontantstotteMonths ?? [])]) {
      const year = Number(key.slice(0, 4));
      from = Math.min(from, year);
      to = Math.max(to, year);
    }
  }
  return { fromYear: Math.max(from, ctx.years.fromYear), toYear: Math.min(to, ctx.years.toYear) };
}
// A plan's pay over the shown years.
const shown = new WeakMap();
export function payOver(plan, ctx, years) {
  const key = `${years.fromYear}-${years.toYear}`;
  if (shown.get(plan)?.key !== key) shown.set(plan, { key, pay: computePay(plan, ctx, years) });
  return shown.get(plan).pay;
}

// Each parent's ordinary salary for a year, before tax and estimated after tax.
export function ordinarySalary(ctx) {
  return Object.entries(ctx.people).filter(([, person]) => person).map(([parent, person]) => {
    const basis = ctx.basisFor(parent, defaultStartDate(ctx.household, person));
    const tax = estimateTax(basis.totalIncome, { year: Number(ctx.arrival.slice(0, 4)), selfEmployedOnly: basis.selfEmployedOnly, taxZone: ctx.household.taxZone }, ctx.rules);
    return { parent, role: person.role, gross: tax.income, net: tax.net };
  });
}

// The household's income year by year under a plan, next to the same year in ordinary work.
// taxFree is kontantstøtte and engangsstønad, which are included in gross and net.
export function incomeByYear(pay, ctx) {
  const base = workingBaseline(ctx, pay.years);
  const rows = [];
  for (let year = pay.years.fromYear; year <= pay.years.toYear; year += 1) {
    const sum = (from, key) => Object.values(from.parents).reduce((n, p) => n + (p.byYear.find((y) => y.year === year)?.[key] ?? 0), 0);
    const taxFree = pay.monthly.filter((m) => m.month.startsWith(`${year}-`)).reduce((n, m) => n + m.kontantstotte, 0)
      + (ctx.arrival.startsWith(`${year}-`) ? pay.totals.engangsstonad : 0);
    rows.push({ year, gross: sum(pay, 'gross') + taxFree, net: sum(pay, 'estimatedNet') + taxFree, taxFree, workingGross: sum(base, 'gross'), workingNet: sum(base, 'estimatedNet') });
  }
  return rows;
}
export const monthsIn = (pay) => (pay.years.toYear - pay.years.fromYear + 1) * 12;
// What the leave itself costs after tax against ordinary work, leaving out the tax-free payments.
export function netCost(pay, ctx) {
  const base = workingBaseline(ctx, pay.years);
  return Math.round((base.estimatedNet - base.totals.engangsstonad) - (pay.estimatedNet - pay.totals.kontantstotte - pay.totals.engangsstonad));
}
// Weeks from the birth or takeover to the last day the benefit can be taken.
export const windowWeeks = (ctx, latestUseDate) => Math.round((daysBetween(ctx.arrival, latestUseDate) + 1) / 7);

export async function currentComputation() {
  const a = state.answers;
  if (!isComplete(a)) return null;
  return compute(toHousehold(a), optionsFor(a));
}

export async function ruleLabeller() {
  const { byId } = await loadEngine();
  return (ruleId) => byId.get(ruleId)?.label?.[language()] ?? ruleId;
}

export const notNavNotice = () => notice('', h('p', {}, t('notice.notNav'), ' ', h('a', { href: NAV_APPLY_URL, target: '_blank', rel: 'noopener noreferrer' }, t('notice.navLink'))));

export const needsAnswers = () => h('div', { class: 'card' }, h('p', {}, t('plans.needsAnswers')), linkButton(t('plans.toQuestions'), '#/start', 'primary'));

// Weekdays at home through the plan, the same measure the optimizer ranks on.
export const daysAtHome = (daysOff) => daysOff.planDays;
export const parentDaysAtHome = (p) => Math.round((p.total - p.publicHolidays + p.publicHolidaysInLeave) * 100) / 100;

// Who a part of the period belongs to.
export const ownerLabel = (owner, ctx) => (owner === 'either' ? t('owner.either') : t(`role.${owner === 'mother' ? 'mother' : ctx.people.partner.role}`));
