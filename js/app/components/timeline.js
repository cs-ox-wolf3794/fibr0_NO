// The plan as a timeline: one row per parent, one block per segment. In adjust mode every
// block gets a handle at each end that can be dragged or moved with the arrow keys.
import { h } from '../dom.js';
import { t } from '../i18n.js';
import { date as formatDate, month as formatMonth } from '../format.js';
import { addDays, daysBetween, weekday } from '../../engine/dates.js';

const isWeekday = (d) => weekday(d) >= 1 && weekday(d) <= 5;
// The weekday `steps` weekdays from `date` (which may itself be a weekend day).
export function moveWeekdays(date, steps) {
  let d = date;
  const dir = steps < 0 ? -1 : 1;
  for (let left = Math.abs(steps); left > 0;) {
    d = addDays(d, dir);
    if (isWeekday(d)) left -= 1;
  }
  return d;
}
const snap = (date, edge) => {
  let d = date;
  while (!isWeekday(d)) d = addDays(d, edge === 'from' ? 1 : -1);
  return d;
};

export const segmentClass = (seg) => (seg.type === 'benefit' ? (seg.benefitPercent < 100 ? 'seg-graded' : 'seg-benefit') : `seg-${seg.type}`);

export function segmentText(seg, roleOf) {
  const what = seg.type === 'benefit'
    ? t('segment.benefitWithPercent', { percent: seg.benefitPercent, bucket: t(`bucket.${seg.bucket}`) })
    : t(`segment.${seg.type}`);
  return t('segment.describe', { role: roleOf(seg.parent), what, from: formatDate(seg.from), to: formatDate(seg.to) });
}

export const timelineLegend = () => h('ul', { class: 'legend', 'aria-label': t('timeline.legend') },
  ['benefit', 'graded', 'holiday', 'careLeave', 'unpaidLeave'].map((k) => h('li', {}, h('span', { class: `swatch seg-${k}` }), t(`segment.${k}`))));

