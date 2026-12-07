// Household income per month as stacked columns. The four series are the same in every plan
// and keep their colours. A readout under the chart shows the month under the pointer or the
// arrow keys, and the same figures are available as a table.
import { h } from '../dom.js';
import { t } from '../i18n.js';
import { kr, num, thousands, month as formatMonth, monthLong } from '../format.js';

export const SERIES = ['employer', 'nav', 'topUp', 'kontantstotte'];

function monthFigures(entry) {
  const sum = (key) => (entry.mother?.[key] ?? 0) + (entry.partner?.[key] ?? 0);
  return {
    employer: sum('salary') + sum('holiday') + sum('careLeave'),
    nav: sum('navBenefit'),
    topUp: sum('employerTopUp'),
    kontantstotte: entry.kontantstotte ?? 0,
  };
}

const niceMax = (value) => {
  const step = 10 ** Math.floor(Math.log10(Math.max(value, 1)));
  return [1, 2, 2.5, 5, 10].map((m) => m * step).find((m) => m >= value);
};

// monthly: entries from computePay; from/to: 'YYYY-MM' range to show.
export function incomeChart(monthly, from, to) {
  const rows = monthly.filter((m) => m.month >= from && m.month <= to).map((m) => ({ month: m.month, ...monthFigures(m) }));
  const used = SERIES.filter((s) => rows.some((r) => r[s] > 0));
  const totalOf = (r) => SERIES.reduce((sum, s) => sum + r[s], 0);
  const max = niceMax(Math.max(...rows.map(totalOf)));
  const describe = (r) => `${monthLong(r.month)}: ${used.filter((s) => r[s] > 0).map((s) => `${t(`series.${s}`)} ${kr(r[s])}`).join(' · ')} · ${t('chart.total')} ${kr(totalOf(r))}`;

  const readout = h('p', { class: 'chart-readout', 'aria-live': 'polite' }, t('chart.readoutHint'));
  const cols = rows.map((r) => h('div', { class: 'chart-col' },
    used.filter((s) => r[s] > 0).map((s) => h('i', { class: `s${SERIES.indexOf(s) + 1}`, style: { height: `${r[s] / max * 100}%` } }))));
  let active = -1;
  const show = (index) => {
    if (active >= 0) cols[active].classList.remove('active');
    active = Math.max(0, Math.min(rows.length - 1, index));
    cols[active].classList.add('active');
    readout.textContent = describe(rows[active]);
  };
  cols.forEach((col, index) => col.addEventListener('pointerenter', () => show(index)));

  // About five month labels, at a step of 1, 3, 6 or 12 months, so they never run into each other.
  const every = [1, 3, 6, 12].find((step) => rows.length / step <= 5) ?? 12;
  const plot = h('div', { class: 'chart-plot', tabindex: 0, role: 'group', 'aria-label': t('chart.label'),
    onKeydown: (event) => {
      const step = { ArrowLeft: -1, ArrowRight: 1, Home: -Infinity, End: Infinity }[event.key];
      if (!step) return;
      event.preventDefault();
      show(step === -Infinity ? 0 : step === Infinity ? rows.length - 1 : active + step);
    },
    onFocus: () => { if (active < 0) show(0); },
  },
  [0.25, 0.5, 0.75, 1].map((f) => h('div', { class: 'chart-grid', 'aria-hidden': 'true', style: { bottom: `${f * 100}%` } }, h('span', {}, thousands(max * f)))),
  h('div', { class: 'chart-cols' }, cols));

  const table = h('details', {},
    h('summary', {}, t('chart.showTable')),
    h('div', { class: 'scroll-x', tabindex: 0, role: 'group', 'aria-label': t('chart.tableLabel') },
      h('table', {},
        h('caption', { class: 'visually-hidden' }, t('chart.tableLabel')),
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, t('chart.month')), used.map((s) => h('th', { scope: 'col', class: 'num' }, t(`series.${s}`))), h('th', { scope: 'col', class: 'num' }, t('chart.total')))),
        h('tbody', {}, rows.map((r) => h('tr', {}, h('th', { scope: 'row' }, formatMonth(r.month)), used.map((s) => h('td', { class: 'num' }, num(r[s]))), h('td', { class: 'num' }, num(totalOf(r)))))))));

  return h('figure', { class: 'chart' },
    h('ul', { class: 'legend' }, used.map((s) => h('li', {}, h('span', { class: `swatch s${SERIES.indexOf(s) + 1}` }), t(`series.${s}`)))),
    plot,
    h('div', { class: 'chart-x', 'aria-hidden': 'true' }, rows.map((r, i) => h('span', {}, i % every === 0 ? formatMonth(r.month) : ''))),
    readout,
    table);
}
