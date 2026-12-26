// The questions, one per screen, with the parents and the pot of days above them. The scene is
// kept while the questions change, so it moves on from where it was.
import { h, icon } from '../dom.js';
import { t, hasText, sentence } from '../i18n.js';
import { state, save, reset, session } from '../store.js';
import { steps, getPath, setPath, isAvailableCountry } from '../model.js';
import { button, choiceGroup, stepper, amountInput, dateInput, openSheet, toast } from '../components/controls.js';
import { loadEngine, pack } from '../engine.js';
import { kr } from '../format.js';
import { collectedPot, chapters } from '../pot.js';
import { createScene } from '../components/pot.js';
import { avatar } from '../components/avatar.js';

const fieldKey = (path) => path.replace(/^p[01]\./, '');

// The picture on an answer. Yes/no questions get a tick or a cross.
const PICTURES = {
  'eventType.birth': 'baby', 'eventType.adoption': 'heart', 'householdType.twoParents': 'both', 'householdType.single': 'person',
  'work.employee': 'briefcase', 'work.selfEmployed': 'shop', 'work.employeeAndSelf': 'both', 'work.freelance': 'laptop',
  'work.dagpenger': 'search', 'work.aap': 'lifebuoy', 'work.none': 'home', 'returnMode.none': 'cross', 'returnMode.date': 'calendar',
  'barnehageMode.unknown': 'question', 'barnehageMode.month': 'calendar', 'taxZone.standard': 'home', 'taxZone.finnmarkAndNordTroms': 'snow',
  'rate.both': 'scales', 'rate.full': 'coins', 'rate.reduced': 'clock', 'partTime.0': 'home', 'equalSharing.false': 'plans', 'equalSharing.true': 'scales',
  'useBy.kindergarten': 'baby', 'useBy.date': 'calendar', 'useBy.limit': 'clock',
  'activity.100': 'briefcase', 'activity.50': 'clock', 'activity.0': 'home',
};
function picture(key, value) {
  if (key === 'role') return avatar(value);
  if (key === 'partTime' && value > 0) return icon('briefcase');
  const name = PICTURES[`${key}.${value}`] ?? (value === true ? 'check' : value === false ? 'cross' : null);
  return name && icon(name);
}
const CHAPTER_ICONS = { child: 'baby', p0: 'person', p1: 'person', choices: 'star' };

