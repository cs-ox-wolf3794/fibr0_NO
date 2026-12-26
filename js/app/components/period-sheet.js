// The sheets of the timeline: one period in detail, with its dates, its share of work and the
// buttons that split or remove it; and the sheet that adds a period.
import { h } from '../dom.js';
import { t, tCode, sentence } from '../i18n.js';
import { date, weeks, num, num2 } from '../format.js';
import { packOf } from '../engine.js';
import { button, segmented, decimalInput, dateInput, notice, openSheet, sourceLinks } from './controls.js';
import { periodName, periodsInViolation } from './timeline.js';
import { isIsoDate } from '../../engine/core/dates.js';

const WORK_CHOICES = [0, 20, 40, 50, 60, 80];
const safe = (fn, fallback) => { try { return fn(); } catch { return fallback; } };

// What is left of each quota in a plan, by bucket id; empty when the plan cannot be reconciled.
const leftByBucket = (plan, ctx) => safe(() => Object.fromEntries(packOf(ctx).reconcilePlan(plan, ctx).buckets.map((b) => [b.bucket, b])), {});

// options: { getPlan(), index, ctx, roleOf, labelOf, onChange(plan), onFix() }
// getPlan returns the plan as it is now; onChange stores a changed plan and redraws the page
// behind the sheet. onFix puts a plan that breaks a rule right and returns nothing.
export function openPeriodSheet({ getPlan, index, ctx, roleOf, labelOf, onChange, onFix }) {
  const pack = packOf(ctx);
  const body = h('div', { class: 'stack', id: 'period-sheet' });
  let at = index;
  let confirmDelete = false;
  const first = pack.toPeriods(getPlan(), ctx)[at];
  if (!first) return null;
  const sheet = openSheet(`${sentence(roleOf(first.parent))}: ${periodName(first)}`, body);

  const draw = (focusId) => {
    const plan = getPlan();
    const periods = pack.toPeriods(plan, ctx);
    const seg = periods[at];
    if (!seg) { sheet.close(); return; }
    const check = pack.validatePlan(plan, ctx);
    const mine = check.violations.filter((v) => periodsInViolation(periods, [v]).has(at));
    const length = pack.periodLength(seg, ctx);
    const quota = seg.type === 'benefit' ? leftByBucket(plan, ctx)[seg.bucket] : null;
    const apply = (next, focus) => {
      if (next === plan) return;
      confirmDelete = false;
      onChange(next);
      draw(focus);
    };
    const edge = (name, id) => {
      const field = dateInput({
        label: t(name === 'from' ? 'period.start' : 'period.stop'), id, value: seg[name],
        hint: name === 'to' ? t('period.stop.hint') : undefined,
        onChange: () => {},
      });
      const input = field.querySelector('input');
      // Applied when the date is complete and the field is left, not while it is being typed.
      input.addEventListener('change', () => {
        const value = input.value;
        if (!isIsoDate(value) || value < ctx.window.from || value > ctx.window.to) { input.setAttribute('aria-invalid', 'true'); return; }
        const next = pack.moveEdge(plan, at, name, value, ctx, { reflow: name === 'to' });
        input.setAttribute('aria-invalid', String(next === plan && value !== seg[name]));
        apply(next, id);
      });
      input.min = ctx.window.from;
      input.max = ctx.window.to;
      return field;
    };
    const work = Math.round((100 - (seg.benefitPercent ?? 100)) * 100) / 100;

    body.replaceChildren(...[
      h('p', { id: 'period-summary' }, t('period.summary', { weeks: weeks(length.weekdays), days: num(length.weekdays), from: date(seg.from), to: date(seg.to) })),
      seg.paused && h('p', { class: 'small muted' }, t('segment.pausedNote')),
      quota && h('p', { class: 'small', id: 'period-quota' }, t('period.quota', {
        bucket: t(`bucket.${seg.bucket}`), used: weeks(length.benefitDays), left: weeks(Math.max(0, quota.remainingDays)), entitled: weeks(quota.entitledDays),
      })),
      mine.length > 0 && notice('critical',
        h('ul', { id: 'period-violations' }, mine.map((v) => h('li', { class: 'stack-s' },
          h('span', {}, tCode('violation', v.code, { ...v, role: v.parent && ctx.people[v.parent] ? roleOf(v.parent) : '' })),
          v.sourceUrl && sourceLinks([v], labelOf)))),
        h('div', {}, button(t('period.fix'), { variant: 'primary small', id: 'period-fix', onClick: () => { onFix(); draw('period-from'); } }))),
      h('div', { class: 'custom-parents' }, edge('from', 'period-from'), edge('to', 'period-to')),
      seg.type === 'benefit' && h('div', { class: 'stack-s', id: 'period-work' },
        h('p', { class: 'label', 'aria-hidden': 'true' }, t('period.work')),
        segmented({
          label: t('period.work'), name: 'period-work-choice', value: WORK_CHOICES.includes(work) ? work : null,
          options: WORK_CHOICES.map((value) => ({ value, label: value === 0 ? t('period.work.none') : `${value} %` })),
          onChange: (value) => apply(pack.setWorkPercent(plan, at, value, ctx), 'period-work-choice'),
        }),
        decimalInput({
          label: t('period.work.exact'), id: 'period-work-exact', value: work, min: 0, max: 99, step: 0.01, unit: '%', hint: t('period.work.hint'),
          onInput: () => {},
        }),
        h('p', { class: 'small muted' }, t('period.work.help'))),
      h('div', { class: 'row' },
        length.weekdays >= 2 && button(t('period.split'), { variant: 'small', id: 'period-split', onClick: () => {
          const middle = pack.moveWeekdays(seg.from, Math.floor(length.weekdays / 2));
          apply(pack.splitSegment(plan, at, middle, ctx), 'period-split');
        } }),
        button(t(confirmDelete ? 'period.remove.confirm' : 'period.remove'), { variant: confirmDelete ? 'primary small' : 'quiet small', id: 'period-remove', onClick: () => {
          if (!confirmDelete) { confirmDelete = true; draw('period-remove'); return; }
          onChange(pack.removeSegment(plan, at, ctx));
          sheet.close();
        } })),
    ].filter(Boolean));

    // The exact share is applied when the field is left, so that typing "37,5" is one change.
    const exact = body.querySelector('#period-work-exact');
    exact?.addEventListener('change', () => {
      const value = Number(exact.value.replace(',', '.'));
      if (Number.isFinite(value) && value >= 0 && value < 100 && value !== work) apply(pack.setWorkPercent(plan, at, value, ctx), 'period-work-exact');
    });
    const target = focusId && (body.querySelector(`#${focusId}`) ?? body.querySelector(`input[name="${focusId}"]:checked`));
    target?.focus();
  };
  draw();
  return sheet;
}

