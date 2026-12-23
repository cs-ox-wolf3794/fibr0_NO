// The pot of days with the parents beside it, and the list that says what is in it.
// Ordinary days are round balls; extra days are gold stars above a dashed line, so the two
// can be told apart without seeing colour. Unpaid days are stars in outline: they cost income.
import { h, svg, icon } from '../dom.js';
import { t, sentence } from '../i18n.js';
import { num1, weeks, days } from '../format.js';
import { EXTRA_KINDS } from '../pot.js';
import { avatar } from './avatar.js';

const CX = 100;
const INNER = { half: 72, top: 42, bottom: 174, corner: 42 };
const ROW = 0.88;

const STAR = Array.from({ length: 10 }, (_, i) => {
  const angle = Math.PI * i / 5 - Math.PI / 2;
  const r = i % 2 ? 0.56 : 1.22;
  return [Math.cos(angle) * r, Math.sin(angle) * r];
});
const starPath = (x, y, r) => `M${STAR.map(([a, b]) => `${(x + a * r).toFixed(1)} ${(y + b * r).toFixed(1)}`).join('L')}Z`;
export const star = (kind = '') => svg('svg', { class: `star ${kind}`.trim(), viewBox: '0 0 20 20', 'aria-hidden': 'true', focusable: 'false' }, svg('path', { d: starPath(10, 10.5, 7.6) }));

// Rows of places from the bottom up. The extra days start on a row of their own.
function places(base, extra, spacing) {
  const r = spacing / 2;
  const out = [];
  let row = 0;
  let divider = null;
  const fill = (count) => {
    let left = count;
    while (left > 0) {
      const y = INNER.bottom - r - row * spacing * ROW;
      const below = y - (INNER.bottom - INNER.corner);
      const half = (below > 0 ? INNER.half - INNER.corner + Math.sqrt(Math.max(0, INNER.corner ** 2 - below ** 2)) : INNER.half) - r;
      const shift = row % 2 ? 0.5 : 0;
      const reach = Math.floor(half / spacing - shift);
      for (let i = -reach - (shift ? 1 : 0); i <= reach && left > 0; i += 1) {
        out.push({ x: CX + (i + shift) * spacing, y, row });
        left -= 1;
      }
      row += 1;
      if (row > 200) return;
    }
  };
  fill(base);
  if (base && extra) divider = INNER.bottom - row * spacing * ROW - spacing * 0.06;
  fill(extra);
  const top = out.length ? out.at(-1).y - r : INNER.bottom;
  return { out, divider, fits: top >= INNER.top };
}

function layout(base, extra, capacity) {
  const room = Math.max(base, capacity - extra);
  for (let spacing = 22; spacing > 3; spacing -= 0.25) {
    if (places(room, extra, spacing).fits) return { ...places(base, extra, spacing), r: spacing / 2 };
  }
  return { ...places(base, extra, 3), r: 1.5 };
}

const ballCount = (n, perBall) => (n > 0 ? Math.max(1, Math.round(n / perBall)) : 0);
function groupsOf(model, perBall) {
  const all = [
    ...model.parents.map((p) => [p.parent, p.nav]),
    ['shared', model.shared],
    ['anyway', model.parents.reduce((n, p) => n + p.anyway, 0)],
    ['extra', model.extra - model.unpaid],
    ['unpaid', model.unpaid],
  ];
  return all.map(([kind, n]) => ({ kind, count: ballCount(n, perBall) }));
}

// `before` holds the number of balls per kind already shown: only new ones fall in.
function potGraphic(model, groups, before, capacity) {
  const kinds = groups.flatMap((g) => Array.from({ length: g.count }, (_, i) => ({ kind: g.kind, isNew: i >= (before[g.kind] ?? 0) })));
  const isStar = (kind) => kind === 'extra' || kind === 'unpaid';
  const extra = kinds.filter((k) => isStar(k.kind)).length;
  const { out, divider, r } = layout(kinds.length - extra, extra, capacity);
  const still = svg('g');
  const rows = new Map();
  out.forEach((place, i) => {
    const { kind, isNew } = kinds[i];
    const shape = isStar(kind)
      ? svg('path', { d: starPath(place.x, place.y, r * 0.86), class: `ball ball-${kind}` })
      : svg('circle', { cx: place.x.toFixed(1), cy: place.y.toFixed(1), r: (r * 0.9).toFixed(2), class: `ball ball-${kind}` });
    if (!isNew) { still.append(shape); return; }
    if (!rows.has(place.row)) rows.set(place.row, svg('g', { class: 'drop', style: { 'animation-delay': `${rows.size * 38}ms` } }));
    rows.get(place.row).append(shape);
  });
  const label = model.total > 0 ? t('pot.aria', { total: days(model.total), base: days(model.base), extra: days(model.extra) }) + (model.unpaid > 0 ? ` ${sentence(unpaidPart(model))}.` : '') : t('pot.empty');
  return svg('svg', { class: 'pot', viewBox: '0 0 200 190', role: 'img', 'aria-label': label },
    svg('path', { class: 'pot-handle', d: 'M24 74C4 70 4 112 24 108M176 74c20-4 20 38 0 34' }),
    svg('path', { class: 'pot-body', d: 'M22 34h156v100c0 32-18 46-46 46H68c-28 0-46-14-46-46Z' }),
    still, [...rows.values()],
    divider !== null && svg('path', { class: 'pot-divider', d: `M22 ${divider.toFixed(1)}H178` }),
    svg('path', { class: 'pot-shine', d: 'M34 56v62' }),
    svg('rect', { class: 'pot-rim', x: 13, y: 22, width: 174, height: 15, rx: 7.5 }));
}

export const unpaidPart = (model) => t('pot.ofUnpaid', { days: num1(model.unpaid) });

