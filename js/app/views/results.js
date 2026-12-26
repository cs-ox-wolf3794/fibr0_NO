// The plans: a slider between pay and time, the suggested plans, and a comparison of two.
import { h } from '../dom.js';
import { t, tCode, sentence } from '../i18n.js';
import { kr, num, signedKr, num1, weeks, date } from '../format.js';
import { state, save, session } from '../store.js';
import { packOf } from '../engine.js';
import { button, linkButton, notice, sourceLinks, openSheet } from '../components/controls.js';
import { periodFor, periodFigures, percentOf, shareHeadline, periodText, openQuestion, currentComputation, ruleLabeller, notNavNotice, needsAnswers, ownerLabel, parentDaysAtHome, ordinarySalary, monthsIn, netDifference, yearlyMoney, windowWeeks, yearsCovering, payOver, moneyTable, incomeUntilKindergarten, kindergartenStart } from './shared.js';

// The pay of a plan over the years that are shown; set when the plans are drawn.
let payOf = (c) => c.pay;
// The figures of a plan in the leave period; set when the plans are drawn.
let periodOf = () => null;
import { optionsFor } from '../model.js';
import { customizeCard } from './customize.js';
import { copyable } from '../components/data-table.js';
import { planPot } from '../pot.js';
import { createScene, potDetails, star, unpaidPart } from '../components/pot.js';
import { saveShareCard } from './share.js';


// The money of a plan: the yearly average, large on the plan at the top, and the rest as a table.
function planMoney(c, ctx, title, large = false) {
  const pay = payOf(c);
  const figures = periodOf(c);
  return [
    ...(large ? shareHeadline(figures) : []),
    h('div', { class: 'stats' },
      !large && h('div', { class: 'stat', dataset: { share: '' } }, h('span', { class: 'label' }, t('period.shareShort')), h('strong', {}, `${percentOf(figures.shareOfNormalNet)} %`)),
      h('div', { class: 'stat' }, h('span', { class: 'label' }, t('plan.timeAtHome')), h('strong', {}, weeks(c.time))),
      figures.lastLeaveDay && h('div', { class: 'stat', dataset: { last: '' } }, h('span', { class: 'label' }, t('period.lastDay')), h('strong', {}, date(figures.lastLeaveDay))),
      twoAtHome(ctx) && h('div', { class: 'stat', dataset: { together: '' } }, h('span', { class: 'label' }, t('compare.together')), h('strong', {}, weeks(c.daysOff.daysWithBothHome ?? 0)))),
    moneyTable(c.plan, pay, ctx, t('money.caption', { plan: title })),
  ].filter(Boolean);
}

const twoAtHome = (ctx) => Boolean(ctx.people.mother && ctx.people.partner);

