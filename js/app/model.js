// The questions the app asks, and how the answers become the household the engine works on.
//
// Every answer is a number, a date or a fixed choice. There is no free-text field anywhere,
// so there is no place to enter a name, an ID number, a phone number or an address.

import { DEFAULT_COUNTRY } from '../engine/countries.js';

const isIsoDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const isYearMonth = (s) => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const isAmount = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 100_000_000;

// Installing an engine pack does not mean the questionnaire is ready for that country.
export const COUNTRY_CHOICES = ['NO', 'FI', 'SE', 'DK', 'IS'];
export const isAvailableCountry = (country) => country === 'NO';
export const WORK = ['employee', 'selfEmployed', 'employeeAndSelf', 'freelance', 'dagpenger', 'aap', 'none'];
const hasEmployer = (p) => p.work === 'employee' || p.work === 'employeeAndSelf';
const hasBusiness = (p) => p.work === 'selfEmployed' || p.work === 'employeeAndSelf';

const defaultParent = (role) => ({
  role, work: 'employee', employee: null, self0: null, self1: null, self2: null, selfYear: null, freelance: null, benefit: null,
  months: 10, topUp: false, carePaid: false, holidayDays: 25, carried: 0, redPay: false, partTime: 0, returnMode: 'none', returnDate: '', activity: 100,
  // Set on the plans page, not in the questions: an exact share of leave, and unpaid leave.
  leaveMode: 'auto', leavePercent: 80, unpaid: 'auto', unpaidWeeks: 4, unpaidAfter: 10,
});

export const defaultAnswers = () => ({
  country: DEFAULT_COUNTRY, eventType: 'birth', householdType: 'twoParents', date: '', born: false, birthDate: '', children: 1,
  p0: defaultParent('mother'), p1: defaultParent('father'),
  motherReceivesDisability: false,
  barnehageMode: 'unknown', barnehageMonth: '', taxZone: 'standard', rate: 'both', equalSharing: false,
  // When all the leave is to be used: before barnehage starts, before a date, or only within the limit in the rules.
  useBy: 'kindergarten', useByDate: '',
  // Set on the plans page: how many whole weeks of the shared period the partner takes.
  sharedMode: 'auto', partnerSharedWeeks: 8,
});

export const getPath = (obj, path) => path.split('.').reduce((o, key) => o?.[key], obj);
export function setPath(obj, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((o, key) => o[key], obj)[last] = value;
}

const isSingle = (a) => a.householdType === 'single';
const isBirth = (a) => a.eventType === 'birth';
// The parent who is not the birth mother (or, for one parent alone, a father).
const isPartner = (a, key) => (isSingle(a) ? a.p0.role !== 'mother' : key === 'p1');
const asksActivity = (a) => !isSingle(a) && (a.p0.work === 'none' || a.p0.months < 6);
const asksDisability = (a) => !isSingle(a) && a.p1.work !== 'none' && a.p1.months >= 6;

export const USE_BY = ['kindergarten', 'date', 'limit'];
export const UNPAID = ['auto', 'none', 'after', 'during'];
// A date of one's own must be after the child arrives and within the three years the rules give.
const arrivalOf = (a) => (isBirth(a) && a.born && isIsoDate(a.birthDate) ? a.birthDate : a.date);
const isUseByDate = (a) => isIsoDate(a.useByDate) && isIsoDate(arrivalOf(a)) && a.useByDate > arrivalOf(a)
  && a.useByDate <= `${Number(arrivalOf(a).slice(0, 4)) + 3}${arrivalOf(a).slice(4)}`;

const choice = (path, values, disabled = []) => ({ type: 'choice', path, values, disabled });
const stepper = (path, min, max) => ({ type: 'stepper', path, min, max });
const amount = (path) => ({ type: 'amount', path });
const decimal = (path, min, max, step) => ({ type: 'decimal', path, min, max, step });

