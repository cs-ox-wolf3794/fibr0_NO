// Saving, sharing and opening plans, all on this device: save as a scenario, a share link with
// the plan in the part after # (which the browser never sends to a server), a QR code of that
// link, a file to download, and a file to open. Opening a plan from a link or a file always shows
// it first and asks before it replaces the answers.
import { h, svg, icon } from '../dom.js';
import { t, sentence } from '../i18n.js';
import { kr, date, weeks, num } from '../format.js';
import { state, save } from '../store.js';
import { toHousehold, optionsFor, answersKey, defaultAnswers } from '../model.js';
import { compute, packOf, editsFor } from '../engine.js';
import { isOwn } from '../plans.js';
import { button, notice, openSheet, toast } from '../components/controls.js';
import { toScenario, encodeShare, parseScenarioFile, scenarioFile, MAX_LINK, MAX_BYTES } from '../scenario.js';
import { scenarioStore } from '../storage.js';
import { qrMatrix, versionFor, textBytes } from '../qr.js';
import { yearlyMoney, payOver, yearsCovering, parentDaysAtHome, daysAtHome, periodFor, periodFigures, planLine } from './shared.js';

export const scenarios = scenarioStore();

const copy = (value) => JSON.parse(JSON.stringify(value));
const localDay = (when) => {
  const d = new Date(when);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const today = () => localDay(Date.now());

// "Plan A · 24 Dec 2026", or "Min plan 2 · 24 Dec 2026" for a plan the user made on the timeline.
export const scenarioLabel = (item) => (isOwn(item)
  ? t('own.label', { number: item.scenario.own.number, date: date(localDay(item.savedAt)) })
  : t('scenario.label', { letter: item.letter, date: date(localDay(item.savedAt)) }));

// The scenario for the answers now, the slider and the plan at this place on the frontier.
export function currentScenario(data, index) {
  return toScenario({ answers: state.answers, weight: state.weight, index, edits: Object.fromEntries(data.edits.entries()), kindergarten: state.kindergarten });
}

// The figures of a scenario: its plan (changed by hand, if it was and the change is still
// allowed), the money over the years shown and the days at home. null when there is no plan.
export async function figuresOf(scenario) {
  const a = scenario.answers;
  const data = await compute(toHousehold(a), optionsFor(a));
  if (!data || data.invalid || !data.result || data.result.plans.length === 0) return null;
  const { ctx, result: { frontier, plans } } = data;
  const pack = packOf(ctx);
  let index = scenario.plan.index;
  const moved = !plans[index];
  if (moved) index = frontier.indexOf(pack.rank(frontier, scenario.plan.weight / 100)[0]);
  const own = scenario.edits[String(index)];
  let edited = false;
  try { edited = Boolean(own) && pack.validatePlan(own, ctx).ok; } catch { /* a changed plan that does not fit these answers */ }
  const plan = edited ? own : plans[index].plan;
  const pay = payOver(plan, ctx, yearsCovering([...plans.map((c) => c.plan), plan], ctx));
  const off = edited ? pack.countDaysOff(plan, ctx) : plans[index].daysOff;
  const period = periodFigures(plan, ctx, periodFor(data, [plan]));
  const line = planLine(period, off, Boolean(ctx.people.mother && ctx.people.partner));
  return { ctx, index, moved, edited, plan, pay, year: yearlyMoney(pay, ctx), off, period, line, reconciled: pack.reconcilePlan(plan, ctx) };
}

const summaryOf = (figures) => (figures ? { gross: Math.round(figures.year.gross), net: Math.round(figures.year.net) } : null);

// Saves a scenario on this device. Returns the saved item, or null (and says why).
export async function saveScenario(scenario) {
  const same = scenarios.list().find((item) => JSON.stringify(item.scenario) === JSON.stringify(scenario));
  if (same) {
    toast(t('scenario.already', { label: scenarioLabel(same) }));
    return same;
  }
  const result = scenarios.add(scenario, summaryOf(await figuresOf(scenario)));
  if (!result.ok) {
    toast(t(`scenario.error.${result.reason}`));
    return null;
  }
  toast(t('scenario.saved', { label: scenarioLabel(result.item) }));
  return result.item;
}

// Replaces the answers, the slider, the chosen plan and the changed plans with a scenario's,
// and shows its plan. A changed plan for a parent the household does not have is left out.
// item: the saved item the scenario comes from, when it is one. A changed plan is shown as the
// own plan it is, or becomes a new own plan.
export async function applyScenario(scenario, item = null) {
  const answers = copy(scenario.answers);
  const parents = answers.householdType === 'single' ? [answers.p0.role === 'mother' ? 'mother' : 'partner'] : ['mother', 'partner'];
  const edits = Object.fromEntries(Object.entries(copy(scenario.edits)).filter(([, plan]) => plan.segments.every((s) => parents.includes(s.parent))));
  Object.assign(state, {
    answers, kindergarten: copy(scenario.kindergarten ?? null),
    weight: scenario.plan.weight, planIndex: scenario.plan.index, ownId: null,
  });
  save();
  // The plan saved, or the nearest one if the rules have changed since.
  const index = (await figuresOf(scenario).catch(() => null))?.index ?? scenario.plan.index;
  state.planIndex = index;
  const changed = edits[String(index)];
  if (item && isOwn(item) && item.scenario.plan.index === index) state.ownId = item.id;
  else if (changed) {
    const mine = editsFor(answersKey(answers));
    if (mine.set(index, changed) === false) mine.setForVisit(index, changed);
  }
  save();
  if (location.hash === `#/plan/${Number(index)}`) {
    window.dispatchEvent(new Event('vugge:refresh-route'));
    return;
  }
  location.hash = `#/plan/${Number(index)}`;
}

// Something has been filled in that opening a plan would replace.
const hasAnswers = () => JSON.stringify(state.answers) !== JSON.stringify(defaultAnswers());

// Asks before replacing answers that are already there.
export function openScenario(scenario, before = () => {}, item = null) {
  if (!hasAnswers()) { before(); applyScenario(scenario, item); return; }
  const sheet = openSheet(t('scenario.replaceTitle'), h('div', { class: 'stack', id: 'replace-sheet' },
    h('p', {}, t('scenario.replaceText')),
    h('div', { class: 'row wrap' },
      button(t('scenario.replace'), { variant: 'primary', id: 'replace-confirm', onClick: () => { sheet.close(); before(); applyScenario(scenario, item); } }),
      button(t('scenario.cancel'), { variant: 'quiet', onClick: () => sheet.close() }))));
}

// --- a short description of a scenario, for the sheet that shows an incoming plan ---------------
function describe(scenario) {
  const a = scenario.answers;
  const parents = a.householdType === 'single' ? ['p0'] : ['p0', 'p1'];
  const income = (p) => [p.employee, p.self0, p.freelance, p.benefit].find((n) => n !== null && n !== undefined);
  return h('ul', { class: 'lines scenario-facts' },
    h('li', {}, t(a.eventType === 'birth' ? (a.born ? 'scenario.fact.born' : 'scenario.fact.due') : 'scenario.fact.takeover', { date: date(a.born && a.eventType === 'birth' ? a.birthDate : a.date) }),
      a.children > 1 ? ` · ${t('scenario.fact.children', { count: num(a.children) })}` : ''),
    parents.map((key) => {
      const p = a[key];
      const amount = income(p);
      return h('li', {}, sentence(t(`role.${p.role}`)), ': ', t(`opt.work.${p.work}`), amount === undefined || p.work === 'none' ? '' : ` · ${kr(amount)}`);
    }));
}

function figuresBlock(figures) {
  if (!figures) return notice('warning', h('p', {}, t('scenario.noPlan')));
  const roleOf = (parent) => sentence(t(`role.${figures.ctx.people[parent].role}`));
  return h('div', { class: 'stack-s scenario-figures' },
    h('dl', { class: 'facts' },
      h('div', {}, h('dt', {}, t('plan.beforeTaxYear')), h('dd', {}, kr(figures.year.gross))),
      h('div', {}, h('dt', {}, t('plan.afterTaxYear')), h('dd', {}, kr(figures.year.net))),
      h('div', {}, h('dt', {}, t('plan.timeAtHome')), h('dd', {}, weeks(daysAtHome(figures.off)))),
      Object.keys(figures.off.parents).map((parent) => h('div', {}, h('dt', {}, t('compare.daysFor', { role: roleOf(parent) })), h('dd', {}, weeks(parentDaysAtHome(figures.off.parents[parent])))))),
    figures.edited && h('p', { class: 'small muted' }, t('scenario.edited')),
    figures.moved && h('p', { class: 'small muted' }, t('scenario.moved')));
}

// The sheet for a plan from a share link or a file: what it is, its figures, and open or save.
export function openIncoming(scenario, source, onSaved = () => {}) {
  const figures = h('div', { 'aria-live': 'polite' }, h('p', { class: 'small muted' }, t('plans.calculating')));
  const body = h('div', { class: 'stack', id: 'incoming-sheet', dataset: { source } },
    h('p', {}, t(source === 'link' ? 'incoming.linkText' : 'incoming.fileText')),
    describe(scenario),
    figures,
    h('div', { class: 'row wrap' },
      button([icon('arrow'), t('incoming.open')], { variant: 'primary', id: 'incoming-open', onClick: () => openScenario(scenario, () => sheet.close()) }),
      button([icon('saved'), t('incoming.save')], { id: 'incoming-save', onClick: async () => { if (await saveScenario(scenario)) { sheet.close(); onSaved(); } } })),
    h('p', { class: 'small muted' }, t('incoming.private')));
  const sheet = openSheet(t(source === 'link' ? 'incoming.linkTitle' : 'incoming.fileTitle'), body);
  figuresOf(scenario).then((f) => { figures.replaceChildren(figuresBlock(f)); body.dataset.ready = 'true'; }, (error) => {
    console.error(error);
    figures.replaceChildren(figuresBlock(null));
    body.dataset.ready = 'true';
  });
  return sheet;
}

export function incomingProblem(reason) {
  openSheet(t('incoming.problemTitle'), h('div', { class: 'stack', id: 'incoming-problem' },
    notice('warning', h('p', {}, t(`incoming.problem.${reason}`)))));
}

// --- share link -----------------------------------------------------------------------------
export const shareLink = (data) => `${location.origin}${location.pathname}#/s/${data}`;

async function copyText(text, fallback) {
  try {
    await navigator.clipboard.writeText(text);
    toast(t('share.copied'));
  } catch {
    fallback?.();
    toast(t('share.copyYourself'));
  }
}

const fileDay = () => today();

// Downloads text as a file, made in the browser (a blob: address; nothing is uploaded).
function download(text, type, name) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = h('a', { href: url, download: name, class: 'visually-hidden' });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadScenario(scenario) {
  download(scenarioFile(scenario), 'application/json', `vugge-plan-${fileDay()}.json`);
  toast(t('file.downloaded'));
}

export async function openShareSheet(scenario) {
  const body = h('div', { class: 'stack', id: 'share-sheet' },
    h('p', {}, t('share.text')),
    notice('', h('p', {}, t('share.private'))));
  let link;
  try { link = shareLink(await encodeShare(scenario)); } catch { /* offer the file instead */ }
  if (!link || link.length > MAX_LINK) {
    body.append(notice('warning', h('p', {}, t(link ? 'share.tooLong' : 'share.unsupported'))),
      h('div', {}, button([icon('download'), t('save.download')], { variant: 'primary', id: 'share-file', onClick: () => downloadScenario(scenario) })));
  } else {
    const code = h('code', { id: 'share-link', class: 'share-link', tabindex: 0 }, link);
    const showLink = () => { details.open = true; window.getSelection()?.selectAllChildren(code); };
    const details = h('details', {}, h('summary', {}, t('share.showLink')), code);
    body.append(
      h('div', { class: 'row wrap' },
        typeof navigator.share === 'function' && button([icon('share'), t('share.system')], { variant: 'primary', id: 'share-system', onClick: async () => {
          try { await navigator.share({ title: t('share.title'), url: link }); } catch { /* closed by the user */ }
        } }),
        button([icon('share'), t('share.copy')], { variant: typeof navigator.share === 'function' ? '' : 'primary', id: 'share-copy', onClick: () => copyText(link, showLink) }),
        button([icon('qr'), t('save.qr')], { id: 'share-qr', onClick: () => openQrSheet(link) })),
      details);
  }
  return openSheet(t('share.title'), body);
}

// --- QR code --------------------------------------------------------------------------------
// The QR code of a text as an SVG: white background with four modules of quiet zone, black
// modules drawn as one path of horizontal runs.
export function qrSvg(text, label) {
  const { size, modules } = qrMatrix(text);
  const quiet = 4;
  const n = size + quiet * 2;
  let d = '';
  modules.forEach((row, y) => {
    for (let x = 0; x < size; x += 1) {
      if (!row[x]) continue;
      let run = 1;
      while (x + run < size && row[x + run]) run += 1;
      d += `M${x + quiet} ${y + quiet}h${run}v1h-${run}z`;
      x += run - 1;
    }
  });
  return svg('svg', { viewBox: `0 0 ${n} ${n}`, class: 'qr', role: 'img', 'aria-label': label, 'shape-rendering': 'crispEdges', dataset: { modules: String(n) } },
    svg('rect', { width: n, height: n, fill: '#fff' }),
    svg('path', { d, fill: '#000' }));
}

export function openQrSheet(link) {
  const body = h('div', { class: 'stack', id: 'qr-sheet' });
  if (versionFor(textBytes(link).length) === null) {
    body.append(notice('warning', h('p', {}, t('qr.tooLong'))));
  } else {
    const code = qrSvg(link, t('qr.label'));
    body.append(
      h('p', {}, t('qr.text')),
      h('div', { class: 'qr-frame' }, code),
      h('p', { class: 'small muted' }, t('share.private')),
      h('div', {}, button([icon('download'), t('qr.download')], { id: 'qr-download', onClick: () => {
        download(new XMLSerializer().serializeToString(code), 'image/svg+xml', `vugge-qr-${fileDay()}.svg`);
        toast(t('file.downloaded'));
      } })));
  }
  return openSheet(t('qr.title'), body);
}

// --- opening a file ---------------------------------------------------------------------------
// A hidden file input (choosing a file is not free text) and what to do with the chosen file.
export function fileInput(onSaved) {
  const input = h('input', { type: 'file', accept: 'application/json,.json', class: 'scenario-file', hidden: true, 'aria-hidden': 'true', tabindex: -1 });
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    let read = { ok: false, reason: 'unreadable' };
    if (file.size <= MAX_BYTES) {
      try {
        const text = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(reader.error);
          reader.onabort = () => reject(new Error('File reading cancelled'));
          reader.readAsText(file);
        });
        read = parseScenarioFile(text);
      } catch { /* unreadable file */ }
    }
    if (read.ok) openIncoming(read.scenario, 'file', onSaved);
    else incomingProblem(read.reason);
  });
  return input;
}