// options: { plan, ctx, roleOf, adjust, onPreview(plan), onCommit(plan, handleKey), arrivalLabel }
export function timeline({ plan, ctx, roleOf, adjust, onPreview, onCommit, arrivalLabel }) {
  const dates = [...plan.segments.flatMap((s) => [s.from, s.to]), ctx.arrival].sort();
  const pad = (iso, days) => {
    const d = addDays(iso, days);
    return d < ctx.window.from ? ctx.window.from : d > ctx.window.to ? ctx.window.to : d;
  };
  const start = `${pad(dates[0], adjust ? -62 : -15).slice(0, 7)}-01`;
  const endMonth = pad(dates.at(-1), adjust ? 92 : 31).slice(0, 7);
  const months = [];
  for (let m = start.slice(0, 7); m <= endMonth;) {
    months.push(m);
    const [y, mo] = m.split('-').map(Number);
    m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
  }
  const lastMonth = months.at(-1);
  const [ly, lm] = lastMonth.split('-').map(Number);
  const end = addDays(lm === 12 ? `${ly + 1}-01-01` : `${ly}-${String(lm + 1).padStart(2, '0')}-01`, -1);
  const total = daysBetween(start, end) + 1;
  const pos = (iso) => `${Math.max(0, Math.min(100, daysBetween(start, iso) / total * 100))}%`;
  const width = (from, to) => `${(daysBetween(from, to) + 1) / total * 100}%`;

  const every = months.length > 30 ? 6 : months.length > 14 ? 3 : 1;
  const axis = h('div', { class: 'tl-axis', 'aria-hidden': 'true' },
    months.map((m, i) => h('div', { class: 'tl-tick', style: { left: pos(`${m}-01`) } }, i % every === 0 && h('span', {}, formatMonth(m)))),
    h('div', { class: 'tl-mark', style: { left: pos(ctx.arrival) } }));

  const working = { rate: plan.rate, segments: plan.segments.map((s) => ({ ...s })), ...(plan.kontantstotteMonths ? { kontantstotteMonths: plan.kontantstotteMonths } : {}) };
  const rows = ['mother', 'partner'].filter((p) => ctx.people[p]).map((parent) => {
    const list = h('div', { role: 'list', 'aria-label': t('timeline.rowLabel', { role: roleOf(parent) }) });
    const track = h('div', { class: 'tl-track' }, list);
    working.segments.forEach((seg, index) => {
      if (seg.parent !== parent) return;
      const block = h('div', { class: `tl-seg ${segmentClass(seg)}`, role: 'listitem', 'aria-label': segmentText(seg, roleOf), title: segmentText(seg, roleOf), style: { left: pos(seg.from), width: width(seg.from, seg.to) } });
      list.append(block);
      if (!adjust) return;
      for (const edge of ['from', 'to']) {
        const key = `${index}-${edge}`;
        const place = () => (edge === 'from' ? pos(seg.from) : `calc(${pos(seg.from)} + ${width(seg.from, seg.to)})`);
        const handle = h('button', {
          type: 'button', class: 'tl-handle', role: 'slider', dataset: { handle: key },
          'aria-label': t(edge === 'from' ? 'timeline.handleStart' : 'timeline.handleEnd', { segment: segmentText(seg, roleOf) }),
          'aria-valuemin': 0, 'aria-valuemax': total - 1, 'aria-valuenow': daysBetween(start, seg[edge]), 'aria-valuetext': formatDate(seg[edge]),
          style: { left: place() },
        });
        const apply = (next) => {
          const other = edge === 'from' ? seg.to : seg.from;
          if (next < start || next > end || (edge === 'from' ? next > other : next < other)) return false;
          seg[edge] = next;
          block.style.setProperty('left', pos(seg.from));
          block.style.setProperty('width', width(seg.from, seg.to));
          // Both handles of the block follow.
          for (const el of track.querySelectorAll(`[data-handle^="${index}-"]`)) {
            const e = el.dataset.handle.endsWith('from') ? 'from' : 'to';
            el.style.setProperty('left', e === 'from' ? pos(seg.from) : `calc(${pos(seg.from)} + ${width(seg.from, seg.to)})`);
          }
          handle.setAttribute('aria-valuenow', daysBetween(start, next));
          handle.setAttribute('aria-valuetext', formatDate(next));
          return true;
        };
        handle.addEventListener('keydown', (event) => {
          const steps = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: -1, ArrowUp: 1, PageDown: -5, PageUp: 5 }[event.key];
          if (!steps) return;
          event.preventDefault();
          if (apply(moveWeekdays(seg[edge], steps))) onCommit(working, key);
        });
        handle.addEventListener('pointerdown', (event) => {
          event.preventDefault();
          handle.setPointerCapture(event.pointerId);
          let moved = false;
          const move = (e) => {
            const rect = track.getBoundingClientRect();
            const day = Math.round((e.clientX - rect.left) / rect.width * total);
            const next = snap(addDays(start, Math.max(0, Math.min(total - 1, day - (edge === 'to' ? 1 : 0)))), edge);
            if (next !== seg[edge] && apply(next)) { moved = true; onPreview(working); }
          };
          const up = () => {
            handle.removeEventListener('pointermove', move);
            handle.removeEventListener('pointerup', up);
            handle.removeEventListener('pointercancel', up);
            if (moved) onCommit(working, key);
          };
          handle.addEventListener('pointermove', move);
          handle.addEventListener('pointerup', up);
          handle.addEventListener('pointercancel', up);
        });
        track.append(handle);
      }
    });
    return h('div', { class: 'tl-row' }, h('span', { class: 'tl-row-label' }, roleOf(parent).charAt(0).toUpperCase() + roleOf(parent).slice(1)), track);
  });

  const inner = h('div', { class: 'timeline', style: { 'min-width': `${months.length * (adjust ? 56 : 36)}px` } }, axis, rows);
  return h('div', { class: 'timeline-scroll', tabindex: 0, role: 'group', 'aria-label': t('timeline.label', { mark: arrivalLabel, date: formatDate(ctx.arrival) }) }, inner);
}
