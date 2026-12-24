// The household input model and its validation.
//
// Privacy by construction: only the fields listed here are accepted, and every one is a number,
// a date, a yes/no or a fixed choice. There is nowhere to put a name, an ID number, a phone
// number, an address or any other free text, and unknown fields are rejected.

import { isIsoDate, daysBetween } from '../core/dates.js';

export const ROLES = ['mother', 'father', 'coMother'];
export const EVENT_TYPES = ['birth', 'adoption'];
export const HOUSEHOLD_TYPES = ['twoParents', 'single'];
export const TAX_ZONES = ['standard', 'finnmarkAndNordTroms'];
export const INCOME_SOURCES = ['employee', 'freelance', 'selfEmployedLastThreeYears', 'dagpenger', 'aap'];

const MAX_INCOME = 100_000_000;
const MAX_CHILDREN = 6;

const isPlainObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isAmount = (x) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= MAX_INCOME;
const isIntIn = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi;
const isYearMonth = (s) => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

function checker(errors) {
  const fail = (path, code) => errors.push({ path, code });
  const onlyKeys = (obj, allowed, path) => {
    for (const key of Object.keys(obj)) if (!allowed.includes(key)) fail(`${path}${key}`, 'unknownField');
  };
  return { fail, onlyKeys };
}

const UNPAID_PLACEMENTS = ['none', 'after', 'during'];
const isWeeks = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0.2 && n <= 156;
// A share of full time or full benefit in percent, with at most two decimals.
export const isPercent = (n) => typeof n === 'number' && n >= 1 && n <= 100 && Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;

