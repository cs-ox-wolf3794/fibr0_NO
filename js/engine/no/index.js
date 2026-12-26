// The Norwegian country pack: NAV foreldrepenger with its rule data in data/rules/no/.
// Everything the app and the optimizer worker use goes through this object (see ../countries.js).
import { createRules as createCoreRules } from '../core/rules.js';
import { validateHousehold, eventDate } from './household.js';
import { createContext, segmentWeekdays, pausedPublicHolidays, splitAtPublicHolidays } from './plan.js';
import { optimize, rank } from './optimize.js';
import { toPeriods, fromPeriods, moveEdge, setWorkPercent, splitSegment, removeSegment, insertSegment, nearestValid, periodLength, moveWeekdays, snapToWeekday } from './edit.js';
import { validatePlan } from './validate.js';
import { explainPlan } from './explain.js';
import { reconcilePlan } from './reconcile.js';
import { otherBenefits } from './benefits.js';
import { computePay } from './pay.js';
import { countDaysOff } from './daysoff.js';
import { estimateTax } from './tax.js';
import { incomeDates, incomeBetween, benefitSpans } from './income-dates.js';
import { expectedKindergartenStart } from './kindergarten.js';
import { assessEntitlement, defaultStartDate } from './entitlement.js';
import { quotaFor } from './quota.js';

export const RULE_FILES = [
  'foreldrepenger', 'uttak', 'beregning', 'permisjon', 'grunnbelop', 'kontantstotte', 'barnehage', 'holidays', 'tax', 'stotte',
];

// The core rule access plus grunnbeløpet (G) on a calendar date, which the Norwegian
// calculation basis is measured in.
export function createRules(files) {
  const rules = createCoreRules(files);
  return { ...rules, g: (date) => rules.get('grunnbelop.amount', { date }) };
}

export const NO = Object.freeze({
  id: 'NO',
  code: 'no',
  currency: 'NOK',
  ruleFiles: RULE_FILES,
  // ISO weekdays (1 = Monday) that count as benefit days.
  benefitWeekdays: [1, 2, 3, 4, 5],
  createRules,
  validateHousehold,
  eventDate,
  createContext,
  optimize,
  rank,
  validatePlan,
  explainPlan,
  reconcilePlan,
  otherBenefits,
  computePay,
  countDaysOff,
  estimateTax,
  incomeDates,
  incomeBetween,
  benefitSpans,
  expectedKindergartenStart,
  defaultStartDate,
  assessEntitlement,
  quotaFor,
  segmentWeekdays,
  pausedPublicHolidays,
  splitAtPublicHolidays,
  // Changing a plan by hand (edit.js).
  toPeriods,
  fromPeriods,
  moveEdge,
  setWorkPercent,
  splitSegment,
  removeSegment,
  insertSegment,
  nearestValid,
  periodLength,
  moveWeekdays,
  snapToWeekday,
});
