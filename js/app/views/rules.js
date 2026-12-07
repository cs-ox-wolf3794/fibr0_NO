// Every rule value the app uses, with the official page it comes from and when it was checked.
import { h } from '../dom.js';
import { t, language, hasText } from '../i18n.js';
import { date } from '../format.js';
import { loadEngine } from '../engine.js';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isPlain = (v) => v === null || typeof v !== 'object';
const locale = () => (language() === 'nb' ? 'nb-NO' : 'en-GB');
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

export async function renderRules(root, isCurrent) {
  const heading = h('h1', { tabindex: -1 }, t('rules.title'));
  root.replaceChildren(heading);
  const { files, checkedOn } = await loadEngine();
  if (!isCurrent()) return;
  const lang = language();
  const count = files.reduce((sum, f) => sum + f.rules.reduce((n, r) => n + r.versions.length, 0), 0);

  root.replaceChildren(heading,
    h('p', { class: 'muted' }, t('rules.intro', { count, date: date(checkedOn) })),
    ...files.map((file) => h('section', { class: 'card', 'aria-labelledby': `rules-${file.file}` },
      h('h2', { id: `rules-${file.file}` }, t(`rulefile.${file.file}`)),
      h('div', {}, file.rules.map((rule) => {
        const label = rule.label?.[lang] ?? rule.id;
        return h('article', { class: 'rule' },
          h('h3', {}, label),
          h('code', {}, rule.id),
          rule.versions.map((v) => h('div', { class: 'stack-s rule-version' },
            h('div', { class: 'rule-value-row' },
              renderValue(v.value, v.unit),
              v.status === 'proposed' && h('span', { class: 'chip' }, t('rules.proposed'))),
            h('p', { class: 'small muted' }, v.validFrom || v.validTo
              ? t('rules.valid', { from: v.validFrom ? date(v.validFrom) : '…', to: v.validTo ? date(v.validTo) : '…' })
              : t('rules.validAlways')),
            h('blockquote', { lang: 'nb' }, v.sourceQuote),
            h('p', { class: 'small' },
              h('a', { href: v.sourceUrl, target: '_blank', rel: 'noopener noreferrer' }, `${t('rules.source')}: ${host(v.sourceUrl)} – ${label}`),
              ' · ', h('span', { class: 'muted' }, t('rules.checked', { date: date(v.checkedOn) }))))));
      })))));
}
