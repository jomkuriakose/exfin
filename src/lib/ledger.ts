/**
 * Balances, debts and net worth: what follows from the list of transactions.
 * @module
 */
import { ME, type Account, type Data, type Group, type ID, type Settings, type Tag, type Tx } from './types';
import {
  accountInScope,
  activitiesOf,
  groupOf,
  isBill,
  isIncome,
  jointOf,
  jointSide,
  membersOf,
  movedBy,
  partIn,
  shareCost,
  shareIncome,
  sideOf,
} from './joint';
import type { JointGroup } from './joint';
import { tagsOf } from './categories';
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
export const accountsOf = (tx: Pick<Tx, 'accountId' | 'accountSplits' | 'toAccountId' | 'shared'>): ID[] => [
  ...new Set(
    [
      tx.accountId,
      ...(tx.accountSplits ?? []).map(x => x.accountId),
      tx.toAccountId,
      ...Object.values(tx.shared?.accounts ?? {}),
    ].filter((x): x is ID => !!x),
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
  for (const [g, a] of Object.entries(tx.shared?.accounts ?? {})) if (a === id) d += movedBy(tx, g);
  return d;
}
/** Net paid-minus-owed for everyone on a shared transaction. Nobody owes anything for money put into an account. */
export function netByPerson(tx: Tx): Record<ID, number> {
  const net: Record<ID, number> = {};
  if (!isBill(tx)) return net;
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
/** Amounts of people, added up for each joint group that takes part in an activity as one. */
function bySide(of: Record<ID, number>, g: Group | undefined): Record<ID, number> {
  if (!g?.sides) return of;
  const out: Record<ID, number> = {};
  for (const [p, v] of Object.entries(of)) out[sideOf(g, p)] = (out[sideOf(g, p)] ?? 0) + v;
  return out;
}
/**
 * What each person or joint group owes me because of this transaction, without the groups whose members don't settle
 * up with each other. See {@link owedToMe}. In an activity that I take part in with a joint group, others deal with the
 * group, and the group with me.
 */
export function openDebts(tx: Tx, groups: Group[]): Record<ID, number> {
  const all = jointOf(groups),
    even = (id?: ID) => !!id && !!all.get(id)?.joint.noDebts,
    activity = tx.shared?.groupId ? groups.find(g => g.id === tx.shared!.groupId && g.sides) : undefined,
    mine = sideOf(activity, ME),
    owed = mine === ME ? bySide(owedToMe(tx), activity) : { [mine]: netByPerson(tx)[ME] ?? 0 };
  return even(tx.shared?.groupId) ? {} : Object.fromEntries(Object.entries(owed).filter(([p, v]) => v && !even(p)));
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
 * What each person owes me, one entry per group plus one for bills outside groups. A joint group is in it like a
 * person. Inside a group this follows the simplified payments, so that making those payments
 * settles the people as well as the group. In an activity that I take part in with a joint group, I owe nobody
 * anything myself: the group does, and I am even with the group or not.
 * @param all my groups, as a joint one can be in a bill that belongs to no group, or in an activity
 */
export function personDebts(txs: Tx[], all: Group[] = []): Record<ID, Debt[]> {
  const out: Record<ID, Debt[]> = {},
    joint = jointOf(all),
    withMe = new Map(all.map(g => [g.id, sideOf(g, ME)])),
    groups = new Set<ID>();
  const add = (p: ID, currency: string, amount: number, groupId?: ID) => {
    const list = (out[p] ??= []),
      hit = list.find(x => x.currency === currency && x.groupId === groupId);
    if (hit) hit.amount += amount;
    else list.push({ groupId, currency, amount });
  };
  for (const tx of txs)
    if (tx.shared) {
      if (tx.shared.groupId) {
        groups.add(tx.shared.groupId);
        const mine = withMe.get(tx.shared.groupId);
        if (mine && joint.has(mine)) groups.add(mine);
      } else
        for (const [p, v] of Object.entries(owedToMe(tx)))
          if (joint.has(p)) groups.add(p);
          else add(p, tx.currency, v);
    }
  for (const g of groups) {
    if (joint.get(g)?.joint.noDebts) continue;
    for (const [c, net] of Object.entries(groupNets(txs, g, all)))
      for (const s of simplify(net)) {
        if (s.to === ME) add(s.from, c, s.amount, g);
        else if (s.from === ME) add(s.to, c, -s.amount, g);
      }
  }
  return out;
}
/** What each person, or joint group, owes you, per currency. Negative: you owe them. */
export function personBalances(txs: Tx[], groups?: Group[]): Record<ID, ByCurrency> {
  const out: Record<ID, ByCurrency> = {};
  for (const [p, list] of Object.entries(personDebts(txs, groups))) {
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
/**
 * Who is ahead and who is behind in a group, per currency. Each currency adds up to zero.
 *
 * In an activity, a joint group that takes part as one counts for all of its people. What they owe each other is for
 * the group alone, and stands there: with what they and the group owe each other from bills that have someone from
 * outside in them.
 * @param all my groups. Without them, a joint group counts like any other.
 */
export function groupNets(txs: Tx[], groupId: ID, all: Group[] = []): Record<string, Record<ID, number>> {
  const out: Record<string, Record<ID, number>> = {},
    add = (cur: string, p: ID, v: number) => {
      const c = (out[cur] ??= {});
      c[p] = (c[p] ?? 0) + v;
    },
    g = all.find(x => x.id === groupId),
    activities = new Map(g?.joint ? activitiesOf(all, groupId).map(a => [a.id, a]) : []),
    within = (p: ID) => p === ME || !!g?.memberIds.includes(p);
  for (const tx of txs) {
    const activity = activities.get(tx.shared?.groupId ?? '');
    if (tx.shared?.groupId === groupId)
      for (const [p, v] of Object.entries(bySide(netByPerson(tx), g))) add(tx.currency, p, v);
    else if (activity) {
      // Whoever paid for the others paid for the group, and whoever got something got it from the group.
      for (const [p, v] of Object.entries(netByPerson(tx)))
        if (v && p !== groupId && sideOf(activity, p) === groupId) {
          add(tx.currency, p, v);
          add(tx.currency, groupId, -v);
        }
    } else if (g?.joint)
      for (const [from, to, v] of pairsWith(tx, groupId))
        if (within(from === groupId ? to : from)) {
          add(tx.currency, from, -v);
          add(tx.currency, to, v);
        }
  }
  return out;
}
/** Who owes a joint group, and whom it owes, because of a bill that belongs to no group. */
function pairsWith(tx: Tx, groupId: ID): [from: ID, to: ID, amount: number][] {
  const s = tx.shared;
  if (!s || s.groupId || !(groupId in s.payers || groupId in s.shares)) return [];
  return Object.entries(pairDebts(tx)).flatMap(([from, to]) =>
    Object.entries(to)
      .filter(([p]) => p === groupId || from === groupId)
      .map(([p, v]): [ID, ID, number] => [from, p, v]),
  );
}
/**
 * What people from outside owe a joint group, per currency. Negative: the group owes them. These are never combined
 * with what the members owe each other, as neither side knows of the other.
 */
export function outsideDebts(txs: Tx[], g: Pick<Group, 'id' | 'memberIds'>): Record<string, Record<ID, number>> {
  const out: Record<string, Record<ID, number>> = {};
  for (const tx of txs)
    for (const [from, to, v] of pairsWith(tx, g.id)) {
      const other = from === g.id ? to : from;
      if (other === ME || g.memberIds.includes(other)) continue;
      const c = (out[tx.currency] ??= {});
      c[other] = (c[other] ?? 0) + (from === g.id ? -v : v);
    }
  return out;
}
/** What spending and income need to know besides the transaction: the groups, and how the person looks at them. */
export type Eyes = Pick<Data, 'groups' | 'scope'>;
/**
 * My spending in the transaction's currency, with my part of what joint groups spend. Refunds are negative. With a
 * choice in `d.scope`, only what is mine alone, or all that the groups spend.
 */
export function myExpense(tx: Tx, d: Eyes): number {
  if (tx.type === 'shared' || (tx.type === 'refund' && tx.shared)) return shareCost(tx, d);
  if (d.scope?.who === 'group') return 0;
  return tx.type === 'expense' ? tx.amount : tx.type === 'refund' ? -tx.amount : 0;
}
/** The part of a transaction that counts as income. Of a joint group's income, my part. See {@link myExpense}. */
export function myIncome(tx: Tx, d: Eyes): number {
  if (!isIncome(tx)) return 0;
  if (tx.shared) return shareIncome(tx, d);
  return d.scope?.who === 'group' ? 0 : tx.amount;
}

/** One part of a transaction for reports: an amount with its tags. */
export interface Line {
  tags: ID[];
  amount: number;
}
/**
 * Spending or income broken into tagged lines, converted to the base currency. For the tags that count, see `tagsOf` in
 * `lib/categories.ts`.
 */
export function lines(tx: Tx, kind: 'expense' | 'income', d: Eyes & Pick<Data, 'settings' | 'tags'>): Line[] {
  const total = toBase(kind === 'expense' ? myExpense(tx, d) : myIncome(tx, d), tx.currency, d.settings);
  if (!total) return [];
  // How I divided it over my own tags says nothing about the whole group.
  if (!tx.tagSplits?.length || d.scope?.who === 'group') return [{ tags: tagsOf(tx, d), amount: total }];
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
export const sumLines = (
  txs: Tx[],
  kind: 'expense' | 'income',
  d: Eyes & Pick<Data, 'settings' | 'tags'>,
  match?: (l: Line) => boolean,
) => txs.reduce((a, tx) => a + lines(tx, kind, d).reduce((b, l) => b + (!match || match(l) ? l.amount : 0), 0), 0);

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
/** What an amount in an account is worth to me, in the main currency: of a joint account, my part (`partIn`). */
export const worthOf = (n: number, a: Account, d: Eyes & Pick<Data, 'settings'>) =>
  toBase(partIn(n, a, d), a.currency, d.settings);
/**
 * Net worth of accounts in base currency, with my part of joint ones. Money friends owe is tracked separately. With a
 * choice in `d.scope`, only what is mine alone, or all that the groups have.
 */
export function netWorth(d: Data, asOf?: string) {
  const b = balances(d, asOf);
  let assets = 0,
    debts = 0;
  for (const a of d.accounts) {
    const v = worthOf(b[a.id], a, d);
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
    .reduce((sum, a) => sum + worthOf(b[a.id], a, d), 0);
}
/** What each member put into the accounts of a joint group and took out, in the main currency. */
export function putIn(d: Data, g: JointGroup): { id: ID; in: number; out: number }[] {
  const all = new Map(membersOf(g).map(id => [id, { id, in: 0, out: 0 }]));
  for (const t of d.transactions)
    if ((t.type === 'transfer' || t.type === 'income') && t.shared?.groupId === g.id) {
      const { amount, currency } = jointSide(t),
        v = toBase(amount, currency, d.settings);
      for (const p of Object.keys(t.shared.payers)) if (all.has(p)) all.get(p)!.in += v;
      for (const p of Object.keys(t.shared.shares)) if (all.has(p)) all.get(p)!.out += v;
    }
  return [...all.values()].filter(x => x.in || x.out);
}
/** The accounts of a joint group, archived ones last. */
export const accountsIn = (d: Pick<Data, 'accounts' | 'groups'>, g: ID) =>
  d.accounts.filter(a => groupOf(a, d.groups)?.id === g).sort((a, b) => Number(!!a.archived) - Number(!!b.archived));
/** Currencies in use without an exchange rate. Their amounts are left out of totals. */
export function missingRates(d: Data): string[] {
  const used = new Set([
    ...d.accounts.map(a => a.currency),
    ...d.transactions.map(t => t.currency),
    ...[...jointOf(d.groups).values()].flatMap(g => (g.archived ? [] : (g.joint.budgets ?? []).map(b => b.currency))),
  ]);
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
/**
 * What was kept: income less spending. For one account: what was put in less what was taken out. A joint group keeps
 * what its accounts gained, as most of what it gets is put in by its members, and that is no income.
 */
export function saved(d: Data, r: Range, accountId?: ID): number {
  const txs = d.transactions.filter(t => inRange(t, r)),
    a = d.accounts.find(x => x.id === accountId);
  if (accountId) return a ? putInto(d, a, txs) : 0;
  if (d.scope?.who === 'group') {
    // What the group buys as an investment it still has.
    const kept = txs.filter(t => t.type !== 'investment' || isIncome(t));
    return d.accounts.reduce((n, x) => n + (accountInScope(x, d) ? putInto(d, x, kept) : 0), 0);
  }
  return sumLines(txs, 'income', d) - sumLines(txs, 'expense', d);
}
/**
 * Money put into investments, less what was taken out again.
 *
 * It must not count twice when someone first moves money to an investment account and then buys with it. So for an
 * investment account that gets transfers, those count. For one that never does, and for everyday accounts, what was
 * bought less what was sold counts.
 *
 * Of what goes into a joint account, my part counts, whoever put it in. With a choice in `d.scope`, only what is mine
 * alone, or all that the groups invest.
 * @param txs only these are counted
 */
export function invested(d: Data, r: Range, accountId?: ID, txs = d.transactions): number {
  const all = new Map(d.accounts.map(a => [a.id, a])),
    isInv = (id?: ID) => !!id && all.get(id)?.type === 'investment',
    /** What counts of an amount that was put into an account, or came out of it. */
    counts = (n: number, id?: ID) => {
      const a = all.get(id ?? '');
      return a ? partIn(n, a, d) : d.scope?.who === 'group' ? 0 : n;
    },
    crosses = (t: Tx) => t.type === 'transfer' && isInv(t.accountId) !== isInv(t.toAccountId),
    fed = new Set(d.transactions.filter(t => crosses(t) && isInv(t.toAccountId)).map(t => t.toAccountId));
  let sum = 0;
  for (const t of txs) {
    if (!inRange(t, r)) continue;
    const base = toBase(t.amount, t.currency, d.settings);
    if (crosses(t)) {
      if (accountId && t.accountId !== accountId && t.toAccountId !== accountId) continue;
      sum += isInv(t.toAccountId) ? counts(base, t.toAccountId) : -counts(base, t.accountId);
    } else if (t.type === 'investment' && t.action !== 'dividend' && !fed.has(t.accountId)) {
      if (accountId && t.accountId !== accountId) continue;
      sum += (t.action === 'sell' ? -1 : 1) * counts(base, t.accountId);
    }
  }
  return sum;
}
