// Finnish day counting. Kela pays parental allowances per arkipäivä: Monday to Saturday, except
// public holidays that fall on those days (perhevapaat.paymentWeekdays,
// perhevapaat.publicHolidaysNotPaymentDays). Salary is counted on Monday to Friday.

import { addDays, createCalendar, weekday } from '../core/dates.js';
import { holidaysForYear } from '../core/holidays.js';
import { RuleError } from '../core/rules.js';

export const PAYMENT_WEEKDAYS = Object.freeze([1, 2, 3, 4, 5, 6]);

// isRed(date) for the Finnish public holidays in the rule data (holidays.publicHolidays).
const checkers = new WeakMap();
export function holidayChecker(rules) {
  if (checkers.has(rules)) return checkers.get(rules);
  const definitions = rules.get('holidays.publicHolidays').value;
  const cache = new Map();
  const isRed = (date) => {
    const year = Number(date.slice(0, 4));
    if (!cache.has(year)) cache.set(year, new Set(holidaysForYear(year, definitions).map((h) => h.date)));
    return cache.get(year).has(date);
  };
  checkers.set(rules, isRed);
  return isRed;
}

// The context calendar: the core calendar with Monday to Saturday as its weekdays, plus
//   pay[i]  1 on a payment day (Monday to Saturday and not a public holiday)
//   work[i] 1 on Monday to Friday (salary days, public holidays included)
export function createFiCalendar(from, to, isRed) {
  const cal = createCalendar(from, to, isRed, PAYMENT_WEEKDAYS);
  const { length } = cal;
  const pay = new Uint8Array(length);
  const work = new Uint8Array(length);
  const payPrefix = new Int32Array(length + 1);
  for (let i = 0; i < length; i += 1) {
    pay[i] = cal.isWeekday[i] && !cal.red[i] ? 1 : 0;
    work[i] = weekday(cal.dates[i]) <= 5 ? 1 : 0;
    payPrefix[i + 1] = payPrefix[i] + pay[i];
  }
  return {
    ...cal,
    pay,
    work,
    // Payment days in [a, b] (indices, both included).
    payDays: (a, b) => (b < a ? 0 : payPrefix[b + 1] - payPrefix[a]),
    // First payment day at or after index i (length when there is none).
    payFrom(i) {
      let k = i;
      while (k < length && !pay[k]) k += 1;
      return k;
    },
    // Index of the last of n payment days counted from index i, or -1 when the calendar runs out.
    lastOfPayDays(i, n) {
      let left = n;
      for (let k = i; k < length; k += 1) {
        if (pay[k]) { left -= 1; if (left === 0) return k; }
      }
      return -1;
    },
  };
}

// Date helpers that do not need a calendar. isRed(date) marks public holidays.
export const isPaymentDay = (date, isRed = () => false) => weekday(date) <= 6 && !isRed(date);

// Payment days in [from, to): from included, to excluded.
export function paymentDaysBetween(from, to, isRed) {
  let n = 0;
  for (let d = from; d < to; d = addDays(d, 1)) if (isPaymentDay(d, isRed)) n += 1;
  return n;
}

// The first payment day after `date`.
export function nextPaymentDay(date, isRed) {
  let d = addDays(date, 1);
  while (!isPaymentDay(d, isRed)) d = addDays(d, 1);
  return d;
}

// The payment day that lies n payment days before `date`: [result, date) holds n payment days.
export function paymentDaysBefore(date, n, isRed) {
  let d = date;
  let left = n;
  while (left > 0) {
    d = addDays(d, -1);
    if (isPaymentDay(d, isRed)) left -= 1;
  }
  return d;
}

// A rule for an income year. Amounts for a year not adopted yet come from the latest adopted
// year (core fallback); a year before the first adopted one uses the earliest later year. Either
// way the result is flagged `fallback`, as the Norwegian incomeYear fallback is.
export function yearRule(rules, id, year) {
  try {
    return rules.get(id, { incomeYear: year });
  } catch (err) {
    if (!(err instanceof RuleError) || err.code !== 'noVersionForDate') throw err;
    for (let y = year + 1; y <= year + 5; y += 1) {
      try {
        return { ...rules.get(id, { incomeYear: y }), fallback: true };
      } catch (later) {
        if (!(later instanceof RuleError) || later.code !== 'noVersionForDate') throw later;
      }
    }
    throw err;
  }
}

export const monthOf = (date) => date.slice(0, 7);
export function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`;
}
export const lastDayOfMonth = (ym) => addDays(`${addMonths(ym, 1)}-01`, -1);
