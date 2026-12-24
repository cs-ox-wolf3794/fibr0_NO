// Saved plans: the scenarios kept on this device, with open, compare and delete, and a side-by-side
// comparison of any two (they may have different answers).
import { h, icon } from '../dom.js';
import { t, sentence } from '../i18n.js';
import { kr, date, weeks } from '../format.js';
import { state } from '../store.js';
import { isComplete, isAvailableCountry } from '../model.js';
import { button, notice, openSheet, toast } from '../components/controls.js';
import { timeline, timelineLegend } from '../components/timeline.js';
import { copyable } from '../components/data-table.js';
import { MAX_SCENARIOS } from '../storage.js';
import { parentDaysAtHome, daysAtHome, currentComputation } from './shared.js';
import { scenarios, scenarioLabel, figuresOf, openScenario, openShareSheet, downloadScenario, fileInput, saveScenario, currentScenario } from './share.js';

const PARENTS = ['mother', 'partner'];

// The weekdays a parent is away from work in a plan: benefit, holiday, unpaid and care leave.
const leaveWeekdays = (p) => (p ? (p.benefitWeekdays ?? 0) + (p.holidayWeekdays ?? 0) + (p.unpaidWeekdays ?? 0) + (p.careLeaveWeekdays ?? 0) : null);

function compareTable(items) {
  const roleIn = (f, parent) => f?.ctx.people[parent]?.role;
  const roles = (parent) => [...new Set(items.map(({ figures }) => roleIn(figures, parent)).filter(Boolean))].map((r) => t(`role.${r}`)).join(' / ');
  const cell = (fn) => ({ figures }) => {
    if (!figures) return '–';
    const value = fn(figures);
    return value === null || value === undefined ? '–' : value;
  };
  const arrivalKey = (f) => (f.ctx.isBirth ? (f.ctx.household.event.birthDate ? 'timeline.birth' : 'timeline.due') : 'timeline.takeover');
  const rows = [
    [t('compare.arrival'), cell((f) => `${sentence(t(arrivalKey(f)))}: ${date(f.ctx.arrival)}`)],
    [t('compare.years'), cell((f) => (f.pay.years.fromYear === f.pay.years.toYear ? String(f.pay.years.fromYear) : `${f.pay.years.fromYear}–${f.pay.years.toYear}`))],
    [t('compare.totalBeforeTax'), cell((f) => kr(f.pay.gross))],
    [t('compare.totalAfterTax'), cell((f) => kr(f.pay.estimatedNet))],
    [t('plan.beforeTaxYear'), cell((f) => kr(f.year.gross))],
    [t('plan.afterTaxYear'), cell((f) => kr(f.year.net))],
    [t('plan.timeAtHome'), cell((f) => weeks(daysAtHome(f.off)))],
    ...PARENTS.filter((p) => items.some(({ figures }) => roleIn(figures, p))).flatMap((parent) => [
      [t('compare.daysFor', { role: roles(parent) }), cell((f) => (f.off.parents[parent] ? weeks(parentDaysAtHome(f.off.parents[parent])) : null))],
      [t('compare.leaveFor', { role: roles(parent) }), cell((f) => { const n = leaveWeekdays(f.reconciled.parents[parent]); return n === null ? null : weeks(n); })],
    ]),
    [t('compare.together'), cell((f) => weeks(f.off.daysWithBothHome ?? 0))],
    [t('compare.coverage'), cell((f) => `${f.ctx.quota[f.plan.rate].coveragePercent} %`)],
  ];
  return copyable(h('table', { id: 'scenario-compare-table', class: 'figures' },
    h('caption', { class: 'visually-hidden' }, t('scenarios.compareTitle')),
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, t('compare.measure')), items.map(({ item }) => h('th', { scope: 'col', class: 'num' }, scenarioLabel(item))))),
    h('tbody', {}, rows.map(([label, value]) => h('tr', {}, h('th', { scope: 'row' }, label), items.map((entry) => h('td', { class: 'num' }, value(entry))))))), t('scenarios.compareTitle'));
}

function timelineOf({ item, figures }) {
  const body = figures
    ? timeline({ plan: figures.plan, ctx: figures.ctx, roleOf: (parent) => t(`role.${figures.ctx.people[parent].role}`), adjust: false, arrivalLabel: t(figures.ctx.isBirth ? (figures.ctx.household.event.birthDate ? 'timeline.birth' : 'timeline.due') : 'timeline.takeover') })
    : notice('warning', h('p', {}, t('scenario.noPlan')));
  return h('div', { class: 'stack-s compare-timeline' }, h('h3', {}, scenarioLabel(item)), body);
}

async function compareSection(items) {
  const both = await Promise.all(items.map(async (item) => ({ item, figures: await figuresOf(item.scenario).catch(() => null) })));
  return h('section', { class: 'card', id: 'scenario-compare', 'aria-labelledby': 'scenario-compare-h' },
    h('h2', { id: 'scenario-compare-h', tabindex: -1 }, t('scenarios.compareTitle')),
    h('p', { class: 'small muted' }, t('scenarios.compareHelp')),
    compareTable(both),
    h('h3', {}, t('timeline.title')),
    timelineLegend(),
    h('div', { class: 'compare-timelines' }, both.map(timelineOf)),
    both.some(({ figures }) => figures?.edited) && h('p', { class: 'small muted' }, t('scenario.edited')));
}

