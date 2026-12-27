// Number and date formatting. Both follow the language; amounts are in the currency of the
// household's country.
import { language, t } from './i18n.js';
import { state } from './store.js';
import { COUNTRIES, DEFAULT_COUNTRY } from '../engine/countries.js';

const LOCALES = { nb: 'nb-NO', en: 'en-GB', fi: 'fi-FI', sv: 'sv-FI' };
export const locale = () => LOCALES[language()] ?? 'nb-NO';
const utc = (iso) => new Date(`${iso.length === 7 ? `${iso}-01` : iso}T00:00:00Z`);

// Intl formatters are slow to build, so each one is made once per locale and currency.
const cache = new Map();
const formatter = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };
const numbers = (digits) => formatter(`n${digits}:${locale()}`, () => new Intl.NumberFormat(locale(), { maximumFractionDigits: digits }));
export const currency = () => (COUNTRIES[state.answers?.country] ?? COUNTRIES[DEFAULT_COUNTRY]).currency;
const money = () => formatter(`c:${locale()}:${currency()}`, () => new Intl.NumberFormat(locale(), { style: 'currency', currency: currency(), currencyDisplay: 'narrowSymbol', minimumFractionDigits: 0, maximumFractionDigits: 0 }));
// The currency sign on its own, for the unit next to an amount field ("kr").
export const currencySymbol = () => money().formatToParts(0).find((p) => p.type === 'currency')?.value ?? currency();
export const num = (n) => numbers(0).format(Math.round(n));
export const num1 = (n) => numbers(1).format(n);
export const num2 = (n) => numbers(2).format(n);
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
export const kr = (n) => money().format(Math.round(n));
const sign = (n) => (Math.round(n) > 0 ? '+' : Math.round(n) < 0 ? '−' : '');
export const signedNum = (n) => `${sign(n)}${num(Math.abs(n))}`;
export const signedKr = (n) => `${sign(n)}${kr(Math.abs(n))}`;
export const thousands = (n) => `${num(n / 1000)}k`;
// With no-break spaces, so that a line never breaks inside a date.
export const date = (iso) => new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(utc(iso)).replace(/ /g, '\u00a0');
export const month = (ym) => new Intl.DateTimeFormat(locale(), { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(utc(ym));
// The month alone ("nov.") and with the whole year ("nov. 2027"), for the scale of the timeline.
export const monthName = (ym) => new Intl.DateTimeFormat(locale(), { month: 'short', timeZone: 'UTC' }).format(utc(ym));
export const monthYear = (ym) => new Intl.DateTimeFormat(locale(), { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(utc(ym));
export const monthLong = (ym) => new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(utc(ym));
