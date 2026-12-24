// The allowance days a Finnish household has, in buckets that say who may use them. All figures
// are payment days (arkipäivät, Monday to Saturday less public holidays).
//
// Buckets:
//   pregnancy     the birthing parent's 40 days of raskausraha
//   motherShare   one parent's 160 days of vanhempainraha (+ multiples and premature extras)
//   partnerShare  the other parent's 160 days (same extras)
//   soleShare     a single parent's 320 days (+ extras)
// A share's owner may transfer up to `transferableDays` of it to the other parent.

import { eventDate } from './household.js';
import { holidayChecker, paymentDaysBetween } from './days.js';
import { addYears } from '../core/dates.js';

export const RATES = ['full'];

export function quotaFor(entitlementCase, household, rules, rate = 'full') {
  if (!RATES.includes(rate)) throw new Error(`Unknown rate ${rate}`);
  const birthOrTakeover = eventDate(household);
  const when = { birthOrTakeover };
  const refs = [];
  const warnings = [];
  const cite = (id) => {
    const r = rules.get(id, when);
    refs.push({ ruleId: r.id, sourceUrl: r.sourceUrl });
    return r.value;
  };
  const event = household.event;
  const isBirth = event.type === 'birth';
  // Kela pays a whole allowance or a partial one at half the amount; there is no rate choice.
  const base = { rate, coveragePercent: 100, case: entitlementCase, isBirth };
  if (entitlementCase === 'unsupported') return { ...base, totalDays: 0, buckets: [], warnings, refs };

  const extraChildren = event.children - 1;
  let multiples = null;
  if (extraChildren > 0) multiples = cite('perhevapaat.multipleBirthExtraDays');

  // A child born more than 30 payment days before the due date gives the payment days in between
  // beyond those 30, half to each parent (perhevapaat.prematureBirthExtraDays).
  let premature = 0;
  if (isBirth && event.birthDate && event.birthDate < event.dueDate) {
    const r = rules.get('perhevapaat.prematureBirthExtraDays', when);
    const early = paymentDaysBetween(event.birthDate, event.dueDate, holidayChecker(rules));
    if (early > r.value.thresholdWorkingDaysBeforeDueDate) {
      premature = early - r.value.thresholdWorkingDaysBeforeDueDate;
      refs.push({ ruleId: r.id, sourceUrl: r.sourceUrl });
    }
  }

  const buckets = [];
  const add = (id, owner, days, extra = {}) => {
    if (days > 0) buckets.push({ id, owner, days, activityRequirement: false, ...extra });
  };
  const hasMother = entitlementCase === 'bothEntitled' || entitlementCase === 'soleMother';
  if (isBirth && hasMother) {
    cite('perhevapaat.pregnancyAllowanceNotExtended');
    add('pregnancy', 'mother', cite('perhevapaat.pregnancyAllowanceDays'), { mustBeConsecutive: true });
  }
  const multiplesDays = multiples ? multiples.extraDaysPerAdditionalChild * extraChildren : 0;
  let simultaneousDays = cite('perhevapaat.simultaneousDays');
  if (multiples) simultaneousDays += multiples.extraSimultaneousDaysPerAdditionalChild * extraChildren;

  if (entitlementCase === 'bothEntitled') {
    const perParent = cite('perhevapaat.parentalAllowanceDaysPerParent');
    cite('perhevapaat.parentalAllowanceDaysTotal');
    let transferable = cite('perhevapaat.transferableDays');
    cite('perhevapaat.transferWholeDaysOnly');
    if (multiples) transferable += multiples.extraTransferableDaysPerParentPerAdditionalChild * extraChildren;
    const days = perParent + multiplesDays / 2 + premature / 2;
    add('motherShare', 'mother', days, { transferableDays: transferable });
    add('partnerShare', 'partner', days, { transferableDays: transferable });
  } else {
    const single = cite('perhevapaat.singleParentDays');
    add('soleShare', entitlementCase === 'soleMother' ? 'mother' : 'partner', single.days + multiplesDays + premature, { transferableDays: single.transferable });
    // Transfers to someone outside the household are not modelled.
    warnings.push({ code: 'singleParentTransferNotModelled', ruleId: 'perhevapaat.singleParentDays' });
  }
  if (!isBirth) cite('perhevapaat.adoption');

  const years = cite('perhevapaat.useByAge');
  return {
    ...base,
    totalDays: buckets.reduce((n, b) => n + b.days, 0),
    buckets,
    multiplesDays,
    prematureDays: premature,
    simultaneousDays,
    // The last day with allowance is the 2nd birthday itself, or 2 years after the takeover.
    latestUseDate: addYears(birthOrTakeover, years),
    earliestStartBenefitDaysBeforeBirth: isBirth && hasMother ? cite('perhevapaat.pregnancyAllowanceStartWindow').earliestWorkingDaysBeforeDueDate : 0,
    warnings,
    refs,
  };
}
