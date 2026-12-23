// When each part of the household's income is for, or is paid: dated rows per calendar year that
// add up to the year's income in computePay.

import { computePay } from './pay.js';
import { SEGMENT_TYPES } from './plan.js';
import { addDays } from '../core/dates.js';

const { benefit, holiday, careLeave } = SEGMENT_TYPES;
const SOURCE_ORDER = ['work', 'benefit', 'topUp', 'holiday', 'careLeave', 'navHolidayPay', 'lessHolidayPay', 'kontantstotte', 'engangsstonad'];

// Rows are { kind, parent, from, to, percent, amount }. from/to are the dates the income is for;
// holiday pay from NAV has only `to`, the date it is paid by, and less holiday pay from the
// employer has only the year it is paid in, `paidYear`. laterYear marks holiday pay that falls
// after the last year shown and is therefore counted in that year.
export function incomeDates(plan, ctx, years = ctx.years) {
  const { cal } = ctx;
  const runs = [];
  const last = {};
  const onDay = (parent, i, seg, parts) => {
    const year = cal.year[i];
    const percent = seg?.type === benefit ? seg.benefitPercent : null;
    const key = `${year}|${seg?.type ?? 'work'}|${percent}`;
    let run = last[parent];
    if (run?.key !== key) {
      run = { key, year, parent, type: seg?.type ?? null, percent, from: i, to: i, salary: 0, nav: 0, topUp: 0 };
      // The year's first and last days belong to the first and last period, also in a weekend.
      const first = last[parent]?.year !== year;
      if (first) run.fromDate = `${year}-01-01`;
      if (first && last[parent]) last[parent].toDate = `${year - 1}-12-31`;
      runs.push(run);
      last[parent] = run;
    }
    run.to = i;
    run.salary += parts.salary;
    run.nav += parts.nav;
    run.topUp += parts.topUp;
  };
  const pay = computePay(plan, ctx, years, onDay);
  for (const run of Object.values(last)) run.toDate = `${run.year}-12-31`;

  const byYear = new Map();
  for (let year = years.fromYear; year <= years.toYear; year += 1) byYear.set(year, []);
  const add = (year, row) => byYear.get(year).push({ ...row, amount: Math.round(row.amount) });

  for (const run of runs) {
    const row = { parent: run.parent, from: run.fromDate ?? cal.dates[run.from], to: run.toDate ?? cal.dates[run.to], percent: run.percent };
    if (run.type === benefit) {
      if (run.nav > 0) add(run.year, { ...row, kind: 'benefit', amount: run.nav });
      if (run.topUp > 0) add(run.year, { ...row, kind: 'topUp', amount: run.topUp });
      if (run.salary > 0) add(run.year, { ...row, kind: 'partTime', percent: Math.round((100 - run.percent) * 100) / 100, amount: run.salary });
    } else if (run.type === holiday || run.type === careLeave || run.type === null) {
      const kind = run.type === holiday ? 'holiday' : run.type === careLeave ? 'careLeave'
        : run.from === run.to && cal.red[run.from] ? 'publicHoliday' : 'work';
      if (run.salary > 0 || kind === 'careLeave') add(run.year, { ...row, kind, amount: run.salary });
    } else add(run.year, { ...row, kind: 'unpaidLeave', amount: 0 });
  }
  for (const [parent, p] of Object.entries(pay.parents)) {
    for (const { earnedYear, countedYear, fromNav, lostFromEmployer } of p.holidayPay) {
      const row = { parent, laterYear: countedYear <= earnedYear };
      if (Math.round(fromNav)) add(countedYear, { ...row, kind: 'navHolidayPay', to: `${earnedYear + 1}-05-31`, amount: fromNav });
      if (Math.round(lostFromEmployer)) add(countedYear, { ...row, kind: 'lessHolidayPay', paidYear: earnedYear + 1, amount: -lostFromEmployer });
    }
  }
  let ks = null;
  for (const m of pay.monthly) {
    if (!m.kontantstotte) { ks = null; continue; }
    const year = Number(m.month.slice(0, 4));
    const to = new Date(Date.UTC(year, Number(m.month.slice(5)), 0)).toISOString().slice(0, 10);
    if (ks && ks.year === year) { ks.row.to = to; ks.row.amount += m.kontantstotte; continue; }
    ks = { year, row: { kind: 'kontantstotte', parent: null, from: `${m.month}-01`, to, amount: m.kontantstotte } };
    byYear.get(year).push(ks.row);
  }
  if (pay.totals.engangsstonad) add(Number(ctx.arrival.slice(0, 4)), { kind: 'engangsstonad', parent: null, from: ctx.arrival, amount: pay.totals.engangsstonad });

  const start = (row) => row.from ?? row.to ?? `${row.paidYear}-06-01`;
  return [...byYear].map(([year, rows]) => ({ year, rows: rows.sort((a, b) => start(a).localeCompare(start(b))), total: rows.reduce((n, r) => n + r.amount, 0) }));
}

