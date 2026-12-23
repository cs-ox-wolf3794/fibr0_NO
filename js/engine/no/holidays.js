// Public holiday dates, computed from the definitions in data/rules/no/holidays.json.
// Pure functions: no DOM, no I/O. Dates are ISO strings (YYYY-MM-DD) in the Norwegian calendar.

const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

function addDays(isoDate, days) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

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
  return iso(year, month, day);
}

// definitions: array of { id, fixed: 'MM-DD' } or { id, easterOffsetDays: n }.
// Returns [{ id, date }] sorted by date.
export function holidaysForYear(year, definitions) {
  const easter = easterSunday(year);
  return definitions
    .map((def) => {
      if (typeof def.fixed === 'string') return { id: def.id, date: `${year}-${def.fixed}` };
      if (Number.isInteger(def.easterOffsetDays)) return { id: def.id, date: addDays(easter, def.easterOffsetDays) };
      throw new Error(`Holiday definition "${def.id}" has neither a fixed date nor an Easter offset`);
    })
    .sort((x, y) => x.date.localeCompare(y.date));
}

// 1 = Monday ... 7 = Sunday
export function isoWeekday(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7;
}

// Holidays that fall Monday to Friday: the ones that give a day off for a weekday job.
export function weekdayHolidaysForYear(year, definitions) {
  return holidaysForYear(year, definitions).filter((h) => isoWeekday(h.date) <= 5);
}
