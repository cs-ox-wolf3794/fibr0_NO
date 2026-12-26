// Every rule value the app uses, with the official page it comes from and when it was checked.
import { h } from '../dom.js';
import { t, language, hasText } from '../i18n.js';
import { date, locale } from '../format.js';
import { loadEngine } from '../engine.js';
import { button } from '../components/controls.js';
import { currentComputation } from './shared.js';
import { isExample } from '../model.js';
import { state } from '../store.js';
import { packOf } from '../engine.js';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isPlain = (v) => v === null || typeof v !== 'object';
// A name from the rule data in words: the translated text, or the name itself split into words.
const words = (name) => (hasText(`rv.${name}`) ? t(`rv.${name}`) : name.replace(/([a-z])([A-Z0-9])/g, '$1 $2').toLowerCase());
const label = (name) => { const text = words(name); return text.charAt(0).toUpperCase() + text.slice(1); };

// One number, yes/no, fixed value or month-and-day as text. Only days and percent are units
// that also apply to each number inside a structured value.
function plain(value, unit) {
  if (value === null) return t('rules.noLimit');
  if (typeof value === 'boolean') return t(value ? 'rules.yes' : 'rules.no');
  if (typeof value === 'number') {
    const text = new Intl.NumberFormat(locale(), { maximumFractionDigits: 2 }).format(value);
    return unit && hasText(`rv.unit.${unit}`) ? `${text} ${t(`rv.unit.${unit}`)}` : text;
  }
  const monthDay = /^(\d{2})-(\d{2})$/.exec(value);
  if (monthDay) return new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, monthDay[1] - 1, Number(monthDay[2]))));
  return label(value);
}
// The unit of one part: the rule's own unit, or the one the part's name gives away.
const inner = (unit, key = '') => (['days', 'percent'].includes(unit) ? unit
  : /percent$/i.test(key) ? 'percent' : ['amount', 'above', 'noContributionUpTo'].includes(key) ? 'NOK' : null);
const table = (head, rows) => h('div', { class: 'scroll-x', tabindex: 0, role: 'group', 'aria-label': t('rules.valueLabel') }, h('table', { class: 'rule-table' },
  h('thead', {}, h('tr', {}, head.map((c) => h('th', { scope: 'col' }, c)))),
  h('tbody', {}, rows.map(([first, ...rest]) => h('tr', {}, h('th', { scope: 'row' }, first), rest.map((c) => h('td', {}, c)))))));

// A rule value as page content: a figure, a list, a list of name and value, or a table.
function renderValue(value, unit) {
  if (isPlain(value)) return h('p', { class: 'rule-value' }, plain(value, unit));
  const cell = (v, key) => (v === undefined ? '–' : isPlain(v) ? plain(v, inner(unit, key)) : Array.isArray(v) ? v.map((x) => plain(x)).join(', ') : Object.entries(v).map(([k, x]) => `${label(k)}: ${plain(x, inner(unit, k))}`).join(', '));
  if (Array.isArray(value)) {
    if (value.every(isPlain)) return h('ul', { class: 'rule-list' }, value.map((v) => h('li', {}, plain(v, inner(unit)))));
    const columns = [...new Set(value.flatMap((row) => Object.keys(row)))];
    return table(columns.map(label), value.map((row) => columns.map((c) => cell(row[c], c))));
  }
  const entries = Object.entries(value);
  // Every part has the same parts of its own (for example each parent at each coverage rate): a table.
  const columns = entries.every(([, v]) => isObject(v)) ? Object.keys(entries[0][1]) : null;
  if (columns && entries.every(([, v]) => Object.keys(v).join() === columns.join())) {
    return table(['', ...columns.map(label)], entries.map(([k, v]) => [label(k), ...columns.map((c) => cell(v[c], c))]));
  }
  return h('dl', { class: 'rule-parts' }, entries.map(([k, v]) => h('div', {}, h('dt', {}, label(k)), h('dd', {}, cell(v, k)))));
}
const host = (url) => new URL(url).hostname.replace(/^www\./, '');

// What kind of value a rule holds, for the filter.
const KINDS = { NOK: 'amount', G: 'amount', days: 'time', weeks: 'time', months: 'time', years: 'time', percent: 'percent', boolean: 'yesNo' };
const kindOf = (unit) => KINDS[unit] ?? 'structured';

// The filters stay as they are while the person moves between views or changes language.
const filters = { q: '', topic: 'all', source: 'all', kind: 'all', mine: false };
const isFiltered = () => filters.q !== '' || filters.topic !== 'all' || filters.source !== 'all' || filters.kind !== 'all' || filters.mine;