// The screens to show for these answers, one question each. Later screens depend on earlier answers.
export function steps(a) {
  const list = [];
  const add = (id, fields, valid = () => true, parent) => list.push({ id, fields: fields.filter(Boolean), valid, parent });

  add('country', [choice('country', COUNTRY_CHOICES, COUNTRY_CHOICES.filter((c) => !isAvailableCountry(c)))], () => isAvailableCountry(a.country));
  add('event', [choice('eventType', ['birth', 'adoption'])]);
  add('household', [choice('householdType', ['twoParents', 'single'])]);
  add(isBirth(a) ? 'dueDate' : 'takeoverDate', [{ type: 'date', path: 'date' }], () => isIsoDate(a.date));
  if (isBirth(a)) {
    add('born', [choice('born', [false, true]), a.born && { type: 'date', path: 'birthDate' }],
      () => !a.born || (isIsoDate(a.birthDate) && isIsoDate(a.date) && Math.abs(Date.parse(a.birthDate) - Date.parse(a.date)) <= 140 * 86_400_000));
  }
  add('children', [stepper('children', 1, 6)]);

  for (const key of isSingle(a) ? ['p0'] : ['p0', 'p1']) {
    const p = a[key];
    if (isSingle(a)) add('role', [choice('p0.role', ['mother', 'father'])], undefined, key);
    else if (key === 'p1') add('role', [choice('p1.role', ['father', 'coMother'])], undefined, key);
    add('work', [choice(`${key}.work`, WORK)], undefined, key);
    if (p.work !== 'none') {
      const fields = [];
      if (hasEmployer(p)) fields.push(amount(`${key}.employee`));
      if (hasBusiness(p)) fields.push(amount(`${key}.self0`), amount(`${key}.self1`), amount(`${key}.self2`));
      if (p.work === 'freelance') fields.push(amount(`${key}.freelance`));
      if (p.work === 'dagpenger' || p.work === 'aap') fields.push(amount(`${key}.benefit`));
      add('income', fields, () => fields.every((f) => isAmount(getPath(a, f.path))), key);
      if (hasBusiness(p)) add('selfYear', [amount(`${key}.selfYear`)], () => p.selfYear == null ||
        (Number.isInteger(p.selfYear) && p.selfYear >= 2022 && p.selfYear < Number(a.date.slice(0, 4))), key);
      add('months', [stepper(`${key}.months`, 0, 10)], undefined, key);
    }
    if (hasEmployer(p)) {
      add('topUp', [choice(`${key}.topUp`, [false, true])], undefined, key);
      if (isPartner(a, key) && isBirth(a)) add('carePaid', [choice(`${key}.carePaid`, [false, true])], undefined, key);
      add('holiday', [stepper(`${key}.holidayDays`, 0, 40)], undefined, key);
      add('carryOver', [stepper(`${key}.carried`, 0, 30)], undefined, key);
      add('publicHolidays', [choice(`${key}.redPay`, [false, true])], undefined, key);
    }
    if (p.work !== 'none') {
      add('partTime', [choice(`${key}.partTime`, [0, 20, 40, 50, 60])], undefined, key);
      add('return', [choice(`${key}.returnMode`, ['none', 'date']), p.returnMode === 'date' && { type: 'date', path: `${key}.returnDate` }],
        () => p.returnMode === 'none' || isIsoDate(p.returnDate), key);
      // Unpaid leave: left to the app, none, after the leave, or as a break in it.
      const min = earliestBreak(a, key);
      add('unpaid', [choice(`${key}.unpaid`, UNPAID),
        ['after', 'during'].includes(p.unpaid) && decimal(`${key}.unpaidWeeks`, 0.2, 52, 0.2),
        p.unpaid === 'during' && decimal(`${key}.unpaidAfter`, min, 150, 0.2)], undefined, key);
    }
    if (key === 'p0' && asksActivity(a)) add('activity', [choice('p0.activity', [100, 50, 0])], undefined, key);
  }

  if (asksDisability(a)) add('motherReceivesDisability', [choice('motherReceivesDisability', [false, true])]);
  add('barnehage', [choice('barnehageMode', ['unknown', 'month']), a.barnehageMode === 'month' && { type: 'month', path: 'barnehageMonth' }],
    () => a.barnehageMode === 'unknown' || isYearMonth(a.barnehageMonth));
  add('useBy', [choice('useBy', USE_BY), a.useBy === 'date' && { type: 'date', path: 'useByDate' }], () => a.useBy !== 'date' || isUseByDate(a));
  add('taxZone', [choice('taxZone', ['standard', 'finnmarkAndNordTroms'])]);
  add('rate', [choice('rate', ['both', 'full', 'reduced'])]);
  if (!isSingle(a)) {
    // The shared period: left to the app (optionally always in halves), or whole weeks for the partner.
    add('sharedSplit', [choice('sharedMode', ['auto', 'exact']), a.sharedMode === 'exact' && stepper('partnerSharedWeeks', 0, 60)]);
    if (a.sharedMode !== 'exact') add('sharing', [choice('equalSharing', [false, true])]);
  }
  return list;
}

