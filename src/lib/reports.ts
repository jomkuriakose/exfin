/**
 * More about where the money goes: how much is kept, how long it would last, what comes back every month.
 * @module
 */
import { addDays, addMonths, daysBetween, periodRange, perYear, today, type PeriodPrefs, type Range } from './dates';
import { balances, inRange, isLiquid, sumLines, toBase } from './ledger';
import { dueDates, monthlyTrend, nextDate, recurringTx } from './planning';
import type { Data, Freq, Recurring, Tx } from './types';

/** Average income and spending of a month, from the last full months in which there was anything. */
export function usualMonth(d: Data, now = today()): { income: number; expense: number; months: number } {
  const full = monthlyTrend(d, 13, now)
      .slice(0, -1)
      .filter(m => m.income || m.expense),
    mean = (k: 'income' | 'expense') =>
      full.length ? Math.round(full.reduce((a, m) => a + m[k], 0) / full.length) : 0;
  return { income: mean('income'), expense: mean('expense'), months: full.length };
}
/**
 * What is kept, and how long the money at hand would last without income.
 * @returns `rate`: the part of income kept, below 0 if more was spent. `lasts`: in months. Missing without data.
 */
export function safety(d: Data, now = today()): { rate?: number; lasts?: number; atHand: number; months: number } {
  const u = usualMonth(d, now),
    b = balances(d, now),
    atHand = d.accounts.filter(isLiquid).reduce((a, x) => a + toBase(b[x.id], x.currency, d.settings), 0);
  return {
    rate: u.income > 0 ? (u.income - u.expense) / u.income : undefined,
    lasts: u.expense > 0 ? Math.max(0, atHand) / u.expense : undefined,
    atHand,
    months: u.months,
  };
}
/** A payment that keeps coming back, such as a subscription. */
export interface Regular {
  name: string;
  every: Freq;
  /** The latest amount, in `cur`. */
  amount: number;
  cur: string;
  /** The cost of a year at the latest amount. */
  yearly: number;
  last: string;
}
const RHYTHM: [Freq, number, number, number][] = [
  ['week', 6, 8, 52],
  ['2week', 13, 15, 26],
  ['month', 26, 35, 12],
  ['3month', 85, 97, 4],
  ['year', 355, 375, 1],
];
// Banks add a new reference to every payment: "#12", "*A1", or a word with three digits or more.
const REFERENCE = /[#*]\S+|[^\s/|]*\d[^\s/|]*\d[^\s/|]*\d[^\s/|]*/g,
  pieces = (s: string) =>
    s
      .split(REFERENCE)
      .map(x => x.replace(/^[\s/|*#:.,-]+|[\s/|*#:.,-]+$/g, ''))
      .filter(Boolean),
  same = (s: string) => pieces(s).join(' ').toLowerCase().replace(/\s+/g, ' ');
/** A description without its references: the longest piece, so that a search for it finds all of them. */
const nameOf = (s: string) => pieces(s).sort((a, b) => b.length - a.length)[0] ?? s.trim();
/**
 * Finds payments that keep coming back: at least three with the same description, about the same amount and evenly
 * spaced. Those already set up as repeating are left out, and so are those that seem to have stopped.
 */
export function regularPayments(d: Data, now = today()): Regular[] {
  const by = new Map<string, Tx[]>();
  for (const t of d.transactions)
    if (t.type === 'expense' && !t.recurringId && t.date <= now && same(t.description)) {
      const k = `${same(t.description)}|${t.currency}`;
      by.set(k, [...(by.get(k) ?? []), t]);
    }
  const out: Regular[] = [];
  for (const list of by.values()) {
    if (list.length < 3) continue;
    const t = [...list].sort((a, b) => a.date.localeCompare(b.date)).slice(-6),
      last = t.at(-1)!,
      gaps = t.slice(1).map((x, i) => daysBetween(t[i].date, x.date)),
      r = RHYTHM.find(([, lo, hi]) => gaps.every(g => g >= lo && g <= hi)),
      mid = t.map(x => x.amount).sort((a, b) => a - b)[t.length >> 1];
    if (!r || t.some(x => Math.abs(x.amount - mid) > mid * 0.25) || addDays(last.date, r[2] + 10) < now) continue;
    out.push({
      name: nameOf(last.description),
      every: r[0],
      amount: last.amount,
      cur: last.currency,
      yearly: last.amount * r[3],
      last: last.date,
    });
  }
  return out.sort((a, b) => toBase(b.yearly, b.cur, d.settings) - toBase(a.yearly, a.cur, d.settings));
}
/** Where most was spent, by description, in the main currency. */
export function topPlaces(txs: Tx[], d: Data, n = 6): { name: string; amount: number; times: number }[] {
  const by = new Map<string, { name: string; amount: number; times: number }>();
  for (const t of txs) {
    const amount = sumLines([t], 'expense', d.settings),
      k = same(t.description);
    if (!amount || !k) continue;
    const x = by.get(k) ?? { name: nameOf(t.description), amount: 0, times: 0 };
    by.set(k, { ...x, amount: x.amount + amount, times: x.times + 1 });
  }
  return [...by.values()]
    .filter(x => x.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .slice(0, n);
}

/* ---------- Costs that repeat ---------- */
/** The cycles to add costs up for. Each is also a {@link Freq}. */
export const CYCLES = ['week', '2week', 'month', '3month', '6month', 'year'] as const;
/** One of {@link CYCLES}. */
export type Cycle = (typeof CYCLES)[number];
/** A yearly amount as an amount for one cycle, on average. */
export const perCycle = (yearly: number, c: Cycle) => Math.round(yearly / perYear(c));
/** One repeating cost. */
export interface Repeating {
  r: Recurring;
  /** My own part of it each time, in the main currency. */
  once: number;
  /** The same for a cycle, on average. */
  amount: number;
}
/** The days a cycle has around a day: this week, this month, this quarter, this half or this year. */
export function cycleRange(c: Cycle, date: string, p: PeriodPrefs): Range {
  if (c === 'week' || c === 'month' || c === 'year') return periodRange(c, date, p);
  if (c === '2week')
    return { from: periodRange('week', date, p).from, to: addDays(periodRange('week', date, p).to, 7) };
  const n = c === '3month' ? 3 : 6,
    m = Number(date.slice(5, 7)) - 1,
    from = `${date.slice(0, 5)}${String(m - (m % n) + 1).padStart(2, '0')}-01`;
  return { from, to: addDays(addMonths(from, n), -1) };
}
/**
 * What repeating payments cost, spread evenly over a cycle, and how much of it is paid in the current one. Payments
 * that have ended are left out. Of shared bills only my own part counts.
 */
export function repeatingCosts(d: Data, cycle: Cycle, now = today()) {
  const range = cycleRange(cycle, now, d.settings),
    cost = (t: Tx) => sumLines([t], 'expense', d.settings),
    items: Repeating[] = [];
  let due = 0;
  for (const r of d.recurring) {
    const once = cost(recurringTx(r, r.startDate));
    if (once <= 0) continue;
    due += once * dueDates(r, range.to).filter(x => x >= range.from).length;
    if (nextDate(r)) items.push({ r, once, amount: perCycle(once * perYear(r.freq), cycle) });
  }
  const paid = d.transactions.filter(t => t.recurringId && inRange(t, range)).reduce((a, t) => a + cost(t), 0);
  items.sort((a, b) => b.amount - a.amount);
  return { range, items, total: items.reduce((a, x) => a + x.amount, 0), paid, due };
}