// The rules behind the person's own plans: every rule the entitlement, the suggested plans,
// their pay and their explanations refer to.
async function rulesInUse() {
  // The example household is not the visitor's situation.
  const data = isExample(state.answers) ? null : await currentComputation();
  if (!data || data.invalid || !data.result) return null;
  const ids = new Set();
  const seen = new WeakSet();
  const walk = (value, depth) => {
    if (!value || typeof value !== 'object' || depth > 8 || seen.has(value) || ArrayBuffer.isView(value)) return;
    seen.add(value);
    if (typeof value.ruleId === 'string') ids.add(value.ruleId);
    for (const child of Array.isArray(value) ? value : Object.values(value)) walk(child, depth + 1);
  };
  const { ctx, result } = data;
  walk(ctx.quota, 0);
  walk(ctx.entitlement, 0);
  walk(result.warnings, 0);
  for (const pick of result.picks) {
    walk(pick.pay.refs, 0);
    walk(packOf(ctx).explainPlan(pick.plan, ctx), 0);
    walk(packOf(ctx).reconcilePlan(pick.plan, ctx).refs, 0);
  }
  return ids;
}

// arg: a rule id from the address (#/rules/<rule id>) to go straight to.
export async function renderRules(root, isCurrent, arg) {
  const heading = h('h1', { tabindex: -1 }, t('rules.title'));
  root.replaceChildren(heading);
  const { files, checkedOn, byId } = await loadEngine();
  const inUse = await rulesInUse();
  if (!isCurrent()) return;
  const lang = language();
  const count = files.reduce((sum, f) => sum + f.rules.reduce((n, r) => n + r.versions.length, 0), 0);
  if (arg && byId.has(arg)) Object.assign(filters, { q: arg, topic: 'all', source: 'all', kind: 'all', mine: false });
  if (!inUse) filters.mine = false;

  // --- every rule once, with what the filters need to know about it ---
  const items = [];
  const sections = files.map((file) => {
    const list = h('div', {});
    for (const rule of file.rules) {
      // The rule data has names in Norwegian and English; other languages get the English name.
      const label = rule.label?.[lang] ?? rule.label?.en ?? rule.id;
      const body = rule.versions.map((v) => h('div', { class: 'stack-s rule-version' },
        h('div', { class: 'rule-value-row' },
          renderValue(v.value, v.unit),
          v.status === 'proposed' && h('span', { class: 'chip' }, t('rules.proposed'))),
        h('p', { class: 'small muted' }, v.validFrom || v.validTo
          ? t('rules.valid', { from: v.validFrom ? date(v.validFrom) : '…', to: v.validTo ? date(v.validTo) : '…' })
          : t('rules.validAlways')),
        h('blockquote', { lang: 'nb' }, v.sourceQuote),
        h('p', { class: 'small' },
          h('a', { href: v.sourceUrl, target: '_blank', rel: 'noopener noreferrer' }, `${t('rules.source')}: ${host(v.sourceUrl)} – ${label}`),
          ' · ', h('span', { class: 'muted' }, t('rules.checked', { date: date(v.checkedOn) })))));
      const latest = rule.versions.at(-1);
      const preview = isPlain(latest.value) ? plain(latest.value, latest.unit) : t(`rules.kind.${kindOf(latest.unit)}`);
      const used = inUse?.has(rule.id) ?? false;
      const node = h('details', { class: 'rule', id: `rule-${rule.id}`, dataset: { rule: rule.id } },
        h('summary', {},
          h('span', { class: 'rule-name' }, label),
          h('span', { class: 'rule-preview' }, preview),
          used && h('span', { class: 'chip small-chip' }, t('rules.inUse'))),
        h('div', { class: 'stack-s rule-body' }, h('code', {}, rule.id), body));
      list.append(node);
      items.push({
        node, file: file.file, id: rule.id, used,
        sources: new Set(rule.versions.map((v) => host(v.sourceUrl))),
        kinds: new Set(rule.versions.map((v) => kindOf(v.unit))),
        text: [rule.id, rule.label?.nb, rule.label?.en, t(`rulefile.${file.file}`), node.textContent, ...rule.versions.map((v) => v.note ?? '')].join(' ').toLowerCase(),
      });
    }
    const countChip = h('span', { class: 'chip small-chip' }, '');
    return { file: file.file, countChip, node: h('section', { class: 'card', 'aria-labelledby': `rules-${file.file}` },
      h('div', { class: 'row spread' }, h('h2', { id: `rules-${file.file}` }, t(`rulefile.${file.file}`)), countChip), list) };
  });

  // --- the controls ---
  const matches = (item, skip) => {
    const words = filters.q.toLowerCase().split(/\s+/).filter(Boolean);
    return words.every((w) => item.text.includes(w))
      && (skip === 'topic' || filters.topic === 'all' || item.file === filters.topic)
      && (skip === 'source' || filters.source === 'all' || item.sources.has(filters.source))
      && (skip === 'kind' || filters.kind === 'all' || item.kinds.has(filters.kind))
      && (!filters.mine || item.used);
  };
  const search = h('input', { type: 'search', id: 'rules-search', value: filters.q, autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search', placeholder: t('rules.searchPlaceholder') });
  const chipGroup = (key, values, labelOf, legend) => {
    const buttons = values.map((value) => {
      const number = h('span', { class: 'chip-count' }, '');
      const btn = h('button', { type: 'button', class: 'filter-chip', dataset: { filter: key, value }, 'aria-pressed': String(filters[key] === value) }, labelOf(value), ' ', number);
      btn.addEventListener('click', () => { filters[key] = filters[key] === value && value !== 'all' ? 'all' : value; apply(); });
      return { value, btn, number };
    });
    return { key, buttons, node: h('div', { class: 'filter-group', role: 'group', 'aria-label': legend }, h('span', { class: 'filter-legend' }, legend), h('div', { class: 'filter-chips' }, buttons.map((b) => b.btn))) };
  };
  const hosts = [...new Set(items.flatMap((i) => [...i.sources]))].sort();
  const groups = [
    chipGroup('topic', ['all', ...files.map((f) => f.file)], (v) => (v === 'all' ? t('rules.all') : t(`rulefile.${v}`)), t('rules.filter.topic')),
    chipGroup('kind', ['all', 'amount', 'time', 'percent', 'yesNo', 'structured'], (v) => (v === 'all' ? t('rules.all') : t(`rules.kind.${v}`)), t('rules.filter.kind')),
    chipGroup('source', ['all', ...hosts], (v) => (v === 'all' ? t('rules.all') : v), t('rules.filter.source')),
  ];
  const mine = h('input', { type: 'checkbox', id: 'rules-mine', checked: filters.mine, disabled: !inUse });
  const status = h('p', { class: 'small', role: 'status', id: 'rules-count' });
  const reset = button(t('rules.reset'), { variant: 'quiet small', id: 'rules-reset' });
  const expand = button(t('rules.expandAll'), { variant: 'quiet small', id: 'rules-expand' });
  const empty = h('div', { class: 'card', id: 'rules-empty', hidden: true }, h('p', {}, t('rules.empty')));

  function apply() {
    let shown = 0;
    for (const item of items) {
      const visible = matches(item);
      item.node.hidden = !visible;
      if (visible) shown += 1;
    }
    for (const section of sections) {
      const visible = items.filter((i) => i.file === section.file && !i.node.hidden).length;
      section.node.hidden = visible === 0;
      section.countChip.textContent = String(visible);
    }
    // Each choice shows how many rules it would give with the other filters as they are.
    for (const group of groups) {
      for (const b of group.buttons) {
        const pressed = filters[group.key] === b.value;
        b.btn.setAttribute('aria-pressed', String(pressed));
        const n = items.filter((i) => matches(i, group.key) && (b.value === 'all'
          || (group.key === 'topic' ? i.file === b.value : group.key === 'source' ? i.sources.has(b.value) : i.kinds.has(b.value)))).length;
        b.number.textContent = String(n);
        b.btn.disabled = n === 0 && !pressed;
      }
    }
    // A short list opens by itself, so the answer is on the screen without another press.
    const few = shown <= 3 && isFiltered();
    for (const item of items) if (!item.node.hidden) item.node.open = few;
    expand.textContent = t(few ? 'rules.collapseAll' : 'rules.expandAll');
    status.textContent = t('rules.showing', { shown, total: items.length });
    empty.hidden = shown !== 0;
    reset.hidden = !isFiltered();
    mine.checked = filters.mine;
  }
  search.addEventListener('input', () => { filters.q = search.value.trim(); apply(); });
  mine.addEventListener('change', () => { filters.mine = mine.checked; apply(); });
  reset.addEventListener('click', () => { Object.assign(filters, { q: '', topic: 'all', source: 'all', kind: 'all', mine: false }); search.value = ''; apply(); search.focus(); });
  expand.addEventListener('click', () => {
    const visible = items.filter((i) => !i.node.hidden);
    const open = !visible.every((i) => i.node.open);
    for (const item of visible) item.node.open = open;
    expand.textContent = t(open ? 'rules.collapseAll' : 'rules.expandAll');
  });
  apply();

  root.replaceChildren(heading,
    h('p', { class: 'muted' }, t('rules.intro', { count, date: date(checkedOn) })),
    h('section', { class: 'card rules-tools', 'aria-label': t('rules.tools') },
      h('div', { class: 'field' }, h('label', { for: 'rules-search' }, t('rules.search')), search),
      h('label', { class: 'check', for: 'rules-mine' }, mine, h('span', {}, t(inUse ? 'rules.mine' : 'rules.mineUnavailable'))),
      groups.map((g) => g.node),
      h('div', { class: 'row spread' }, status, h('div', { class: 'row' }, reset, expand))),
    empty,
    ...sections.map((x) => x.node));
}
