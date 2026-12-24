/**
 * Amounts and currencies. An amount is a whole number in the currency's smallest unit, so nothing is lost to
 * rounding.
 * @module
 */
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
/**
 * An amount as text, as written where the device is.
 * @param minor the amount in the smallest unit
 * @param opts sign: also show a plus. compact: short, such as 1.2K
 */
export function fmt(minor: number, currency: string, opts: { sign?: boolean; compact?: boolean } = {}): string {
  const d = digits(currency);
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    signDisplay: opts.sign ? 'exceptZero' : 'negative',
    ...(opts.compact
      ? { notation: 'compact', maximumFractionDigits: 1, minimumFractionDigits: 0 }
      : { minimumFractionDigits: d, maximumFractionDigits: d }),
  }).format((minor || 0) / 10 ** d);
}
/** Minor units to a plain editable string, e.g. 1250 -> "12.50". */
export const toInput = (minor: number | undefined, currency: string) =>
  minor == null ? '' : (minor / 10 ** digits(currency)).toFixed(digits(currency));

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
/** An amount that is only an estimate: three digits that count, and no small change. */
export function about(minor: number, cur: string): string {
  const unit = 10 ** digits(cur),
    v = minor / unit,
    step = 10 ** Math.max(0, Math.floor(Math.log10(Math.abs(v) || 1)) - 2);
  return fmt(Math.round(v / step) * step * unit, cur).replace(/[.,]0+(?=\D*$)/, m => (unit > 1 ? '' : m));
}
