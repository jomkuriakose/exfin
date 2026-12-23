/**
 * Calendar days and periods. A day is text such as 2026-12-22, so it never moves with the time zone.
 * @module
 */
import type { Freq, FreqUnit, Period } from './types';
const pad = (n: number) => String(n).padStart(2, '0');
/** A date as text, year-month-day, in the device's own time zone. */
export const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** The start of a day, from text such as 2026-12-22. */
export const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
/** Today, in the device's own time zone. */
export const today = () => iso(new Date());
/** For file names, as 2026-12-13-104502. Without the time, Android asks about every second download of the day. */
export const stamp = () => `${today()}-${new Date().toTimeString().slice(0, 8).replaceAll(':', '')}`;
/** A day `n` days later, or earlier if `n` is negative. */
export const addDays = (s: string, n: number) => {
  const d = parse(s);
  d.setDate(d.getDate() + n);
  return iso(d);
};
/** Month arithmetic that clamps 31 Jan + 1 month to 28/29 Feb. */
export function addMonths(s: string, n: number): string {
  const d = parse(s),
    t = new Date(d.getFullYear(), d.getMonth() + n, 1);
  t.setDate(Math.min(d.getDate(), new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate()));
  return iso(t);
}
/** Whole days from `a` to `b`. Right across changes to and from summer time. */
export const daysBetween = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 864e5);
/**
 * A day as people write it where the device is. The year is left out when it is this year.
 * @param s the day
 * @param opts how to write it, if not the usual way
 */
export function fmtDate(s: string, opts?: Intl.DateTimeFormatOptions) {
  const d = parse(s);
  return d.toLocaleDateString(
    undefined,
    opts ?? {
      day: 'numeric',
      month: 'short',
      ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }),
    },
  );
}
/** When the person's weeks and months start: weekday 0 is Sunday, and a month can start on a payday. */
export interface PeriodPrefs {
  weekStart: number;
  monthStart: number;
}
/** A period. Both days are part of it. */
export interface Range {
  from: string;
  to: string;
}
/** The period containing `date`, shifted by `offset` periods. Both ends inclusive. */
export function periodRange(period: Period, date: string, p: PeriodPrefs, offset = 0): Range {
  if (period === 'week') {
    const from = addDays(date, -((parse(date).getDay() - p.weekStart + 7) % 7) + offset * 7);
    return { from, to: addDays(from, 6) };
  }
  const d = parse(date);
  if (period === 'year') return { from: `${d.getFullYear() + offset}-01-01`, to: `${d.getFullYear() + offset}-12-31` };
  const back = d.getDate() < p.monthStart ? -1 : 0;
  const start = (k: number) => iso(new Date(d.getFullYear(), d.getMonth() + back + k, p.monthStart));
  return { from: start(offset), to: addDays(start(offset + 1), -1) };
}
/** The name of a period, such as "December 2026" or "15 Dec – 14 Jan". */
export function periodLabel(period: Period, r: Range, p: PeriodPrefs) {
  if (period === 'year') return r.from.slice(0, 4);
  if (period === 'month' && p.monthStart === 1) return fmtDate(r.from, { month: 'long', year: 'numeric' });
  return `${fmtDate(r.from)} – ${fmtDate(r.to)}`;
}
/** The repeat intervals offered first. */
export const COMMON_FREQ: readonly Freq[] = ['day', 'week', '2week', 'month', '3month', '6month', 'year'];
/** Whether this is an interval ExFin understands. */
export const isFreq = (v: unknown): v is Freq =>
  typeof v === 'string' && /^([2-9]|[1-9]\d)?(day|week|month|year)$/.test(v);
/** An interval as a number and a unit: `6month` is 6 months. */
export function freqParts(f: Freq): { n: number; unit: FreqUnit } {
  const [, n, unit] = /^(\d*)(\w+)$/.exec(f)!;
  return { n: Number(n || 1), unit: unit as FreqUnit };
}
/** How a repeat interval is called on screen. */
export function freqLabel(f: Freq): string {
  const { n, unit } = freqParts(f);
  return n === 1 ? `Every ${unit}` : `Every ${n} ${unit}s`;
}
/** How many times it comes in a year, on average. A year has 365 days or 52 weeks here. */
export function perYear(f: Freq): number {
  const { n, unit } = freqParts(f);
  return { day: 365, week: 52, month: 12, year: 1 }[unit] / n;
}
/** The most days between two of them. */
export function longestGap(f: Freq): number {
  const { n, unit } = freqParts(f);
  return n * { day: 1, week: 7, month: 31, year: 366 }[unit];
}
const step = (start: string, f: Freq, k: number) => {
  const { n, unit } = freqParts(f);
  return unit === 'day' || unit === 'week'
    ? addDays(start, k * n * (unit === 'day' ? 1 : 7))
    : addMonths(start, k * n * (unit === 'month' ? 1 : 12));
};
/** Occurrences with from <= date <= to, always counted from the start date so month-ends do not drift. */
export function occurrences(r: { startDate: string; freq: Freq; until?: string }, from: string, to: string): string[] {
  const out: string[] = [];
  const end = r.until && r.until < to ? r.until : to;
  for (let n = Math.max(0, Math.floor(daysBetween(r.startDate, from) / longestGap(r.freq)) - 1); ; n++) {
    const d = step(r.startDate, r.freq, n);
    if (!(d <= end)) return out;
    if (d >= from) out.push(d);
  }
}
