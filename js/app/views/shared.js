// Pieces used by both the results view and the plan view.
import { h } from '../dom.js';
import { t, language } from '../i18n.js';
import { state } from '../store.js';
import { toHousehold, isComplete, optionsFor, withExamples } from '../model.js';
import { leavePeriod, periodFigures } from '../period.js';
import { compute, loadEngine, packOf } from '../engine.js';
import { numberTable } from '../components/data-table.js';
import { date, num, kr, signedNum, currencySymbol, weeks } from '../format.js';
import { NAV_APPLY_URL } from '../config.js';
import { notice, linkButton, amount } from '../components/controls.js';
import { daysBetween } from '../../engine/core/dates.js';

// The same years with everyone in ordinary work and no leave: what the plans are measured against.
const baselines = new WeakMap();
export function workingBaseline(ctx, years = ctx.years) {
  if (!baselines.has(ctx)) baselines.set(ctx, new Map());
  const cache = baselines.get(ctx);
  const key = `${years.fromYear}-${years.toYear}`;
  if (!cache.has(key)) cache.set(key, packOf(ctx).computePay({ rate: 'full', segments: [] }, ctx, years));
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
  if (shown.get(plan)?.key !== key) shown.set(plan, { key, pay: packOf(ctx).computePay(plan, ctx, years) });
  return shown.get(plan).pay;
}

const dated = new WeakMap();
export function datesOver(plan, ctx, years) {
  const key = `${years.fromYear}-${years.toYear}`;
  if (dated.get(plan)?.key !== key) dated.set(plan, { key, rows: packOf(ctx).incomeDates(plan, ctx, years) });
  return dated.get(plan).rows;
}

