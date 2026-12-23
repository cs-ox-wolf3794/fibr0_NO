// Form controls and small building blocks shared by the views.
import { h, icon } from '../dom.js';
import { t } from '../i18n.js';
import { num, num2, currencySymbol } from '../format.js';

let counter = 0;
const uid = (prefix) => { counter += 1; return `${prefix}-${counter}`; };

export const button = (label, { variant = '', ...props } = {}) => h('button', { type: 'button', class: `btn ${variant}`.trim(), ...props }, label);
export const linkButton = (label, href, variant = '') => h('a', { class: `btn ${variant}`.trim(), href }, label);

// options: [{ value, label, hint?, picture?, disabled? }]. Values may be strings, numbers or booleans.
// A disabled option is shown but cannot be chosen.
export function choiceGroup({ legend, name, options, value, onChange, hideLegend = false }) {
  return h('fieldset', { class: 'choices' },
    h('legend', { class: hideLegend ? 'visually-hidden' : '' }, legend),
    options.map((option, index) => h('label', { class: option.disabled ? 'choice is-disabled' : 'choice' },
      h('input', {
        type: 'radio', class: 'visually-hidden', name, id: `${name}-${index}`, value: String(index), checked: option.value === value, disabled: Boolean(option.disabled),
        onChange: () => onChange(option.value),
      }),
      h('span', { class: option.picture ? 'choice-body with-icon' : 'choice-body' },
        option.picture && h('span', { class: 'choice-icon', 'aria-hidden': 'true' }, option.picture),
        h('span', { class: 'choice-text' }, h('strong', {}, option.label), option.hint && h('small', {}, option.hint))))));
}

export function segmented({ label, name, options, value, onChange }) {
  return h('fieldset', { class: 'segmented' },
    h('legend', { class: 'visually-hidden' }, label),
    options.map((option) => h('label', {},
      h('input', { type: 'radio', class: 'visually-hidden', name, value: option.value, checked: option.value === value, onChange: () => onChange(option.value) }),
      h('span', option.title ? { title: option.title } : {}, option.label))));
}

export function stepper({ label, id, value, min, max, unit, onChange, hideLabel = false }) {
  const input = h('input', { type: 'number', id, min, max, step: 1, value, inputmode: 'numeric' });
  const set = (next) => {
    const clamped = Math.min(max, Math.max(min, Number.isFinite(next) ? Math.round(next) : value));
    input.value = clamped;
    onChange(clamped);
  };
  input.addEventListener('change', () => set(Number(input.value)));
  return h('div', { class: 'field' },
    h('label', { for: id, class: hideLabel ? 'visually-hidden' : '' }, label),
    h('div', { class: 'stepper' },
      button('−', { 'aria-label': t('control.decrease'), onClick: () => set(Number(input.value) - 1) }),
      input,
      button('+', { 'aria-label': t('control.increase'), onClick: () => set(Number(input.value) + 1) }),
      unit && h('span', { class: 'muted' }, unit)));
}

// A number with decimals, typed with a comma or a full stop. Kept within its limits and rounded
// to `step` when the field is left; onInput gets each valid number while typing.
export function decimalInput({ label, id, value, min, max, step, unit, hint, onInput }) {
  const input = h('input', { type: 'text', id, inputmode: 'decimal', autocomplete: 'off', maxlength: 6, value: num2(value), 'aria-describedby': hint ? `${id}-hint` : undefined });
  let current = value;
  const parse = () => {
    const text = input.value.trim().replace(',', '.');
    const n = Number(text);
    if (text === '' || !Number.isFinite(n)) return null;
    return Math.round(Math.min(max, Math.max(min, Math.round(n / step) * step)) * 100) / 100;
  };
  input.addEventListener('input', () => {
    const clean = input.value.replace(/[^\d.,]/g, '');
    if (clean !== input.value) input.value = clean;
    const n = parse();
    if (n !== null) { current = n; onInput(n); }
  });
  input.addEventListener('change', () => { input.value = num2(current); });
  return h('div', { class: 'field' },
    h('label', { for: id }, label),
    h('div', { class: 'input-wrap' }, input, h('span', { class: 'unit' }, unit)),
    hint && h('span', { class: 'hint', id: `${id}-hint` }, hint));
}

// A whole amount in the country's currency. Typed digits only; shown with thousands separators.
export function amountInput({ label, id, value, onChange, hint }) {
  const input = h('input', { type: 'text', id, inputmode: 'numeric', autocomplete: 'off', value: value === null || value === undefined ? '' : num(value), 'aria-describedby': hint ? `${id}-hint` : undefined });
  input.addEventListener('input', () => {
    const digits = input.value.replace(/\D/g, '').slice(0, 9);
    input.value = digits === '' ? '' : num(Number(digits));
    onChange(digits === '' ? null : Number(digits));
  });
  return h('div', { class: 'field' },
    h('label', { for: id }, label),
    h('div', { class: 'input-wrap' }, input, h('span', { class: 'unit' }, currencySymbol())),
    hint && h('span', { class: 'hint', id: `${id}-hint` }, hint));
}

export function dateInput({ label, id, value, onChange, type = 'date', hint }) {
  const input = h('input', { type, id, value: value ?? '', 'aria-describedby': hint ? `${id}-hint` : undefined });
  input.addEventListener('input', () => onChange(input.value));
  return h('div', { class: 'field' },
    h('label', { for: id }, label),
    h('div', { class: 'input-wrap' }, input),
    hint && h('span', { class: 'hint', id: `${id}-hint` }, hint));
}

export const amount = (value, unit, size = '') => h('span', { class: `amount ${size}`.trim() }, value, unit && h('span', { class: 'unit' }, unit));
export const stat = (label, value, unit) => h('div', { class: 'stat' }, h('span', { class: 'label' }, label), amount(value, unit, 'large'));

// kind: '' | 'warning' | 'critical' | 'good'
export const notice = (kind, ...children) => h('div', { class: `notice ${kind}`.trim() }, icon(kind === 'critical' || kind === 'warning' ? 'alert' : kind === 'good' ? 'check' : 'info'), h('div', { class: 'stack-s' }, children));

// Links to the official pages behind a set of rule references.
export function sourceLinks(refs, labelOf) {
  const seen = new Set();
  const unique = refs.filter((r) => r?.sourceUrl && !seen.has(`${r.ruleId}|${r.sourceUrl}`) && seen.add(`${r.ruleId}|${r.sourceUrl}`));
  return h('span', { class: 'sources' }, h('span', { class: 'muted' }, t('source.label')),
    unique.map((r) => h('a', { href: r.sourceUrl, target: '_blank', rel: 'noopener noreferrer' }, `${labelOf(r.ruleId)} (${new URL(r.sourceUrl).hostname.replace(/^www\./, '')})`)));
}

let toastTimer;
export function toast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

// A bottom sheet (a centred dialog on wide screens). Closes with Escape or the close button.
export function openSheet(title, content) {
  const id = uid('sheet');
  const dialog = h('dialog', { class: 'sheet', 'aria-labelledby': id },
    h('div', { class: 'row spread' }, h('h2', { id }, title), button(t('control.close'), { variant: 'small', onClick: () => dialog.close() })),
    content);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}
