/**
 * What the calendar of transactions colours its days by. The stronger the colour, the more there was.
 * @module
 */
import { invested, myExpense, myIncome, openDebts, toBase } from './ledger';
import type { Data, Tx } from './types';

/** What a day can be coloured by. */
export type Heat = 'spent' | 'income' | 'kept' | 'count' | 'biggest' | 'shared' | 'lent' | 'repeat' | 'invested';
/** The choices, in the order they are offered. `money`: an amount and not a number of things. */
export const HEATS: Record<Heat, { label: string; money: boolean }> = {
  spent: { label: 'Spending', money: true },
  income: { label: 'Income', money: true },
  kept: { label: 'Income less spending', money: true },
  count: { label: 'Number of transactions', money: false },
  biggest: { label: 'Biggest expense', money: true },
  shared: { label: 'Your part of shared bills', money: true },
  lent: { label: 'Paid for friends', money: true },
  repeat: { label: 'Repeating payments', money: true },
  invested: { label: 'Money invested', money: true },
};
/** Whether something saved or typed is one of the choices. */
export const isHeat = (v: unknown): v is Heat => typeof v === 'string' && Object.hasOwn(HEATS, v);

/** The transactions of each day. */
export function byDay(txs: Tx[]): Map<string, Tx[]> {
  const m = new Map<string, Tx[]>();
  for (const t of txs) {
    const list = m.get(t.date);
    if (list) list.push(t);
    else m.set(t.date, [t]);
  }
  return m;
}
/** The value of one day, from its transactions. Amounts are in the main currency. */
export function heatOf(what: Heat, txs: Tx[], d: Data): number {
  const base = (n: number, t: Tx) => toBase(n, t.currency, d.settings),
    sum = (f: (t: Tx) => number) => txs.reduce((a, t) => a + base(f(t), t), 0);
  switch (what) {
    case 'spent':
      return sum(t => myExpense(t, d));
    case 'income':
      return sum(t => myIncome(t, d));
    case 'kept':
      return sum(t => myIncome(t, d) - myExpense(t, d));
    case 'count':
      return txs.length;
    case 'biggest':
      return Math.max(0, ...txs.map(t => base(myExpense(t, d), t)));
    case 'shared':
      return sum(t => (t.type === 'shared' ? myExpense(t, d) : 0));
    case 'lent':
      return sum(t =>
        t.type === 'shared' ? Object.values(openDebts(t, d.groups)).reduce((a, n) => a + Math.max(0, n), 0) : 0,
      );
    case 'repeat':
      return sum(t => (t.recurringId ? myExpense(t, d) : 0));
    case 'invested':
      return txs.length ? invested(d, { from: txs[0].date, to: txs[0].date }, undefined, txs) : 0;
  }
}
/** How many strengths of colour there are. */
export const STEPS = 4;
/** Colours for a set of days. */
export interface Scale {
  /** From 1, the faintest, to {@link STEPS}. 0 for nothing. Below 0 for a negative value. */
  level: (v: number) => number;
  /** The highest value that has each strength, faintest first. Missing where no day has it. */
  tops: (number | undefined)[];
}
/**
 * Spreads the strengths over the days by rank: a quarter of them gets each. By size, the day the rent is paid would
 * leave all other days equally faint.
 */
export function scaleOf(values: number[]): Scale {
  const all = values
      .map(Math.abs)
      .filter(v => v > 0)
      .sort((a, b) => a - b),
    level = (v: number) => {
      const size = Math.abs(v);
      if (!size || !all.length) return 0;
      const upTo = all.findLastIndex(x => x <= size) + 1,
        n = Math.max(1, Math.ceil((STEPS * upTo) / all.length));
      return v < 0 ? -n : n;
    };
  return { level, tops: Array.from({ length: STEPS }, (_, i) => all.findLast(v => level(v) === i + 1)) };
}