export const isComplete = (a) => steps(a).every((s) => s.valid());

// --- the planner's panel -----------------------------------------------------------------------
// The same questions in groups: the child, each parent, wishes for the plan, and the rest.
const GROUP_OF = {
  event: 'child', household: 'child', dueDate: 'child', takeoverDate: 'child', born: 'child', children: 'child', barnehage: 'child', useBy: 'child',
  role: 'parent', work: 'parent', income: 'parent', topUp: 'parent', carePaid: 'parent', holiday: 'parent', carryOver: 'parent', publicHolidays: 'parent',
  rate: 'wishes', sharedSplit: 'wishes', sharing: 'wishes', partTime: 'wishes', return: 'wishes', unpaid: 'wishes',
};
export function groups(a) {
  const out = [{ id: 'child', steps: [] }, { id: 'p0', steps: [] }, ...(isSingle(a) ? [] : [{ id: 'p1', steps: [] }]), { id: 'wishes', steps: [] }, { id: 'more', steps: [] }];
  for (const step of steps(a)) {
    const kind = GROUP_OF[step.id] ?? 'more';
    out.find((g) => g.id === (kind === 'parent' ? step.parent : kind)).steps.push(step);
  }
  return out;
}

// --- example values ----------------------------------------------------------------------------
// The planner shows a plan before anything has been typed. Until the date and the incomes are
// given, it uses these in their place; they are never stored as answers.
export const EXAMPLE_INCOME = 600_000;
// The first day of the month six months after `today` (YYYY-MM-DD).
export function exampleDate(today) {
  const [year, month] = today.split('-').map(Number);
  const m = month - 1 + 6;
  return `${year + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}-01`;
}
const incomePaths = (a) => steps(a).filter((s) => s.id === 'income').flatMap((s) => s.fields.map((f) => f.path));
export const isExample = (a) => !isIsoDate(a.date) || incomePaths(a).some((path) => getPath(a, path) === null || getPath(a, path) === undefined);
// The answers with example values where the date or an income is missing.
export function withExamples(a, today) {
  if (!isExample(a)) return a;
  const copy = { ...a, p0: { ...a.p0 }, p1: { ...a.p1 } };
  if (!isIsoDate(copy.date)) copy.date = exampleDate(today);
  for (const path of incomePaths(copy)) if (getPath(copy, path) === null || getPath(copy, path) === undefined) setPath(copy, path, EXAMPLE_INCOME);
  return copy;
}

// The first week after which a parent can break off the benefit for unpaid leave. The first six
// weeks after a birth are the mother's.
export const EARLIEST_BREAK_MOTHER = 6;
export const earliestBreak = (a, key) => (isBirth(a) && !isPartner(a, key) ? EARLIEST_BREAK_MOTHER : 1);
// Someone on partial leave has no right to unpaid leave as well.
export const canTakeUnpaid = (p) => !(p.leaveMode === 'exact' && p.leavePercent < 100);
const isExact = (p) => p.leaveMode === 'exact' || p.unpaid !== 'auto';
export const hasExactSplit = (a) => !isSingle(a) && a.sharedMode === 'exact';
export const isCustomized = (a) => hasExactSplit(a) || (isSingle(a) ? [a.p0] : [a.p0, a.p1]).some((p) => p.work !== 'none' && isExact(p));
// The same answers without what was set on the plans page.
export const withoutCustom = (a) => {
  const { leaveMode, unpaid } = defaultParent('mother');
  return { ...a, sharedMode: 'auto', p0: { ...a.p0, leaveMode, unpaid }, p1: { ...a.p1, leaveMode, unpaid } };
};

