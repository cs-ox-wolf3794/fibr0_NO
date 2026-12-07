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
