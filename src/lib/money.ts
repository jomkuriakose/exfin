/**
 * Amounts and currencies. An amount is a whole number in the currency's smallest unit, so nothing is lost to
 * rounding.
 * @module
 */
import type { Grouping } from './types';

/** The currencies on offer. */
export const CURRENCIES = [
  'INR',
  'USD',
  'EUR',
  'GBP',
  'AUD',
  'CAD',
  'SGD',
  'AED',
  'JPY',
  'CNY',
  'CHF',
  'NZD',
  'HKD',
  'SEK',
  'NOK',
  'DKK',
  'PLN',
  'CZK',
  'HUF',
  'ZAR',
  'BRL',
  'MXN',
  'THB',
  'MYR',
  'IDR',
  'PHP',
  'VND',
  'KRW',
  'LKR',
  'BDT',
  'PKR',
  'NPR',
  'SAR',
  'QAR',
  'KWD',
  'BHD',
  'OMR',
  'TRY',
  'ILS',
  'EGP',
  'NGN',
  'KES',
  'GHS',
];

const digitsCache: Record<string, number> = {};
/** How many decimals a currency has: 2 for most, 0 for yen, 3 for dinar. */
export function digits(currency: string): number {
  return (digitsCache[currency] ??= (() => {
    try {
      return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
    } catch {
      return 2;
    }
  })());
}
// The one choice for all amounts. It is set whenever the settings are read, so that no screen has to pass it on.
let grouping: Grouping = 'indian';
/** Chooses where the commas go in amounts from now on. */
export const setGrouping = (g: Grouping = 'indian') => void (grouping = g);
/** The language rules that write numbers the chosen way. */
export const numberLocale = () => (grouping === 'indian' ? 'en-IN' : 'en-US');
/** Adds the commas to a plain number, whose decimals may be unfinished: "-1234567.5" -> "-12,34,567.5". */
export function group(plain: string): string {
  const [whole, ...rest] = plain.split('.');
  const at = grouping === 'indian' ? /\B(?=(\d\d)*\d{3}$)/g : /\B(?=(\d{3})+$)/g;
  return [whole.replace(at, ','), ...rest].join('.');
}
/** Whether the device writes a comma where others write the decimal point. */
const commaDecimal = () => (1.5).toLocaleString().includes(',');
/**
 * What an amount box shows after a change: only what belongs to a number, with the commas in the right places.
 * @param text everything in the box now
 * @param opts signed: a minus is allowed. pasted: it did not come from single keys, so it can be written the way of
 * another country
 */
export function tidyAmount(text: string, opts: { signed?: boolean; pasted?: boolean } = {}): string {
  let s = text.replace(/[^\d.,()\-\u2212]/g, '');
  const minus = /^[-\u2212(]/.test(s) || /[-\u2212]$/.test(s);
  s = s.replace(/[^\d.,]/g, '');
  if (opts.pasted) {
    const dot = s.lastIndexOf('.'),
      comma = s.lastIndexOf(',');
    if ((dot >= 0 && comma > dot) || /^\d+,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3}){2,}$/.test(s)) s = s.replace(/\./g, '');
  } else if (commaDecimal() && !s.includes('.') && /\d,$/.test(s)) s = s.slice(0, -1) + '.'; // the only such key on some phones
  s = s.replace(/,/g, '');
  const dot = s.indexOf('.') + 1;
  if (dot) s = s.slice(0, dot) + s.slice(dot).replace(/\./g, '');
  return (minus && opts.signed ? '-' : '') + group(s);
}
/**
 * An amount as text, with the commas as chosen in Settings.
 * @param minor the amount in the smallest unit
 * @param opts sign: also show a plus. compact: short, such as $12.3K. bare: as short as it gets, such as 12K, for a
 *   place that is too narrow for more and has the currency beside it
 */
