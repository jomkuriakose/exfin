/**
 * What the Tax page collects: every transaction with the tag Tax, or with a tag inside it, by tax year. It gathers
 * the figures for a tax return. It works out no tax, because the rules differ by country, person and year.
 * @module
 */
import { addDays } from './dates';
import type { Range } from './dates';
import { tagsOf } from './categories';
import { shareIncome } from './joint';
import { inRange, myExpense, myIncome, subtree, toBase } from './ledger';
import { distribute } from './split';
import type { Data, ID, Tag, Tx } from './types';

/** Where a tax line belongs: money that came in, was paid, or was invested. */
export type TaxSide = 'income' | 'paid' | 'invested';
/** One transaction, or the part of one that has a tax tag. In the main currency. */
export interface TaxLine {
  tx: Tx;
  side: TaxSide;
  tagId: ID;
  /** Money given back, or an investment sold, is negative. */
  amount: number;
}
/** The tags that count: Tax, Taxes or Income tax, however they are written, and everything inside them. */
export function taxTags(tags: Tag[]): Set<ID> {
  const roots = tags.filter(t => /^(income )?tax(es)?$/i.test(t.name.trim()));
  return new Set(roots.flatMap(t => [...subtree(tags, t.id)]));
}
const STARTS: Record<string, string> = {
  INR: '04-01',
  NZD: '04-01',
  HKD: '04-01',
  GBP: '04-06',
  AUD: '07-01',
  ZAR: '03-01',
};
/** The day a tax year usually begins where a currency is used, as month and day. */
export const usualTaxStart = (currency: string) => STARTS[currency] ?? '01-01';
/**
 * The tax year a day is in.
 * @param start the month and day it begins, such as 04-01
 * @param off how many years later, or earlier if negative
 */
export function taxYear(start: string, date: string, off = 0): Range {
  const y = Number(date.slice(0, 4)) - (date.slice(5) < start ? 1 : 0) + off;
  return { from: `${y}-${start}`, to: addDays(`${y + 1}-${start}`, -1) };
}
/** What of a transaction counts, and on which side. Of a shared bill, only my own part. */
function worth(t: Tx, d: Data): [TaxSide, number] {
  if (t.type === 'investment' && t.action !== 'dividend') {
    const mine = t.shared ? shareIncome(t, d) : t.amount;
    return ['invested', t.action === 'sell' ? -mine : mine];
  }
  const income = myIncome(t, d);
  return income ? ['income', income] : ['paid', myExpense(t, d)];
}
/** All lines for tax in a period, oldest first. A transaction with several tax tags counts once, under the innermost. */
export function taxLines(d: Data, r: Range): TaxLine[] {
  const on = taxTags(d.tags),
    depth = (id: ID) => {
      let n = 0;
      for (let t = d.tags.find(x => x.id === id); t?.parentId && n < 10; n++)
        t = d.tags.find(x => x.id === t!.parentId);
      return n;
    };
  return d.transactions
    .filter(t => inRange(t, r))
    .flatMap(tx => {
      const [side, own] = worth(tx, d),
        all = toBase(own, tx.currency, d.settings);
      if (tx.tagSplits?.length) {
        const parts = distribute(
          all,
          tx.tagSplits.map(x => x.amount),
        );
        return tx.tagSplits.flatMap((x, i) =>
          on.has(x.tagId) && parts[i] ? [{ tx, side, tagId: x.tagId, amount: parts[i] }] : [],
        );
      }
      const tagId = tagsOf(tx, d)
        .filter(id => on.has(id))
        .sort((a, b) => depth(b) - depth(a))[0];
      return tagId && all ? [{ tx, side, tagId, amount: all }] : [];
    })
    .sort(({ tx: a }, { tx: b }) => (a.date === b.date ? a.createdAt - b.createdAt : a.date < b.date ? -1 : 1));
}
/** Totals by side, and by tag in each. The largest first. */
export function taxTotals(lines: TaxLine[]) {
  const side = (s: TaxSide) => {
    const by = new Map<ID, number>();
    for (const l of lines) if (l.side === s) by.set(l.tagId, (by.get(l.tagId) ?? 0) + l.amount);
    const tags = [...by].map(([tagId, amount]) => ({ tagId, amount })).sort((a, b) => b.amount - a.amount);
    return { total: tags.reduce((a, t) => a + t.amount, 0), tags };
  };
  return { income: side('income'), paid: side('paid'), invested: side('invested') };
}
