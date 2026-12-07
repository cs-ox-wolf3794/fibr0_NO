// Pieces used by both the results view and the plan view.
import { h } from '../dom.js';
import { t, language } from '../i18n.js';
import { state } from '../store.js';
import { toHousehold, isComplete, optionsFor } from '../model.js';
import { compute, loadEngine } from '../engine.js';
import { NAV_APPLY_URL } from '../config.js';
import { notice, linkButton } from '../components/controls.js';

export async function currentComputation() {
  const a = state.answers;
  if (!isComplete(a)) return null;
  return compute(toHousehold(a), optionsFor(a));
}

export async function ruleLabeller() {
  const { byId } = await loadEngine();
  return (ruleId) => byId.get(ruleId)?.label?.[language()] ?? ruleId;
}

export const notNavNotice = () => notice('', h('p', {}, t('notice.notNav'), ' ', h('a', { href: NAV_APPLY_URL, target: '_blank', rel: 'noopener noreferrer' }, t('notice.navLink'))));

export const needsAnswers = () => h('div', { class: 'card' }, h('p', {}, t('plans.needsAnswers')), linkButton(t('plans.toQuestions'), '#/start', 'primary'));

// Weekdays at home through the plan, the same measure the optimizer ranks on.
export const daysAtHome = (daysOff) => daysOff.planDays;
export const parentDaysAtHome = (p) => Math.round((p.total - p.publicHolidays + p.publicHolidaysInLeave) * 100) / 100;

// Who a part of the period belongs to.
export const ownerLabel = (owner, ctx) => (owner === 'either' ? t('owner.either') : t(`role.${owner === 'mother' ? 'mother' : ctx.people.partner.role}`));
