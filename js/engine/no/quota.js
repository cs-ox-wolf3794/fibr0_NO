// The benefit days a household has, split into the buckets that decide who may use them.
// All figures are stønadsdager (benefit days), five per week.

import { eventDate } from './household.js';
import { addDays, addYears, benefitDaysBetween, daysBetween } from '../core/dates.js';

export const RATES = ['full', 'reduced'];

// Extra days for two, or three or more, children.
function multiplesDays(children, rate, rules, ctx, refs) {
  if (children < 2) return 0;
  const id = children === 2 ? 'foreldrepenger.multiples.twinsExtraDays' : 'foreldrepenger.multiples.threeOrMoreExtraDays';
  const r = rules.get(id, ctx);
  refs.push({ ruleId: r.id, sourceUrl: r.sourceUrl });
  return r.value[rate];
}

// Extension for a child born before pregnancy week 33: the weekdays from the birth date up to
// the due date. "Before week 33" is read strictly as more than eight weeks before the due date
// (the due date being 40 weeks + 0 days); births seven to eight weeks early get a warning
// instead, because NAV may count them as qualifying.
function prematureDays(event, rules, ctx, refs, warnings) {
  if (event.type !== 'birth' || !event.birthDate) return 0;
  const r = rules.get('foreldrepenger.premature', ctx);
  const weeksBeforeDue = 40 - r.value.bornBeforePregnancyWeek + 1; // 8
  const early = daysBetween(event.birthDate, event.dueDate);
  if (early > weeksBeforeDue * 7) {
    refs.push({ ruleId: r.id, sourceUrl: r.sourceUrl });
    return benefitDaysBetween(event.birthDate, event.dueDate);
  }
  if (early > (weeksBeforeDue - 1) * 7) warnings.push({ code: 'prematureBorderline', ruleId: r.id, sourceUrl: r.sourceUrl });
  return 0;
}

// entitlementCase: one of the cases from entitlement.js. rate: 'full' (100 %) or 'reduced' (80 %).
export function quotaFor(entitlementCase, household, rules, rate) {
  if (!RATES.includes(rate)) throw new Error(`Unknown rate ${rate}`);
  const birthOrTakeover = eventDate(household);
  const ctx = { birthOrTakeover };
  const refs = [];
  const warnings = [];
  const cite = (id) => {
    const r = rules.get(id, ctx);
    refs.push({ ruleId: r.id, sourceUrl: r.sourceUrl });
    return r.value;
  };
  const event = household.event;
  const isBirth = event.type === 'birth';
  const coveragePercent = cite('foreldrepenger.coverageRate')[rate];
  const base = { rate, coveragePercent, case: entitlementCase, isBirth };

  if (entitlementCase === 'none' || entitlementCase === 'unsupported') {
    return { ...base, totalDays: 0, buckets: [], warnings, refs };
  }

  const reserved = cite('foreldrepenger.motherReservedDays');
  const extra = multiplesDays(event.children, rate, rules, ctx, refs);
  const premature = prematureDays(event, rules, ctx, refs, warnings);
  const afterBirth = cite(isBirth ? 'foreldrepenger.daysAfterBirth' : 'foreldrepenger.totalDays.adoption')[rate];

  // Days before the birth, for the birth mother. Days not used before the child is born lapse.
  let beforeBirth = 0;
  if (isBirth && ['bothEntitled', 'onlyMother', 'soleMother'].includes(entitlementCase)) {
    beforeBirth = reserved.beforeBirth;
    if (event.birthDate) {
      const latestStart = addDays(event.dueDate, -21);
      if (event.birthDate < event.dueDate) {
        cite('foreldrepenger.preBirthDaysLostIfBornEarly');
        beforeBirth = Math.min(beforeBirth, benefitDaysBetween(latestStart, event.birthDate));
      } else if (event.birthDate > event.dueDate) {
        warnings.push({ code: 'bornAfterDueDate' });
      }
    }
  }

  const buckets = [];
  const add = (id, owner, days, extraFields = {}) => {
    if (days > 0) buckets.push({ id, owner, days, activityRequirement: false, ...extraFields });
  };

  if (entitlementCase === 'bothEntitled') {
    const quota = cite('foreldrepenger.quotaDays');
    const shared = cite('foreldrepenger.sharedPeriodDays')[rate];
    cite('uttak.activityRequirement.appliesToSharedPeriod');
    cite('uttak.activityRequirement.notForQuotaOrMultiplesDays');
    add('beforeBirth', 'mother', beforeBirth, { mustBeUsedBeforeBirth: true });
    add('motherQuota', 'mother', quota.mother[rate], { reservedAfterBirthDays: isBirth ? reserved.afterBirth : 0 });
    add('partnerQuota', 'partner', quota.father[rate]);
    // The partner may use shared days only while the mother is in an accepted activity.
    add('shared', 'either', shared, { activityRequirement: true });
    add('multiples', 'either', extra);
    // How the premature extension is split is not stated in the sources; it is treated like
    // the shared period, which is the stricter reading for the partner.
    add('premature', 'either', premature, { activityRequirement: true });
    if (premature > 0) warnings.push({ code: 'prematureDaysTreatedAsShared' });
  } else if (entitlementCase === 'onlyMother' || entitlementCase === 'soleMother') {
    cite(entitlementCase === 'onlyMother' ? 'uttak.motherOnly.getsWholePeriod' : 'uttak.soleCare.getsRemainingPeriod');
    add('beforeBirth', 'mother', beforeBirth, { mustBeUsedBeforeBirth: true });
    add('wholePeriod', 'mother', afterBirth, { reservedAfterBirthDays: isBirth ? reserved.afterBirth : 0 });
    add('multiples', 'mother', extra);
    add('premature', 'mother', premature);
  } else if (entitlementCase === 'solePartner') {
    cite('uttak.soleCare.fatherGetsPeriodAfterBirth');
    add('wholePeriod', 'partner', afterBirth);
    add('multiples', 'partner', extra);
    add('premature', 'partner', premature);
  } else if (entitlementCase === 'onlyPartner') {
    const total = cite('uttak.fatherOnly.totalDays')[rate];
    let free;
    if (household.motherReceivesDisability) {
      cite('uttak.fatherOnly.motherOnDisabilityBenefit');
      free = cite('foreldrepenger.quotaDays').father[rate];
    } else {
      free = cite('uttak.fatherOnly.daysWithoutActivityRequirement');
      warnings.push({ code: 'motherOnDisabilityBenefitGivesMoreFreeDays', ruleId: 'uttak.fatherOnly.motherOnDisabilityBenefit' });
    }
    cite('uttak.activityRequirement.daysLostWhenNotMet');
    cite('uttak.activityRequirement.notForQuotaOrMultiplesDays');
    add('withoutActivityRequirement', 'partner', free);
    add('withActivityRequirement', 'partner', total - free, { activityRequirement: true, lostWhileRequirementNotMet: true });
    add('multiples', 'partner', extra);
    add('premature', 'partner', premature, { activityRequirement: true });
  }

  const totalDays = buckets.reduce((sum, b) => sum + b.days, 0);
  const years = cite('foreldrepenger.latestUseYears');
  const start = isBirth ? cite('foreldrepenger.startBeforeBirthDays') : null;

  return {
    ...base,
    totalDays,
    buckets,
    multiplesDays: extra,
    prematureDays: premature,
    // Last day on which benefit can be taken: the day before the child turns three (or three years after takeover).
    latestUseDate: addDays(addYears(birthOrTakeover, years), -1),
    earliestStartBenefitDaysBeforeBirth: start ? start.earliest : 0,
    warnings,
    refs,
  };
}