export function fmt(
  minor: number,
  currency: string,
  opts: { sign?: boolean; compact?: boolean; bare?: boolean } = {},
): string {
  const d = digits(currency),
    amount = (minor || 0) / 10 ** d;
  const f = new Intl.NumberFormat(numberLocale(), {
    ...(opts.bare
      ? { notation: 'compact' }
      : {
          style: 'currency',
          currency,
          currencyDisplay: 'narrowSymbol',
          ...(opts.compact
            ? { notation: 'compact', maximumFractionDigits: 1, minimumFractionDigits: 0 }
            : { minimumFractionDigits: d, maximumFractionDigits: d }),
        }),
    signDisplay: opts.sign ? 'exceptZero' : 'negative',
  });
  if (!(opts.compact || opts.bare) || grouping !== 'indian') return f.format(amount);
  // Older browsers write T for thousand in India, which reads as trillion.
  return f
    .formatToParts(amount)
    .map(p => (p.type === 'compact' ? p.value.replace(/^T/, 'K') : p.value))
    .join('');
}
/** Minor units to an editable string, e.g. 1250 -> "12.50" and 12345678 -> "1,23,456.78". */
export const toInput = (minor: number | undefined, currency: string) =>
  minor == null ? '' : group((minor / 10 ** digits(currency)).toFixed(digits(currency)));

/** Keeps the number someone typed when the currency changes: 1000 yen becomes 1000.00 pounds, not 10.00. */
export const rescale = <T extends number | undefined>(minor: T, from: string, to: string) =>
  (minor == null ? minor : Math.round(minor * 10 ** (digits(to) - digits(from)))) as T;

/** Accepts "1,234.56", "1.234,56", "12,5", "(45.00)". Returns minor units or NaN. */
export function parseAmount(text: string, currency: string): number {
  let s = text.trim().replace(/[^\d.,()\-+]/g, '');
  if (!/\d/.test(s)) return NaN;
  const negative = /^\(.*\)$/.test(s) || s.includes('-');
  s = s.replace(/[()\-+]/g, '');
  const dot = s.lastIndexOf('.'),
    comma = s.lastIndexOf(',');
  if (dot >= 0 && comma >= 0) s = dot > comma ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.');
  else if (comma >= 0) s = /^\d+,\d{1,2}$/.test(s) ? s.replace(',', '.') : s.replace(/,/g, '');
  const n = Number(s);
  const minor = Math.round(Number((n * 10 ** digits(currency)).toFixed(4)));
  // Beyond this, whole-unit arithmetic on totals could stop being exact.
  return Number.isFinite(minor) && minor <= 1e14 ? minor * (negative ? -1 : 1) : NaN;
}
/** rates[X] = how many units of the base currency one unit of X is worth. Null when a rate is missing. */
export function convert(
  minor: number,
  from: string,
  to: string,
  base: string,
  rates: Record<string, number>,
): number | null {
  if (from === to) return minor;
  const rf = from === base ? 1 : rates[from],
    rt = to === base ? 1 : rates[to];
  if (!rf || !rt) return null;
  return Math.round((((minor / 10 ** digits(from)) * rf) / rt) * 10 ** digits(to));
}
/** The same settings with another main currency, and the rates to go with it. */
export function rebase<T extends { baseCurrency: string; rates: Record<string, number> }>(s: T, cur: string): T {
  if (cur === s.baseCurrency) return s;
  const one = s.rates[cur],
    rest = Object.entries(s.rates).filter(([c, v]) => c !== cur && v);
  return {
    ...s,
    baseCurrency: cur,
    rates: one ? { [s.baseCurrency]: 1 / one, ...Object.fromEntries(rest.map(([c, v]) => [c, v / one])) } : {},
  };
}
/** An amount that is only an estimate: three digits that count, and no small change. */
export function about(minor: number, cur: string): string {
  const unit = 10 ** digits(cur),
    v = minor / unit,
    step = 10 ** Math.max(0, Math.floor(Math.log10(Math.abs(v) || 1)) - 2);
  return fmt(Math.round(v / step) * step * unit, cur).replace(/[.,]0+(?=\D*$)/, m => (unit > 1 ? '' : m));
}
