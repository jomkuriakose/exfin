/**
 * Balances, debts and net worth: what follows from the list of transactions.
 * @module
 */
import { ME, type Account, type Data, type ID, type Settings, type Tag, type Tx } from './types';
import { convert } from './money';
import { distribute, simplify } from './split';
import { iso, today, type Range } from './dates';

/** Kinds of account that hold what you owe. */
export const LIABILITY = ['credit', 'loan'];
/** Whether a transaction falls in a period. */
export const inRange = (tx: Tx, r: Range) => tx.date >= r.from && tx.date <= r.to;
/** An amount in the main currency. 0 when there is no exchange rate; {@link missingRates} says which are missing. */
export const toBase = (n: number, cur: string, s: Settings) =>
  convert(n, cur, s.baseCurrency, s.baseCurrency, s.rates) ?? 0;

/** What a transaction moves in or out of my own accounts, whichever they are. For a transfer: what leaves. */
export function moved(tx: Tx): number {
  if (tx.type === 'income' || tx.type === 'refund') return tx.amount;
  if (tx.type === 'investment') return tx.action === 'buy' ? -tx.amount : tx.amount;
  if (tx.type === 'shared') return -(tx.shared?.payers[ME] ?? 0) || 0;
  if (tx.type === 'loan' || tx.type === 'settlement')
    return (tx.shared?.shares[ME] ?? 0) - (tx.shared?.payers[ME] ?? 0);
  return -tx.amount;
}
/** Every account a transaction touches, each once. */
export const accountsOf = (tx: Pick<Tx, 'accountId' | 'accountSplits' | 'toAccountId'>): ID[] => [
  ...new Set(
    [tx.accountId, ...(tx.accountSplits ?? []).map(x => x.accountId), tx.toAccountId].filter((x): x is ID => !!x),
  ),
];
/** How a transaction moves one account, in that account's currency. */
export function accountDelta(tx: Tx, id: ID): number {
  let d = 0;
  if (tx.accountSplits?.length && tx.type !== 'transfer') {
    // By weight, so that the parts always add up to what moved.
    const parts = distribute(
      moved(tx),
      tx.accountSplits.map(x => x.amount),
    );
    tx.accountSplits.forEach((x, i) => {
      if (x.accountId === id) d += parts[i];
    });
  } else if (tx.accountId === id) d += moved(tx);
  if (tx.type === 'transfer' && tx.toAccountId === id) d += tx.toAmount ?? tx.amount;
  return d;
}
/** Net paid-minus-owed for everyone on a shared transaction. */
export function netByPerson(tx: Tx): Record<ID, number> {
  const net: Record<ID, number> = {};
  for (const [p, v] of Object.entries(tx.shared?.payers ?? {})) net[p] = (net[p] ?? 0) + v;
  for (const [p, v] of Object.entries(tx.shared?.shares ?? {})) net[p] = (net[p] ?? 0) - v;
  return net;
}
/**
 * Who owes whom because of one bill: out[debtor][creditor]. Worked out for everyone at once and in ID order,
 * not from one person's side, so two people looking at the same bill always see the same amount.
 */
export function pairDebts(tx: Tx): Record<ID, Record<ID, number>> {
  const net = Object.entries(netByPerson(tx)).sort(([a], [b]) => (a < b ? -1 : 1));
  const owed = net.filter(([, v]) => v > 0),
    owing = net.filter(([, v]) => v < 0).map(([p, v]) => ({ p, left: -v }));
  const out: Record<ID, Record<ID, number>> = {};
  for (const [to, v] of owed)
    distribute(
      v,
      owing.map(o => o.left),
    ).forEach((part, i) => {
      if (part) {
        (out[owing[i].p] ??= {})[to] = part;
        owing[i].left -= part;
      }
    });
  return out;
}
/** What each person owes me because of this transaction (negative: I owe them). */
export function owedToMe(tx: Tx, me: ID = ME): Record<ID, number> {
  const out: Record<ID, number> = {};
  for (const [from, to] of Object.entries(pairDebts(tx)))
    for (const [p, v] of Object.entries(to))
      if (p === me) out[from] = v;
      else if (from === me) out[p] = -v;
  return out;
}
/** Amounts, by the code of their currency. */
export type ByCurrency = Record<string, number>;
/** What one person owes in one group and currency. Positive: they owe you. */
export interface Debt {
  groupId?: ID;
  currency: string;
  amount: number;
}
/**
 * What each person owes me, one entry per group plus one for bills outside groups.
 * Inside a group this follows the simplified payments, so that making those payments
 * settles the people as well as the group.
 */
