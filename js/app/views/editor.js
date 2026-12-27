// The timeline of one plan as an editor, used by the planner and by the plan in detail: the
// timeline itself, the buttons that add a period, undo and reset, the sheets, and what is wrong
// when the plan breaks a rule.
import { h } from '../dom.js';
import { t, tCode, sentence } from '../i18n.js';
import { date, num, num2 } from '../format.js';
import { packOf, ownPlanList } from '../engine.js';
import { button, notice, sourceLinks, toast, openSheet } from '../components/controls.js';
import { timeline, timelineLegend, periodsInViolation } from '../components/timeline.js';
import { openPeriodSheet, openAddSheet } from '../components/period-sheet.js';
import { periodFor } from './shared.js';

// Changes made in this visit, newest last, for Undo: each entry is the plan before a change
// (null for the plan as suggested). Kept per calculation and plan.
// Whether the timeline is zoomed in, for this visit. Zoomed out, the whole plan fits the screen.
let zoomed = false;
const histories = new Map();
const lastValid = new Map();

// Ctrl+Z or Cmd+Z outside a field takes back the last change to the plan on show.
let undoShown = () => {};
window.addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.key.toLowerCase() !== 'z' || event.target.closest?.('input, textarea, select')) return;
  event.preventDefault();
  undoShown();
});

