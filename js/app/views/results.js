// The plans: a slider between pay and time, the suggested plans, and a comparison of two.
import { h } from '../dom.js';
import { t, tCode, sentence } from '../i18n.js';
import { kr, num, num1, weeks, date } from '../format.js';
import { state, save } from '../store.js';
import { rank } from '../../engine/optimize.js';
import { button, linkButton, amount, stat, notice, sourceLinks, openSheet } from '../components/controls.js';
import { currentComputation, ruleLabeller, notNavNotice, needsAnswers, ownerLabel, parentDaysAtHome } from './shared.js';
import { optionsFor } from '../model.js';


function planStats(c) {
  return h('div', { class: 'stats' },
    stat(t('plan.weeksAtHome'), num1(c.time / 5), t('unit.weeks')),
    stat(t('plan.daysAtHome'), num1(c.time), t('unit.days')),
    stat(t('plan.estimatedNet'), num(c.pay.estimatedNet), 'kr'),
    stat(t('plan.costVersusWorking'), num(c.costVersusWorking), 'kr'));
}

function compareTable(a, b, ctx) {
  const roleOf = (parent) => t(`role.${ctx.people[parent].role}`);
  const rows = [
    [t('plan.gross'), (c) => kr(c.pay.gross)],
    [t('plan.estimatedNet'), (c) => kr(c.pay.estimatedNet)],
    [t('plan.costVersusWorking'), (c) => kr(c.costVersusWorking)],
    [t('plan.timeAtHome'), (c) => weeks(c.time)],
    ...Object.keys(a.daysOff.parents).map((parent) => [t('compare.daysFor', { role: roleOf(parent) }), (c) => weeks(parentDaysAtHome(c.daysOff.parents[parent]))]),
    [t('compare.coverage'), (c) => `${ctx.quota[c.plan.rate].coveragePercent} %`],
    [t('series.nav'), (c) => kr(c.pay.totals.navBenefit)],
    [t('series.kontantstotte'), (c) => kr(c.pay.totals.kontantstotte)],
  ];
  return h('div', { class: 'scroll-x' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, t('compare.measure')), [a, b].map((c) => h('th', { scope: 'col', class: 'num' }, c.title)))),
    h('tbody', {}, rows.map(([label, value]) => h('tr', {}, h('th', { scope: 'row' }, label), h('td', { class: 'num' }, value(a)), h('td', { class: 'num' }, value(b)))))));
}