// The sheet that adds a period. options: { getPlan(), ctx, roleOf, onChange(plan) }
export function openAddSheet({ getPlan, ctx, roleOf, onChange }) {
  const pack = packOf(ctx);
  const parents = ['mother', 'partner'].filter((p) => ctx.people[p]);
  const plan = getPlan();
  const lastOf = (parent) => plan.segments.filter((s) => s.parent === parent).map((s) => s.to).sort().at(-1);
  const draft = { parent: parents.at(-1), type: 'holiday', weeks: 1, from: '', bucket: null };
  const after = (parent) => pack.moveWeekdays(lastOf(parent) ?? ctx.arrival, 1);
  draft.from = after(draft.parent);
  const body = h('div', { class: 'stack', id: 'add-sheet' });
  const sheet = openSheet(t('period.add.title'), body);

  const draw = (focus) => {
    const left = leftByBucket(getPlan(), ctx);
    const buckets = (ctx.quota[plan.rate]?.buckets ?? []).filter((b) => (b.owner === 'either' || b.owner === draft.parent) && (left[b.id]?.remainingDays ?? 0) > 0);
    const kinds = ['holiday', 'unpaidLeave', ...(buckets.length ? ['benefit'] : [])];
    if (!kinds.includes(draft.type)) draft.type = 'holiday';
    if (draft.type === 'benefit' && !buckets.some((b) => b.id === draft.bucket)) draft.bucket = buckets[0].id;
    const from = dateInput({ label: t('period.start'), id: 'add-from', value: draft.from, onChange: (value) => { draft.from = value; } });
    from.querySelector('input').min = ctx.window.from;
    from.querySelector('input').max = ctx.window.to;
    body.replaceChildren(...[
      parents.length > 1 && segmented({
        label: t('period.add.who'), name: 'add-who', value: draft.parent,
        options: parents.map((value) => ({ value, label: sentence(roleOf(value)) })),
        onChange: (value) => { draft.parent = value; draft.from = after(value); draw('add-who'); },
      }),
      segmented({
        label: t('period.add.what'), name: 'add-what', value: draft.type,
        options: kinds.map((value) => ({ value, label: t(`segment.${value}`) })),
        onChange: (value) => { draft.type = value; draw('add-what'); },
      }),
      draft.type === 'benefit' && segmented({
        label: t('period.add.bucket'), name: 'add-bucket', value: draft.bucket,
        options: buckets.map((b) => ({ value: b.id, label: `${sentence(t(`bucket.${b.id}`))} (${weeks(left[b.id].remainingDays)})` })),
        onChange: (value) => { draft.bucket = value; },
      }),
      h('div', { class: 'custom-parents' },
        from,
        decimalInput({ label: t('period.add.weeks'), id: 'add-weeks', value: draft.weeks, min: 0.2, max: 60, step: 0.2, unit: t('custom.unit.weeks'), hint: t('period.add.weeks.hint'), onInput: (n) => { draft.weeks = n; } })),
      h('p', { class: 'small muted' }, t('period.add.help')),
      h('div', {}, button(t('period.add.confirm'), { variant: 'primary', id: 'add-confirm', onClick: () => {
        if (!isIsoDate(draft.from) || draft.from < ctx.window.from || draft.from > ctx.window.to) { from.querySelector('input').setAttribute('aria-invalid', 'true'); return; }
        const now = getPlan();
        const next = pack.insertSegment(now, { parent: draft.parent, type: draft.type, from: draft.from, weeks: draft.weeks, bucket: draft.bucket ?? undefined }, ctx, { reflow: true });
        if (next !== now) onChange(next);
        sheet.close();
      } })),
    ].filter(Boolean));
    if (focus) body.querySelector(`input[name="${focus}"]:checked`)?.focus();
  };
  draw();
  return sheet;
}
