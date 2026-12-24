// The card where the parents set partial leave and unpaid leave themselves, and see what that
// does to the plan compared with leaving it to the optimizer.
import { h } from '../dom.js';
import { t, sentence } from '../i18n.js';
import { num, num2, signedNum, weeks, date } from '../format.js';
import { state, save } from '../store.js';
import { packOf } from '../engine.js';
import { toHousehold, optionsFor, isCustomized, withoutCustom, earliestBreak, canTakeUnpaid } from '../model.js';
import { compute } from '../engine.js';
import { button, segmented, decimalInput, notice } from '../components/controls.js';
import { numberTable } from '../components/data-table.js';
import { yearsCovering, payOver } from './shared.js';

const FIELDS = ['leaveMode', 'leavePercent', 'unpaid', 'unpaidWeeks', 'unpaidAfter'];
const MAX_WEEKS = 52;

// The parents who have foreldrepenger to arrange, with their key in the answers.
function parentsWithLeave(ctx) {
  const cases = { mother: ['bothEntitled', 'onlyMother', 'soleMother'], partner: ['bothEntitled', 'onlyPartner', 'solePartner'] };
  return Object.keys(cases)
    .filter((parent) => ctx.people[parent] && cases[parent].includes(ctx.case))
    .map((parent) => ({ parent, key: parent === 'partner' && state.answers.householdType === 'twoParents' ? 'p1' : 'p0', role: ctx.people[parent].role }));
}

function parentFields({ parent, key, role }, draft, ctx) {
  const p = draft[key];
  const box = h('div', { class: 'custom-parent stack-s', role: 'group', 'aria-labelledby': `custom-${key}`, dataset: { parent } });
  const label = (text) => h('p', { class: 'label', 'aria-hidden': 'true' }, text);
  const who = sentence(t(`role.${role}`));
  const min = earliestBreak(state.answers, key);
  p.unpaidAfter = Math.max(min, p.unpaidAfter);

  const draw = (focus) => {
    const week = h('p', { class: 'small', role: 'status' });
    const showWeek = () => {
      const off = p.leavePercent / 20;
      week.textContent = p.leavePercent === 100 ? t('custom.week.full') : t('custom.week', { leave: num2(p.leavePercent), off: num2(off), work: num2(5 - off) });
    };
    showWeek();
    const share = h('div', { class: 'stack-s' });
    const unpaid = h('div', { class: 'stack-s' });

    const drawUnpaid = () => {
      if (!canTakeUnpaid(p)) { unpaid.replaceChildren(label(t('custom.unpaid')), h('p', { class: 'small muted' }, t('custom.unpaid.notWithPartial'))); return; }
      unpaid.replaceChildren(...[
        label(t('custom.unpaid')),
        segmented({
          label: `${who}: ${t('custom.unpaid')}`, name: `custom-${key}-unpaid`, value: p.unpaid,
          options: [['auto', t('custom.unpaid.auto')], ['none', t('custom.unpaid.none')], ['after', t('custom.unpaid.after')], ['during', t('custom.unpaid.during')]].map(([value, text]) => ({ value, label: text })),
          onChange: (v) => { p.unpaid = v; draw(`custom-${key}-unpaid`); },
        }),
        ['after', 'during'].includes(p.unpaid) && decimalInput({
          label: t('custom.weeks'), id: `custom-${key}-weeks`, value: p.unpaidWeeks, min: 0.2, max: MAX_WEEKS, step: 0.2, unit: t('custom.unit.weeks'), hint: t('custom.weeks.hint'),
          onInput: (n) => { p.unpaidWeeks = n; },
        }),
        p.unpaid === 'during' && decimalInput({
          label: t('custom.afterWeeks'), id: `custom-${key}-after`, value: p.unpaidAfter, min, max: 150, step: 0.2, unit: t('custom.unit.weeks'), hint: t('custom.afterWeeks.hint', { min }),
          onInput: (n) => { p.unpaidAfter = n; },
        }),
        p.unpaid === 'during' && h('p', { class: 'small muted' }, t('custom.during.note')),
      ].filter(Boolean));
    };

    share.append(...[
      label(t('custom.share')),
      segmented({
        label: `${who}: ${t('custom.share')}`, name: `custom-${key}-share`, value: p.leaveMode,
        options: [{ value: 'auto', label: t('custom.share.auto') }, { value: 'exact', label: t('custom.share.exact') }],
        onChange: (v) => { p.leaveMode = v; draw(`custom-${key}-share`); },
      }),
      p.leaveMode === 'exact' && decimalInput({
        label: t('custom.percent'), id: `custom-${key}-percent`, value: p.leavePercent, min: 1, max: 100, step: 0.01, unit: '%', hint: t('custom.percent.hint'),
        onInput: (n) => {
          const before = canTakeUnpaid(p);
          p.leavePercent = n;
          showWeek();
          if (canTakeUnpaid(p) !== before) drawUnpaid();
        },
      }),
      p.leaveMode === 'exact' && week,
      p.leaveMode === 'exact' && h('p', { class: 'small muted' }, [t('custom.share.note'), parent === 'mother' && ctx.isBirth && t('custom.share.mother')].filter(Boolean).join(' ')),
    ].filter(Boolean));
    drawUnpaid();
    box.replaceChildren(h('h3', { id: `custom-${key}` }, who), share, unpaid);
    if (focus) box.querySelector(`input[name="${focus}"]:checked`)?.focus();
  };
  draw();
  return box;
}