export function personDebts(txs: Tx[]): Record<ID, Debt[]> {
  const out: Record<ID, Debt[]> = {},
    groups = new Set<ID>();
  const add = (p: ID, currency: string, amount: number, groupId?: ID) => {
    const list = (out[p] ??= []),
      hit = list.find(x => x.currency === currency && x.groupId === groupId);
    if (hit) hit.amount += amount;
    else list.push({ groupId, currency, amount });
  };
  for (const tx of txs)
    if (tx.shared) {
      if (tx.shared.groupId) groups.add(tx.shared.groupId);
      else for (const [p, v] of Object.entries(owedToMe(tx))) add(p, tx.currency, v);
    }
  for (const g of groups)
    for (const [c, net] of Object.entries(groupNets(txs, g)))
      for (const s of simplify(net)) {
        if (s.to === ME) add(s.from, c, s.amount, g);
        else if (s.from === ME) add(s.to, c, -s.amount, g);
      }
  return out;
}
/** What each person owes you, per currency. Negative: you owe them. */
export function personBalances(txs: Tx[]): Record<ID, ByCurrency> {
  const out: Record<ID, ByCurrency> = {};
  for (const [p, list] of Object.entries(personDebts(txs))) {
    const o: ByCurrency = (out[p] = {});
    for (const x of list) o[x.currency] = (o[x.currency] ?? 0) + x.amount;
  }
  return out;
}
/** All that people owe you and all that you owe them, in your main currency. Each person counts on one side only. */
export function owedTotals(balances: Record<ID, ByCurrency>, s: Settings): { owed: number; owe: number } {
  let owed = 0,
    owe = 0;
  for (const p of Object.values(balances)) {
    const v = Object.entries(p).reduce((a, [c, n]) => a + toBase(n, c, s), 0);
    if (v > 0) owed += v;
    else owe -= v;
  }
  return { owed, owe };
}
/** Who is ahead and who is behind in a group, per currency. Each currency adds up to zero. */
export function groupNets(txs: Tx[], groupId: ID): Record<string, Record<ID, number>> {
  const out: Record<string, Record<ID, number>> = {};
  for (const tx of txs)
    if (tx.shared?.groupId === groupId) {
      const cur = (out[tx.currency] ??= {});
      for (const [p, v] of Object.entries(netByPerson(tx))) cur[p] = (cur[p] ?? 0) + v;
    }
  return out;
}
/** My own spending in the transaction's currency. Refunds are negative. */
export function myExpense(tx: Tx): number {
  if (tx.type === 'expense') return tx.amount;
  if (tx.type === 'refund') return -tx.amount;
  if (tx.type === 'shared') return tx.shared?.shares[ME] ?? 0;
  return 0;
}
/** The part of a transaction that counts as income. */
export const myIncome = (tx: Tx) =>
  tx.type === 'income' || (tx.type === 'investment' && tx.action === 'dividend') ? tx.amount : 0;

/** One part of a transaction for reports: an amount with its tags. */
export interface Line {
  tags: ID[];
  amount: number;
}
/** Spending or income broken into tagged lines, converted to the base currency. */
export function lines(tx: Tx, kind: 'expense' | 'income', s: Settings): Line[] {
  const total = toBase(kind === 'expense' ? myExpense(tx) : myIncome(tx), tx.currency, s);
  if (!total) return [];
  if (!tx.tagSplits?.length) return [{ tags: tx.tags, amount: total }];
  const parts = distribute(
    total,
    tx.tagSplits.map(t => t.amount),
  );
  return tx.tagSplits.map((t, i) => ({ tags: [t.tagId], amount: parts[i] }));
}
/**
 * Adds up spending or income in the main currency.
 * @param match counts only these parts. Without it, all.
 */
export const sumLines = (txs: Tx[], kind: 'expense' | 'income', s: Settings, match?: (l: Line) => boolean) =>
  txs.reduce((a, tx) => a + lines(tx, kind, s).reduce((b, l) => b + (!match || match(l) ? l.amount : 0), 0), 0);