function validateParent(p, path, errors) {
  const { fail, onlyKeys } = checker(errors);
  if (!isPlainObject(p)) return fail(path, 'notAnObject');
  onlyKeys(p, [
    'role', 'monthsWithIncomeLast10', 'income', 'incomeLast12Months', 'militaryServiceInEarningPeriod',
    'employerTopUpAbove6G', 'employerPaysCareLeave', 'holidayDaysPerYear', 'holidayPayPercent',
    'partTime', 'returnToWork', 'activityPercent', 'holidayDaysCarriedOver', 'paidOnPublicHolidays',
    'leavePercent', 'unpaidLeave',
  ], `${path}.`);

  if (!ROLES.includes(p.role)) fail(`${path}.role`, 'invalidChoice');
  if (!isIntIn(p.monthsWithIncomeLast10, 0, 10)) fail(`${path}.monthsWithIncomeLast10`, 'outOfRange');

  if (!isPlainObject(p.income)) fail(`${path}.income`, 'notAnObject');
  else {
    onlyKeys(p.income, [...INCOME_SOURCES, 'selfEmployedLatestYear'], `${path}.income.`);
    for (const key of ['employee', 'freelance', 'dagpenger', 'aap']) {
      if (p.income[key] !== undefined && !isAmount(p.income[key])) fail(`${path}.income.${key}`, 'invalidAmount');
    }
    const years = p.income.selfEmployedLastThreeYears;
    if (years !== undefined && !(Array.isArray(years) && years.length === 3 && years.every(isAmount))) {
      fail(`${path}.income.selfEmployedLastThreeYears`, 'needsThreeAmounts');
    }
    if (p.income.selfEmployedLatestYear !== undefined && (!years || !isIntIn(p.income.selfEmployedLatestYear, 2022, 9999))) {
      fail(`${path}.income.selfEmployedLatestYear`, 'outOfRange');
    }
    if (p.income.dagpenger !== undefined && p.income.aap !== undefined) fail(`${path}.income`, 'dagpengerAndAapTogether');
  }

  if (p.incomeLast12Months !== undefined && !isAmount(p.incomeLast12Months)) fail(`${path}.incomeLast12Months`, 'invalidAmount');
  // Holiday days not taken last year and moved to the year the leave starts.
  if (p.holidayDaysCarriedOver !== undefined && !isIntIn(p.holidayDaysCarriedOver, 0, 40)) fail(`${path}.holidayDaysCarriedOver`, 'outOfRange');
  // paidOnPublicHolidays: the employer pays ordinary salary on public holidays (usual with a
  // fixed monthly salary). Only then does pausing the benefit on those days cost nothing.
  for (const key of ['militaryServiceInEarningPeriod', 'employerTopUpAbove6G', 'employerPaysCareLeave', 'paidOnPublicHolidays']) {
    if (p[key] !== undefined && typeof p[key] !== 'boolean') fail(`${path}.${key}`, 'notYesNo');
  }
  if (p.holidayDaysPerYear !== undefined && !isIntIn(p.holidayDaysPerYear, 0, 40)) fail(`${path}.holidayDaysPerYear`, 'outOfRange');
  if (p.holidayPayPercent !== undefined && !(typeof p.holidayPayPercent === 'number' && p.holidayPayPercent >= 0 && p.holidayPayPercent <= 20)) {
    fail(`${path}.holidayPayPercent`, 'outOfRange');
  }

  // Share of full time the parent will be working or studying when not on leave. For the mother
  // this decides whether the partner meets the activity requirement.
  if (p.activityPercent !== undefined && !isIntIn(p.activityPercent, 0, 100)) fail(`${path}.activityPercent`, 'outOfRange');

  if (p.partTime !== undefined) {
    if (!isPlainObject(p.partTime)) fail(`${path}.partTime`, 'notAnObject');
    else {
      onlyKeys(p.partTime, ['minWorkPercent', 'maxWorkPercent'], `${path}.partTime.`);
      const { minWorkPercent: lo, maxWorkPercent: hi } = p.partTime;
      if (!isIntIn(lo, 0, 99) || !isIntIn(hi, 0, 99) || lo > hi) fail(`${path}.partTime`, 'invalidRange');
    }
  }
  // leavePercent: the exact share of full time the parent wants to be on leave, with up to two
  // decimals. It replaces the shares the optimizer would otherwise try.
  if (p.leavePercent !== undefined && !isPercent(p.leavePercent)) fail(`${path}.leavePercent`, 'outOfRange');
  // unpaidLeave: exactly this much unpaid leave, or none, in place of what the optimizer would
  // try. 'during' puts it inside the parent's leave after `afterWeeks` weeks; the benefit is
  // paused and continues afterwards. Weeks may be fractions; a fifth of a week is one weekday.
  if (p.unpaidLeave !== undefined) {
    if (!isPlainObject(p.unpaidLeave)) fail(`${path}.unpaidLeave`, 'notAnObject');
    else {
      onlyKeys(p.unpaidLeave, ['placement', 'weeks', 'afterWeeks'], `${path}.unpaidLeave.`);
      const { placement, weeks, afterWeeks } = p.unpaidLeave;
      if (!UNPAID_PLACEMENTS.includes(placement)) fail(`${path}.unpaidLeave.placement`, 'invalidChoice');
      if (placement !== 'none' && !isWeeks(weeks)) fail(`${path}.unpaidLeave.weeks`, 'outOfRange');
      if (placement === 'during' && !isWeeks(afterWeeks)) fail(`${path}.unpaidLeave.afterWeeks`, 'outOfRange');
    }
  }
  if (p.returnToWork !== undefined) {
    if (!isPlainObject(p.returnToWork)) fail(`${path}.returnToWork`, 'notAnObject');
    else {
      onlyKeys(p.returnToWork, ['earliest', 'latest'], `${path}.returnToWork.`);
      const { earliest, latest } = p.returnToWork;
      if (earliest !== undefined && !isIsoDate(earliest)) fail(`${path}.returnToWork.earliest`, 'invalidDate');
      if (latest !== undefined && !isIsoDate(latest)) fail(`${path}.returnToWork.latest`, 'invalidDate');
      if (isIsoDate(earliest) && isIsoDate(latest) && earliest > latest) fail(`${path}.returnToWork`, 'invalidRange');
    }
  }
  return undefined;
}