// options: { data, index, labelOf, onChange(focusKey) }. onChange is called after every change to
// the plan; the caller then draws again with a new planEditor.
// Returns { plan, check, edited, card, problems }: problems is the card that says which rules the
// plan breaks, or null.
export function planEditor({ data, index, labelOf, onChange }) {
  const { ctx, result, edits } = data;
  const pack = packOf(ctx);
  const candidate = result.plans[index];
  // The first change makes the suggested plan an own plan; its history follows it there.
  const keyNow = () => `${data.key}|${index}|${edits.own()?.id ?? ''}`;
  const key = keyNow();
  if (!histories.has(key)) histories.set(key, []);
  const history = histories.get(key);
  const follow = () => { const now = keyNow(); histories.set(now, history); if (lastValid.has(key)) lastValid.set(now, lastValid.get(key)); };
  const roleOf = (parent) => t(`role.${ctx.people[parent].role}`);
  const planNow = () => edits.get(index) ?? candidate.plan;
  const edited = edits.has(index);
  const plan = planNow();
  const check = pack.validatePlan(plan, ctx);
  if (check.ok) lastValid.set(key, plan);
  const violationText = (v) => tCode('violation', v.code, { ...v, role: v.parent && ctx.people[v.parent] ? roleOf(v.parent) : '' });
  const segmentWhat = (s) => (s.type === 'benefit' ? t('segment.benefitWithPercent', { percent: num2(s.benefitPercent), bucket: t(`bucket.${s.bucket}`) }) : t(`segment.${s.type}`));

  const commit = (next, focusKey, replace = null) => {
    const before = edits.get(index) ?? null;
    if (edits.set(index, next, replace) === false) { askWhichToReplace(next, focusKey); return; }
    history.push(before);
    if (history.length > 20) history.shift();
    follow();
    const made = !before && edits.own();
    if (made) toast(t('own.created', { name: t('own.name', { number: made.scenario.own.number }) }));
    onChange(focusKey);
  };
  // Five own plans is the most: the new one takes the place of one the user points at.
  function askWhichToReplace(next, focusKey) {
    const sheet = openSheet(t('own.limitTitle'), h('div', { class: 'stack', id: 'own-limit' },
      h('p', {}, t('own.limitText')),
      h('div', { class: 'row wrap' }, ownPlanList.list().map((item) => button(t('own.replace', { name: t('own.name', { number: item.scenario.own.number }) }), {
        dataset: { replace: String(item.scenario.own.number) }, onClick: () => { sheet.close(); commit(next, focusKey, item.id); },
      }))),
      h('div', {}, button(t('scenario.cancel'), { variant: 'quiet', onClick: () => { sheet.close(); onChange(focusKey); } }))));
  }
  const undo = () => {
    if (history.length === 0) return;
    const previous = history.pop();
    if (previous) edits.set(index, previous);
    else edits.delete(index);
    follow();
    onChange('undo');
  };
  const fix = () => commit(pack.nearestValid(planNow(), lastValid.get(key) ?? candidate.plan, ctx), 'fix');

  const status = h('p', { class: 'small', role: 'status', id: 'plan-status' }, check.ok ? t('adjust.valid') : t('adjust.invalid', { count: check.violations.length }));
  const sheetOptions = { getPlan: planNow, ctx, roleOf, labelOf, onChange: (next) => commit(next), onFix: fix };
  const addButton = button(t('timeline.add'), { variant: 'small', id: 'period-add', dataset: { handle: 'add' }, onClick: () => openAddSheet(sheetOptions) });
  const undoButton = button(t('timeline.undo'), { variant: 'quiet small', id: 'plan-undo', disabled: history.length === 0, dataset: { handle: 'undo' }, onClick: undo });
  const resetButton = edited && button(t('adjust.reset'), { variant: 'quiet small', dataset: { handle: 'reset' }, onClick: () => { history.push(edits.get(index) ?? null); edits.delete(index); follow(); toast(t('adjust.resetDone')); onChange('add'); } });
  const zoomButton = button(t(zoomed ? 'timeline.zoomOut' : 'timeline.zoomIn'), { variant: 'quiet small', id: 'timeline-zoom', 'aria-pressed': String(zoomed), dataset: { handle: 'zoom' }, onClick: () => { zoomed = !zoomed; onChange('zoom'); } });
  const period = periodFor(data, [plan]);
  const useByDate = result.useBy?.date ?? null;
  const firstDay = plan.segments.map((s) => s.from).sort()[0];
  const arrivalLabel = t(ctx.isBirth ? (ctx.household.event.birthDate ? 'timeline.birth' : 'timeline.due') : 'timeline.takeover');
  const card = h('section', { class: 'card', id: 'timeline-card', 'aria-labelledby': 'timeline-h' },
    h('h2', { id: 'timeline-h' }, t('timeline.title')),
    timeline({
      plan, ctx, roleOf, arrivalLabel, editable: true, zoomed, range: { from: period.from, to: period.to }, useBy: useByDate,
      invalid: check.ok ? new Set() : periodsInViolation(pack.toPeriods(plan, ctx), check.violations),
      onOpen: (at) => openPeriodSheet({ ...sheetOptions, index: at }),
      onPreview: (next) => {
        const live = pack.validatePlan(next, ctx);
        status.textContent = live.ok ? t('adjust.valid') : `${t('adjust.notAllowed')}: ${violationText(live.violations[0])}`;
      },
      onCommit: (next, focusKey) => commit(next, focusKey),
    }),
    // Under the timeline, so the plan itself comes first on a small screen.
    h('div', { class: 'row wrap', id: 'timeline-actions' }, addButton, undoButton, resetButton, zoomButton),
    timelineLegend(),
    h('p', { class: 'small muted', id: 'timeline-marks' }, [
      firstDay && t('timeline.starts', { date: date(firstDay) }),
      t('timeline.mark', { mark: arrivalLabel, date: date(ctx.arrival) }),
      useByDate && t('timeline.useBy', { date: date(useByDate) }),
    ].filter(Boolean).join(' ')),
    h('p', { class: 'small muted', id: 'timeline-help' }, t('timeline.help')),
    status,
    h('details', {},
      h('summary', {}, t('timeline.showTable')),
      h('div', { class: 'scroll-x', tabindex: 0, role: 'group', 'aria-label': t('timeline.tableLabel') },
        h('table', {},
          h('caption', { class: 'visually-hidden' }, t('timeline.tableLabel')),
          h('thead', {}, h('tr', {}, ['timeline.col.who', 'timeline.col.what', 'timeline.col.from', 'timeline.col.to'].map((k) => h('th', { scope: 'col' }, t(k))), h('th', { scope: 'col', class: 'num' }, t('timeline.col.weekdays')))),
          h('tbody', {}, [...plan.segments].sort((a, b) => a.from.localeCompare(b.from)).map((s) => h('tr', {},
            h('td', {}, sentence(roleOf(s.parent))), h('td', {}, sentence(segmentWhat(s))),
            h('td', {}, date(s.from)), h('td', {}, date(s.to)), h('td', { class: 'num' }, num(pack.segmentWeekdays(s, ctx.cal))))))))));

  const problems = check.ok ? null : h('section', { class: 'card', id: 'violations', 'aria-labelledby': 'violations-h' },
    h('h2', { id: 'violations-h' }, t('adjust.notAllowed')),
    notice('critical', h('ul', {}, check.violations.map((v) => h('li', { class: 'stack-s violation' }, h('span', {}, violationText(v)), v.sourceUrl && sourceLinks([v], labelOf))))),
    h('div', { class: 'row' }, button(t('period.fix'), { variant: 'primary small', id: 'plan-fix', dataset: { handle: 'fix' }, onClick: fix })),
    h('p', { class: 'small muted' }, t('adjust.fixOrReset')));

  undoShown = () => { if (card.isConnected) undo(); };
  return { plan, check, edited, card, problems };
}