function compareTable(a, b, ctx) {
  const roleOf = (parent) => t(`role.${ctx.people[parent].role}`);
  const rows = [
    [t('period.share'), (c) => `${percentOf(periodOf(c).shareOfNormalNet)} %`],
    [t('period.lastDay'), (c) => (periodOf(c).lastLeaveDay ? date(periodOf(c).lastLeaveDay) : '–')],
    [t('plan.beforeTaxYear'), (c) => kr(yearlyMoney(payOf(c), ctx).gross)],
    [t('plan.afterTaxYear'), (c) => kr(yearlyMoney(payOf(c), ctx).net)],
    [t('plan.netPerMonth'), (c) => kr(payOf(c).estimatedNet / monthsIn(payOf(c)))],
    [t('plan.netVersusWorking', payOf(a).years), (c) => signedKr(netDifference(payOf(c), ctx))],
    [t(ctx.isBirth ? 'until.gross.birth' : 'until.gross.adoption'), (c) => kr(incomeUntilKindergarten(c.plan, ctx).pay.gross)],
    [t(ctx.isBirth ? 'until.net.birth' : 'until.net.adoption'), (c) => kr(incomeUntilKindergarten(c.plan, ctx).pay.net)],
    [t('plan.timeAtHome'), (c) => weeks(c.time)],
    ...(twoAtHome(ctx) ? [
      [t('compare.together'), (c) => weeks(c.daysOff.daysWithBothHome ?? 0)],
      [t('compare.someone'), (c) => weeks(c.daysOff.daysWithSomeoneHome ?? 0)],
    ] : []),
    ...Object.keys(a.daysOff.parents).map((parent) => [t('compare.daysFor', { role: roleOf(parent) }), (c) => weeks(parentDaysAtHome(c.daysOff.parents[parent]))]),
    [t('compare.coverage'), (c) => `${ctx.quota[c.plan.rate].coveragePercent} %`],
    [t('series.nav'), (c) => kr(c.pay.totals.navBenefit)],
    [t('series.kontantstotte'), (c) => kr(c.pay.totals.kontantstotte)],
  ];
  return copyable(h('table', {},
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, t('compare.measure')), [a, b].map((c) => h('th', { scope: 'col', class: 'num' }, c.title)))),
    h('tbody', {}, rows.map(([label, value]) => h('tr', {}, h('th', { scope: 'row' }, label), h('td', { class: 'num' }, value(a)), h('td', { class: 'num' }, value(b)))))), t('compare.title'));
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
  // Ordinary salary for a year, before tax and estimated after tax.
  const salary = ordinarySalary(ctx);
  situation.append(
    h('h3', {}, t('salary.title')),
    copyable(h('table', { id: 'salary' },
      h('caption', { class: 'visually-hidden' }, t('salary.title')),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, t('recon.col.who')), ['salary.gross', 'salary.net', 'salary.netMonth'].map((k) => h('th', { scope: 'col', class: 'num' }, t(k))))),
      h('tbody', {}, salary.map((p) => h('tr', {}, h('th', { scope: 'row' }, sentence(t(`role.${p.role}`))),
        h('td', { class: 'num' }, kr(p.gross)), h('td', { class: 'num' }, kr(p.net)), h('td', { class: 'num' }, kr(p.net / 12)))))), t('salary.title')),
    h('p', { class: 'small muted' }, t('plan.netIsEstimate')));
  // Other benefits and deductions: the same whichever plan is chosen, so outside the plan totals.
  const benefits = packOf(ctx).otherBenefits(ctx, { kindergartenDate: kindergartenStart(ctx).date });
  const other = benefits.length ? h('section', { class: 'card', id: 'other-benefits', 'aria-labelledby': 'other-h' },
    h('h2', { id: 'other-h' }, t('other.title')),
    h('p', { class: 'small muted' }, t('other.help')),
    h('ul', { class: 'lines' }, benefits.map((item) => {
      const roles = (item.parentsBelow ?? []).map((p) => t(`role.${p.role}`)).join(` ${t('dur.and')} `);
      const vars = {
        ...item, monthly: kr(item.monthly ?? 0), yearly: kr(item.yearly ?? 0), supplement: kr(item.possibleSupplementMonthly ?? 0),
        limit: kr(item.limit ?? 0), taxValue: kr(item.taxValue ?? 0), amount: kr(item.amount ?? 0), fee: kr(item.monthlyFee ?? 0), roles,
      };
      const extra = [
        item.code === 'barnetrygd' && item.possibleSupplementMonthly > 0 && t('other.barnetrygd.supplement', vars),
        item.code === 'omsorgsopptjening' && t(item.parentsBelow.length === 0 ? 'other.omsorgsopptjening.none' : item.twoParents ? 'other.omsorgsopptjening.transfer' : 'other.omsorgsopptjening.single', vars),
        item.code === 'barnehage' && item.siblingDiscountPercent !== null && t('other.barnehage.sibling', vars),
        item.usesEarlierYear && t('other.earlierYear'),
      ].filter(Boolean);
      return h('li', { class: 'explain-line', dataset: { benefit: item.code } },
        h('strong', {}, t(`other.${item.code}.title`)),
        h('span', {}, [t(`other.${item.code}.text`, vars), ...extra].join(' ')),
        sourceLinks(item.rules, labelOf));
    }))) : null;
  if (!result) {
    situation.append(notice('warning', h('p', {}, t(`unsupported.${ctx.entitlement.reason}`))));
    root.replaceChildren(heading, situation, other, notNavNotice());
    return;
  }
  // What the household is entitled to, in NAV's weeks, at the rate or rates being considered.
  const rates = optionsFor(state.answers).rates.filter((r) => ctx.quota[r].totalDays > 0);
  if (rates.length) {
    const ids = [...new Set(rates.flatMap((r) => ctx.quota[r].buckets.map((b) => b.id)))];
    const cell = (r, id) => { const b = ctx.quota[r].buckets.find((x) => x.id === id); return b ? weeks(b.days) : '–'; };
    const owner = (id) => ownerLabel(ctx.quota[rates.find((r) => ctx.quota[r].buckets.some((b) => b.id === id))].buckets.find((b) => b.id === id).owner, ctx);
    const deadline = ctx.rules.get('foreldrepenger.latestUseYears', ctx.when);
    const latest = ctx.quota[rates[0]].latestUseDate;
    const amounts = rates.map((r) => t('entitle.atRate', { weeks: weeks(ctx.quota[r].totalDays), percent: ctx.quota[r].coveragePercent })).join(` ${t('dur.or')} `);
    situation.append(
      h('h3', {}, t('entitle.caption')),
      h('p', { id: 'entitle-fixed' }, t('entitle.fixed', { amounts }), latest ? ` ${t('entitle.window', { date: date(latest) })}` : ''),
      latest && h('div', { class: 'window-bars', id: 'window-bars' }, rates.map((r) => {
        const total = windowWeeks(ctx, latest);
        const paid = ctx.quota[r].totalDays / 5;
        const text = t('entitle.windowBar', { weeks: weeks(ctx.quota[r].totalDays), percent: ctx.quota[r].coveragePercent, window: num(total) });
        return h('div', { class: 'window-bar' },
          h('div', { class: 'window-track', role: 'img', 'aria-label': text }, h('div', { class: 'window-fill', style: { width: `${Math.min(100, paid / total * 100)}%` } })),
          h('p', { class: 'small muted' }, text));
      })),
      copyable(h('table', { id: 'entitlement' },
        h('caption', { class: 'visually-hidden' }, t('entitle.caption')),
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, t('recon.col.part')), h('th', { scope: 'col' }, t('recon.col.who')), rates.map((r) => h('th', { scope: 'col', class: 'num' }, t('entitle.rate', { percent: ctx.quota[r].coveragePercent }))))),
        h('tbody', {},
          ids.map((id) => h('tr', {}, h('th', { scope: 'row' }, sentence(t(`bucket.${id}`))), h('td', {}, sentence(owner(id))), rates.map((r) => h('td', { class: 'num' }, cell(r, id))))),
          h('tr', {}, h('th', { scope: 'row' }, t('recon.total')), h('td', {}, ''), rates.map((r) => h('td', { class: 'num' }, h('strong', {}, weeks(ctx.quota[r].totalDays))))))), t('entitle.caption')),
      latest && h('p', { class: 'small', id: 'entitle-deadline' }, t('entitle.deadline', { date: date(latest) }), ' ',
        sourceLinks([{ ruleId: deadline.id, sourceUrl: deadline.sourceUrl }, ...ctx.quota[rates[0]].refs.slice(0, 2)], labelOf)));
  }
  if (result.warnings.length) {
    situation.append(notice('warning', h('ul', {}, result.warnings.map((w) => h('li', {},
      tCode('warning', w.code, { ...w, role: w.role ? t(`role.${w.role}`) : '', amount: w.proposedAmount ? kr(w.proposedAmount) : '' }),
      w.sourceUrl && [' ', sourceLinks([{ ruleId: w.ruleId ?? 'engangsstonad.amount', sourceUrl: w.sourceUrl }], labelOf)])))));
  }
  const custom = await customizeCard(data, async () => {
    root.dataset.ready = 'false';
    await renderResults(root, isCurrent);
    if (!isCurrent()) return;
    root.dataset.ready = 'true';
    const status = document.getElementById('customize-status');
    status?.focus({ preventScroll: true });
    status?.scrollIntoView({ block: 'center' });
  });
  if (!isCurrent()) return;
  if (result.plans.length === 0) {
    // The use-by date is the only thing in the way: say which date works, and offer it.
    const { date: wanted, earliest } = result.useBy ?? {};
    const setUseBy = async (change) => {
      Object.assign(state.answers, change);
      save();
      root.dataset.ready = 'false';
      await renderResults(root, isCurrent);
      if (isCurrent()) root.dataset.ready = 'true';
    };
    const tooEarly = earliest && notice('critical',
      h('p', { id: 'use-by-too-early' }, t('useBy.tooEarly', { date: date(wanted), earliest: date(earliest) })),
      h('div', { class: 'row' },
        button(t('useBy.useEarliest', { earliest: date(earliest) }), { variant: 'primary small', id: 'use-earliest', onClick: () => setUseBy({ useBy: 'date', useByDate: earliest }) }),
        button(t('useBy.noLimit'), { variant: 'small', id: 'use-no-limit', onClick: () => setUseBy({ useBy: 'limit' }) }),
        button(t('useBy.toRate'), { variant: 'quiet small', onClick: () => openQuestion('rate') })));
    root.replaceChildren(heading, tooEarly || (custom.active ? null : notice('critical', h('p', {}, t('plans.none')))), custom.el, situation, other, notNavNotice());
    return;
  }

  const { frontier, plans } = result;
  const years = yearsCovering(plans.map((c) => c.plan), ctx);
  payOf = (c) => payOver(c.plan, ctx, years);
  const period = periodFor(data);
  periodOf = (c) => periodFigures(c.plan, ctx, period);
  const indexOf = (c) => plans.findIndex((f) => JSON.stringify(f.recipe) === JSON.stringify(c.recipe));
  const pickLabel = (index) => {
    const pick = result.picks.find((p) => indexOf(p) === index);
    return t(pick ? `label.${pick.label}` : 'label.between');
  };

  // --- the slider, the pot and the plan they show ---
  const pots = plans.map((c) => planPot(c.plan, ctx, c.daysOff));
  const scene = createScene({ large: true, baby: true, capacity: Math.max(...pots.map((p) => p.total)) });
  const details = h('div', { id: 'pot-details' });
  const top = h('div', { class: 'stack', id: 'top-plan' });
  const drawTop = () => {
    const best = packOf(ctx).rank(frontier, state.weight / 100)[0];
    const index = frontier.indexOf(best);
    if (top.dataset.plan === String(index)) return;
    if (state.planIndex !== index) { state.planIndex = index; save(); }
    scene.update(pots[index]);
    details.replaceChildren(potDetails(pots[index]));
    top.dataset.plan = String(index);
    custom.update(best);
    top.replaceChildren(
      h('span', { class: 'chip' }, pickLabel(index)),
      ...planMoney(best, ctx, pickLabel(index), true),
      linkButton(t('plans.open'), `#/plan/${index}`, 'primary'));
  };
  const range = h('input', { type: 'range', id: 'weight', min: 0, max: 100, step: 5, value: state.weight, 'aria-describedby': 'weight-help' });
  range.addEventListener('input', () => { state.weight = Number(range.value); save(); drawTop(); });
  drawTop();
  const sliderCard = h('section', { class: 'card hero', 'aria-labelledby': 'slider-h' },
    h('div', { class: 'stack-s', id: 'pot' }, h('h2', {}, t('pot.title')), scene.el, h('p', { class: 'small muted' }, t('pot.key'))),
    h('h2', { id: 'slider-h' }, t('plans.sliderTitle')),
    h('div', { class: 'slider' },
      h('label', { for: 'weight', class: 'visually-hidden' }, t('plans.sliderLabel')),
      range,
      h('div', { class: 'slider-ends', 'aria-hidden': 'true' }, h('span', {}, t('plans.moreTime')), h('span', {}, t('plans.morePay'))),
      h('p', { id: 'weight-help', class: 'small muted' }, t('plans.sliderHelp', { count: frontier.length }))),
    h('p', { class: 'small muted', id: 'period-explained' }, periodText(period, result.useBy)),
    result.useBy?.date && h('p', { class: 'small', id: 'use-by-shown' }, t('useBy.shown', { date: date(result.useBy.date) }), ' ',
      button(t('useBy.change'), { variant: 'quiet small', onClick: () => openQuestion('useBy') })),
    h('div', { 'aria-live': 'polite' }, top),
    details);

  // --- the suggested plans, with compare ---
  const chosen = new Set();
  const compareButton = button(t('compare.open'), { variant: 'primary small', disabled: true });
  compareButton.addEventListener('click', () => {
    const [a, b] = [...chosen].map((i) => ({ ...plans[i], title: pickLabel(i) }));
    openSheet(t('compare.title'), compareTable(a, b, ctx));
  });
  const mostTime = result.picks.find((p) => p.label === 'mostTime');
  // What more time together costs in weeks with a parent at home, next to the plan with most time.
  const togetherNote = (pick) => {
    if (pick.label !== 'mostTogether') return null;
    const fewer = mostTime ? (mostTime.daysOff.daysWithSomeoneHome ?? 0) - (pick.daysOff.daysWithSomeoneHome ?? 0) : 0;
    return h('p', { class: 'scene-note', dataset: { together: 'note' } }, fewer >= 0.5
      ? t('together.tradeoff', { weeks: weeks(fewer), plan: t('label.mostTime') })
      : t('together.noTradeoff'));
  };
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
      planMoney(pick, ctx, t(`label.${pick.label}`)),
      pots[index].extra > 0 && h('p', { class: 'extra-pill' }, star(), t(pots[index].extra === 1 ? 'pot.extraPill.one' : 'pot.extraPill.other', { days: num1(pots[index].extra) })),
      pots[index].unpaid > 0 && h('p', { class: 'scene-note' }, unpaidPart(pots[index])),
      togetherNote(pick),
      h('div', { class: 'actions' }, linkButton(t('plans.open'), `#/plan/${index}`, 'small'), toggle));
  });

  root.replaceChildren(heading, notNavNotice(), sliderCard, saveShareCard(data, () => Number(top.dataset.plan)), custom.el,
    h('section', { class: 'stack', 'aria-labelledby': 'picks-h' },
      h('div', { class: 'row spread' }, h('h2', { id: 'picks-h' }, t('plans.suggested')), compareButton),
      h('p', { class: 'small muted' }, t('compare.help')),
      h('ul', { class: 'plan-list' }, cards)),
    situation,
    other,
    h('p', { class: 'small muted' }, t('plans.footnote')));
  if (session.celebrate) scene.celebrate();
  session.celebrate = false;
}
