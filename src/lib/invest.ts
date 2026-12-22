/**
 * A closer look at investments: yearly return, spread, and the way back to a chosen mix.
 * @module
 */
import { daysBetween, today } from './dates';
import { toBase } from './ledger';
import { holdingValue } from './planning';
import type { Data, Holding, HoldingKind } from './types';

/**
 * The steady yearly return that turns what was paid into today's value.
 * @param parts what was paid, and how many days ago
 * @returns a part of one, such as 0.08. Undefined when it says nothing: no cost, or held for less than a year
 */
export function yearly(parts: { paid: number; days: number }[], value: number): number | undefined {
  const paid = parts.filter(p => p.paid > 0);
  if (!paid.length || value < 0 || Math.max(...paid.map(p => p.days)) < 365) return undefined;
  const grown = (r: number) => paid.reduce((a, p) => a + p.paid * (1 + r) ** (p.days / 365), 0);
  let lo = -0.9999,
    hi = 10;
  if (grown(hi) < value) return undefined;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (grown(mid) < value) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
const currencyOf = (d: Data, h: Holding) =>
  d.accounts.find(a => a.id === h.accountId)?.currency ?? d.settings.baseCurrency;
/** The value of a holding in the main currency. */
export const valueOf = (d: Data, h: Holding) => toBase(holdingValue(h), currencyOf(d, h), d.settings);
/** What the portfolio did, as far as the purchase dates are known. */
export function portfolio(d: Data, now = today()) {
  const dated = d.holdings.filter(h => h.bought && h.bought <= now),
    since = addYear(now),
    dividends = d.transactions
      .filter(t => t.type === 'investment' && t.action === 'dividend' && t.date > since && t.date <= now)
      .reduce((a, t) => a + toBase(t.amount, t.currency, d.settings), 0);
  const total = d.holdings.reduce((a, h) => a + valueOf(d, h), 0),
    largest = [...d.holdings].sort((a, b) => valueOf(d, b) - valueOf(d, a))[0] as Holding | undefined;
  return {
    total,
    dividends,
    /** The return a year, without dividends. */
    yearly: yearly(
      dated.map(h => ({ paid: toBase(h.cost, currencyOf(d, h), d.settings), days: daysBetween(h.bought!, now) })),
      dated.reduce((a, h) => a + valueOf(d, h), 0),
    ),
    undated: d.holdings.length - dated.length,
    largest: largest && total > 0 ? { name: largest.symbol, part: valueOf(d, largest) / total } : undefined,
  };
}
const addYear = (s: string) => `${Number(s.slice(0, 4)) - 1}${s.slice(4)}`;
/** One kind of investment against the chosen mix. `move`: buy this much to get there, or sell it if negative. */
export interface Drift {
  kind: HoldingKind;
  now: number;
  want: number;
  move: number;
}
/**
 * How far the portfolio is from the chosen mix.
 * @param target percent for each kind, adding up to 100
 */
export function drift(d: Data, target: Partial<Record<HoldingKind, number>>): Drift[] {
  const by: Partial<Record<HoldingKind, number>> = {};
  for (const h of d.holdings) by[h.kind] = (by[h.kind] ?? 0) + valueOf(d, h);
  const total = Object.values(by).reduce((a, b) => a + b, 0),
    kinds = [...new Set([...Object.keys(by), ...Object.keys(target)])] as HoldingKind[];
  return kinds
    .map(kind => {
      const have = by[kind] ?? 0,
        want = target[kind] ?? 0;
      return { kind, now: total ? have / total : 0, want: want / 100, move: Math.round((total * want) / 100 - have) };
    })
    .filter(x => x.now || x.want)
    .sort((a, b) => b.want - a.want);
}
