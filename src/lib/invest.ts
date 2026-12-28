/**
 * A closer look at investments: yearly return, spread, and the way back to a chosen mix. Of what a joint group holds, my
 * part counts. With a choice in `d.scope`, only what is mine alone, or all that the groups hold.
 * @module
 */
import { daysBetween, today } from './dates';
import { accountInScope, partIn } from './joint';
import { myIncome, toBase } from './ledger';
import { holdingValue } from './planning';
import type { Data, Holding, HoldingKind } from './types';

/** The names of the kinds of investment. */
export const HOLDING_KINDS: Record<HoldingKind, string> = {
  stock: 'Stock',
  fund: 'Fund or ETF',
  bond: 'Bond',
  crypto: 'Crypto',
  cash: 'Cash',
  other: 'Other',
};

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
/** What an amount in a holding's account is worth to me, in the main currency. */
function worth(d: Data, h: Holding, n: number): number {
  const a = d.accounts.find(x => x.id === h.accountId);
  if (!a) return d.scope?.who === 'group' ? 0 : toBase(n, d.settings.baseCurrency, d.settings);
  return toBase(partIn(n, a, d), a.currency, d.settings);
}
/** The value of a holding in the main currency: of one that a joint group holds, my part. */
export const valueOf = (d: Data, h: Holding) => worth(d, h, holdingValue(h));
/** What was paid for a holding, in the same way. */
export const costOf = (d: Data, h: Holding) => worth(d, h, h.cost);
/** The holdings that count, as the person looks at them. */
export function holdingsIn(d: Data): Holding[] {
  const out = new Set(d.accounts.filter(a => !accountInScope(a, d)).map(a => a.id));
  return out.size ? d.holdings.filter(h => !out.has(h.accountId)) : d.holdings;
}
/** What holdings are worth together, what was paid for them, and the difference. */
export function gainOf(d: Data, list: Holding[]) {
  const total = list.reduce((a, h) => a + valueOf(d, h), 0),
    paid = list.reduce((a, h) => a + costOf(d, h), 0);
  return { total, paid, gain: total - paid };
}
/** What the portfolio did, as far as the purchase dates are known. */
export function portfolio(d: Data, now = today()) {
  const all = holdingsIn(d),
    dated = all.filter(h => h.bought && h.bought <= now),
    since = addYear(now),
    dividends = d.transactions
      .filter(t => t.type === 'investment' && t.date > since && t.date <= now)
      .reduce((a, t) => a + toBase(myIncome(t, d), t.currency, d.settings), 0);
  const { total } = gainOf(d, all),
    largest = [...all].sort((a, b) => valueOf(d, b) - valueOf(d, a))[0] as Holding | undefined;
  return {
    total,
    dividends,
    /** The return a year, without dividends. */
    yearly: yearly(
      dated.map(h => ({ paid: costOf(d, h), days: daysBetween(h.bought!, now) })),
      dated.reduce((a, h) => a + valueOf(d, h), 0),
    ),
    undated: all.length - dated.length,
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
  for (const h of holdingsIn(d)) by[h.kind] = (by[h.kind] ?? 0) + valueOf(d, h);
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
