// Number and date formatting. Amounts always use Norwegian formatting; dates follow the language.
import { language, t } from './i18n.js';

const whole = new Intl.NumberFormat('nb-NO', { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat('nb-NO', { maximumFractionDigits: 1 });
const locale = () => (language() === 'nb' ? 'nb-NO' : 'en-GB');
const utc = (iso) => new Date(`${iso.length === 7 ? `${iso}-01` : iso}T00:00:00Z`);

export const num = (n) => whole.format(Math.round(n));
export const num1 = (n) => oneDecimal.format(n);
// A number of benefit days or weekdays the way NAV states periods: weeks of five days, and days.
export function weeks(days) {
  const whole = Math.floor(days / 5 + 1e-9);
  const rest = Math.round((days - whole * 5) * 10) / 10;
  const w = `${num(whole)} ${t(whole === 1 ? 'dur.week.one' : 'dur.week.other')}`;
  const d = `${num1(rest)} ${t(rest === 1 ? 'dur.day.one' : 'dur.day.other')}`;
  if (rest === 0) return whole === 0 ? d : w;
  return whole === 0 ? d : `${w} ${t('dur.and')} ${d}`;
}
export const kr = (n) => `${num(n)} kr`;
export const thousands = (n) => `${whole.format(Math.round(n / 1000))}k`;
export const date = (iso) => new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(utc(iso));
export const month = (ym) => new Intl.DateTimeFormat(locale(), { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(utc(ym));
export const monthLong = (ym) => new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(utc(ym));
