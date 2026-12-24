// The Finnish household input model and its validation.
//
// Same privacy rules as the Norwegian model: only the fields listed here are accepted, each is a
// number, a date, a yes/no or a fixed choice, and unknown fields are rejected. Field names that
// mean the same as in the Norwegian model are the same (event, householdType, parents, role,
// income.employee, holidayDaysPerYear, holidayDaysCarriedOver, returnToWork, leavePercent,
// barnehageStart), so the form can be shared.
//
//   household = {
//     country: 'FI',                                  required (a household without one is Norwegian)
//     event: {
//       type: 'birth' | 'adoption',
//       dueDate: 'YYYY-MM-DD',                        birth only
//       birthDate?: 'YYYY-MM-DD',                     birth only, once the child is born
//       takeoverDate: 'YYYY-MM-DD',                   adoption only
//       children: 1..6,                               born or taken over together
//     },
//     householdType: 'twoParents' | 'single',
//     parents: [{                                     two, or one when single
//       role: 'mother' | 'father' | 'coMother',       at a birth with two parents exactly one is
//                                                     'mother': the parent who gives birth
//       income: {                                     euros a year (vuositulo before deductions)
//         employee?: number,                          wages (palkkatulo)
//         selfEmployed?: number,                      YEL/MYEL confirmed work income
//       },
//       employerPaidDays?: 0..200,                    payment days (arkipäivät) at the start of the
//                                                     parent's leave on which the employer pays full
//                                                     salary (collective agreement); Kela then pays
//                                                     the allowance to the employer
//       holidayDaysPerYear?: 0..40,                   annual leave in arkipäivät (Mon-Sat); default
//                                                     2.5 days a month for employees
//       holidayDaysCarriedOver?: 0..60,               arkipäivät saved from earlier years
//       partialAllowanceAgreed?: boolean,             a part-time agreement with the employer allows
//                                                     partial parental allowance (work <= 5 h a day)
//       employerLimitsPeriods?: boolean,              the employer limits leave to 4 periods of at
//                                                     least 12 arkipäivää
//       residenceYearsInFinland?: 0..99,              whole years; home care allowance from 2027
//                                                     needs 3
//       returnToWork?: { earliest?, latest? },        ISO dates
//       leavePercent?: 50 | 100,                      exactly this share of full allowance
//     }],
//     barnehageStart?: 'YYYY-MM',                     month the child starts early childhood
//                                                     education (varhaiskasvatus)
//     municipalTaxPercent?: 0..15,                    the municipality's income tax rate; the
//                                                     average rate is used when not given
//     churchMember?: boolean,
//     churchTaxPercent?: 0..3,                        church tax is only counted when given
//   }

import { isIsoDate, daysBetween } from '../core/dates.js';

export const ROLES = ['mother', 'father', 'coMother'];
export const EVENT_TYPES = ['birth', 'adoption'];
export const HOUSEHOLD_TYPES = ['twoParents', 'single'];
export const INCOME_SOURCES = ['employee', 'selfEmployed'];
export const LEAVE_PERCENTS = [50, 100];

const MAX_INCOME = 100_000_000;
const MAX_CHILDREN = 6;

const isPlainObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isAmount = (x) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= MAX_INCOME;
const isIntIn = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi;
const isYearMonth = (s) => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const isRateIn = (x, hi) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= hi && Math.abs(x * 100 - Math.round(x * 100)) < 1e-6;

function checker(errors) {
  const fail = (path, code) => errors.push({ path, code });
  const onlyKeys = (obj, allowed, path) => {
    for (const key of Object.keys(obj)) if (!allowed.includes(key)) fail(`${path}${key}`, 'unknownField');
  };
  return { fail, onlyKeys };
}

