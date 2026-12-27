// The planner: the parameters at the side, and beside them the plan as a timeline that can be
// edited, with a few figures. Every change to a parameter recalculates the plans at once.
import { h } from '../dom.js';
import { t, tCode, sentence } from '../i18n.js';
import { kr, num, num1, weeks, date } from '../format.js';
import { state, save } from '../store.js';
import { packOf, compute } from '../engine.js';
import { steps, optionsFor, toHousehold, isExample, withExamples, EXAMPLE_INCOME } from '../model.js';
import { button, linkButton, notice, sourceLinks, openSheet } from '../components/controls.js';
import { copyable } from '../components/data-table.js';
import { createPanel } from '../components/panel.js';
import { planPot } from '../pot.js';
import { star, unpaidPart } from '../components/pot.js';
import { planEditor } from './editor.js';
import { saveShareCard } from './share.js';
import { periodFor, periodFigures, percentOf, shareHeadline, periodText, ruleLabeller, notNavNotice, ownerLabel, parentDaysAtHome, ordinarySalary, windowWeeks, kindergartenStart } from './shared.js';

const today = () => new Date().toISOString().slice(0, 10);
const DELAY = 250;
// The calculation the plan on show was chosen in; another calculation starts from the slider.
let shownKey = null;

const twoAtHome = (ctx) => Boolean(ctx.people.mother && ctx.people.partner);

// What the household is entitled to, and the benefits that are the same whichever plan is chosen.
function entitlementSections({ ctx, result }, labelOf) {
  const situation = h('div', { class: 'stack' }, h('p', {}, t(`case.${ctx.case}`)));
  const salary = ordinarySalary(ctx);
  situation.append(
    h('h3', {}, t('salary.title')),
    copyable(h('table', { id: 'salary' },
      h('caption', { class: 'visually-hidden' }, t('salary.title')),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, t('recon.col.who')), ['salary.gross', 'salary.net', 'salary.netMonth'].map((k) => h('th', { scope: 'col', class: 'num' }, t(k))))),
      h('tbody', {}, salary.map((p) => h('tr', {}, h('th', { scope: 'row' }, sentence(t(`role.${p.role}`))),
        h('td', { class: 'num' }, kr(p.gross)), h('td', { class: 'num' }, kr(p.net)), h('td', { class: 'num' }, kr(p.net / 12)))))), t('salary.title')),
    h('p', { class: 'small muted' }, t('plan.netIsEstimate')));
  const benefits = packOf(ctx).otherBenefits(ctx, { kindergartenDate: kindergartenStart(ctx).date });
  const other = benefits.length ? h('ul', { class: 'lines', id: 'other-benefits' }, benefits.map((item) => {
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
  })) : null;
  if (!result) return { situation, other };

  // The entitlement in NAV's weeks, at the rate or rates being considered.
  const rates = optionsFor(withExamples(state.answers, today())).rates.filter((r) => ctx.quota[r].totalDays > 0);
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
  return { situation, other };
}

// A closed section that opens on request, so the planner stays free of tables.
const more = (id, title, content, help) => content && h('details', { class: 'card more', id },
  h('summary', {}, h('h2', { id: `${id}-h` }, title)),
  help && h('p', { class: 'small muted' }, help),
  content);

// The first time the planner opens, the page is let onto the screen before the rules and the
// optimizer are fetched, so a slow connection shows the page first. The browser says when it has
// drawn it; where it does not say (or the tab is in the background), a short timer ends the wait.
let firstDraw = true;
function drawn() {
  return new Promise((resolve) => {
    try {
      new PerformanceObserver((list, observer) => {
        observer.disconnect();
        resolve();
      }).observe({ type: 'largest-contentful-paint' });
    } catch { /* the timer below ends the wait */ }
    setTimeout(resolve, 200);
  });
}