// perBall: weekdays per ball. capacity: the largest number of days the pot has to hold, so the
// balls keep one size while plans are compared.
export function createScene({ perBall = 1, capacity = 0, large = false, baby = false } = {}) {
  const potBox = h('div', { class: 'pot-box' });
  const extraPill = h('p', { class: 'extra-pill' });
  const unpaidLine = h('p', { class: 'scene-note' });
  const caption = h('p', { class: 'scene-caption' });
  const scale = h('p', { class: 'scene-note' }, t('pot.ballIsWeek'));
  const middle = h('div', { class: 'scene-pot' }, potBox, !large && extraPill);
  const foot = h('div', { class: 'scene-foot' }, large && extraPill, unpaidLine, caption, !large && scale);
  const el = h('div', { class: `scene${large ? ' large' : ''}` });
  let before = {};
  let extraBefore = 0;
  let totalBefore = 0;
  let cast = '';
  let slots = [];

  const update = (model, { active = null, ready = [], withBaby = baby } = {}) => {
    const nextCast = JSON.stringify([model.parents.map((p) => p.role), withBaby]);
    if (nextCast !== cast) {
      cast = nextCast;
      slots = model.parents.map((p) => {
        const count = h('span', { class: 'person-days' });
        const box = h('div', { class: 'person', dataset: { role: p.role } }, h('div', { class: 'person-figure' }, avatar(p.role, { baby: withBaby }), h('span', { class: 'person-ready' }, icon('check'))), h('strong', {}, sentence(t(`role.${p.role}`))), count);
        return { box, count };
      });
      el.classList.toggle('solo', slots.length === 1);
      el.replaceChildren(slots[0].box, middle, ...slots.slice(1).map((s) => s.box), foot);
    }
    model.parents.forEach((p, i) => {
      slots[i].box.classList.toggle('active', active === p.parent);
      slots[i].box.classList.toggle('ready', ready.includes(p.parent));
      const own = p.nav + p.anyway + p.extra;
      slots[i].count.textContent = own > 0 ? (large ? weeks(own) : days(own)) : '–';
    });

    const groups = groupsOf(model, perBall);
    potBox.replaceChildren(potGraphic(model, groups, before, Math.ceil(capacity / perBall)));
    const gained = Math.round((model.total - totalBefore) * 10) / 10;
    if (gained > 0 && !large) {
      potBox.append(h('span', { class: `gain${model.extra > extraBefore ? ' gain-extra' : ''}`, 'aria-hidden': 'true' }, `+${days(gained)}`));
    }
    before = Object.fromEntries(groups.map((g) => [g.kind, g.count]));
    extraBefore = model.extra;
    totalBefore = model.total;

    extraPill.hidden = model.extra === 0;
    extraPill.replaceChildren(star(), t(model.extra === 1 ? 'pot.extraPill.one' : 'pot.extraPill.other', { days: num1(model.extra) }));
    unpaidLine.hidden = model.unpaid === 0;
    unpaidLine.textContent = model.unpaid > 0 ? unpaidPart(model) : '';
    scale.hidden = model.total === 0;
    caption.textContent = model.total > 0 ? t(large ? 'pot.atHome' : 'pot.toPlan', { weeks: weeks(model.total) }) : t('pot.empty');
  };

  const celebrate = () => {
    const burst = h('div', { class: 'burst', 'aria-hidden': 'true' }, Array.from({ length: 16 }, (_, i) => {
      const angle = Math.PI * (1.08 + 0.84 * i / 15);
      const reach = 90 + (i % 4) * 26;
      return h('i', { style: { '--x': `${Math.round(Math.cos(angle) * reach)}px`, '--y': `${Math.round(Math.sin(angle) * reach)}px`, 'animation-delay': `${(i % 5) * 60 + 500}ms` } }, star());
    }));
    potBox.append(burst);
    setTimeout(() => burst.remove(), 2600);
  };

  return { el, update, celebrate };
}

// Everything in the pot in words and numbers, with the extra days in a section of their own.
export function potDetails(model) {
  const roleOf = (p) => t(`role.${p.role}`);
  const row = (mark, label, value, note) => h('li', {}, mark, h('span', {}, label, note && h('small', {}, note)), h('strong', {}, value));
  const ball = (kind) => h('span', { class: `dot dot-${kind}`, 'aria-hidden': 'true' });
  const anyway = model.parents.reduce((n, p) => n + p.anyway, 0);
  return h('div', { class: 'pot-details' },
    h('div', { class: 'pot-group', dataset: { group: 'base' } },
      h('h3', {}, h('span', {}, t('pot.baseTitle')), h('span', {}, days(model.base))),
      h('ul', {},
        model.parents.map((p) => p.nav > 0 && row(ball(p.parent), t('pot.nav', { role: roleOf(p) }), days(p.nav))),
        anyway > 0 && row(ball('anyway'), t('pot.anyway'), days(anyway)))),
    h('div', { class: 'pot-group extra', dataset: { group: 'extra' } },
      h('h3', {}, h('span', {}, t('pot.extraTitle')), h('span', {}, `+${days(model.extra)}`)),
      model.extra > 0
        ? h('ul', {}, EXTRA_KINDS.map((kind) => {
          const having = model.parents.filter((p) => p.extras[kind] > 0);
          const total = having.reduce((n, p) => n + p.extras[kind], 0);
          return total > 0 && row(star(kind === 'unpaid' ? 'outline' : ''), t(`pot.extra.${kind}`), `+${days(total)}`, having.map((p) => `${sentence(roleOf(p))}: ${num1(p.extras[kind])}`).join(' · '));
        }))
        : h('p', { class: 'small' }, t('pot.noExtra')),
      h('p', { class: 'small muted' }, t('pot.extraNote'))));
}