function validateParent(p, path, errors) {
  const { fail, onlyKeys } = checker(errors);
  if (!isPlainObject(p)) return fail(path, 'notAnObject');
  onlyKeys(p, [
    'role', 'income', 'employerPaidDays', 'holidayDaysPerYear', 'holidayDaysCarriedOver', 'partialAllowanceAgreed',
    'employerLimitsPeriods', 'residenceYearsInFinland', 'returnToWork', 'leavePercent',
  ], `${path}.`);

  if (!ROLES.includes(p.role)) fail(`${path}.role`, 'invalidChoice');
  if (!isPlainObject(p.income)) fail(`${path}.income`, 'notAnObject');
  else {
    onlyKeys(p.income, INCOME_SOURCES, `${path}.income.`);
    for (const key of INCOME_SOURCES) {
      if (p.income[key] !== undefined && !isAmount(p.income[key])) fail(`${path}.income.${key}`, 'invalidAmount');
    }
  }
  if (p.employerPaidDays !== undefined && !isIntIn(p.employerPaidDays, 0, 200)) fail(`${path}.employerPaidDays`, 'outOfRange');
  if (p.holidayDaysPerYear !== undefined && !isIntIn(p.holidayDaysPerYear, 0, 40)) fail(`${path}.holidayDaysPerYear`, 'outOfRange');
  if (p.holidayDaysCarriedOver !== undefined && !isIntIn(p.holidayDaysCarriedOver, 0, 60)) fail(`${path}.holidayDaysCarriedOver`, 'outOfRange');
  for (const key of ['partialAllowanceAgreed', 'employerLimitsPeriods']) {
    if (p[key] !== undefined && typeof p[key] !== 'boolean') fail(`${path}.${key}`, 'notYesNo');
  }
  if (p.residenceYearsInFinland !== undefined && !isIntIn(p.residenceYearsInFinland, 0, 99)) fail(`${path}.residenceYearsInFinland`, 'outOfRange');
  if (p.leavePercent !== undefined && !LEAVE_PERCENTS.includes(p.leavePercent)) fail(`${path}.leavePercent`, 'invalidChoice');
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
  onlyKeys(h, ['country', 'event', 'householdType', 'parents', 'barnehageStart', 'municipalTaxPercent', 'churchMember', 'churchTaxPercent'], '');
  if (h.country !== 'FI') fail('country', 'unknownCountry');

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
    const mothers = h.parents.filter((p) => p?.role === 'mother').length;
    if (e?.type === 'birth' && h.householdType === 'twoParents' && mothers !== 1) fail('parents', 'birthNeedsOneMother');
    if (h.householdType === 'twoParents' && mothers > 1) fail('parents', 'birthNeedsOneMother');
  }

  if (h.barnehageStart !== undefined && !isYearMonth(h.barnehageStart)) fail('barnehageStart', 'invalidMonth');
  if (h.municipalTaxPercent !== undefined && !isRateIn(h.municipalTaxPercent, 15)) fail('municipalTaxPercent', 'outOfRange');
  if (h.churchMember !== undefined && typeof h.churchMember !== 'boolean') fail('churchMember', 'notYesNo');
  if (h.churchTaxPercent !== undefined && !isRateIn(h.churchTaxPercent, 3)) fail('churchTaxPercent', 'outOfRange');

  return { ok: errors.length === 0, errors };
}

// The date that selects rule versions: birth date if known, else due date; takeover date for adoption.
export function eventDate(h) {
  return h.event.type === 'adoption' ? h.event.takeoverDate : (h.event.birthDate ?? h.event.dueDate);
}

// The plan's two slots. 'mother' is the parent who gives birth; at an adoption with no parent in
// the 'mother' role, the first parent takes that slot.
export const motherOf = (h) => h.parents.find((p) => p.role === 'mother') ?? (h.event.type === 'adoption' ? h.parents[0] : undefined);
export const partnerOf = (h) => {
  const mother = motherOf(h);
  return h.parents.find((p) => p !== mother);
};

export const incomeOf = (p) => ({ employee: p?.income?.employee ?? 0, selfEmployed: p?.income?.selfEmployed ?? 0 });
export const isEmployee = (p) => incomeOf(p).employee > 0;