/** A tag and everything below it. */
export function subtree(tags: Tag[], id: ID): Set<ID> {
  const out = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const t of tags)
      if (t.parentId && out.has(t.parentId) && !out.has(t.id)) {
        out.add(t.id);
        grew = true;
      }
  }
  return out;
}
/** The full name of a tag, such as "Food / Lunch". */
export function tagPath(tags: Tag[], id: ID): string {
  const names: string[] = [];
  for (let t = tags.find(x => x.id === id), n = 0; t && n < 10; t = tags.find(x => x.id === t!.parentId), n++)
    names.unshift(t.name);
  return names.join(' / ') || 'Untagged';
}
/** The balance of every account at the end of a day, each in its own currency. */
export function balances(d: Data, asOf = today()): Record<ID, number> {
  const out: Record<ID, number> = Object.fromEntries(d.accounts.map(a => [a.id, a.openingBalance]));
  for (const tx of d.transactions)
    if (tx.date <= asOf) {
      for (const id of accountsOf(tx)) if (id in out) out[id] += accountDelta(tx, id);
    }
  // Accounts with holdings are worth what the holdings are worth.
  const held: Record<ID, number> = {};
  for (const h of d.holdings) held[h.accountId] = (held[h.accountId] ?? 0) + Math.round(h.quantity * h.price);
  for (const [id, v] of Object.entries(held)) if (id in out) out[id] = v;
  return out;
}
/**
 * The first day ExFin knows about each account: the day it was added, or its first transaction if that is earlier.
 * The opening balance says nothing about the time before. '' when it is not known when the account was added.
 */
export function knownSince(d: Data): Record<ID, string> {
  const out: Record<ID, string> = Object.fromEntries(
    // Data from elsewhere can have a simple 0, 1, 2 here instead of a time.
    d.accounts.map(a => [a.id, a.order > 1e12 ? iso(new Date(a.order)) : '']),
  );
  for (const tx of d.transactions) for (const id of accountsOf(tx)) if (tx.date < out[id]) out[id] = tx.date;
  return out;
}
/** Net worth of accounts in base currency. Money friends owe is tracked separately. */
export function netWorth(d: Data, asOf?: string) {
  const b = balances(d, asOf);
  let assets = 0,
    debts = 0;
  for (const a of d.accounts) {
    const v = toBase(b[a.id], a.currency, d.settings);
    if (v >= 0) assets += v;
    else debts += v;
  }
  return { assets, debts, total: assets + debts };
}
/** What counts as savings for retirement, in the main currency: everything but a home and vehicles. */
export function savingsOf(d: Data, asOf?: string): number {
  const b = balances(d, asOf);
  return d.accounts
    .filter(a => !['house', 'vehicle'].includes(a.type))
    .reduce((sum, a) => sum + toBase(b[a.id], a.currency, d.settings), 0);
}
/** Currencies in use without an exchange rate. Their amounts are left out of totals. */
export function missingRates(d: Data): string[] {
  const used = new Set([...d.accounts.map(a => a.currency), ...d.transactions.map(t => t.currency)]);
  return [...used].filter(c => c !== d.settings.baseCurrency && !d.settings.rates[c]);
}
/** Accounts to pay from: used in the forecast, unlike a house or a loan. */
export const isLiquid = (a: Account) =>
  !a.archived && ['checking', 'savings', 'cash', 'wallet', 'credit'].includes(a.type);
/** Money put into one account less what was taken out, in the main currency. */
const putInto = (d: Data, a: Account, txs: Tx[]) =>
  toBase(
    txs.reduce((n, t) => n + accountDelta(t, a.id), 0),
    a.currency,
    d.settings,
  );
/** What was kept: income less spending. For one account: what was put in less what was taken out. */
export function saved(d: Data, r: Range, accountId?: ID): number {
  const txs = d.transactions.filter(t => inRange(t, r)),
    a = d.accounts.find(x => x.id === accountId);
  if (accountId) return a ? putInto(d, a, txs) : 0;
  return sumLines(txs, 'income', d.settings) - sumLines(txs, 'expense', d.settings);
}
/**
 * Money put into investments, less what was taken out again.
 *
 * It must not count twice when someone first moves money to an investment account and then buys with it. So for an
 * investment account that gets transfers, those count. For one that never does, and for everyday accounts, what was
 * bought less what was sold counts.
 * @param txs only these are counted
 */
export function invested(d: Data, r: Range, accountId?: ID, txs = d.transactions): number {
  const kind = new Map(d.accounts.map(a => [a.id, a])),
    isInv = (id?: ID) => !!id && kind.get(id)?.type === 'investment',
    crosses = (t: Tx) => t.type === 'transfer' && isInv(t.accountId) !== isInv(t.toAccountId),
    fed = new Set(d.transactions.filter(t => crosses(t) && isInv(t.toAccountId)).map(t => t.toAccountId));
  let sum = 0;
  for (const t of txs) {
    if (!inRange(t, r)) continue;
    const base = toBase(t.amount, t.currency, d.settings);
    if (crosses(t)) {
      if (accountId && t.accountId !== accountId && t.toAccountId !== accountId) continue;
      sum += isInv(t.toAccountId) ? base : -base;
    } else if (t.type === 'investment' && t.action !== 'dividend' && !fed.has(t.accountId)) {
      if (accountId && t.accountId !== accountId) continue;
      sum += t.action === 'sell' ? -base : base;
    }
  }
  return sum;
}
