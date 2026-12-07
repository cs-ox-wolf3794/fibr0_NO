// The questions, one per screen.
import { h, icon } from '../dom.js';
import { t, hasText } from '../i18n.js';
import { state, save, reset } from '../store.js';
import { steps, getPath, setPath } from '../model.js';
import { button, choiceGroup, stepper, amountInput, dateInput, openSheet, toast } from '../components/controls.js';
import { loadEngine } from '../engine.js';
import { estimateTax } from '../../engine/tax.js';
import { kr } from '../format.js';

const fieldKey = (path) => path.replace(/^p[01]\./, '');

export function renderOnboarding(root) {
  const a = state.answers;

  const draw = (focusId) => {
    const list = steps(a);
    state.step = Math.max(0, Math.min(list.length - 1, state.step));
    const step = list[state.step];
    const role = step.parent ? t(`role.${a.householdType === 'single' || step.parent === 'p1' ? a[step.parent].role : 'mother'}`) : '';
    const vars = { role };
    const title = t(`step.${step.id}.title`, vars);
    const next = button(state.step === list.length - 1 ? t('onboarding.finish') : t('onboarding.next'), { variant: 'primary', type: 'submit', disabled: !step.valid() });

    // On the income question: the yearly income entered, and what is left after estimated tax.
    const netHint = step.id === 'income' ? h('p', { class: 'net-hint', id: 'net-hint', role: 'status' }) : null;
    const showNet = async () => {
      if (!netHint) return;
      const p = a[step.parent];
      const isBusiness = (f) => /self\d$/.test(f.path);
      const business = [p.self0, p.self1, p.self2].filter((n) => typeof n === 'number');
      const gross = step.fields.reduce((sum, f) => (isBusiness(f) ? sum : sum + (getPath(a, f.path) ?? 0)), 0)
        + (step.fields.some(isBusiness) && business.length ? business.reduce((x, y) => x + y, 0) / business.length : 0);
      let text = '';
      try {
        const { rules } = await loadEngine();
        const tax = estimateTax(gross, { year: new Date().getFullYear(), selfEmployedOnly: p.work === 'selfEmployed', taxZone: a.taxZone }, rules);
        if (gross > 0) text = t('income.netHint', { gross: kr(gross), net: kr(tax.net), month: kr(tax.net / 12) });
      } catch { /* no estimate without tax rates */ }
      netHint.textContent = text;
    };
    showNet();

    const change = (field, value) => {
      setPath(a, field.path, value);
      save();
      if (field.type === 'choice') draw(document.activeElement?.id);
      else { next.disabled = !step.valid(); showNet(); }
    };

    const fields = step.fields.map((field) => {
      const key = fieldKey(field.path);
      const id = `f-${field.path.replace('.', '-')}`;
      const value = getPath(a, field.path);
      const hint = hasText(`field.${key}.hint`) ? t(`field.${key}.hint`) : undefined;
      if (field.type === 'choice') {
        return choiceGroup({
          legend: title, hideLegend: true, name: id, value,
          options: field.values.map((v) => ({ value: v, label: t(`opt.${key}.${v}`), hint: hasText(`opt.${key}.${v}.hint`) ? t(`opt.${key}.${v}.hint`) : undefined })),
          onChange: (v) => change(field, v),
        });
      }
      if (field.type === 'stepper') {
        return stepper({ label: t(`field.${key}`), id, value, min: field.min, max: field.max, unit: hasText(`unit.${key}`) ? t(`unit.${key}`) : undefined, onChange: (v) => change(field, v) });
      }
      if (field.type === 'amount') return amountInput({ label: t(`field.${key}`), id, value, hint, onChange: (v) => change(field, v) });
      return dateInput({ label: t(`field.${key}`), id, value, type: field.type, hint, onChange: (v) => change(field, v) });
    });

    const go = (delta) => {
      state.step += delta;
      save();
      if (state.step >= list.length) {
        state.step = 0;
        state.done = true;
        save();
        location.hash = '#/plans';
        return;
      }
      draw();
    };

    const heading = h('h1', { tabindex: -1 }, title);
    root.replaceChildren(h('form', { class: 'step', novalidate: true, dataset: { step: step.id, parent: step.parent ?? '' }, onSubmit: (e) => { e.preventDefault(); if (step.valid()) go(1); } },
      h('div', { class: 'stack-s' },
        h('div', { class: 'progress', role: 'progressbar', 'aria-label': t('onboarding.progressLabel'), 'aria-valuemin': 1, 'aria-valuemax': list.length, 'aria-valuenow': state.step + 1 },
          h('div', { style: { width: `${(state.step + 1) / list.length * 100}%` } })),
        h('p', { class: 'eyebrow' }, t('onboarding.progress', { n: state.step + 1, total: list.length }), step.parent ? ` · ${role}` : '')),
      heading,
      hasText(`step.${step.id}.help`) && h('p', { class: 'muted' }, t(`step.${step.id}.help`, vars)),
      fields,
      netHint,
      h('div', { class: 'step-actions' },
        state.step > 0 && button([icon('back'), t('onboarding.back')], { variant: 'quiet', onClick: () => go(-1) }),
        next),
      h('p', { class: 'small muted' }, t('onboarding.privacy')),
      // Start over: asks first, because every answer on this device is deleted.
      h('div', {}, button(t('reset.button'), { variant: 'quiet small', id: 'reset-answers', onClick: () => {
        const sheet = openSheet(t('reset.title'), h('div', { class: 'stack' },
          h('p', {}, t('reset.text')),
          h('div', { class: 'row' },
            button(t('reset.confirm'), { variant: 'primary', id: 'reset-confirm', onClick: () => {
              sheet.close();
              reset();
              renderOnboarding(root);
              root.querySelector('h1')?.focus();
              toast(t('reset.done'));
            } }),
            button(t('reset.cancel'), { variant: 'quiet', onClick: () => sheet.close() }))));
      } }))));
    const target = focusId && document.getElementById(focusId);
    if (target) target.focus();
    else if (focusId !== null) heading.focus();
  };
  draw(null);
}
