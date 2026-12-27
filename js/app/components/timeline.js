// The plan as a timeline: one row per parent, one block per period. A benefit period that only
// pauses on public holidays is shown as one block. When the timeline can be edited, every block
// opens its details when pressed, and has a grip under each end that can be dragged or moved
// with the arrow keys.
import { h, icon } from '../dom.js';
import { t, sentence } from '../i18n.js';
import { date as formatDate, monthName, monthYear, num2, weeks } from '../format.js';
import { addDays, daysBetween } from '../../engine/core/dates.js';
import { packOf } from '../engine.js';

export const segmentClass = (seg) => (seg.type === 'benefit' ? (seg.benefitPercent < 100 ? 'seg-graded' : 'seg-benefit') : `seg-${seg.type}`);

export function segmentText(seg, roleOf) {
  const what = seg.type === 'benefit'
    ? t('segment.benefitWithPercent', { percent: num2(seg.benefitPercent), bucket: t(`bucket.${seg.bucket}`) })
    : t(`segment.${seg.type}`);
  const text = t('segment.describe', { role: roleOf(seg.parent), what, from: formatDate(seg.from), to: formatDate(seg.to) });
  return seg.paused ? `${text}. ${t('segment.pausedNote')}` : text;
}

// What a period is, in a few words: "Mødrekvoten", "Fellesperioden, 50 %", "Ferie".
export function periodName(seg) {
  if (seg.type !== 'benefit') return t(`segment.${seg.type}`);
  const bucket = sentence(t(`bucket.${seg.bucket}`));
  return seg.benefitPercent < 100 ? `${bucket}, ${num2(seg.benefitPercent)} %` : bucket;
}

export const timelineLegend = () => h('ul', { class: 'legend', 'aria-label': t('timeline.legend') },
  ['benefit', 'graded', 'holiday', 'careLeave', 'unpaidLeave'].map((k) => h('li', {}, h('span', { class: `swatch seg-${k}` }), t(`segment.${k}`))));

// The periods a violation points at: the parent's period on that date, the periods that draw on
// the quota it names, or the parent's periods of the kind it is about (holiday, unpaid leave,
// care leave). A violation about the plan as a whole points at none.
const KIND_OF_CODE = [[/^holiday/, 'holiday'], [/^unpaidLeave/, 'unpaidLeave'], [/^careLeave/, 'careLeave']];
export function periodsInViolation(periods, violations) {
  const out = new Set();
  for (const v of violations) {
    const kind = KIND_OF_CODE.find(([pattern]) => pattern.test(v.code ?? ''))?.[1];
    periods.forEach((p, i) => {
      if (v.parent && v.parent !== p.parent) return;
      if (v.date ? v.date >= p.from && v.date <= p.to : v.bucket ? v.bucket === p.bucket : kind ? kind === p.type : false) out.add(i);
    });
  }
  return out;
}