export async function renderPlanner(root, isCurrent) {
  const heading = h('h1', { tabindex: -1 }, t('planner.title'));
  const main = h('div', { class: 'planner-main stack', id: 'planner-main' }, h('div', { class: 'skeleton', role: 'status', 'aria-label': t('plans.calculating') }));
  const status = h('p', { class: 'small muted planner-status', role: 'status', id: 'planner-status' });
  const aside = h('aside', { class: 'planner-panel', 'aria-label': t('panel.title') });
  // What a first visit reads while the first plan is worked out: that the figures are an example.
  const exampleNote = () => isExample(state.answers) && notice('', h('p', { id: 'example-note', class: 'lead' }, t('planner.example', { income: kr(EXAMPLE_INCOME) })),
    h('div', {}, button(t('planner.example.fill'), { variant: 'small', id: 'example-fill', onClick: () => openPanel('dueDate') })));
  // One note for the whole visit: it is the first thing drawn and stays in place while plans change.
  let note = exampleNote();
  if (note) main.prepend(note);

  let labelOf = (ruleId) => ruleId;
  let run = 0;
  let timer = null;
  let data = null;
  const answers = () => withExamples(state.answers, today());

  // --- what is shown for a calculation ---
  const show = (focusKey) => {
    const a = answers();
    const example = isExample(state.answers) && (note ||= exampleNote());
    const invalid = steps(a).find((s) => !s.valid());
    if (invalid || !data || data.invalid) {
      const role = invalid?.parent ? t(`role.${a.householdType === 'single' || invalid.parent === 'p1' ? a[invalid.parent].role : 'mother'}`) : '';
      const waiting = notice('warning', h('p', { id: 'planner-waiting' }, invalid ? t('planner.waiting', { field: t(`step.${invalid.id}.title`, { role }) }) : t('plans.needsAnswers')),
        invalid && h('div', {}, button(t('planner.waiting.go'), { variant: 'small', onClick: () => openPanel(invalid.id) })));
      // The last plan stays on show under the note, so the page does not jump while typing.
      if (main.querySelector('#top-plan')) { main.querySelector('#planner-waiting')?.closest('.notice')?.remove(); main.prepend(waiting); } else main.replaceChildren(waiting);
      return;
    }
    const { ctx, result } = data;
    const { situation, other } = entitlementSections(data, labelOf);
    const entitled = more('entitled', t('plans.situation'), situation);
    const benefits = more('other', t('other.title'), other, t('other.help'));
    if (!result) {
      main.replaceChildren(...[example, notice('warning', h('p', {}, t(`unsupported.${ctx.entitlement.reason}`))), entitled, benefits, notNavNotice()].filter(Boolean));
      return;
    }
    if (result.plans.length === 0) {
      // The use-by date is the only thing in the way: say which date works, and offer it.
      const { date: wanted, earliest } = result.useBy ?? {};
      const setUseBy = (change) => { Object.assign(state.answers, change); save(); panel.redraw(); recalculate(0); };
      const none = earliest
        ? notice('critical',
          h('p', { id: 'use-by-too-early' }, t('useBy.tooEarly', { date: date(wanted), earliest: date(earliest) })),
          h('div', { class: 'row' },
            button(t('useBy.useEarliest', { earliest: date(earliest) }), { variant: 'primary small', id: 'use-earliest', onClick: () => setUseBy({ useBy: 'date', useByDate: earliest }) }),
            button(t('useBy.noLimit'), { variant: 'small', id: 'use-no-limit', onClick: () => setUseBy({ useBy: 'limit' }) }),
            button(t('useBy.toRate'), { variant: 'quiet small', onClick: () => openPanel('rate') })))
        : notice('critical', h('p', { id: 'no-plans' }, t('planner.none')));
      main.replaceChildren(...[example, none, entitled, benefits, notNavNotice()].filter(Boolean));
      return;
    }

    const { frontier, plans } = result;
    const pack = packOf(ctx);
    const period = periodFor(data);
    const figuresOf = (plan) => periodFigures(plan, ctx, period);
    const indexOf = (c) => plans.findIndex((f) => JSON.stringify(f.recipe) === JSON.stringify(c.recipe));
    const pickLabel = (index) => {
      const pick = result.picks.find((p) => indexOf(p) === index);
      return t(pick ? `label.${pick.label}` : 'label.between');
    };
    const bySlider = () => frontier.indexOf(pack.rank(frontier, state.weight / 100)[0]);
    if (shownKey !== data.key || !(Number.isInteger(state.planIndex) && plans[state.planIndex])) {
      // A plan chosen before a reload is kept; a new calculation starts where the slider stands.
      if (shownKey !== null || !(Number.isInteger(state.planIndex) && plans[state.planIndex])) state.planIndex = bySlider();
      shownKey = data.key;
      save();
    }
    const index = state.planIndex;
    const choose = (next, focus) => { state.planIndex = next; save(); show(focus); };

    // --- the plan on show: its timeline and a few figures ---
    const scrollLeft = main.querySelector('.timeline-scroll')?.scrollLeft ?? null;
    const editor = planEditor({ data, index, labelOf, onChange: show });
    const { plan, check, edited } = editor;
    const off = check.ok ? (edited ? pack.countDaysOff(plan, ctx) : plans[index].daysOff) : null;
    const figures = check.ok ? periodFigures(plan, ctx, periodFor(data, [plan])) : null;
    const top = h('section', { class: 'card hero stack', id: 'top-plan', dataset: { plan: String(index) }, 'aria-label': t('plan.figures') },
      h('div', { class: 'row' }, h('span', { class: 'chip' }, pickLabel(index)), edited && h('span', { class: 'chip' }, t('adjust.edited'))),
      ...(check.ok ? [
        ...shareHeadline(figures),
        h('div', { class: 'stats' },
          h('div', { class: 'stat' }, h('span', { class: 'label' }, t('plan.timeAtHome')), h('strong', {}, weeks(off.planDays))),
          twoAtHome(ctx) && h('div', { class: 'stat', dataset: { together: '' } }, h('span', { class: 'label' }, t('compare.together')), h('strong', {}, weeks(off.daysWithBothHome ?? 0))),
          figures.lastLeaveDay && h('div', { class: 'stat', dataset: { last: '' } }, h('span', { class: 'label' }, t('period.lastDay')), h('strong', {}, date(figures.lastLeaveDay)))),
        h('p', { class: 'small muted', id: 'period-explained' }, periodText(period, result.useBy)),
      ] : [h('p', { id: 'figures-hidden' }, t('planner.figuresHidden'))]),
      h('div', { class: 'row' }, linkButton(t('planner.details'), `#/plan/${index}`, 'primary')));

    // --- choosing a plan: the suggested ones, and the slider for those in between ---
    const range = h('input', { type: 'range', id: 'weight', min: 0, max: 100, step: 5, value: state.weight, 'aria-describedby': 'weight-help' });
    range.addEventListener('input', () => {
      state.weight = Number(range.value);
      const next = bySlider();
      if (next !== state.planIndex) choose(next, 'weight'); else save();
    });
    const chooser = h('section', { class: 'card stack', id: 'chooser', 'aria-labelledby': 'chooser-h' },
      h('h2', { id: 'chooser-h' }, t('plans.sliderTitle')),
      h('div', { class: 'row', id: 'picks', role: 'group', 'aria-label': t('plans.suggested') }, result.picks.map((pick) => {
        const at = indexOf(pick);
        return button(t(`label.${pick.label}`), { variant: 'small', 'aria-pressed': String(at === index), dataset: { pick: pick.label, plan: String(at), handle: `pick-${pick.label}` }, onClick: () => choose(at, `pick-${pick.label}`) });
      })),
      h('div', { class: 'slider' },
        h('label', { for: 'weight', class: 'visually-hidden' }, t('plans.sliderLabel')),
        range,
        h('div', { class: 'slider-ends', 'aria-hidden': 'true' }, h('span', {}, t('plans.moreTime')), h('span', {}, t('plans.morePay'))),
        h('p', { id: 'weight-help', class: 'small muted' }, t('planner.sliderHelp', { count: frontier.length }))),
      result.useBy?.date && h('p', { class: 'small', id: 'use-by-shown' }, t('useBy.shown', { date: date(result.useBy.date) }), ' ',
        button(t('useBy.change'), { variant: 'quiet small', onClick: () => openPanel('useBy') })));

    // --- the suggested plans side by side, with compare ---
    const chosen = new Set();
    const compareButton = button(t('compare.open'), { variant: 'primary small', id: 'compare-open', disabled: true });
    const row = (label, value) => [label, value];
    compareButton.addEventListener('click', () => {
      const [a1, b1] = [...chosen].map((i) => ({ ...plans[i], title: pickLabel(i), figures: figuresOf(plans[i].plan) }));
      const rows = [
        row(t('period.share'), (c) => `${percentOf(c.figures.shareOfNormalNet)} %`),
        row(t('period.inPeriod'), (c) => kr(c.figures.net)),
        row(t('plan.timeAtHome'), (c) => weeks(c.time)),
        ...(twoAtHome(ctx) ? [row(t('compare.together'), (c) => weeks(c.daysOff.daysWithBothHome ?? 0)), row(t('compare.someone'), (c) => weeks(c.daysOff.daysWithSomeoneHome ?? 0))] : []),
        ...Object.keys(a1.daysOff.parents).map((parent) => row(t('compare.daysFor', { role: t(`role.${ctx.people[parent].role}`) }), (c) => weeks(parentDaysAtHome(c.daysOff.parents[parent])))),
        row(t('period.lastDay'), (c) => (c.figures.lastLeaveDay ? date(c.figures.lastLeaveDay) : '–')),
        row(t('compare.coverage'), (c) => `${ctx.quota[c.plan.rate].coveragePercent} %`),
        row(t('series.nav'), (c) => kr(c.pay.totals.navBenefit)),
        row(t('series.kontantstotte'), (c) => kr(c.pay.totals.kontantstotte)),
      ];
      openSheet(t('compare.title'), copyable(h('table', {},
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, t('compare.measure')), [a1, b1].map((c) => h('th', { scope: 'col', class: 'num' }, c.title)))),
        h('tbody', {}, rows.map(([label, value]) => h('tr', {}, h('th', { scope: 'row' }, label), h('td', { class: 'num' }, value(a1)), h('td', { class: 'num' }, value(b1)))))), t('compare.title')));
    });
    const mostTime = result.picks.find((p) => p.label === 'mostTime');
    const togetherNote = (pick) => {
      if (pick.label !== 'mostTogether') return null;
      const fewer = mostTime ? (mostTime.daysOff.daysWithSomeoneHome ?? 0) - (pick.daysOff.daysWithSomeoneHome ?? 0) : 0;
      return h('p', { class: 'scene-note', dataset: { together: 'note' } }, fewer >= 0.5
        ? t('together.tradeoff', { weeks: weeks(fewer), plan: t('label.mostTime') })
        : t('together.noTradeoff'));
    };
    const cards = result.picks.map((pick) => {
      const at = indexOf(pick);
      const f = figuresOf(pick.plan);
      const pot = planPot(pick.plan, ctx, pick.daysOff);
      const toggle = button(t('compare.add'), { variant: 'quiet small', 'aria-pressed': 'false' });
      toggle.addEventListener('click', () => {
        if (chosen.has(at)) chosen.delete(at);
        else if (chosen.size < 2) chosen.add(at);
        toggle.setAttribute('aria-pressed', String(chosen.has(at)));
        compareButton.disabled = chosen.size !== 2;
      });
      return h('li', { class: 'card plan-card', dataset: { plan: String(at), label: pick.label } },
        h('span', { class: 'chip' }, t(`label.${pick.label}`)),
        h('div', { class: 'stats' },
          h('div', { class: 'stat', dataset: { share: '' } }, h('span', { class: 'label' }, t('period.shareShort')), h('strong', {}, `${percentOf(f.shareOfNormalNet)} %`)),
          h('div', { class: 'stat' }, h('span', { class: 'label' }, t('plan.timeAtHome')), h('strong', {}, weeks(pick.time))),
          twoAtHome(ctx) && h('div', { class: 'stat', dataset: { together: '' } }, h('span', { class: 'label' }, t('compare.together')), h('strong', {}, weeks(pick.daysOff.daysWithBothHome ?? 0))),
          f.lastLeaveDay && h('div', { class: 'stat', dataset: { last: '' } }, h('span', { class: 'label' }, t('period.lastDay')), h('strong', {}, date(f.lastLeaveDay)))),
        pot.extra > 0 && h('p', { class: 'extra-pill' }, star(), t(pot.extra === 1 ? 'pot.extraPill.one' : 'pot.extraPill.other', { days: num1(pot.extra) })),
        pot.unpaid > 0 && h('p', { class: 'scene-note' }, unpaidPart(pot)),
        togetherNote(pick),
        h('div', { class: 'actions' },
          button(t('planner.showPlan'), { variant: 'small', dataset: { show: String(at) }, onClick: () => { choose(at); document.getElementById('top-plan')?.scrollIntoView({ block: 'start' }); } }),
          linkButton(t('plans.open'), `#/plan/${at}`, 'small'), toggle));
    });
    const suggested = h('section', { class: 'stack', 'aria-labelledby': 'picks-h' },
      h('div', { class: 'row spread' }, h('h2', { id: 'picks-h' }, t('plans.suggested')), compareButton),
      h('p', { class: 'small muted' }, t('compare.help')),
      h('ul', { class: 'plan-list' }, cards));

    main.replaceChildren(...[
      example, chooser, editor.card, editor.problems, top,
      isExample(state.answers) ? h('p', { class: 'small muted', id: 'save-later' }, t('planner.saveLater')) : saveShareCard(data, () => state.planIndex),
      suggested, entitled, benefits, notNavNotice(),
      h('p', { class: 'small muted' }, t('plans.footnote')),
    ].filter(Boolean));
    const scroller = main.querySelector('.timeline-scroll');
    if (scroller && scrollLeft !== null) scroller.scrollLeft = scrollLeft;
    if (focusKey === 'weight') main.querySelector('#weight')?.focus();
    else if (focusKey) main.querySelector(`[data-handle="${focusKey}"]`)?.focus();
  };

  // --- calculating: at once on arrival, shortly after the last change to a parameter ---
  const calculate = async () => {
    run += 1;
    const id = run;
    const a = answers();
    if (steps(a).some((s) => !s.valid())) { status.textContent = ''; show(); root.dataset.ready = 'true'; return; }
    status.textContent = t('plans.calculating');
    root.dataset.ready = 'false';
    let next = null;
    try { next = await compute(toHousehold(a), optionsFor(a)); } catch (error) { console.error(error); }
    if (id !== run || !isCurrent()) return;
    data = next;
    status.textContent = '';
    show();
    root.dataset.ready = 'true';
  };
  function recalculate(delay = DELAY) {
    clearTimeout(timer);
    if (delay === 0) calculate();
    else {
      root.dataset.ready = 'false';
      timer = setTimeout(calculate, delay);
    }
  }

  const panel = createPanel({ onChange: () => recalculate(), onReset: () => { shownKey = null; document.querySelector('dialog.panel-sheet')?.close(); renderPlanner(root, isCurrent).then(() => { if (isCurrent()) root.dataset.ready = 'true'; }); } });
  aside.append(h('h2', { id: 'panel-h' }, t('panel.title')), panel.el);
  // On a narrow screen the panel opens as a sheet; the plan follows behind it.
  const wide = () => window.matchMedia('(min-width: 900px)').matches;
  const openButton = button(t('panel.open'), { variant: 'primary', id: 'panel-open', class: 'btn primary panel-open', onClick: () => openPanel() });
  function openPanel(stepId) {
    if (!wide() && !panel.el.closest('dialog')) {
      const sheet = openSheet(t('panel.title'), panel.el);
      sheet.classList.add('panel-sheet');
      sheet.addEventListener('close', () => { aside.append(panel.el); openButton.focus(); });
    }
    if (stepId) panel.focusStep(stepId);
  }

  // The page is on the screen before the rules are read and the first plan is worked out.
  root.replaceChildren(heading, h('div', { class: 'planner' }, aside, h('div', { class: 'planner-side stack' }, h('div', { class: 'row spread planner-bar' }, openButton, status), main)));
  if (firstDraw) {
    firstDraw = false;
    await drawn();
  }
  if (!isCurrent()) return;
  labelOf = await ruleLabeller();
  if (!isCurrent()) return;
  await calculate();
}
