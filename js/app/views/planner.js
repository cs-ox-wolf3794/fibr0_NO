// The planner: the parameters at the side, and beside them the plan as a timeline that can be
// edited, with a few figures. Every change to a parameter recalculates the plans at once.
import { h } from '../dom.js';
import { t, tCode, sentence } from '../i18n.js';
import { kr, num, num1, weeks, date } from '../format.js';
import { state, save } from '../store.js';
import { packOf, compute, ownPlanList } from '../engine.js';
import { planOf, keyOf } from '../plans.js';
import { steps, optionsFor, toHousehold, isExample, withExamples, EXAMPLE_INCOME } from '../model.js';
import { button, linkButton, notice, sourceLinks, openSheet, toast } from '../components/controls.js';
import { copyable } from '../components/data-table.js';
import { createPanel } from '../components/panel.js';
import { planEditor } from './editor.js';
import { saveShareCard, openScenario } from './share.js';
import { periodFor, periodFigures, shareHeadline, periodText, planLine, wholeWeeks, ruleLabeller, ownerLabel, ordinarySalary, windowWeeks, kindergartenStart } from './shared.js';

const today = () => new Date().toISOString().slice(0, 10);
const DELAY = 250;
// The calculation the plan on show was chosen in; another calculation starts from the slider.
let shownKey = null;
// Whether "Flere alternativer" is open, for this visit.
let moreOpen = false;
// The plans an earlier version kept with the answers are made into own plans once.
let migrated = false;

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

  const liveResult = h('p', { class: 'panel-result', id: 'panel-result', role: 'status' });
  let labelOf = (ruleId) => ruleId;
  let run = 0;
  let timer = null;
  let data = null;
  const answers = () => withExamples(state.answers, today());

  // --- what is shown for a calculation ---
  const show = (focusKey) => {
    liveResult.textContent = '';
    const a = answers();
    const example = isExample(state.answers) && (note ||= exampleNote());
    const invalid = steps(a).find((s) => !s.valid());
    if (invalid || !data || data.invalid) {
      const role = invalid?.parent ? t(`role.${a.householdType === 'single' || invalid.parent === 'p1' ? a[invalid.parent].role : 'mother'}`) : '';
      const waiting = notice('warning', h('p', { id: 'planner-waiting' }, invalid ? t('planner.waiting', { field: t(`step.${invalid.id}.title`, { role }) }) : t('plans.needsAnswers')),
        invalid && h('div', {}, button(t('planner.waiting.go'), { variant: 'small', onClick: () => openPanel(invalid.id) })));
      liveResult.textContent = waiting.textContent;
      // The last plan stays on show under the note, so the page does not jump while typing.
      if (main.querySelector('#top-plan')) { main.querySelector('#planner-waiting')?.closest('.notice')?.remove(); main.prepend(waiting); } else main.replaceChildren(waiting);
      return;
    }
    const { ctx, result } = data;
    const { situation, other } = entitlementSections(data, labelOf);
    const entitled = more('entitled', t('plans.situation'), situation);
    const benefits = more('other', t('other.title'), other, t('other.help'));
    if (!result) {
      main.replaceChildren(...[example, notice('warning', h('p', {}, t(`unsupported.${ctx.entitlement.reason}`))), entitled, benefits].filter(Boolean));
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
      main.replaceChildren(...[example, none, entitled, benefits].filter(Boolean));
      return;
    }

    const { frontier, plans } = result;
    const pack = packOf(ctx);
    const period = periodFor(data);
    const indexOf = (c) => plans.findIndex((f) => JSON.stringify(f.recipe) === JSON.stringify(c.recipe));
    const pickLabel = (index) => {
      const pick = result.picks.find((p) => indexOf(p) === index);
      return t(pick ? `label.${pick.label}` : 'label.between');
    };
    const bySlider = () => frontier.indexOf(pack.rank(frontier, state.weight / 100)[0]);
    if (!migrated) {
      migrated = true;
      if (Object.keys(state.edits?.plans ?? {}).length) {
        if (!isExample(state.answers)) {
          const made = ownPlanList.migrate(state.edits, state);
          const shown = made.find((item) => item.scenario.plan.index === state.planIndex);
          if (shown) state.ownId = shown.id;
        }
        state.edits = { key: null, plans: {} };
        save();
      }
    }
    // Own plans: those made for these answers can be shown; the others are kept and marked.
    const owns = ownPlanList.list();
    const fits = (item) => keyOf(item) === data.key && Boolean(plans[item.scenario.plan.index]);
    const ownShown = owns.find((item) => item.id === state.ownId && fits(item)) ?? null;
    const was = JSON.stringify([state.ownId, state.planIndex]);
    if (state.ownId && !ownShown) state.ownId = null;
    if (ownShown) {
      state.planIndex = ownShown.scenario.plan.index;
      shownKey = data.key;
    } else if (shownKey !== data.key || !(Number.isInteger(state.planIndex) && plans[state.planIndex])) {
      // A plan chosen before a reload is kept; a new calculation starts where the slider stands.
      if (shownKey !== null || !(Number.isInteger(state.planIndex) && plans[state.planIndex])) state.planIndex = bySlider();
      shownKey = data.key;
    }
    // Written only when something changed, so that opening the page stores nothing by itself.
    if (was !== JSON.stringify([state.ownId, state.planIndex])) save();
    const index = state.planIndex;
    const choose = (next, focus, ownId = null) => { state.planIndex = next; state.ownId = ownId; save(); show(focus); };
    const ownName = (item) => t('own.name', { number: item.scenario.own.number });

    // --- the plan on show: its timeline and a few figures ---
    const scrollLeft = main.querySelector('.timeline-scroll')?.scrollLeft ?? null;
    const editor = planEditor({ data, index, labelOf, onChange: show });
    const { plan, check, edited } = editor;
    const off = check.ok ? (edited ? pack.countDaysOff(plan, ctx) : plans[index].daysOff) : null;
    const figures = check.ok ? periodFigures(plan, ctx, periodFor(data, [plan])) : null;
    const top = h('section', { class: 'card hero stack', id: 'top-plan', dataset: { plan: String(index) }, 'aria-label': t('plan.figures') },
      h('div', { class: 'row' }, h('span', { class: 'chip', id: 'shown-name' }, ownShown ? ownName(ownShown) : pickLabel(index)), edited && !ownShown && h('span', { class: 'chip' }, t('adjust.edited'))),
      ...(check.ok ? [
        ...shareHeadline(figures),
        h('div', { class: 'stats' },
          h('div', { class: 'stat' }, h('span', { class: 'label' }, t('plan.timeAtHome')), h('strong', {}, wholeWeeks(off.planDays))),
          twoAtHome(ctx) && h('div', { class: 'stat', dataset: { together: '' } }, h('span', { class: 'label' }, t('compare.together')), h('strong', {}, wholeWeeks(off.daysWithBothHome ?? 0))),
          figures.lastLeaveDay && h('div', { class: 'stat', dataset: { last: '' } }, h('span', { class: 'label' }, t('period.lastDay')), h('strong', {}, date(figures.lastLeaveDay)))),
        h('p', { class: 'small muted', id: 'period-explained' }, periodText(period, result.useBy)),
      ] : [h('p', { id: 'figures-hidden' }, t('planner.figuresHidden'))]),
      h('div', { class: 'row' }, linkButton(t('planner.details'), `#/plan/${index}`, 'primary')));

    // --- choosing a plan: the suggested ones and the own ones as chips, the rest behind a slider ---
    const range = h('input', { type: 'range', id: 'weight', min: 0, max: 100, step: 5, value: state.weight, list: 'weight-ticks', 'aria-describedby': 'weight-help' });
    range.addEventListener('input', () => {
      state.weight = Number(range.value);
      const next = bySlider();
      if (next !== state.planIndex || state.ownId) choose(next, 'weight'); else save();
    });
    // Where on the slider each suggested plan sits.
    const ticks = [];
    for (let w = 0; w <= 100; w += 5) {
      const at = frontier.indexOf(pack.rank(frontier, w / 100)[0]);
      const pick = result.picks.find((p) => indexOf(p) === at);
      if (pick && !ticks.some((x) => x.label === pick.label)) ticks.push({ value: w, label: pick.label });
    }
    const lineOf = (plan, daysOff) => planLine(periodFigures(plan, ctx, periodFor(data, [plan])), daysOff, twoAtHome(ctx));
    const chip = (name, line, attrs, onClick) => button([h('strong', {}, name), h('span', { class: 'small' }, line)], { ...attrs, class: 'btn plan-chip', onClick });
    const mostTime = result.picks.find((p) => p.label === 'mostTime');
    const pickChips = result.picks.map((pick) => {
      const at = indexOf(pick);
      const last = periodFigures(pick.plan, ctx, period).lastLeaveDay;
      return chip(t(`label.${pick.label}`), lineOf(pick.plan, pick.daysOff),
        { 'aria-pressed': String(at === index && !ownShown), dataset: { pick: pick.label, plan: String(at), handle: `pick-${pick.label}`, ...(last ? { last } : {}) } },
        () => choose(at, `pick-${pick.label}`));
    });
    const ownChips = owns.map((item) => {
      const handle = `own-${item.scenario.own.number}`;
      if (!fits(item)) return chip(ownName(item), t('own.otherAnswers'), { 'aria-pressed': 'false', dataset: { own: String(item.scenario.own.number), stale: '', handle } }, () => openStale(item));
      const plan = planOf(item);
      const ok = pack.validatePlan(plan, ctx).ok;
      return chip(ownName(item), ok ? lineOf(plan, pack.countDaysOff(plan, ctx)) : t('own.breaksRules'),
        { 'aria-pressed': String(item === ownShown), dataset: { own: String(item.scenario.own.number), handle } }, () => choose(item.scenario.plan.index, handle, item.id));
    });
    // An own plan made for other answers: fit it to these, or go back to the answers it was made for.
    function openStale(item) {
      const adapt = () => {
        const at = plans[item.scenario.plan.index] ? item.scenario.plan.index : bySlider();
        let next = null;
        try { next = pack.nearestValid(planOf(item), plans[at].plan, ctx); } catch { /* the plan cannot be fitted */ }
        let ok = false;
        try { ok = Boolean(next) && pack.validatePlan(next, ctx).ok; } catch { /* as above */ }
        sheet.close();
        if (!ok || !ownPlanList.update(item.id, { answers: state.answers, weight: state.weight, index: at, plan: next, kindergarten: state.kindergarten }).ok) { toast(t('own.adaptFailed')); return; }
        toast(t('own.adapted', { name: ownName(item) }));
        choose(at, `own-${item.scenario.own.number}`, item.id);
      };
      const sheet = openSheet(ownName(item), h('div', { class: 'stack', id: 'own-stale' },
        h('p', {}, t('own.otherAnswers.text')),
        h('div', { class: 'row wrap' },
          !isExample(state.answers) && button(t('own.adapt'), { variant: 'primary', id: 'own-adapt', onClick: adapt }),
          button(t('own.openOriginal'), { id: 'own-original', onClick: () => openScenario(item.scenario, () => sheet.close(), item) }))));
    }
    const togetherPick = result.picks.find((p) => p.label === 'mostTogether');
    const togetherNote = () => {
      if (ownShown || !togetherPick || indexOf(togetherPick) !== index) return null;
      const fewer = mostTime ? (mostTime.daysOff.daysWithSomeoneHome ?? 0) - (togetherPick.daysOff.daysWithSomeoneHome ?? 0) : 0;
      return h('p', { class: 'scene-note', dataset: { together: 'note' } }, fewer >= 0.5
        ? t('together.tradeoff', { weeks: weeks(fewer), plan: t('label.mostTime') })
        : t('together.noTradeoff'));
    };
    const moreOptions = h('details', { id: 'more-options', open: moreOpen },
      h('summary', {}, t('planner.moreOptions')),
      h('div', { class: 'slider' },
        h('label', { for: 'weight', class: 'visually-hidden' }, t('plans.sliderLabel')),
        range,
        h('datalist', { id: 'weight-ticks' }, ticks.map((x) => h('option', { value: String(x.value), label: t(`label.${x.label}`) }))),
        h('div', { class: 'slider-ends', 'aria-hidden': 'true' }, h('span', {}, t('plans.moreTime')), h('span', {}, t('plans.morePay'))),
        h('p', { id: 'weight-help', class: 'small muted' }, t('planner.sliderHelp', { count: frontier.length }))));
    moreOptions.addEventListener('toggle', () => { moreOpen = moreOptions.open; });
    const chooser = h('section', { class: 'card stack', id: 'chooser', 'aria-labelledby': 'chooser-h' },
      h('h2', { id: 'chooser-h' }, t('plans.sliderTitle')),
      h('div', { class: 'plan-chips', id: 'picks', role: 'group', 'aria-label': t('plans.suggested') }, pickChips),
      ownChips.length > 0 && h('div', { class: 'plan-chips', id: 'own-plans', role: 'group', 'aria-label': t('own.title') }, ownChips),
      togetherNote(),
      moreOptions);
    // Under the timeline, where its dotted line is: the date the leave is used by.
    const useByLine = result.useBy?.date && h('p', { class: 'small', id: 'use-by-shown' }, t('useBy.shown', { date: date(result.useBy.date) }), ' ',
      button(t('useBy.change'), { variant: 'quiet small', onClick: () => openPanel('useBy') }));
    // What the answers give, for the sheet that covers the plan on a phone.
    liveResult.textContent = `${ownShown ? ownName(ownShown) : pickLabel(index)}: ${check.ok ? lineOf(plan, off) : t('own.breaksRules')}`;

    main.replaceChildren(...[
      example, chooser, editor.card, useByLine, editor.problems, top,
      isExample(state.answers) ? h('p', { class: 'small muted', id: 'save-later' }, t('planner.saveLater')) : saveShareCard(data, () => state.planIndex),
      entitled, benefits,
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
      // The plan is behind the sheet: one line at the top says what the answers give as they change.
      const sheet = openSheet(t('panel.title'), h('div', { class: 'stack' }, liveResult, panel.el));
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
