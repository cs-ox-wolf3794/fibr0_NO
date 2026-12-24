// When the child can be expected to start in early childhood education (varhaiskasvatus).
//
// The municipality must offer a place (varhaiskasvatus.municipalDuty), but the rule data has no
// sourced age from which the right applies. Without a stated month the expected start is the
// day after the last possible day of parental allowance (perhevapaat.useByAge), which is when
// a family that uses all its allowance would need care.

import { addDays } from '../core/dates.js';

// basis: 'stated' (the month the household gave) or 'useByAge'.
export function expectedKindergartenStart(ctx) {
  const { household } = ctx;
  const stated = household.barnehageStart && `${household.barnehageStart}-01`;
  if (stated && stated > ctx.arrival && stated <= ctx.window.to) return { date: stated, basis: 'stated', refs: [] };
  const r = ctx.rules.get('perhevapaat.useByAge', ctx.when);
  return {
    date: addDays(ctx.quota.full.latestUseDate, 1),
    basis: 'useByAge',
    refs: [{ ruleId: r.id, sourceUrl: r.sourceUrl }],
  };
}