function toParent(a, key) {
  const p = a[key];
  const role = isSingle(a) ? p.role : (key === 'p0' ? 'mother' : p.role);
  const out = { role, monthsWithIncomeLast10: p.work === 'none' ? 0 : p.months, income: {} };
  if (hasEmployer(p)) out.income.employee = p.employee;
  // The form asks for the business income alone. The engine, like NAV, wants all income of each
  // year, so for someone with a job as well the salary is added, taken to be the same each year.
  if (hasBusiness(p)) {
    out.income.selfEmployedLastThreeYears = [p.self0, p.self1, p.self2].map((n) => n + (hasEmployer(p) ? p.employee : 0));
    if (p.selfYear != null) out.income.selfEmployedLatestYear = p.selfYear;
  }
  if (p.work === 'freelance') out.income.freelance = p.freelance;
  if (p.work === 'dagpenger') out.income.dagpenger = p.benefit;
  if (p.work === 'aap') out.income.aap = p.benefit;
  if (hasEmployer(p)) {
    out.employerTopUpAbove6G = p.topUp;
    out.holidayDaysPerYear = p.holidayDays;
    out.holidayDaysCarriedOver = p.carried;
    out.paidOnPublicHolidays = p.redPay;
    if (isPartner(a, key) && isBirth(a)) out.employerPaysCareLeave = p.carePaid;
  } else {
    out.holidayDaysPerYear = 0; // paid holiday is only planned for employees
  }
  if (p.work !== 'none') {
    if (p.leaveMode === 'exact') out.leavePercent = p.leavePercent;
    else if (p.partTime > 0) out.partTime = { minWorkPercent: 0, maxWorkPercent: p.partTime };
    if (p.unpaid !== 'auto' && canTakeUnpaid(p)) {
      out.unpaidLeave = {
        placement: p.unpaid,
        ...(p.unpaid === 'none' ? {} : { weeks: p.unpaidWeeks }),
        ...(p.unpaid === 'during' ? { afterWeeks: Math.max(earliestBreak(a, key), p.unpaidAfter) } : {}),
      };
    }
    if (p.returnMode === 'date') out.returnToWork = { latest: p.returnDate };
  }
  if (key === 'p0' && asksActivity(a)) out.activityPercent = p.activity;
  return out;
}

// What the optimizer is asked to consider.
export const optionsFor = (a) => ({
  equalSharing: a.equalSharing && a.householdType === 'twoParents',
  ...(hasExactSplit(a) && Number.isInteger(a.partnerSharedWeeks) ? { partnerSharedWeeks: a.partnerSharedWeeks } : {}),
  rates: a.rate === 'full' ? ['full'] : a.rate === 'reduced' ? ['reduced'] : ['full', 'reduced'],
  // Answers saved before the question existed have no limit of their own, so their plans stay the same.
  useBy: a.useBy === 'date' ? a.useByDate : a.useBy === 'kindergarten' ? 'kindergarten' : 'limit',
});

// The household in the engine's format (see js/engine/no/household.js).
export function toHousehold(a) {
  const event = isBirth(a)
    ? { type: 'birth', dueDate: a.date, ...(a.born ? { birthDate: a.birthDate } : {}), children: a.children }
    : { type: 'adoption', takeoverDate: a.date, children: a.children };
  const household = {
    country: a.country ?? DEFAULT_COUNTRY,
    event,
    householdType: a.householdType,
    parents: (isSingle(a) ? ['p0'] : ['p0', 'p1']).map((key) => toParent(a, key)),
    taxZone: a.taxZone,
  };
  if (a.barnehageMode === 'month') household.barnehageStart = a.barnehageMonth;
  if (asksDisability(a) && a.motherReceivesDisability === true) household.motherReceivesDisability = true;
  return household;
}

// The name of a calculation: the same household and options always give the same plans.
export const computationKey = (household, options) => JSON.stringify([household, options]);
export const answersKey = (a) => computationKey(toHousehold(a), optionsFor(a));
