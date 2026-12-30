/**
 * What the Notifications page says: who changed which transaction, and how. Words only: `data/note.ts` keeps them.
 * @module
 */
import { fmtDate, freqLabel } from './dates';
import { categoryIn } from './categories';
import { HOLDING_KINDS } from './invest';
import { divide, isBill, jointOf } from './joint';
import { tagPath } from './ledger';
import { fmt } from './money';
import type {
  AccountContent,
  BillContent,
  Content,
  GroupContent,
  HoldingContent,
  RepeatContent,
  SharedKind,
} from './sharing';
import {
  ME,
  type Account,
  type Data,
  type Group,
  type ID,
  type Joint,
  type JointBudget,
  type Shared,
  type Sides,
  type Tx,
} from './types';

/** friend: someone else changed something. mine: I did. The others are made by ExFin itself. */
export type NoticeKind = 'friend' | 'mine' | 'repeat' | 'pay' | 'budget' | 'app';
/** One line of the Notifications page. It stays on this device. */
export interface Notice {
  id: ID;
  at: number;
  kind: NoticeKind;
  text: string;
  /** What changed, a line for each. */
  more?: string[];
  /** The page it is about. */
  to?: string;
  /** Cleared by the person. Kept, so that the same reminder does not come back. */
  hidden?: boolean;
}
/** Whether it counts as new until it is seen. My own changes don't. */
export const isNews = (n: Notice) => n.kind !== 'mine' && !n.hidden;

/** What the words need of the data. */
export type Names = Pick<Data, 'accounts' | 'tags' | 'people' | 'groups'>;
const title = (s: string) => s.trim() || 'a transaction without a description';
const money = (x: { amount: number; currency: string }) => fmt(x.amount, x.currency);
const change = (what: string, a: string, b: string) => (a === b ? [] : [`${what}: ${a || 'none'} → ${b || 'none'}`]);
const people = (r: Record<ID, number>) => Object.keys(r).sort().join();
/** What a bill is for, as my joint groups call it. */
const category = (s: Pick<Shared, 'payers' | 'shares' | 'categories'> | undefined, groups: Group[]) =>
  [...jointOf(groups).values()]
    .map(g => categoryIn({ shared: s as Shared }, g)?.name)
    .filter(Boolean)
    .join(', ');
const sides = (s: Pick<BillContent, 'payers' | 'shares'>) => `${people(s.payers)}/${people(s.shares)}`;

interface Common {
  date: string;
  description: string;
  amount: number;
  currency: string;
}
const common = (a: Common, b: Common) => [
  ...change('Amount', money(a), money(b)),
  ...change('Description', a.description.trim(), b.description.trim()),
  ...change('Date', fmtDate(a.date), fmtDate(b.date)),
];
/** What differs between two versions of my own transaction, a line for each. Empty if nothing a person would see. */
export function txChanges(a: Tx, b: Tx, d: Names): string[] {
  const account = (id?: ID) => d.accounts.find(x => x.id === id)?.name ?? '',
    from = (t: Tx) =>
      t.accountSplits?.map(x => `${account(x.accountId) || 'No account'} ${fmt(x.amount, t.currency)}`).join(', ') ??
      account(t.accountId),
    tags = (t: Tx) =>
      (
        t.tagSplits?.map(x => `${tagPath(d.tags, x.tagId)} ${fmt(x.amount, t.currency)}`) ??
        t.tags.map(x => tagPath(d.tags, x))
      )
        .sort()
        .join(', '),
    joint = (t: Tx) =>
      Object.values(t.shared?.accounts ?? {})
        .map(account)
        .filter(Boolean)
        .join(', '),
    bills = isBill(a) && isBill(b),
    part = (t: Tx) => (t.shared && isBill(t) ? fmt(t.shared.shares[ME] ?? 0, t.currency) : ''),
    kind = (t: Tx) => t.type.replace(/^./, c => c.toUpperCase());
  return [
    ...change('Type', kind(a), kind(b)),
    ...common(a, b),
    ...change('Account', from(a), from(b)),
    ...change('To account', account(a.toAccountId), account(b.toAccountId)),
    ...change('Joint account', joint(a), joint(b)),
    ...change('Category', category(a.shared, d.groups), category(b.shared, d.groups)),
    ...change('Tags', tags(a), tags(b)),
    ...change('Status', a.status, b.status),
    ...change('Your part', part(a), part(b)),
    ...(bills && JSON.stringify(a.shared?.payers) !== JSON.stringify(b.shared?.payers)
      ? ['Who paid was changed.']
      : []),
    ...(bills && people(a.shared?.shares ?? {}) !== people(b.shared?.shares ?? {})
      ? ['Who shares it was changed.']
      : []),
    ...(!bills && a.type === b.type && a.shared && b.shared && sides(a.shared) !== sides(b.shared)
      ? ['Who put it in or took it out was changed.']
      : []),
    ...((a.memo ?? '') !== (b.memo ?? '') ? ['The note was changed.'] : []),
    ...(a.attachmentId !== b.attachmentId ? ['The receipt was changed.'] : []),
  ];
}
/**
 * The words for a change of my own.
 * @returns nothing if a person would not see a difference
 */
