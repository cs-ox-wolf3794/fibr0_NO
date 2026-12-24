// Other benefits a Finnish household with a small child can have, apart from what a plan
// contains. They are the same whichever plan is chosen, so they are listed for information and
// are not part of the plan totals. Every figure comes from the rule data
// (data/rules/fi/stotte.json, varhaiskasvatus.json); an item is left out when the rule data has
// no value for the date.

export function otherBenefits(ctx) {
  const { household, rules } = ctx;
  const date = ctx.arrival;
  const year = Number(date.slice(0, 4));
  const children = household.event.children;
  const single = household.householdType === 'single';

  const when = { ...ctx.when, date, incomeYear: year };

  const items = [];
  const add = (code, ids, build) => {
    const found = {};
    const refs = [];
    let usesEarlierYear = false;
    for (const [name, id] of Object.entries(ids)) {
      let r;
      try { r = rules.get(id, when); } catch { return; }
      found[name] = r.value;
      refs.push({ ruleId: r.id, sourceUrl: r.sourceUrl });
      if (r.fallback) usesEarlierYear = true;
    }
    const item = build(found);
    if (item) items.push({ code, ...item, usesEarlierYear, rules: refs });
  };

  // Lapsilisä: the amounts by the child's order in the family; children born together are the
  // first ones (older siblings are not asked for). Plus the supplement for children under 3.
  add('lapsilisa', {
    byOrder: 'stotte.childBenefitByOrder', under3: 'stotte.childBenefitUnder3Supplement',
    start: 'stotte.childBenefitStart', taxFree: 'stotte.childBenefitTaxFree',
    ...(single ? { singleSupplement: 'stotte.singleParentSupplement' } : {}),
  }, (v) => {
    let monthly = 0;
    for (let k = 0; k < children; k += 1) monthly += v.byOrder[Math.min(k, v.byOrder.length - 1)] + v.under3;
    if (v.singleSupplement) monthly += v.singleSupplement * children;
    monthly = Math.round(monthly * 100) / 100;
    return { children, monthly, yearly: Math.round(monthly * 12 * 100) / 100, fromMonthAfter: v.start === 'monthAfterBirth' };
  });

  add('varhaiskasvatus', { fees: 'varhaiskasvatus.feeLimits', limits: 'varhaiskasvatus.incomeLimits' }, (v) => ({
    maxMonthlyFee: v.fees.maxFee, secondChildMaxFee: v.fees.secondChildMaxFee, feePercent: v.limits.feePercent,
  }));

  return items;
}
