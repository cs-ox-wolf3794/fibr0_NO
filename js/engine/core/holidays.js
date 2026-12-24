// Public holiday dates from the definitions in a country's rule data (data/rules/<code>/holidays.json).
// Country-neutral and pure. Dates are ISO strings (YYYY-MM-DD).
//
// A definition is one of:
//   { id, fixed: 'MM-DD' }                       the same date every year
//   { id, easterOffsetDays: n }                  n days after Easter Sunday (negative: before)
//   { id, saturdayBetween: ['MM-DD', 'MM-DD'] }  the Saturday in that range (both ends included)

import { addDays, weekday } from './dates.js';

const pad = (n) => String(n).padStart(2, '0');

// Easter Sunday in the Gregorian calendar (Meeus/Jones/Butcher algorithm).
export function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${pad(month)}-${pad(day)}`;
}

// The Saturday in [from, to] of a year, or null when the range has none.
export function saturdayBetween(year, from, to) {
  for (let date = `${year}-${from}`; date <= `${year}-${to}`; date = addDays(date, 1)) {
    if (weekday(date) === 6) return date;
  }
  return null;
}

// Returns [{ id, date }] sorted by date.
export function holidaysForYear(year, definitions) {
  const easter = easterSunday(year);
  return definitions
    .map((def) => {
      if (typeof def.fixed === 'string') return { id: def.id, date: `${year}-${def.fixed}` };
      if (Number.isInteger(def.easterOffsetDays)) return { id: def.id, date: addDays(easter, def.easterOffsetDays) };
      if (Array.isArray(def.saturdayBetween) && def.saturdayBetween.length === 2) {
        const date = saturdayBetween(year, def.saturdayBetween[0], def.saturdayBetween[1]);
        if (date) return { id: def.id, date };
      }
      throw new Error(`Holiday definition "${def.id}" has no usable date rule`);
    })
    .sort((x, y) => x.date.localeCompare(y.date));
}