export function ownNotice(
  a: Tx | undefined,
  b: Tx | undefined,
  d: Names,
  elsewhere = false,
): Pick<Notice, 'text' | 'more' | 'to'> | undefined {
  const t = b ?? a;
  if (!t) return;
  const on = elsewhere ? ' on another device' : '',
    name = title(t.description);
  if (!b) return { text: `You deleted ${name}, ${money(t)}${on}.` };
  const to = `transactions?tx=${t.id}`;
  if (!a) return { text: `You added ${name}, ${money(t)}${on}.`, more: [fmtDate(t.date)], to };
  const more = txChanges(a, b, d);
  return more.length ? { text: `You changed ${name}${on}.`, more, to } : undefined;
}
/** What a bill means for me. */
function forMe(c: BillContent, me: ID, groups: Group[], accounts: Account[]): string {
  if (!isBill(c)) {
    const called = (id?: ID) => accounts.find(a => a.id === id)?.name,
      from = called(Object.values(c.accounts ?? {})[0]),
      to = called(c.to),
      g = jointOf(groups).get(Object.keys(c.shares)[0]);
    if (c.type === 'transfer')
      return from && to ? `From ${from} to ${to}.` : from ? `Out of ${from}.` : `Into ${to ?? 'a joint account'}.`;
    if (c.action === 'buy') return `Bought from ${from ?? 'a joint account'}.`;
    if (c.action === 'sell') return `Sold. The money came into ${from ?? 'a joint account'}.`;
    return `Into ${from ?? 'a joint account'}.${g ? ` Your part is ${fmt(divide(c.amount, g)[ME], c.currency)}.` : ''}`;
  }
  const g = [...jointOf(groups).values()].find(x => x.id in c.shares);
  if (g && c.type === 'shared') {
    const all = c.shares[g.id],
      mine = divide(all, g)[ME] + (c.shares[me] ?? 0);
    return `${fmt(all, c.currency)} of it is for ${g.name}. Your part is ${fmt(mine, c.currency)}.`;
  }
  if (!(me in c.payers) && !(me in c.shares)) return 'You have no part in it.';
  const net = (c.payers[me] ?? 0) - (c.shares[me] ?? 0);
  return net ? `${net > 0 ? 'You get back' : 'You owe'} ${fmt(Math.abs(net), c.currency)}.` : 'You owe nothing for it.';
}
/** What changed in the categories and budgets of a joint group, a line for each. */
function planChanges(a: Joint, b: Joint): string[] {
  const names = (j: Joint) => new Map(j.categories?.map(c => [c.id, c.name])),
    [before, after] = [names(a), names(b)],
    has = (j: Joint, x: JointBudget) => j.budgets?.find(y => y.id === x.id),
    called = (x: JointBudget) =>
      `${x.kind === 'expense' ? 'Budget' : 'Target'} ${
        x.tagId
          ? (after.get(x.tagId) ?? before.get(x.tagId) ?? '')
          : { expense: 'for all spending', income: 'for all income', saving: 'for saving', invest: 'for investing' }[
              x.kind
            ]
      }`.trim(),
    much = (x: JointBudget) => `${fmt(x.amount, x.currency)} per ${x.period}`;
  return [
    ...(b.budgets ?? []).flatMap(x => {
      const was = has(a, x);
      return was ? change(called(x), much(was), much(x)) : [`${called(x)} is new: ${much(x)}.`];
    }),
    ...(a.budgets ?? []).filter(x => !has(b, x)).map(x => `${called(x)} was deleted.`),
    ...[...after].flatMap(([id, n]) =>
      before.has(id) ? change('Category', before.get(id)!, n) : [`${n} is a new category.`],
    ),
    ...[...before].filter(([id]) => !after.has(id)).map(([, n]) => `The category ${n} was deleted.`),
  ];
}
/** What a bill is called where it has no description. */
const KIND: Partial<Record<BillContent['type'], string>> = {
  transfer: 'a transfer',
  income: 'an income',
  refund: 'a refund',
  investment: 'an investment',
};
const ACTION = { buy: 'Buy', sell: 'Sell', dividend: 'Dividend' };
/** What differs between two versions of a bill, a line for each. */
function billChanges(was: BillContent, c: BillContent, me: ID, groups: Group[]): string[] {
  const part = (x: BillContent) => (me in x.shares ? fmt(x.shares[me], x.currency) : ''),
    through = (x: BillContent) => JSON.stringify([x.accounts ?? {}, x.to]);
  return [
    ...common(was, c),
    ...(was.action && c.action ? change('Action', ACTION[was.action], ACTION[c.action]) : []),
    ...(KIND[c.type]
      ? sides(was) !== sides(c)
        ? ['Who put it in or took it out was changed.']
        : []
      : [
          ...change('Your part', part(was), part(c)),
          ...(JSON.stringify(was.payers) !== JSON.stringify(c.payers) && was.amount === c.amount
            ? ['Who paid was changed.']
            : []),
          ...(people(was.shares) !== people(c.shares) ? ['Who shares it was changed.'] : []),
        ]),
    ...(through(was) !== through(c) ? ['The joint account was changed.'] : []),
    // An older version of ExFin leaves it out, which is no change.
    ...(c.categories ? change('Category', category(was, groups), category(c, groups)) : []),
  ];
}
/** A version of something shared, for {@link friendNotice}. */
export interface Shown {
  t: SharedKind;
  x: ID;
  gone?: boolean;
  c: Content;
}
/** The words for a change to who takes part in an activity as one. */
function sidesChange(was: Sides | undefined, now: Sides | undefined): string[] {
  if (!now) return []; // an older version of ExFin leaves it out, which is no change
  const list = (s?: Sides) =>
    Object.entries(s?.of ?? {})
      .map(String)
      .sort()
      .join();
  return [
    ...(list(was) !== list(now) ? ['Who takes part as one was changed.'] : []),
    ...(!!was?.heads !== !!now.heads
      ? [
          now.heads
            ? 'New bills are split by the number of people now.'
            : 'New bills are split equally between the names now, and a group counts as one.',
        ]
      : []),
  ];
}
/**
 * The words for what a friend did to a bill or a group.
 * @param who the friend's name
 * @param me my account ID, which bills name me by
 * @param groups my groups, as a joint one can be in the bill
 * @param accounts my accounts, for the names of the joint ones
 * @returns nothing if a person would not see a difference
 */
