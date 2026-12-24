// The Finnish country pack: Kela's pregnancy and parental allowance (raskausraha, vanhempainraha)
// and home care allowance (kotihoidon tuki), with its rule data in data/rules/fi/.
// Same interface and result shapes as the Norwegian pack (../no/index.js), so the app and the
// optimizer worker can use either through ../countries.js. Shared key names keep their Norwegian
// spelling: navBenefit and paidByNav mean Kela's allowance, kontantstotte means kotihoidon tuki,
// barnehageStart means the start in varhaiskasvatus, and engangsstonad is always 0 or null.
import { createRules as createCoreRules } from '../core/rules.js';
import { validateHousehold, eventDate } from './household.js';
import { createContext, segmentWeekdays, pausedPublicHolidays, splitAtPublicHolidays } from './plan.js';
import { optimize, rank } from './optimize.js';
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
import { PAYMENT_WEEKDAYS } from './days.js';

export const RULE_FILES = ['perhevapaat', 'paivaraha', 'kotihoidontuki', 'tyosuhde', 'varhaiskasvatus', 'holidays', 'tax', 'stotte'];

// Finland has no grunnbeløp: the core rule access is all the pack needs.
export const createRules = (files) => createCoreRules(files);

export const FI = Object.freeze({
  id: 'FI',
  code: 'fi',
  currency: 'EUR',
  ruleFiles: RULE_FILES,
  // ISO weekdays (1 = Monday) that count as benefit days: Monday to Saturday (perhevapaat.paymentWeekdays).
  benefitWeekdays: [...PAYMENT_WEEKDAYS],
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
});