// --- the Save and share area of the plans and the plan pages ------------------------------------
// index() is the place on the frontier of the plan shown.
export function saveShareCard(data, index) {
  const scenario = () => currentScenario(data, index());
  const input = fileInput();
  return h('section', { class: 'card', id: 'save-share', 'aria-labelledby': 'save-share-h' },
    h('h2', { id: 'save-share-h' }, t('save.title')),
    h('p', { class: 'small muted' }, t('save.text')),
    h('div', { class: 'pills' },
      button([icon('saved'), t('save.scenario')], { variant: 'small', id: 'save-scenario', onClick: () => {
        // A plan changed on the timeline is in the list already, as an own plan.
        const mine = data.edits.own();
        if (mine && mine.scenario.plan.index === index()) toast(t('own.alreadySaved', { name: t('own.name', { number: mine.scenario.own.number }) }));
        else saveScenario(scenario());
      } }),
      button([icon('share'), t('save.share')], { variant: 'small', id: 'save-share-link', onClick: () => openShareSheet(scenario()) }),
      button([icon('qr'), t('save.qr')], { variant: 'small', id: 'save-qr', onClick: async () => {
        try { openQrSheet(shareLink(await encodeShare(scenario()))); } catch { openShareSheet(scenario()); }
      } }),
      button([icon('download'), t('save.download')], { variant: 'small', id: 'save-download', onClick: () => downloadScenario(scenario()) }),
      button([icon('upload'), t('save.open')], { variant: 'small', id: 'save-open', onClick: () => input.click() }),
      input),
    h('p', { class: 'small' }, h('a', { href: '#/mine' }, t('save.seeSaved'))));
}