const signedWeeks = (days) => (Math.abs(days) < 0.05 ? '0' : `${days > 0 ? '+' : '−'}${weeks(Math.abs(days))}`);

function comparison(yours, auto, ctx) {
  const years = yearsCovering([yours.plan, auto.plan], ctx);
  const [a, b] = [yours, auto].map((c) => {
    const pay = payOver(c.plan, ctx, years);
    return {
      gross: pay.gross, net: pay.estimatedNet, nav: pay.totals.navBenefit, time: c.time, together: c.daysOff.daysWithBothHome ?? 0,
      unpaid: Object.values(c.daysOff.parents).reduce((n, p) => n + p.unpaid, 0),
      last: c.plan.segments.filter((s) => s.type === 'benefit').map((s) => s.to).sort().at(-1),
    };
  });
  const money = (text, k) => [text, num(a[k]), num(b[k]), signedNum(a[k] - b[k])];
  const time = (text, k) => [text, weeks(a[k]), weeks(b[k]), signedWeeks(a[k] - b[k])];
  const day = (iso) => (iso ? { text: date(iso), copy: iso } : '–');
  const calendarDays = a.last && b.last ? Math.round((Date.parse(a.last) - Date.parse(b.last)) / 86_400_000) : 0;
  return [
    h('h3', {}, t('custom.compare')),
    h('p', { class: 'small muted' }, t('custom.compare.help', { from: date(`${years.fromYear}-01-01`), to: date(`${years.toYear}-12-31`) })),
    numberTable({
      id: 'custom-comparison', caption: t('custom.compare'),
      head: ['', t('custom.col.yours'), t('custom.col.auto'), t('custom.col.difference')],
      groups: [[
        money(t('custom.row.gross'), 'gross'), money(t('custom.row.net'), 'net'), money(t('custom.row.nav'), 'nav'),
        time(t('plan.timeAtHome'), 'time'), time(t('compare.together'), 'together'), time(t('custom.row.unpaid'), 'unpaid'),
        [t('custom.row.last'), day(a.last), day(b.last), signedWeeks(calendarDays * 5 / 7)],
      ]],
    }),
    h('p', { class: 'small muted' }, t('custom.truth')),
  ];
}

// Whole weeks of the shared period at each rate being considered.
function sharedWeeksByRate(ctx) {
  return optionsFor(state.answers).rates
    .map((rate) => ({ rate, percent: ctx.quota[rate].coveragePercent, weeks: (ctx.quota[rate].buckets.find((b) => b.id === 'shared')?.days ?? 0) / 5 }))
    .filter((r) => r.weeks > 0);
}