// Each parent's ordinary salary for a year, before tax and estimated after tax.
export function ordinarySalary(ctx) {
  return Object.entries(ctx.people).filter(([, person]) => person).map(([parent, person]) => {
    const basis = ctx.basisFor(parent, packOf(ctx).defaultStartDate(ctx.household, person));
    const tax = packOf(ctx).estimateTax(basis.usualIncome, { year: Number(ctx.arrival.slice(0, 4)), selfEmployedOnly: basis.selfEmployedOnly, taxZone: ctx.household.taxZone }, ctx.rules);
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
    const grant = (from) => (ctx.arrival.startsWith(`${year}-`) ? from.totals.engangsstonad : 0);
    const taxFree = pay.monthly.filter((m) => m.month.startsWith(`${year}-`)).reduce((n, m) => n + m.kontantstotte, 0) + grant(pay);
    rows.push({ year, gross: sum(pay, 'gross') + taxFree, net: sum(pay, 'estimatedNet') + taxFree, taxFree, workingGross: sum(base, 'gross') + grant(base), workingNet: sum(base, 'estimatedNet') + grant(base) });
  }
  return rows;
}
// A plan's yearly average before and after tax, comparable with the yearly incomes entered, and
// the same for ordinary work without leave.
export function yearlyMoney(pay, ctx) {
  const base = workingBaseline(ctx, pay.years);
  const n = pay.years.toYear - pay.years.fromYear + 1;
  return { gross: pay.gross / n, net: pay.estimatedNet / n, workingGross: (base.gross - base.totals.engangsstonad) / n, workingNet: (base.estimatedNet - base.totals.engangsstonad) / n };
}
export const monthsIn = (pay) => (pay.years.toYear - pay.years.fromYear + 1) * 12;
// What a plan pays after tax compared with ordinary work: the total of the yearly differences.
export function netDifference(pay, ctx) {
  return incomeByYear(pay, ctx).reduce((sum, y) => sum + y.net - y.workingNet, 0);
}
// The day the child starts in barnehage: the date chosen on the plan page, else the expected one.
// A chosen date is dropped when the answers behind the expected date change.
export function kindergartenStart(ctx) {
  const expected = packOf(ctx).expectedKindergartenStart(ctx);
  const own = state.kindergarten;
  return own && own.expected === expected.date && canStartOn(own.date, ctx) ? { date: own.date, basis: 'chosen', refs: [], expected } : { ...expected, expected };
}
export const canStartOn = (day, ctx) => ctx.cal.idx(day) > ctx.cal.idx(ctx.arrival);

// The income from the birth or takeover until the child starts in barnehage, for a plan and for
// ordinary work without leave.
const between = new WeakMap();
export function incomeUntilKindergarten(plan, ctx, until = kindergartenStart(ctx).date) {
  if (between.get(plan)?.until !== until) {
    between.set(plan, { until, pay: packOf(ctx).incomeBetween(plan, ctx, ctx.arrival, until), working: packOf(ctx).incomeBetween({ rate: 'full', segments: [] }, ctx, ctx.arrival, until) });
  }
  return between.get(plan);
}

// The money of a plan as one table. Rows with a period show its dates under the label.
export function moneyTable(plan, pay, ctx, caption) {
  const year = yearlyMoney(pay, ctx);
  const base = workingBaseline(ctx, pay.years);
  const until = incomeUntilKindergarten(plan, ctx).pay;
  const spans = Object.entries(packOf(ctx).benefitSpans(datesOver(plan, ctx, pay.years), ctx));
  const label = (text, from, to, breaks) => ({ text, sub: t(breaks ? 'dates.spanBreaks' : 'dates.span', { from: date(from), to: date(to) }), copy: [text, from, to].join('\t') });
  const [first, last] = [`${pay.years.fromYear}-01-01`, `${pay.years.toYear}-12-31`];
  return numberTable({
    caption,
    head: [{ text: currencySymbol(), copy: [currencySymbol(), t('timeline.col.from'), t('timeline.col.to')].join('\t') }, t('plan.beforeTax'), t('plan.afterTax')],
    strong: (row) => row.main,
    groups: [[
      Object.assign([label(t('money.perYear'), first, last), num(year.gross), num(year.net)], { main: true }),
      [label(t('money.working'), first, last), num(year.workingGross), num(year.workingNet)],
      [label(t('money.perMonth'), first, last), num(year.gross / 12), num(year.net / 12)],
      [label(t('money.difference'), first, last), signedNum(pay.gross - base.gross), signedNum(netDifference(pay, ctx))],
      Object.assign([label(t(ctx.isBirth ? 'until.title.birth' : 'until.title.adoption'), until.from, until.to), num(until.gross), num(until.net)], { main: true }),
      ...spans.map(([parent, s]) => [label(t('money.benefit', { role: t(`role.${ctx.people[parent].role}`) }), s.from, s.to, s.breaks), num(s.amount), '–']),
    ]],
  });
}
// The leave period of a calculation: every plan it suggests, and any plan given as well, are
// measured over the same dates.
export const periodFor = ({ ctx, result }, extra = []) => leavePeriod([...result.plans.map((c) => c.plan), ...extra], ctx, result.useBy);
export { periodFigures };
// A share as whole per cent, "92".
export const percentOf = (share) => (share === null ? '–' : num(share * 100));
// The headline of a plan: its income in the leave period as a share of ordinary work.
export function shareHeadline(figures) {
  return [
    h('div', { class: 'money-pair', dataset: { share: '' } },
      h('div', { class: 'stat' }, h('span', { class: 'label' }, t('period.share')), amount(percentOf(figures.shareOfNormalNet), '%', 'hero'))),
    h('p', { class: 'small muted', dataset: { share: 'kroner' } }, t('period.inKroner', { net: kr(figures.net), working: kr(figures.workingNet) })),
  ];
}
// Whole weeks, for the planner and the lists of plans: the exact days are on the timeline and in
// the details.
export const wholeWeeks = (days) => weeks(Math.round(days / 5) * 5);
// A plan in one line: "92 % av lønnen · 54 uker", and with two parents who are at home at the
// same time for a week or more, " · 6 uker samtidig".
export function planLine(figures, daysOff, twoParents) {
  const whole = wholeWeeks;
  const both = daysOff.daysWithBothHome ?? 0;
  return t('chip.line', { share: percentOf(figures.shareOfNormalNet), weeks: whole(daysOff.planDays) })
    + (twoParents && both >= 2.5 ? t('chip.together', { weeks: whole(both) }) : '');
}
// What the dates of the period are, in words.
export const periodText = (period, useBy) => t(useBy?.date ? 'period.dates.useBy' : 'period.dates.limit', { from: date(period.from), to: date(period.to) });

// Weeks from the birth or takeover to the last day the benefit can be taken.
export const windowWeeks = (ctx, latestUseDate) => Math.round((daysBetween(ctx.arrival, latestUseDate) + 1) / 7);

export async function currentComputation() {
  // Until the date and the incomes are given, the plans are for the example values.
  const a = withExamples(state.answers, new Date().toISOString().slice(0, 10));
  if (!isComplete(a)) return null;
  return compute(toHousehold(a), optionsFor(a));
}

export async function ruleLabeller() {
  const { byId } = await loadEngine();
  return (ruleId) => { const label = byId.get(ruleId)?.label; return label?.[language()] ?? label?.en ?? ruleId; };
}

export const notNavNotice = () => notice('', h('p', {}, t('notice.notNav'), ' ', h('a', { href: NAV_APPLY_URL, target: '_blank', rel: 'noopener noreferrer' }, t('notice.navLink'))));

export const needsAnswers = () => h('div', { class: 'card' }, h('p', {}, t('plans.needsAnswers')), linkButton(t('plans.toQuestions'), '#/planner', 'primary'));

// Weekdays at home through the plan, the same measure the optimizer ranks on.
export const daysAtHome = (daysOff) => daysOff.planDays;
export const parentDaysAtHome = (p) => Math.round((p.total - p.publicHolidays + p.publicHolidaysInLeave) * 100) / 100;

// Who a part of the period belongs to.
export const ownerLabel = (owner, ctx) => (owner === 'either' ? t('owner.either') : t(`role.${owner === 'mother' ? 'mother' : ctx.people.partner.role}`));