export async function renderScenarios(root, isCurrent, after) {
  const heading = h('h1', { tabindex: -1 }, t('scenarios.title'));
  const compareHolder = h('div', { 'aria-live': 'polite' });
  const chosen = new Set();
  const redraw = () => renderScenarios(root, isCurrent);
  const items = scenarios.list();

  const compareButton = button([icon('compare'), t('scenarios.compare')], { variant: 'primary small', id: 'scenario-compare-button', disabled: true });
  compareButton.addEventListener('click', async () => {
    const pair = items.filter((item) => chosen.has(item.id));
    compareHolder.replaceChildren(h('div', { class: 'skeleton', role: 'status', 'aria-label': t('plans.calculating') }));
    const section = await compareSection(pair);
    compareHolder.replaceChildren(section);
    section.querySelector('h2').focus({ preventScroll: true });
    section.scrollIntoView({ block: 'start' });
  });

  const list = h('ul', { class: 'scenario-list', id: 'scenario-list' }, items.map((item) => {
    const available = isAvailableCountry(item.scenario.country);
    const toggle = button([icon('compare'), t('scenarios.choose')], { variant: 'quiet small', 'aria-pressed': 'false', disabled: !available, dataset: { action: 'compare' } });
    toggle.addEventListener('click', () => {
      if (chosen.has(item.id)) chosen.delete(item.id);
      else if (chosen.size < 2) chosen.add(item.id);
      else toast(t('scenarios.twoOnly'));
      toggle.setAttribute('aria-pressed', String(chosen.has(item.id)));
      compareButton.disabled = chosen.size !== 2;
    });
    const label = scenarioLabel(item);
    const a = item.scenario.answers;
    return h('li', { class: 'card scenario-item', dataset: { id: item.id, letter: item.letter } },
      h('div', { class: 'row spread' }, h('h3', { class: 'scenario-name' }, label), h('span', { class: 'chip' }, a.householdType === 'single' ? t('scenarios.one') : t('scenarios.two'))),
      h('p', { class: 'small muted' }, t(a.eventType === 'birth' ? (a.born ? 'scenario.fact.born' : 'scenario.fact.due') : 'scenario.fact.takeover', { date: date(a.born && a.eventType === 'birth' ? a.birthDate : a.date) })),
      !available && notice('warning', h('p', {}, t('incoming.problem.country'))),
      available && item.summary && h('dl', { class: 'facts' },
        h('div', {}, h('dt', {}, t('plan.beforeTaxYear')), h('dd', {}, kr(item.summary.gross))),
        h('div', {}, h('dt', {}, t('plan.afterTaxYear')), h('dd', {}, kr(item.summary.net)))),
      h('div', { class: 'pills' },
        button([icon('arrow'), t('scenarios.open')], { variant: 'small', disabled: !available, dataset: { action: 'open' }, 'aria-label': `${t('scenarios.open')}: ${label}`, onClick: () => openScenario(item.scenario) }),
        toggle,
        button([icon('share'), t('save.share')], { variant: 'quiet small', disabled: !available, dataset: { action: 'share' }, 'aria-label': `${t('save.share')}: ${label}`, onClick: () => openShareSheet(item.scenario) }),
        button([icon('download'), t('save.download')], { variant: 'quiet small', dataset: { action: 'download' }, 'aria-label': `${t('save.download')}: ${label}`, onClick: () => downloadScenario(item.scenario) }),
        button([icon('cross'), t('scenarios.delete')], { variant: 'quiet small', dataset: { action: 'delete' }, 'aria-label': `${t('scenarios.delete')}: ${label}`, onClick: () => {
          scenarios.remove(item.id);
          toast(t('scenarios.deleted', { label }));
          redraw().then(() => document.getElementById('scenarios-h')?.focus());
        } })));
  }));

  const input = fileInput(redraw);
  const current = isComplete(state.answers) && state.done ? await currentComputation().catch(() => null) : null;
  if (!isCurrent()) return;
  const canSave = Boolean(current?.result?.plans?.length);
  const saveCurrent = canSave && button([icon('saved'), t('scenarios.saveCurrent')], { variant: 'small', id: 'scenarios-save', onClick: async () => {
    const index = Number.isInteger(state.planIndex) && current.result.plans[state.planIndex] ? state.planIndex : 0;
    if (await saveScenario(currentScenario(current, index))) redraw();
  } });
  const deleteAll = items.length > 0 && button([icon('cross'), t('scenarios.deleteAll')], { variant: 'quiet small', id: 'scenarios-delete-all', onClick: () => {
    const sheet = openSheet(t('scenarios.deleteAllTitle'), h('div', { class: 'stack' },
      h('p', {}, t('scenarios.deleteAllText', { count: items.length })),
      h('div', { class: 'row wrap' },
        button(t('scenarios.deleteAllConfirm'), { variant: 'danger', id: 'scenarios-delete-confirm', onClick: () => { scenarios.clear(); sheet.close(); toast(t('scenarios.allDeleted')); redraw(); } }),
        button(t('scenario.cancel'), { variant: 'quiet', onClick: () => sheet.close() }))));
  } });

  root.replaceChildren(heading,
    h('p', { class: 'lead' }, t('scenarios.intro', { max: MAX_SCENARIOS })),
    h('div', { class: 'pills' }, saveCurrent,
      button([icon('upload'), t('save.open')], { variant: 'small', id: 'scenarios-open-file', onClick: () => input.click() }), input),
    h('section', { class: 'stack', 'aria-labelledby': 'scenarios-h' },
      h('div', { class: 'row spread' }, h('h2', { id: 'scenarios-h', tabindex: -1 }, t('scenarios.saved', { count: items.length, max: MAX_SCENARIOS })), items.length > 1 && compareButton),
      items.length > 1 && h('p', { class: 'small muted' }, t('scenarios.compareHint')),
      items.length === 0 ? h('div', { class: 'card flat', id: 'scenarios-empty' }, h('p', {}, t('scenarios.empty'))) : list,
      deleteAll && h('div', {}, deleteAll)),
    compareHolder,
    notice('', h('p', {}, t('scenarios.private'))));
  after?.();
}
