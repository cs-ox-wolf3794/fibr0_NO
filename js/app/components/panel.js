// The parameter panel of the planner: the questions as one form in groups. Every change is saved
// at once and reported, so the plan beside it can follow. No free-text field: every value is a
// number, a date or a fixed choice.
import { h } from '../dom.js';
import { t, hasText, sentence } from '../i18n.js';
import { state, save, reset } from '../store.js';
import { groups, steps, withExamples, getPath, setPath, isAvailableCountry, exampleDate, EXAMPLE_INCOME } from '../model.js';
import { button, segmented, stepper, amountInput, decimalInput, dateInput, openSheet, toast } from './controls.js';
import { loadEngine, pack } from '../engine.js';
import { kr, num, date } from '../format.js';

const fieldKey = (path) => path.replace(/^p[01]\./, '');
const today = () => new Date().toISOString().slice(0, 10);
// Groups that are open. The essentials are; wishes and the rest open when asked for.
// Open groups, for this visit. A first visit opens the first one; the others say what they hold.
const open = new Set(['child']);

// A fixed choice among more than two: a list to pick from.
// An answer longer than this does not fit beside another one in the panel.
const LONG_LABEL = 14;

function select({ id, label, options, value, onChange }) {
  const el = h('select', { id, onChange: () => onChange(options[Number(el.value)].value) },
    options.map((o, index) => h('option', { value: String(index), selected: o.value === value, disabled: Boolean(o.disabled) }, o.hint && o.disabled ? `${o.label} (${o.hint})` : o.label)));
  return h('div', { class: 'field' }, h('label', { for: id }, label), h('div', { class: 'input-wrap' }, el));
}

