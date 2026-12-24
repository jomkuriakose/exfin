/**
 * What the Notifications page says: who changed which transaction, and how. Words only: `data/note.ts` keeps them.
 * @module
 */
import { fmtDate } from './dates';
import { tagPath } from './ledger';
import { fmt } from './money';
import type { BillContent, Content, GroupContent } from './sharing';
import { ME, type Data, type ID, type Tx } from './types';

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
    part = (t: Tx) => (t.shared ? fmt(t.shared.shares[ME] ?? 0, t.currency) : ''),
    kind = (t: Tx) => t.type.replace(/^./, c => c.toUpperCase());
  return [
    ...change('Type', kind(a), kind(b)),
    ...common(a, b),
    ...change('Account', from(a), from(b)),
    ...change('To account', account(a.toAccountId), account(b.toAccountId)),
    ...change('Tags', tags(a), tags(b)),
    ...change('Status', a.status, b.status),
    ...change('Your part', part(a), part(b)),
    ...(a.shared && b.shared && JSON.stringify(a.shared.payers) !== JSON.stringify(b.shared.payers)
      ? ['Who paid was changed.']
      : []),
    ...(a.shared && b.shared && people(a.shared.shares) !== people(b.shared.shares)
      ? ['Who shares it was changed.']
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
function forMe(c: BillContent, me: ID): string {
  if (!(me in c.payers) && !(me in c.shares)) return 'You have no part in it.';
  const net = (c.payers[me] ?? 0) - (c.shares[me] ?? 0);
  return net ? `${net > 0 ? 'You get back' : 'You owe'} ${fmt(Math.abs(net), c.currency)}.` : 'You owe nothing for it.';
}
/** A version of something shared, for {@link friendNotice}. */
export interface Shown {
  t: 'bill' | 'group';
  x: ID;
  gone?: boolean;
  c: Content;
}
/**
 * The words for what a friend did to a bill or a group.
 * @param who the friend's name
 * @param me my account ID, which bills name me by
 * @returns nothing if a person would not see a difference
 */
export function friendNotice(
  a: Shown | undefined,
  b: Shown,
  who: string,
  me: ID,
): Pick<Notice, 'text' | 'more' | 'to'> | undefined {
  const old = a && !a.gone ? a : undefined;
  if (b.t === 'group') {
    const c = b.c as GroupContent,
      was = old?.c as GroupContent | undefined,
      to = `shared/${b.x}`;
    if (b.gone) return;
    if (!was) return { text: `${who} shared ${c.name} with you.`, to };
    const more = [
      ...change('Name', was.name, c.name),
      ...([...was.members].sort().join() !== [...c.members].sort().join() ? ['Who is in it was changed.'] : []),
      ...(JSON.stringify(was.trip) !== JSON.stringify(c.trip) ? ['Its dates or budget were changed.'] : []),
    ];
    return more.length ? { text: `${who} changed ${c.name}.`, more, to } : undefined;
  }
  const c = b.c as BillContent,
    was = old?.c as BillContent | undefined,
    name = title(c.description),
    to = `transactions?tx=${b.x}`;
  if (b.gone) return was && { text: `${who} deleted ${name}, ${money(c)}.`, to: 'shared' };
  if (!was) {
    const text =
      a && !old
        ? `${who} brought back ${name}, ${money(c)}.`
        : c.type === 'settlement'
          ? `${who} recorded a payment of ${money(c)}.`
          : `${who} added ${name}, ${money(c)}.`;
    return { text, more: [fmtDate(c.date), forMe(c, me)], to };
  }
  const part = (x: BillContent) => (me in x.shares ? fmt(x.shares[me], x.currency) : ''),
    more = [
      ...common(was, c),
      ...change('Your part', part(was), part(c)),
      ...(JSON.stringify(was.payers) !== JSON.stringify(c.payers) && was.amount === c.amount
        ? ['Who paid was changed.']
        : []),
      ...(people(was.shares) !== people(c.shares) ? ['Who shares it was changed.'] : []),
    ];
  return more.length ? { text: `${who} changed ${name}.`, more: [...more, forMe(c, me)], to } : undefined;
}