// How many weeks of the shared period the partner takes; the mother takes the rest.
function sharedFields(draft, ctx) {
  const rates = sharedWeeksByRate(ctx);
  const max = Math.max(...rates.map((r) => r.weeks));
  const partner = t(`role.${ctx.people.partner.role}`);
  const box = h('div', { class: 'custom-parent stack-s', role: 'group', 'aria-labelledby': 'custom-shared', id: 'custom-shared-box' });
  const draw = (focus) => {
    const mine = () => rates.map((r) => t('custom.split.atRate', { percent: r.percent, partner: num(Math.min(draft.partnerSharedWeeks, r.weeks)), mother: num(Math.max(0, r.weeks - draft.partnerSharedWeeks)) })).join(' ');
    const summary = h('p', { class: 'small', role: 'status', id: 'custom-split-summary' }, mine());
    box.replaceChildren(...[
      h('h3', { id: 'custom-shared' }, t('custom.split')),
      h('p', { class: 'small muted' }, t('custom.split.help', { role: partner })),
      segmented({
        label: t('custom.split'), name: 'custom-split', value: draft.sharedMode,
        options: [{ value: 'auto', label: t('custom.split.auto') }, { value: 'exact', label: t('custom.split.exact') }],
        onChange: (v) => { draft.sharedMode = v; draw('custom-split'); },
      }),
      draft.sharedMode === 'exact' && decimalInput({
        label: t('custom.split.weeks', { role: partner }), id: 'custom-split-weeks', value: Math.min(draft.partnerSharedWeeks, max), min: 0, max, step: 1, unit: t('custom.unit.weeks'), hint: t('custom.split.weeksHint', { max: num(max) }),
        onInput: (n) => { draft.partnerSharedWeeks = Math.round(n); summary.textContent = mine(); },
      }),
      draft.sharedMode === 'exact' && summary,
    ].filter(Boolean));
    if (focus) box.querySelector(`input[name="${focus}"]:checked`)?.focus();
  };
  if (!Number.isInteger(draft.partnerSharedWeeks) || draft.partnerSharedWeeks > max) draft.partnerSharedWeeks = Math.min(max, Math.round(max / 2));
  draw();
  return box;
}

// Returns { el, active, update }: update(plan) redraws the comparison for the plan on show.
export async function customizeCard({ ctx, result }, onChange) {
  const answers = state.answers;
  const people = parentsWithLeave(ctx);
  if (people.length === 0) return { el: null, active: false, update() {} };
  const active = isCustomized(answers);
  const plain = active ? withoutCustom(answers) : null;
  const automatic = plain && result.plans.length ? await compute(toHousehold(plain), optionsFor(plain)) : null;
  const splits = ctx.case === 'bothEntitled' && answers.householdType === 'twoParents' && sharedWeeksByRate(ctx).length > 0;

  const draft = { p0: { ...answers.p0 }, p1: { ...answers.p1 }, sharedMode: answers.sharedMode ?? 'auto', partnerSharedWeeks: answers.partnerSharedWeeks };
  const store = (from) => {
    for (const { key } of people) for (const field of FIELDS) answers[key][field] = from[key][field];
    if (splits) Object.assign(answers, { sharedMode: from.sharedMode ?? 'auto', partnerSharedWeeks: from.partnerSharedWeeks });
    save();
    onChange();
  };
  const compared = h('div', { class: 'stack-s' });
  const none = active && result.plans.length === 0;
  const status = h('div', { id: 'customize-status', tabindex: -1 }, none
    ? notice('critical', h('p', {}, t('custom.none')))
    : h('p', { class: 'small' }, h('strong', {}, t(active ? 'custom.active' : 'custom.inactive'))));
  const el = h('section', { class: 'card', id: 'customize', 'aria-labelledby': 'customize-h' },
    h('h2', { id: 'customize-h' }, t('custom.title')),
    h('p', { class: 'small muted' }, t('custom.help')),
    h('form', { class: 'stack', novalidate: true, onSubmit: (e) => { e.preventDefault(); store(draft); } },
      splits && sharedFields(draft, ctx),
      h('div', { class: 'custom-parents' }, people.map((person) => parentFields(person, draft, ctx))),
      h('div', { class: 'row' },
        button(t('custom.apply'), { variant: 'primary', type: 'submit' }),
        active && button(t('custom.reset'), { variant: 'quiet', onClick: () => store(withoutCustom(answers)) }))),
    status, compared);
  return {
    el,
    active,
    update(plan) {
      const other = automatic?.result?.frontier ?? [];
      if (other.length) compared.replaceChildren(...comparison(plan, packOf(ctx).rank(other, state.weight / 100)[0], ctx));
    },
  };
}
