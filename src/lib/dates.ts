/**
 * Calendar days and periods. A day is text such as 2026-12-22, so it never moves with the time zone.
 * @module
 */
import type { Freq, Period } from './types';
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
/** How each repeat interval is called on screen. */
export const FREQ_LABEL: Record<Freq, string> = {
  day: 'Every day',
  week: 'Every week',
  '2week': 'Every 2 weeks',
  month: 'Every month',
  '3month': 'Every 3 months',
  year: 'Every year',
};
const step = (start: string, f: Freq, n: number) =>
  f === 'day'
    ? addDays(start, n)
    : f === 'week'
      ? addDays(start, 7 * n)
      : f === '2week'
        ? addDays(start, 14 * n)
        : addMonths(start, n * (f === 'month' ? 1 : f === '3month' ? 3 : 12));
/** Occurrences with from <= date <= to, always counted from the start date so month-ends do not drift. */
export function occurrences(r: { startDate: string; freq: Freq; until?: string }, from: string, to: string): string[] {
  const out: string[] = [];
  const end = r.until && r.until < to ? r.until : to;
  const per = { day: 1, week: 7, '2week': 14, month: 31, '3month': 92, year: 366 }[r.freq];
  for (let n = Math.max(0, Math.floor(daysBetween(r.startDate, from) / per) - 1); ; n++) {
    const d = step(r.startDate, r.freq, n);
    if (d > end) return out;
    if (d >= from) out.push(d);
  }
}