export async function renderResults(root, isCurrent) {
  const heading = h('h1', { tabindex: -1 }, t('plans.title'));
  root.replaceChildren(heading, h('div', { class: 'skeleton', role: 'status', 'aria-label': t('plans.calculating') }));
  const data = await currentComputation();
  const labelOf = await ruleLabeller();
  if (!isCurrent()) return;
  if (!data || data.invalid) { root.replaceChildren(heading, needsAnswers()); return; }

  const { ctx, result } = data;
  const situation = h('section', { class: 'card', 'aria-labelledby': 'situation-h' },
    h('h2', { id: 'situation-h' }, t('plans.situation')),
    h('p', {}, t(`case.${ctx.case}`)));
  if (!result) {
    situation.append(notice('warning', h('p', {}, t(`unsupported.${ctx.entitlement.reason}`))));
    root.replaceChildren(heading, situation, notNavNotice());
    return;
  }
  // What the household is entitled to, in NAV's weeks, at the rate or rates being considered.
  const rates = optionsFor(state.answers).rates.filter((r) => ctx.quota[r].totalDays > 0);
  if (rates.length) {
    const ids = [...new Set(rates.flatMap((r) => ctx.quota[r].buckets.map((b) => b.id)))];
    const cell = (r, id) => { const b = ctx.quota[r].buckets.find((x) => x.id === id); return b ? weeks(b.days) : '–'; };
    const owner = (id) => ownerLabel(ctx.quota[rates.find((r) => ctx.quota[r].buckets.some((b) => b.id === id))].buckets.find((b) => b.id === id).owner, ctx);
    const deadline = ctx.rules.get('foreldrepenger.latestUseYears', ctx.when);
    situation.append(
      h('div', { class: 'scroll-x', tabindex: 0, role: 'group', 'aria-label': t('entitle.caption') }, h('table', { id: 'entitlement' },
        h('caption', { class: 'visually-hidden' }, t('entitle.caption')),
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, t('recon.col.part')), h('th', { scope: 'col' }, t('recon.col.who')), rates.map((r) => h('th', { scope: 'col', class: 'num' }, t('entitle.rate', { percent: ctx.quota[r].coveragePercent }))))),
        h('tbody', {},
          ids.map((id) => h('tr', {}, h('th', { scope: 'row' }, sentence(t(`bucket.${id}`))), h('td', {}, sentence(owner(id))), rates.map((r) => h('td', { class: 'num' }, cell(r, id))))),
          h('tr', {}, h('th', { scope: 'row' }, t('recon.total')), h('td', {}, ''), rates.map((r) => h('td', { class: 'num' }, h('strong', {}, weeks(ctx.quota[r].totalDays)))))))),
      ctx.quota[rates[0]].latestUseDate && h('p', { class: 'small' }, t('entitle.deadline', { date: date(ctx.quota[rates[0]].latestUseDate) }), ' ',
        sourceLinks([{ ruleId: deadline.id, sourceUrl: deadline.sourceUrl }, ...ctx.quota[rates[0]].refs.slice(0, 2)], labelOf)));
  }
  if (result.warnings.length) {
    situation.append(notice('warning', h('ul', {}, result.warnings.map((w) => h('li', {},
      tCode('warning', w.code, { ...w, role: w.role ? t(`role.${w.role}`) : '', amount: w.proposedAmount ? kr(w.proposedAmount) : '' }),
      w.sourceUrl && [' ', sourceLinks([{ ruleId: w.ruleId ?? 'engangsstonad.amount', sourceUrl: w.sourceUrl }], labelOf)])))));
  }
  if (result.frontier.length === 0) {
    root.replaceChildren(heading, situation, notice('critical', h('p', {}, t('plans.none'))), notNavNotice());
    return;
  }

  const { frontier } = result;
  const period = t('plans.period', { from: result.years.fromYear, to: result.years.toYear });
  const indexOf = (c) => frontier.findIndex((f) => JSON.stringify(f.recipe) === JSON.stringify(c.recipe));
  const pickLabel = (index) => {
    const pick = result.picks.find((p) => indexOf(p) === index);
    return t(pick ? `label.${pick.label}` : 'label.between');
  };

  // --- the slider and the plan it points at ---
  const top = h('div', { class: 'stack', id: 'top-plan' });
  const drawTop = () => {
    const best = rank(frontier, state.weight / 100)[0];
    const index = frontier.indexOf(best);
    top.dataset.plan = String(index);
    top.replaceChildren(
      h('span', { class: 'chip' }, pickLabel(index)),
      h('div', { class: 'stat' }, h('span', { class: 'label' }, t('plan.grossIn', { period })), amount(num(best.pay.gross), 'kr', 'hero')),
      planStats(best),
      linkButton(t('plans.open'), `#/plan/${index}`, 'primary'));
  };
  const range = h('input', { type: 'range', id: 'weight', min: 0, max: 100, step: 5, value: state.weight, 'aria-describedby': 'weight-help' });
  range.addEventListener('input', () => { state.weight = Number(range.value); save(); drawTop(); });
  drawTop();
  const sliderCard = h('section', { class: 'card hero', 'aria-labelledby': 'slider-h' },
    h('h2', { id: 'slider-h' }, t('plans.sliderTitle')),
    h('div', { class: 'slider' },
      h('label', { for: 'weight', class: 'visually-hidden' }, t('plans.sliderLabel')),
      range,
      h('div', { class: 'slider-ends', 'aria-hidden': 'true' }, h('span', {}, t('plans.moreTime')), h('span', {}, t('plans.morePay'))),
      h('p', { id: 'weight-help', class: 'small muted' }, t('plans.sliderHelp', { count: frontier.length }))),
    h('div', { 'aria-live': 'polite' }, top));

  // --- the suggested plans, with compare ---
  const chosen = new Set();
  const compareButton = button(t('compare.open'), { variant: 'primary small', disabled: true });
  compareButton.addEventListener('click', () => {
    const [a, b] = [...chosen].map((i) => ({ ...frontier[i], title: pickLabel(i) }));
    openSheet(t('compare.title'), compareTable(a, b, ctx));
  });
  const cards = result.picks.map((pick) => {
    const index = indexOf(pick);
    const toggle = button(t('compare.add'), { variant: 'quiet small', 'aria-pressed': 'false' });
    toggle.addEventListener('click', () => {
      if (chosen.has(index)) chosen.delete(index);
      else if (chosen.size < 2) chosen.add(index);
      toggle.setAttribute('aria-pressed', String(chosen.has(index)));
      compareButton.disabled = chosen.size !== 2;
    });
    return h('li', { class: 'card plan-card', dataset: { plan: String(index), label: pick.label } },
      h('span', { class: 'chip' }, t(`label.${pick.label}`)),
      h('div', { class: 'stat' }, h('span', { class: 'label' }, t('plan.grossIn', { period })), amount(num(pick.pay.gross), 'kr', 'large')),
      planStats(pick),
      h('div', { class: 'actions' }, linkButton(t('plans.open'), `#/plan/${index}`, 'small'), toggle));
  });

  root.replaceChildren(heading, notNavNotice(), sliderCard,
    h('section', { class: 'stack', 'aria-labelledby': 'picks-h' },
      h('div', { class: 'row spread' }, h('h2', { id: 'picks-h' }, t('plans.suggested')), compareButton),
      h('p', { class: 'small muted' }, t('compare.help')),
      h('ul', { class: 'plan-list' }, cards)),
    situation,
    h('p', { class: 'small muted' }, t('plans.footnote')));
}