// Per parent: the first and last day with foreldrepenger, the sum, and whether there are breaks.
export function benefitSpans(dated, ctx) {
  const spans = {};
  for (const row of dated.flatMap((y) => y.rows)) {
    if (row.kind !== 'benefit') continue;
    const span = spans[row.parent];
    if (!span) { spans[row.parent] = { from: row.from, to: row.to, amount: row.amount, breaks: false }; continue; }
    const gap = [ctx.cal.idx(span.to) + 1, ctx.cal.idx(row.from) - 1];
    if (gap[1] >= gap[0] && ctx.cal.weekdays(...gap) > 0) span.breaks = true;
    span.to = row.to;
    span.amount += row.amount;
  }
  return spans;
}

// What the household receives from `from` up to, but not including, `until`: by source and by
// month, before and after tax. The tax of a year is spread evenly over that year's income.
// Holiday pay counts on the day NAV pays it at the latest, 31 May; the reduction in the
// employer's is taken to come in June.
export function incomeBetween(plan, ctx, from, until) {
  const { cal } = ctx;
  const years = { fromYear: ctx.years.fromYear, toYear: Math.min(Number(until.slice(0, 4)) + 1, ctx.years.toYear) };
  const parents = Object.keys(ctx.people).filter((p) => ctx.people[p]);
  const months = new Map();
  for (let m = cal.months.indexOf(from.slice(0, 7)); m >= 0 && m < cal.months.length && `${cal.months[m]}-01` < until; m += 1) {
    months.set(cal.months[m], { month: cal.months[m], parents: Object.fromEntries(parents.map((p) => [p, 0])), taxFree: 0, gross: 0, net: 0 });
  }
  const sources = {};
  const add = (date, kind, who, amount) => {
    if (!amount || date < from || date >= until) return;
    const month = months.get(date.slice(0, 7));
    if (who === 'shared') month.taxFree += amount;
    else month.parents[who] += amount;
    sources[kind] ??= { kind, shared: 0, ...Object.fromEntries(parents.map((p) => [p, 0])) };
    sources[kind][who] += amount;
  };
  const pay = computePay(plan, ctx, years, (parent, i, seg, parts) => {
    const date = cal.dates[i];
    add(date, 'benefit', parent, parts.nav);
    add(date, 'topUp', parent, parts.topUp);
    add(date, seg?.type === holiday || seg?.type === careLeave ? seg.type : 'work', parent, parts.salary);
  });
  const shareKept = {};
  for (const parent of parents) {
    const p = pay.parents[parent];
    shareKept[parent] = new Map(p.byYear.map((y) => [y.year, y.gross > 0 ? y.estimatedNet / y.gross : 1]));
    for (const { earnedYear, fromNav, lostFromEmployer } of p.holidayPay) {
      add(`${earnedYear + 1}-05-31`, 'navHolidayPay', parent, fromNav);
      add(`${earnedYear + 1}-06-30`, 'lessHolidayPay', parent, -lostFromEmployer);
    }
  }
  // Kontantstøtte is for whole months, and not for the month the child starts in barnehage.
  for (const m of pay.monthly) if (m.month < until.slice(0, 7)) add(`${m.month}-01`, 'kontantstotte', 'shared', m.kontantstotte);
  add(ctx.arrival, 'engangsstonad', 'shared', pay.totals.engangsstonad);

  for (const entry of months.values()) {
    const year = Number(entry.month.slice(0, 4));
    entry.gross = entry.taxFree;
    entry.net = entry.taxFree;
    for (const parent of parents) {
      entry.gross += entry.parents[parent];
      entry.net += entry.parents[parent] * shareKept[parent].get(year);
    }
  }
  const list = [...months.values()];
  const sum = (value) => list.reduce((n, m) => n + value(m), 0);
  return {
    from, until, to: addDays(until, -1), parents,
    sources: SOURCE_ORDER.filter((kind) => sources[kind]).map((kind) => sources[kind]),
    months: list,
    byParent: Object.fromEntries(parents.map((p) => [p, { gross: sum((m) => m.parents[p]), net: sum((m) => m.parents[p] * shareKept[p].get(Number(m.month.slice(0, 4)))) }])),
    taxFree: sum((m) => m.taxFree),
    gross: sum((m) => m.gross),
    net: sum((m) => m.net),
  };
}