// Returns { ok, errors: [{ path, code }] }. Does not change the input.
export function validateHousehold(h) {
  const errors = [];
  const { fail, onlyKeys } = checker(errors);
  if (!isPlainObject(h)) return { ok: false, errors: [{ path: '', code: 'notAnObject' }] };
  onlyKeys(h, ['country', 'event', 'householdType', 'parents', 'barnehageStart', 'taxZone', 'motherReceivesDisability'], '');
  // A household saved before there were country packs has no country: it is Norwegian.
  if (h.country !== undefined && h.country !== 'NO') fail('country', 'unknownCountry');

  const e = h.event;
  if (!isPlainObject(e)) fail('event', 'notAnObject');
  else {
    onlyKeys(e, ['type', 'dueDate', 'birthDate', 'takeoverDate', 'children'], 'event.');
    if (!EVENT_TYPES.includes(e.type)) fail('event.type', 'invalidChoice');
    if (!isIntIn(e.children, 1, MAX_CHILDREN)) fail('event.children', 'outOfRange');
    if (e.type === 'birth') {
      if (!isIsoDate(e.dueDate)) fail('event.dueDate', 'invalidDate');
      if (e.birthDate !== undefined && !isIsoDate(e.birthDate)) fail('event.birthDate', 'invalidDate');
      if (e.takeoverDate !== undefined) fail('event.takeoverDate', 'notForBirth');
      if (isIsoDate(e.dueDate) && isIsoDate(e.birthDate) && Math.abs(daysBetween(e.birthDate, e.dueDate)) > 140) {
        fail('event.birthDate', 'tooFarFromDueDate');
      }
    } else if (e.type === 'adoption') {
      if (!isIsoDate(e.takeoverDate)) fail('event.takeoverDate', 'invalidDate');
      if (e.dueDate !== undefined) fail('event.dueDate', 'notForAdoption');
      if (e.birthDate !== undefined) fail('event.birthDate', 'notForAdoption');
    }
  }

  if (!HOUSEHOLD_TYPES.includes(h.householdType)) fail('householdType', 'invalidChoice');
  if (!Array.isArray(h.parents)) fail('parents', 'notAList');
  else {
    const expected = h.householdType === 'single' ? 1 : 2;
    if (HOUSEHOLD_TYPES.includes(h.householdType) && h.parents.length !== expected) fail('parents', 'wrongNumberOfParents');
    h.parents.forEach((p, i) => validateParent(p, `parents[${i}]`, errors));
    const roles = h.parents.map((p) => p?.role);
    // Two parents at a birth: exactly one is the birth mother. A single parent may be either.
    const mothers = roles.filter((r) => r === 'mother').length;
    if (e?.type === 'birth' && h.householdType === 'twoParents' && mothers !== 1) fail('parents', 'birthNeedsOneMother');
  }

  if (h.barnehageStart !== undefined && !isYearMonth(h.barnehageStart)) fail('barnehageStart', 'invalidMonth');
  if (h.taxZone !== undefined && !TAX_ZONES.includes(h.taxZone)) fail('taxZone', 'invalidChoice');
  if (h.motherReceivesDisability !== undefined && typeof h.motherReceivesDisability !== 'boolean') fail('motherReceivesDisability', 'notBoolean');

  return { ok: errors.length === 0, errors };
}

// The date that selects rule versions: birth date if known, else due date; takeover date for adoption.
export function eventDate(h) {
  return h.event.type === 'adoption' ? h.event.takeoverDate : (h.event.birthDate ?? h.event.dueDate);
}

export const motherOf = (h) => h.parents.find((p) => p.role === 'mother');
export const partnerOf = (h) => h.parents.find((p) => p.role !== 'mother');