// options: { onChange(), onReset() }. Returns { el, redraw(), openGroup(id), focusStep(id) }.
export function createPanel({ onChange, onReset }) {
  const a = state.answers;
  const el = h('form', { class: 'panel stack', id: 'panel', novalidate: true, 'aria-label': t('panel.title'), onSubmit: (e) => e.preventDefault() });
  const roleOf = (key) => (a.householdType === 'single' || key === 'p1' ? a[key].role : 'mother');

  const netHint = (step) => {
    const out = h('p', { class: 'net-hint small', role: 'status', dataset: { net: step.parent } });
    const show = async () => {
      const p = a[step.parent];
      const isBusiness = (f) => /self\d$/.test(f.path);
      const business = [p.self0, p.self1, p.self2].filter((n) => typeof n === 'number');
      const gross = step.fields.reduce((sum, f) => (isBusiness(f) ? sum : sum + (getPath(a, f.path) ?? 0)), 0)
        + (step.fields.some(isBusiness) && business.length ? business.reduce((x, y) => x + y, 0) / business.length : 0);
      let text = '';
      try {
        const { rules } = await loadEngine();
        const tax = pack().estimateTax(gross, { year: new Date().getFullYear(), selfEmployedOnly: p.work === 'selfEmployed', taxZone: a.taxZone }, rules);
        if (gross > 0) text = t('income.netHint', { gross: kr(gross), net: kr(tax.net), month: kr(tax.net / 12) });
      } catch { /* no estimate without tax rates */ }
      out.textContent = text;
    };
    show();
    return { el: out, show };
  };

  // What a closed group holds, in a few words: the date, or what a parent lives on and earns.
  const summaryOf = (group) => {
    if (group === 'child') {
      const day = a.eventType === 'birth' && a.born && a.birthDate ? a.birthDate : a.date;
      return [day ? date(day) : t('panel.summary.noDate'), a.children > 1 && t('scenario.fact.children', { count: num(a.children) })].filter(Boolean).join(' · ');
    }
    if (group === 'p0' || group === 'p1') {
      const p = a[group];
      const amount = [p.employee, p.self0, p.freelance, p.benefit].find((n) => n !== null && n !== undefined);
      return [t(`opt.work.${p.work}`), p.work !== 'none' && (amount === undefined ? t('panel.summary.noIncome') : kr(amount))].filter(Boolean).join(' · ');
    }
    return '';
  };

  const draw = (focusId) => {
    const stepEl = (step) => {
      const role = step.parent ? t(`role.${roleOf(step.parent)}`) : '';
      const vars = { role };
      const title = t(`step.${step.id}.title`, vars);
      const net = step.id === 'income' ? netHint(step) : null;
      // A date or an income that is still empty is not wrong: the plan uses an example for it.
      const valid = () => steps(withExamples(a, today())).find((s) => s.id === step.id && s.parent === step.parent)?.valid() ?? true;
      const change = (field, value) => {
        setPath(a, field.path, value);
        // A new answer about part-time work replaces an exact share set earlier.
        if (step.id === 'partTime') a[step.parent].leaveMode = 'auto';
        save();
        if (field.type === 'choice') draw(document.activeElement?.id || document.activeElement?.name);
        else { net?.show(); box.classList.toggle('is-invalid', !valid()); }
        onChange();
      };
      const fields = step.fields.map((field) => {
        const key = fieldKey(field.path);
        const id = `f-${field.path.replace('.', '-')}`;
        const value = getPath(a, field.path);
        const hint = hasText(`field.${key}.hint`) ? t(`field.${key}.hint`) : undefined;
        if (field.type === 'choice') {
          const options = field.values.map((v) => {
            const disabled = field.disabled?.includes(v);
            return { value: v, label: t(`opt.${key}.${v}`), disabled, hint: disabled ? t(`opt.${key}.soon`) : undefined };
          });
          if (options.length > 2) return select({ id, label: title, options, value, onChange: (v) => change(field, v) });
          return h('div', { class: 'field' },
            h('p', { class: 'label', 'aria-hidden': 'true' }, title),
            // Side by side when both answers are short; one under the other when one would wrap,
            // so every answer is one line and all are the same height.
            Object.assign(segmented({ label: title, name: id, options, value, onChange: (v) => change(field, v) }),
              options.some((o) => String(o.label).length > LONG_LABEL) ? { className: 'segmented is-stacked' } : {}));
        }
        const label = key === 'date' ? t(a.eventType === 'birth' ? 'panel.date.birth' : 'panel.date.adoption') : sentence(t(`field.${key}`, vars));
        if (field.type === 'stepper') {
          return stepper({ label, id, value, min: field.min, max: field.max, unit: hasText(`unit.${key}`) ? t(`unit.${key}`) : undefined, onChange: (v) => change(field, v) });
        }
        if (field.type === 'decimal') {
          return decimalInput({ label, id, value: Math.max(field.min, value), min: field.min, max: field.max, step: field.step, unit: t('custom.unit.weeks'), hint, onInput: (v) => change(field, v) });
        }
        if (field.type === 'amount') {
          const input = amountInput({ label, id, value, hint, onChange: (v) => change(field, v) });
          input.querySelector('input').placeholder = t('panel.example', { value: num(EXAMPLE_INCOME) });
          return input;
        }
        // Without a date the plan uses an example date, and says which.
        const example = key === 'date' && !value ? t('panel.exampleDate', { date: date(exampleDate(today())) }) : undefined;
        return dateInput({ label, id, value, type: field.type, hint: example ?? hint, onChange: (v) => change(field, v) });
      });
      const box = h('div', { class: `panel-field stack-s${valid() ? '' : ' is-invalid'}`, dataset: { step: step.id, parent: step.parent ?? '' } },
        fields,
        net?.el,
        step.id === 'country' && !isAvailableCountry(a.country) && h('p', { class: 'small', role: 'status' }, t('incoming.problem.country')),
        hasText(`step.${step.id}.help`) && h('details', { class: 'help' }, h('summary', {}, t('panel.why')), h('p', { class: 'small muted' }, t(`step.${step.id}.help`, vars))));
      return box;
    };

    el.replaceChildren(
      ...groups(a).filter((g) => g.steps.length).map((g) => {
        const name = g.id.startsWith('p') ? sentence(t(`role.${roleOf(g.id)}`)) : t(`group.${g.id}`);
        const summary = h('span', { class: 'group-summary' }, summaryOf(g.id));
        const box = h('details', { class: 'panel-group', open: open.has(g.id), dataset: { group: g.id } },
          h('summary', {}, name, summary),
          h('div', { class: 'stack' }, g.steps.map(stepEl)));
        box.addEventListener('toggle', () => { if (box.open) open.add(g.id); else { open.delete(g.id); summary.textContent = summaryOf(g.id); } });
        return box;
      }),
      h('p', { class: 'small muted' }, t('onboarding.privacy')),
      // Start over: asks first, because every answer on this device is deleted.
      h('div', {}, button(t('reset.button'), { variant: 'quiet small', id: 'reset-answers', onClick: () => {
        const sheet = openSheet(t('reset.title'), h('div', { class: 'stack' },
          h('p', {}, t('reset.text')),
          h('div', { class: 'row' },
            button(t('reset.confirm'), { variant: 'primary', id: 'reset-confirm', onClick: () => {
              sheet.close();
              reset();
              toast(t('reset.done'));
              onReset();
            } }),
            button(t('reset.cancel'), { variant: 'quiet', onClick: () => sheet.close() }))));
      } })));
    if (focusId) (el.querySelector(`#${CSS.escape(focusId)}`) ?? el.querySelector(`input[name="${CSS.escape(focusId)}"]:checked`))?.focus();
  };
  draw();
  return {
    el,
    redraw: () => draw(),
    focusStep(id) {
      const step = groups(a).find((g) => g.steps.some((s) => s.id === id));
      if (!step) return;
      open.add(step.id);
      draw();
      const box = el.querySelector(`[data-step="${id}"]`);
      box?.scrollIntoView({ block: 'center' });
      box?.querySelector('select, input')?.focus({ preventScroll: true });
    },
  };
}
