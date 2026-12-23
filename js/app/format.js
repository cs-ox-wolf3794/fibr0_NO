// Number and date formatting. Amounts always use Norwegian formatting; dates follow the language.
import { language, t } from './i18n.js';

const whole = new Intl.NumberFormat('nb-NO', { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat('nb-NO', { maximumFractionDigits: 1 });
const locale = () => (language() === 'nb' ? 'nb-NO' : 'en-GB');
const utc = (iso) => new Date(`${iso.length === 7 ? `${iso}-01` : iso}T00:00:00Z`);

const twoDecimals = new Intl.NumberFormat('nb-NO', { maximumFractionDigits: 2 });

export const num = (n) => whole.format(Math.round(n));
export const num1 = (n) => oneDecimal.format(n);
export const num2 = (n) => twoDecimals.format(n);
// A number of benefit days or weekdays the way NAV states periods: weeks of five days, and days.
export function weeks(days) {
  const whole = Math.floor(days / 5 + 1e-9);
  const rest = Math.round((days - whole * 5) * 10) / 10;
  const w = `${num(whole)} ${t(whole === 1 ? 'dur.week.one' : 'dur.week.other')}`;
  const d = `${num1(rest)} ${t(rest === 1 ? 'dur.day.one' : 'dur.day.other')}`;
  if (rest === 0) return whole === 0 ? d : w;
  return whole === 0 ? d : `${w} ${t('dur.and')} ${d}`;
}
export const days = (n) => `${num1(n)} ${t(n === 1 ? 'dur.day.one' : 'dur.day.other')}`;
export const kr = (n) => `${num(n)} kr`;
const sign = (n) => (Math.round(n) > 0 ? '+' : Math.round(n) < 0 ? '−' : '');
export const signedNum = (n) => `${sign(n)}${num(Math.abs(n))}`;
export const signedKr = (n) => `${signedNum(n)} kr`;
export const thousands = (n) => `${whole.format(Math.round(n / 1000))}k`;
// With no-break spaces, so that a line never breaks inside a date.
export const date = (iso) => new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(utc(iso)).replace(/ /g, '\u00a0');
export const month = (ym) => new Intl.DateTimeFormat(locale(), { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(utc(ym));
export const monthLong = (ym) => new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(utc(ym));