export function renderOnboarding(root) {
  const a = state.answers;
  const scene = createScene({ perBall: 5, capacity: 380 });
  const trail = h('div', { class: 'trail', role: 'progressbar', 'aria-label': t('onboarding.progressLabel'), 'aria-valuemin': 1 });
  const holder = h('div', {});
  let parts = [];
  root.replaceChildren(h('div', { class: 'game' }, scene.el, trail), holder);

  const roleOf = (key) => (a.householdType === 'single' || key === 'p1' ? a[key].role : 'mother');
  const laneOf = (key) => (roleOf(key) === 'mother' ? 'mother' : 'partner');

  const drawTrail = (list) => {
    const now = chapters(list, state.step);
    trail.setAttribute('aria-valuemax', list.length);
    trail.setAttribute('aria-valuenow', state.step + 1);
    trail.setAttribute('aria-valuetext', t('onboarding.progress', { n: state.step + 1, total: list.length }));
    if (parts.length !== now.length) {
      parts = now.map((c) => ({ box: h('div', { class: 'trail-part' }), name: h('span', {}, ''), bar: h('i', {}), id: c.id }));
      for (const p of parts) p.box.append(h('span', {}, icon(CHAPTER_ICONS[p.id]), p.name), h('div', { class: 'trail-bar' }, p.bar));
      trail.replaceChildren(...parts.map((p) => p.box));
    }
    now.forEach((c, i) => {
      parts[i].name.textContent = c.id.startsWith('p') ? sentence(t(`role.${roleOf(c.id)}`)) : t(`chapter.${c.id}`);
      parts[i].bar.style.setProperty('width', `${c.behind / c.count * 100}%`);
      parts[i].box.classList.toggle('current', c.current);
      parts[i].box.classList.toggle('complete', c.behind === c.count);
    });
  };

  const drawScene = async () => {
    if (!isAvailableCountry(a.country)) return;
    const { rules } = await loadEngine();
    if (!scene.el.isConnected) return;
    const list = steps(a);
    const reached = state.done ? list.length : Math.min(list.length, state.reached);
    const parent = list[state.step]?.parent;
    const done = chapters(list, reached).filter((c) => c.behind === c.count).map((c) => c.id);
    scene.update(collectedPot(a, reached, rules), {
      active: parent ? laneOf(parent) : null,
      ready: ['p0', 'p1'].filter((key) => done.includes(key)).map(laneOf),
      withBaby: a.eventType === 'birth' && a.born,
    });
  };

  const draw = (focusId, motion = '') => {
    const list = steps(a);
    state.step = Math.max(0, Math.min(list.length - 1, state.step));
    state.reached = Math.max(state.reached, state.step);
    const step = list[state.step];
    drawTrail(list);
    drawScene();
    const role = step.parent ? t(`role.${roleOf(step.parent)}`) : '';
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
        const tax = pack().estimateTax(gross, { year: new Date().getFullYear(), selfEmployedOnly: p.work === 'selfEmployed', taxZone: a.taxZone }, rules);
        if (gross > 0) text = t('income.netHint', { gross: kr(gross), net: kr(tax.net), month: kr(tax.net / 12) });
      } catch { /* no estimate without tax rates */ }
      netHint.textContent = text;
    };
    showNet();

    const change = (field, value) => {
      setPath(a, field.path, value);
      // A new answer about part-time work replaces the exact share set on the plans page.
      if (step.id === 'partTime') a[step.parent].leaveMode = 'auto';
      save();
      if (field.type === 'choice') draw(document.activeElement?.id, 'changed');
      else { next.disabled = !step.valid(); showNet(); drawScene(); }
    };

    const fields = step.fields.map((field) => {
      const key = fieldKey(field.path);
      const id = `f-${field.path.replace('.', '-')}`;
      const value = getPath(a, field.path);
      const hint = hasText(`field.${key}.hint`) ? t(`field.${key}.hint`) : undefined;
      if (field.type === 'choice') {
        return choiceGroup({
          legend: title, hideLegend: true, name: id, value,
          options: field.values.map((v) => {
            const disabled = field.disabled?.includes(v);
            const hint = disabled ? t(`opt.${key}.soon`) : hasText(`opt.${key}.${v}.hint`) ? t(`opt.${key}.${v}.hint`) : undefined;
            return { value: v, picture: picture(key, v), label: t(`opt.${key}.${v}`), hint, disabled };
          }),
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
        session.celebrate = true;
        save();
        location.hash = '#/plans';
        return;
      }
      draw(undefined, delta > 0 ? 'enter' : 'enter-back');
      window.scrollTo(0, 0);
    };

    const heading = h('h1', { tabindex: -1 }, title);
    holder.replaceChildren(h('form', { class: `step ${motion}`.trim(), novalidate: true, dataset: { step: step.id, parent: step.parent ?? '' }, onSubmit: (e) => { e.preventDefault(); if (step.valid()) go(1); } },
      h('p', { class: 'eyebrow' }, t('onboarding.progress', { n: state.step + 1, total: list.length }), step.parent ? ` · ${role}` : ''),
      heading,
      hasText(`step.${step.id}.help`) && h('p', { class: 'muted' }, t(`step.${step.id}.help`, vars)),
      step.id === 'country' && !isAvailableCountry(a.country) && h('p', { role: 'status' }, t('incoming.problem.country')),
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
    else if (focusId !== null) heading.focus({ preventScroll: true });
  };
  draw(null);
}
