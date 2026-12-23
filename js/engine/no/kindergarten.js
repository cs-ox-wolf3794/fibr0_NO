// When the child can be expected to start in barnehage (kindergarten).

import { addDays, addYears } from '../core/dates.js';

const pad = (n) => String(n).padStart(2, '0');

// basis: 'stated' (the month the household gave), 'right' (the statutory right to a place) or
// 'takeover' (adoption: the child's age is not asked for, so the right is counted from the takeover).
export function expectedKindergartenStart(ctx) {
  const { rules, household, arrival } = ctx;
  const stated = household.barnehageStart && `${household.barnehageStart}-01`;
  if (stated && stated > arrival && stated <= ctx.window.to) return { date: stated, basis: 'stated', refs: [] };

  const turnsOne = addYears(arrival, 1);
  const [year, month] = turnsOne.split('-').map(Number);
  const august = rules.get('barnehage.rightFromAugust', { date: turnsOne });
  const autumn = rules.get('barnehage.rightSeptemberToNovember', { date: turnsOne });
  const inAutumn = autumn.value.turnsOneInMonths.includes(month);
  const placeYear = month <= august.value.turnsOneByEndOfMonth ? year : year + 1;
  const rule = inAutumn ? autumn : august;
  return {
    // In autumn the place is due by the end of the month, otherwise from the start of August.
    date: inAutumn ? addDays(`${year}-${pad(month + 1)}-01`, -1) : `${placeYear}-${pad(august.value.placeFromMonth)}-01`,
    basis: ctx.isBirth ? 'right' : 'takeover',
    refs: [{ ruleId: rule.id, sourceUrl: rule.sourceUrl }],
  };
}