// options: { plan, ctx, roleOf, arrivalLabel, range?: { from, to }, useBy?: date,
//   editable?, zoomed? (editable only: wider than the screen, to scroll), invalid?: Set of period indexes, onPreview(plan), onCommit(plan, focusKey), onOpen(index) }
export function timeline({ plan, ctx, roleOf, arrivalLabel, range, useBy, editable = false, zoomed = false, invalid = new Set(), onPreview = () => {}, onCommit = () => {}, onOpen = () => {} }) {
  const pack = packOf(ctx);
  const dates = [...plan.segments.flatMap((s) => [s.from, s.to]), ctx.arrival, ...(range ? [range.from, range.to] : [])].sort();
  const pad = (iso, days) => {
    const d = addDays(iso, days);
    return d < ctx.window.from ? ctx.window.from : d > ctx.window.to ? ctx.window.to : d;
  };
  const start = `${pad(dates[0], -15).slice(0, 7)}-01`;
  const endMonth = pad(dates.at(-1), editable ? 62 : 31).slice(0, 7);
  const months = [];
  for (let m = start.slice(0, 7); m <= endMonth;) {
    months.push(m);
    const [y, mo] = m.split('-').map(Number);
    m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
  }
  const [ly, lm] = months.at(-1).split('-').map(Number);
  const end = addDays(lm === 12 ? `${ly + 1}-01-01` : `${ly}-${String(lm + 1).padStart(2, '0')}-01`, -1);
  const total = daysBetween(start, end) + 1;
  const pos = (iso) => `${Math.max(0, Math.min(100, daysBetween(start, iso) / total * 100))}%`;
  const width = (from, to) => `${(daysBetween(from, to) + 1) / total * 100}%`;

  // A label needs about 100 pixels: every second month where a month is wide, every third or
  // sixth where it is narrow. The year is written out on the first label and at each new year.
  // The editor shows the whole plan in the width there is, and wider (to scroll) when zoomed in.
  const wide = editable && zoomed;
  const every = months.length > 30 ? 6 : wide ? (months.length <= 14 ? 2 : 3) : (editable && months.length > 14 ? 6 : 3);
  const tickLabel = (m, i) => (i === 0 || months.slice(Math.max(0, i - every + 1), i + 1).some((x) => x.endsWith('-01')) ? monthYear(m) : monthName(m));
  const axis = h('div', { class: 'tl-axis', 'aria-hidden': 'true' },
    months.map((m, i) => h('div', { class: 'tl-tick', style: { left: pos(`${m}-01`) } }, i % every === 0 && h('span', {}, tickLabel(m, i)))),
    h('div', { class: 'tl-mark', style: { left: pos(ctx.arrival) } }),
    useBy && useBy >= start && useBy <= end && h('div', { class: 'tl-mark tl-mark-end', style: { left: pos(useBy) } }));

  const list = pack.toPeriods(plan, ctx).map((p) => ({ ...p }));
  // The plan as it stands after the grips have been moved.
  const current = () => pack.fromPeriods(list, plan, ctx);
  const lengthText = (seg) => weeks(pack.periodLength(seg, ctx).weekdays);

  const rows = ['mother', 'partner'].filter((p) => ctx.people[p]).map((parent) => {
    const items = h('div', { role: 'list', 'aria-label': t('timeline.rowLabel', { role: roleOf(parent) }) });
    const track = h('div', { class: `tl-track${editable ? ' tl-editable' : ''}` }, items);
    list.forEach((seg, index) => {
      if (seg.parent !== parent) return;
      const broken = invalid.has(index);
      // The name starts with the words shown on the block.
      const shown = () => `${periodName(seg)} · ${lengthText(seg)}`;
      const text = () => [shown(), sentence(segmentText(seg, roleOf)), broken && t('timeline.breaksRule')].filter(Boolean).join('. ');
      const label = h('span', { class: 'tl-seg-label', 'aria-hidden': 'true' });
      const write = () => { label.replaceChildren(...(broken ? [icon('alert')] : []), shown()); };
      write();
      const block = h(editable ? 'button' : 'div', {
        // Delete opens the period too: its sheet has the button that removes it, which asks first.
        ...(editable ? { type: 'button', onClick: () => onOpen(index), onKeydown: (event) => { if (event.key === 'Delete') { event.preventDefault(); onOpen(index); } } } : {}),
        ...(editable ? {} : { role: 'listitem' }),
        class: `tl-seg ${segmentClass(seg)}${broken ? ' tl-invalid' : ''}`, 'aria-label': text(), title: text(),
        dataset: { period: String(index) }, style: { left: pos(seg.from), width: width(seg.from, seg.to) },
      }, label);
      items.append(editable ? h('div', { role: 'listitem', class: 'tl-item' }, block) : block);
      if (!editable) return;
      const place = (edge) => (edge === 'from' ? pos(seg.from) : `calc(${pos(seg.from)} + ${width(seg.from, seg.to)})`);
      for (const edge of ['from', 'to']) {
        const key = `${index}-${edge}`;
        const handle = h('button', {
          type: 'button', class: `tl-handle tl-handle-${edge}`, role: 'slider', dataset: { handle: key, edge },
          'aria-label': t(edge === 'from' ? 'timeline.handleStart' : 'timeline.handleEnd', { segment: segmentText(seg, roleOf) }),
          'aria-valuemin': 0, 'aria-valuemax': total - 1, 'aria-valuenow': daysBetween(start, seg[edge]), 'aria-valuetext': formatDate(seg[edge]),
          style: { left: place(edge) },
        });
        const apply = (next) => {
          const other = edge === 'from' ? seg.to : seg.from;
          if (next < start || next > end || (edge === 'from' ? next > other : next < other)) return false;
          seg[edge] = next;
          block.style.setProperty('left', pos(seg.from));
          block.style.setProperty('width', width(seg.from, seg.to));
          block.setAttribute('aria-label', text());
          block.setAttribute('title', text());
          write();
          // Both grips of the block follow.
          for (const el of track.querySelectorAll(`[data-handle^="${index}-"]`)) el.style.setProperty('left', place(el.dataset.edge));
          handle.setAttribute('aria-valuenow', daysBetween(start, next));
          handle.setAttribute('aria-valuetext', formatDate(next));
          return true;
        };
        handle.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') { event.preventDefault(); onOpen(index); return; }
          const steps = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: -1, ArrowUp: 1, PageDown: -5, PageUp: 5 }[event.key];
          if (!steps) return;
          event.preventDefault();
          if (apply(pack.moveWeekdays(seg[edge], steps))) onCommit(current(), key);
        });
        handle.addEventListener('pointerdown', (event) => {
          event.preventDefault();
          handle.setPointerCapture(event.pointerId);
          let moved = false;
          const move = (e) => {
            const rect = track.getBoundingClientRect();
            const day = Math.round((e.clientX - rect.left) / rect.width * total);
            const next = pack.snapToWeekday(addDays(start, Math.max(0, Math.min(total - 1, day - (edge === 'to' ? 1 : 0)))), edge);
            if (next !== seg[edge] && apply(next)) { moved = true; onPreview(current()); }
          };
          const up = () => {
            handle.removeEventListener('pointermove', move);
            handle.removeEventListener('pointerup', up);
            handle.removeEventListener('pointercancel', up);
            if (moved) onCommit(current(), key);
          };
          handle.addEventListener('pointermove', move);
          handle.addEventListener('pointerup', up);
          handle.addEventListener('pointercancel', up);
        });
        track.append(handle);
      }
    });
    return h('div', { class: 'tl-row' }, h('span', { class: 'tl-row-label' }, sentence(roleOf(parent))), track);
  });

  const inner = h('div', { class: `timeline${editable && !wide ? ' is-fit' : ''}`, style: { 'min-width': editable ? (wide ? `${months.length * 56}px` : '100%') : `${months.length * 36}px` } }, axis, rows);
  return h('div', { class: 'timeline-scroll', tabindex: 0, role: 'group', 'aria-label': t('timeline.label', { mark: arrivalLabel, date: formatDate(ctx.arrival) }) }, inner);
}