export function friendNotice(
  a: Shown | undefined,
  b: Shown,
  who: string,
  me: ID,
  groups: Group[] = [],
  accounts: Account[] = [],
): Pick<Notice, 'text' | 'more' | 'to'> | undefined {
  const old = a && !a.gone ? a : undefined;
  if (b.t === 'group') {
    const c = b.c as GroupContent,
      was = old?.c as GroupContent | undefined,
      rules = (j: Joint) => [j.parts, j.noDebts],
      to = `shared/${b.x}`;
    if (b.gone) return;
    if (!was) return { text: `${who} shared ${c.name} with you.`, to };
    const more = [
      ...change('Name', was.name, c.name),
      ...([...was.members].sort().join() !== [...c.members].sort().join() ? ['Who is in it was changed.'] : []),
      ...(JSON.stringify(was.trip) !== JSON.stringify(c.trip) ? ['Its dates or budget were changed.'] : []),
      ...sidesChange(was.sides, c.sides),
      ...(c.joint && !was.joint
        ? ['It is a joint group now, and can pay and share like a person.']
        : c.joint && JSON.stringify(rules(was.joint!)) !== JSON.stringify(rules(c.joint))
          ? ['Everyone’s part, or who owes whom, was changed.']
          : []),
      ...(c.joint ? planChanges(was.joint ?? {}, c.joint) : []),
    ];
    return more.length ? { text: `${who} changed ${c.name}.`, more, to } : undefined;
  }
  if (b.t === 'account') {
    const c = b.c as AccountContent,
      was = old?.c as AccountContent | undefined,
      to = `accounts/${b.x}`;
    if (b.gone) return was && { text: `${who} deleted the joint account ${c.name}.`, to: 'accounts' };
    if (!was) return { text: `${who} added the joint account ${c.name}.`, to };
    const start = (x: AccountContent) => fmt(x.openingBalance, x.currency),
      more = [
        ...change('Name', was.name, c.name),
        ...change('Balance at the start', start(was), start(c)),
        ...(!was.archived !== !c.archived ? [c.archived ? 'It was archived.' : 'It is in use again.'] : []),
      ];
    return more.length ? { text: `${who} changed the joint account ${c.name}.`, more, to } : undefined;
  }
  if (b.t === 'holding') {
    const c = b.c as HoldingContent,
      was = old?.c as HoldingContent | undefined,
      account = (id: ID) => accounts.find(x => x.id === id),
      place = account(c.account)?.name ?? 'a joint account',
      amount = (n: number) => fmt(n, account(c.account)?.currency ?? ''),
      to = `accounts/${c.account}`;
    if (!account(c.account)) return;
    if (b.gone) return was && { text: `${who} deleted the holding ${c.symbol} in ${place}.`, to };
    if (!was)
      return {
        text: `${who} added the holding ${c.symbol} in ${place}.`,
        more: [`${c.quantity} × ${amount(c.price)}`, `Paid in all: ${amount(c.cost)}`],
        to,
      };
    // A new price is no news. Those who look at it see its day.
    const more = [
      ...change('Name', was.symbol, c.symbol),
      ...change('Kind', HOLDING_KINDS[was.kind], HOLDING_KINDS[c.kind]),
      ...change('Account', account(was.account)?.name ?? '', place),
      ...change('Quantity', String(was.quantity), String(c.quantity)),
      ...change('Paid in all', amount(was.cost), amount(c.cost)),
      ...change('Bought on', was.bought ? fmtDate(was.bought) : '', c.bought ? fmtDate(c.bought) : ''),
    ];
    return more.length ? { text: `${who} changed the holding ${c.symbol} in ${place}.`, more, to } : undefined;
  }
  if (b.t === 'repeat') {
    const c = b.c as RepeatContent,
      was = old?.c as RepeatContent | undefined,
      name = c.bill.description.trim() || KIND[c.bill.type] || title(''),
      often = (x: RepeatContent) => freqLabel(x.freq).toLowerCase(),
      to = 'recurring';
    if (b.gone) return was && { text: `${who} stopped the repeating payment ${name}.`, to };
    if (!was)
      return {
        text: `${who} added a repeating payment: ${name}, ${money(c.bill)} ${often(c)}.`,
        more: [`From ${fmtDate(c.bill.date)}`, forMe(c.bill, me, groups, accounts)],
        to,
      };
    // That the next one was added is told by the bill itself.
    const more = [
      ...billChanges(was.bill, c.bill, me, groups).map(x => x.replace(/^Date:/, 'First date:')),
      ...change('How often', often(was), often(c)),
      ...change('Until', was.until ? fmtDate(was.until) : '', c.until ? fmtDate(c.until) : ''),
      ...(was.autoAdd !== c.autoAdd
        ? [c.autoAdd ? 'ExFin adds it by itself now.' : 'ExFin asks before it adds it now.']
        : []),
    ];
    return more.length ? { text: `${who} changed the repeating payment ${name}.`, more, to } : undefined;
  }
  const c = b.c as BillContent,
    was = old?.c as BillContent | undefined,
    kind = KIND[c.type],
    name = c.description.trim() || kind || title(''),
    to = `transactions?tx=${b.x}`;
  if (b.gone) return was && { text: `${who} deleted ${name}, ${money(c)}.`, to: 'shared' };
  if (!was) {
    const text =
      a && !old
        ? `${who} brought back ${name}, ${money(c)}.`
        : c.type === 'settlement'
          ? `${who} recorded a payment of ${money(c)}.`
          : `${who} added ${name}, ${money(c)}.`;
    return { text, more: [fmtDate(c.date), forMe(c, me, groups, accounts)], to };
  }
  const more = billChanges(was, c, me, groups);
  return more.length
    ? { text: `${who} changed ${name}.`, more: [...more, forMe(c, me, groups, accounts)], to }
    : undefined;
}
