// Every rule value the app uses, with the official page it comes from and when it was checked.
import { h } from '../dom.js';
import { t, language } from '../i18n.js';
import { date } from '../format.js';
import { loadEngine } from '../engine.js';

const formatValue = (value) => (value !== null && typeof value === 'object' ? JSON.stringify(value, null, 1) : String(value));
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
            h('div', { class: 'row' },
              h('pre', {}, `${formatValue(v.value)}${v.unit && typeof v.value !== 'object' ? ` ${v.unit}` : ''}`),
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
