// Date helpers on ISO strings (YYYY-MM-DD). Pure, timezone-free (all arithmetic in UTC).

const pad = (n) => String(n).padStart(2, '0');

export function isIsoDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

const toUtc = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const fromUtc = (ms) => {
  const t = new Date(ms);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
};

const DAY = 86_400_000;

export const addDays = (s, n) => fromUtc(toUtc(s) + n * DAY);
export const daysBetween = (from, to) => Math.round((toUtc(to) - toUtc(from)) / DAY);

export function addYears(s, n) {
  const [y, m, d] = s.split('-').map(Number);
  // 29 February in a non-leap target year becomes 28 February.
  const t = new Date(Date.UTC(y + n, m - 1, d));
  if (t.getUTCMonth() !== m - 1) t.setUTCDate(0);
  return fromUtc(t.getTime());
}

// 1 = Monday ... 7 = Sunday
export const weekday = (s) => new Date(toUtc(s)).getUTCDay() || 7;
export const isBenefitDay = (s) => weekday(s) <= 5;

// Number of Monday-to-Friday days in [from, to): from included, to excluded.
export function benefitDaysBetween(from, to) {
  const total = daysBetween(from, to);
  if (total <= 0) return 0;
  const fullWeeks = Math.floor(total / 7);
  let count = fullWeeks * 5;
  let cursor = addDays(from, fullWeeks * 7);
  while (cursor < to) {
    if (isBenefitDay(cursor)) count += 1;
    cursor = addDays(cursor, 1);
  }
  return count;
}

// The date reached after counting n benefit days starting on `from` (the first day after the n days).
export function addBenefitDays(from, n) {
  let cursor = from;
  let left = n;
  while (left > 0) {
    if (isBenefitDay(cursor)) left -= 1;
    cursor = addDays(cursor, 1);
  }
  return cursor;
}

// A precomputed run of days, so that code working through many plans never repeats date
// arithmetic. isRed(date) marks public holidays. workdays: the ISO weekdays (1 = Monday) that count
// as weekdays in isWeekday and prefix; Monday to Friday unless a country says otherwise.
export function createCalendar(from, to, isRed = () => false, workdays = [1, 2, 3, 4, 5]) {
  const counts = new Uint8Array(8);
  for (const d of workdays) counts[d] = 1;
  const length = daysBetween(from, to) + 1;
  const dates = new Array(length);
  const isWeekday = new Uint8Array(length);
  const red = new Uint8Array(length);
  const prefix = new Int32Array(length + 1); // weekdays before index i
  const month = new Int16Array(length);
  const year = new Int16Array(length);
  const months = [];
  const index = new Map();
  const t0 = toUtc(from);
  for (let i = 0; i < length; i += 1) {
    const t = new Date(t0 + i * DAY);
    const date = `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
    dates[i] = date;
    index.set(date, i);
    const dow = t.getUTCDay();
    isWeekday[i] = counts[dow || 7];
    red[i] = isRed(date) ? 1 : 0;
    prefix[i + 1] = prefix[i] + isWeekday[i];
    const key = date.slice(0, 7);
    if (months.at(-1) !== key) months.push(key);
    month[i] = months.length - 1;
    year[i] = t.getUTCFullYear();
  }
  return {
    from, to, length, dates, isWeekday, red, prefix, month, year, months,
    // Index of a date, or -1 when it lies outside the calendar.
    idx: (date) => index.get(date) ?? -1,
    // Weekdays in [a, b] (both indices included).
    weekdays: (a, b) => (b < a ? 0 : prefix[b + 1] - prefix[a]),
    // First weekday at or after index i (may equal length when there is none).
    weekdayFrom(i) {
      let k = i;
      while (k < length && !isWeekday[k]) k += 1;
      return k;
    },
    // Index of the last of n weekdays counted from index i, or -1 when the calendar runs out.
    lastOfWeekdays(i, n) {
      let k = i;
      let left = n;
      while (k < length) {
        if (isWeekday[k]) { left -= 1; if (left === 0) return k; }
        k += 1;
      }
      return -1;
    },
  };
}
