/**
 * Rules for bills shared with friends who use ExFin. Calculations only: no storage, no network.
 *
 * A bill has a shared part (Content), the same for everyone in it, and a private part that stays in your own
 * record: accounts, tags, status, note, link and receipt. In the shared part people go by their account's ID,
 * or by a record ID if they have no account, so that "me" never leaves this device.
 *
 * Members of a joint group also share its accounts, what those hold in investments, and every transaction that goes
 * through one. Of a transfer from an account of your own they see that you put the money in, and never from where. The
 * group's categories and budgets are part of the group itself. In a bill, a category is only an ID, so that a friend from outside learns nothing from it.
 * A repeating payment of the group is shared as the bill that comes from it, with how often it comes.
 * @module
 */
import { addDays, daysBetween, isFreq, perYear, today } from './dates';
import { isBill, jointOf, jointSide, membersOf, rightAccounts } from './joint';
import { moved } from './ledger';
import { distribute } from './split';
import {
  ME,
  type Account,
  type AccountType,
  type Data,
  type Freq,
  type Group,
  type Holding,
  type HoldingKind,
  type ID,
  type Joint,
  type Person,
  type Recurring,
  type Sides,
  type SplitItem,
  type SplitMode,
  type Tx,
  type Trip,
} from './types';

/** What friends see of a bill. People are named by their account ID. Your account, tags and notes are never in it. */
export interface BillContent {
  /** The last four only within a joint group, for money that goes through one of its accounts. */
  type: 'shared' | 'loan' | 'settlement' | 'transfer' | 'income' | 'refund' | 'investment';
  /** What was done with an investment. */
  action?: Tx['action'];
  date: string;
  description: string;
  amount: number;
  currency: string;
  payers: Record<ID, number>;
  shares: Record<ID, number>;
  mode: SplitMode;
  inputs?: Record<ID, number>;
  items?: SplitItem[];
  /**
   * The joint account the money of each joint group left, or came into. Only an ID: what it is called and holds is
   * known to the members alone. Missing: not said, such as by an older version of ExFin.
   */
  accounts?: Record<ID, ID>;
  /** What it was for, for each joint group in it. An ID of a category, which is known to the members alone. */
  categories?: Record<ID, ID>;
  /** Of a transfer: the joint account the money arrived in. */
  to?: ID;
  /** What arrived there, if both accounts are joint ones with different currencies. */
  toAmount?: number;
}
/** What the members of a joint group see of one of its accounts: everything. */
export interface AccountContent {
  name: string;
  type: AccountType;
  currency: string;
  openingBalance: number;
  creditLimit?: number;
  apy?: number;
  lowAlert?: number;
  archived?: boolean;
  order: number;
}
/** What the members of a joint group see of something that one of its accounts holds: everything. */
export interface HoldingContent {
  account: ID;
  symbol: string;
  kind: HoldingKind;
  quantity: number;
  price: number;
  cost: number;
  bought?: string;
  priced?: string;
}
/** What the members of a joint group see of one of its repeating payments. */
export interface RepeatContent {
  /** Each bill that comes from it. Its date is the first day. */
  bill: BillContent;
  freq: Freq;
  until?: string;
  autoAdd: boolean;
  /** The last day that anyone in the group added or skipped. */
  doneThrough?: string;
}
/** What friends see of a group. */
export interface GroupContent {
  name: string;
  members: ID[];
  /** Missing for a group that is no activity, and from versions of ExFin that don't know activities. */
  trip?: Trip;
  /** Missing for a simple group, and from versions of ExFin that don't know joint ones. */
  joint?: Joint;
  /** Which joint groups take part in an activity as one. Missing from versions of ExFin that don't know that. */
  sides?: Sides;
}
/** What can be shared: a bill, a group, or an account, a holding or a repeating payment of a joint group. */
export type Content = BillContent | GroupContent | AccountContent | HoldingContent | RepeatContent;
/** The kinds of shared records. */
export type SharedKind = 'bill' | 'group' | 'account' | 'holding' | 'repeat';
/** A set of people who see the same bills, with its own key. `group` is set when it belongs to a group. */
export interface Space {
  id: ID;
  /** The first key. It also makes the names records have on the server, so those never change. */
  key: string;
  /** Newer keys, oldest first. Everything new is locked with the last one. */
  keys?: string[];
  users: ID[];
  group?: ID;
  /** A lost device knows these keys, so I have to make a new one. */
  renew?: boolean;
}
/** My own pair of keys. After a lost device there is a new one; the old ones only open what was already sent. */
export interface Self {
  id: ID;
  at: number;
  pub: string;
  priv: string;
}
/** A friend who accepted an invitation, or one still open (`secret` is what its link holds). */
export interface Link {
  id: ID;
  person: ID;
  key: string;
  secret?: string;
  email?: string;
  until?: number;
  /** Of an open invitation: whether a friend without an account has to be approved first. Absent where nobody has to. */
  asksFirst?: boolean;
  /** The friend's public key, newest first. */
  pubs?: string[];
  /** An invitation I am accepting, until the server has confirmed it. */
  from?: { user: ID; name: string };
}
/** One version of something shared: who made it, and when. */
export interface Version<C = Content> {
  by: ID;
  at: number;
  c: C;
}
/** The latest shared version this device knows of. `n` only ever grows, so old versions can be told apart. */
export interface Mirror<C = Content> extends Version<C> {
  id: string;
  s: ID;
  t: SharedKind;
  x: ID;
  r: number;
  n: number;
  gone?: boolean;
  /** Names for IDs. `o`: the ID used before the person had an account. `g`: it is a joint group, not a person. */
  names: Record<ID, { n: string; o?: ID; g?: true }>;
  h: Version<C>[];
  /** The server holds something older or unreadable: send this one again. */
  redo?: boolean;
}
/** The local ID for the server's copy of a shared record. */
export const mirrorId = (s: ID, t: string, x: ID) => `${s}/${t}/${x}`;

const sorted = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(sorted)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.entries(v)
            .filter(([, x]) => x !== undefined)
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([k, x]) => [k, sorted(x)]),
        )
      : v;
/** Whether two values are equal, whatever the order of their fields. */
export const same = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

/* ---------- Who is who ---------- */
/** Turns this device's IDs for people into account IDs, for sending. */
export const idOut =
  (me: ID, people: Person[]) =>
  (p: ID): ID =>
    p === ME ? me : (people.find(x => x.id === p)?.user ?? p);
/** Turns account IDs into this device's IDs for people. */
export const idIn =
  (me: ID, people: Person[]) =>
  (u: ID): ID =>
    u === me ? ME : (people.find(x => x.user === u)?.id ?? u);
type Map1 = (id: ID) => ID;
const mapKeys = (o: Record<ID, number>, f: Map1) => {
  const out: Record<ID, number> = {};
  for (const [k, v] of Object.entries(o)) out[f(k)] = (out[f(k)] ?? 0) + v;
  return out;
};

const KINDS = ['shared', 'loan', 'settlement'],
  /** Only through a joint account. */
  WITHIN = ['transfer', 'income', 'refund', 'investment'];
/** Whether this kind of transaction can be shared. */
export const canShare = (t: Tx) =>
  !!t.shared && (KINDS.includes(t.type) || (WITHIN.includes(t.type) && !!t.shared.groupId));
/** Everyone who paid or shares in a bill. */
export const peopleIn = (c: { payers: Record<ID, number>; shares: Record<ID, number> }) => [
  ...new Set([...Object.keys(c.payers), ...Object.keys(c.shares)]),
];
/** The part of a transaction that friends see. */
export function billOut(t: Tx, out: Map1): BillContent {
  if (!isBill(t)) return throughOut(t, out);
  const s = t.shared!,
    inBill = new Set(peopleIn(s)),
    inputs = Object.fromEntries(Object.entries(s.inputs ?? {}).filter(([p]) => inBill.has(p)));
  return {
    type: t.type as BillContent['type'],
    date: t.date,
    description: t.description,
    amount: t.amount,
    currency: t.currency,
    payers: mapKeys(s.payers, out),
    shares: mapKeys(s.shares, out),
    mode: s.mode,
    inputs: Object.keys(inputs).length ? mapKeys(inputs, out) : undefined,
    items: s.items?.length
      ? s.items.map(i => ({
          name: i.name,
          amount: i.amount,
          people: [...new Set(i.people.filter(p => inBill.has(p)).map(out))],
        }))
      : undefined,
    accounts: s.accounts,
    categories: s.categories,
  };
}
/**
 * What was done with an investment. Where it does not say, the money came in, as in `moved`. Of anything else, nothing:
 * a transaction that was an investment before may still say it.
 */
const actionOf = (t: Pick<Tx, 'type' | 'action'>) => (t.type === 'investment' ? (t.action ?? 'sell') : undefined);
/** The same for money that goes through a joint account: only that side of it. */
function throughOut(t: Tx, out: Map1): BillContent {
  const s = t.shared!,
    g = s.groupId!,
    { amount, currency } = jointSide(t),
    all = (o: Record<ID, number>) => Object.fromEntries(Object.keys(o).map(p => [out(p), amount])),
    from = t.type !== 'transfer' || g in s.payers ? t.accountId : undefined,
    to = t.type === 'transfer' && g in s.shares ? t.toAccountId : undefined;
  return {
    type: t.type as BillContent['type'],
    action: actionOf(t),
    date: t.date,
    description: t.description,
    amount,
    currency,
    payers: all(s.payers),
    shares: all(s.shares),
    mode: 'equal',
    accounts: from ? { [g]: from } : {},
    categories: s.categories,
    to,
    toAmount: from && to && t.toAmount !== amount ? t.toAmount : undefined,
  };
}
/** The part of a joint account that the members of its group see: all of it. */
export const accountOut = (a: Account): AccountContent => ({
  name: a.name,
  type: a.type,
  currency: a.currency,
  openingBalance: a.openingBalance,
  creditLimit: a.creditLimit,
  apy: a.apy,
  lowAlert: a.lowAlert,
  archived: a.archived || undefined,
  order: a.order,
});
/** The part of a holding that the members of its joint group see: all of it. */
export const holdingOut = (h: Holding): HoldingContent => ({
  account: h.accountId,
  symbol: h.symbol,
  kind: h.kind,
  quantity: h.quantity,
  price: h.price,
  cost: h.cost,
  bought: h.bought || undefined,
  priced: h.priced || undefined,
});
/** Whether two versions of a holding differ only in the price. */
export const sameHolding = (a: HoldingContent, b: HoldingContent) =>
  same({ ...a, price: 0, priced: undefined }, { ...b, price: 0, priced: undefined });
const asTx = ({ id, template, startDate }: Recurring): Tx => ({ ...template, id, date: startDate, createdAt: 0 });
/** Whether a repeating payment can be shared, as the bills that come from it. */
export const canRepeat = (r: Recurring) => canShare(asTx(r));
/** The part of a repeating payment that the members of its joint group see. */
export const repeatOut = (r: Recurring, out: Map1): RepeatContent => ({
  bill: billOut(asTx(r), out),
  freq: r.freq,
  until: r.until || undefined,
  autoAdd: r.autoAdd,
  doneThrough: r.doneThrough,
});
/** Whether two versions of a repeating payment differ only in how far it has been added. */
export const sameRepeat = (a: RepeatContent, b: RepeatContent) =>
  same({ ...a, doneThrough: undefined }, { ...b, doneThrough: undefined });
/** The part of a group that friends see. */
export const groupOut = (g: Group, out: Map1): GroupContent => ({
  name: g.name,
  members: [ME, ...g.memberIds].map(out).sort(),
  trip: g.trip && tidyTrip(g.trip),
  joint: g.joint && mapJoint(g.joint, out),
  sides: g.sides && mapSides(g.sides, out),
});
/** Who takes part in an activity with which joint group, with other IDs for the people. */
export const mapSides = (s: Sides, f: Map1): Sides => ({
  of: Object.fromEntries(Object.entries(s.of).map(([p, side]) => [f(p), side])),
  ...(s.heads && { heads: true }),
});
/** The same without anyone who is not in the activity any more, and without groups that are not in it. */
export const tidySides = (s: Sides, members: ID[]): Sides => ({
  of: Object.fromEntries(
    Object.entries(s.of).filter(([p, side]) => members.includes(p) && members.includes(side) && !(side in s.of)),
  ),
  ...(s.heads && { heads: true }),
});
/**
 * What makes a group a joint one, with other IDs for its members, and only with the fields that ExFin knows. Everyone's
 * part keeps its place.
 */
export const mapJoint = (j: Joint, f: Map1): Joint => ({
  ...(j.parts && { parts: mapKeys(j.parts, f) }),
  ...(j.noDebts && { noDebts: true }),
  ...(j.categories?.length && { categories: j.categories.map(c => ({ id: c.id, name: c.name, icon: c.icon })) }),
  ...(j.budgets?.length && {
    budgets: j.budgets.map(b => ({
      id: b.id,
      kind: b.kind,
      tagId: b.tagId,
      accountId: b.accountId,
      period: b.period,
      amount: b.amount,
      currency: b.currency,
      rollover: b.rollover,
      startDate: b.startDate,
      starts: b.starts,
    })),
  }),
});
/** Puts a friend's version into your record. Everything private stays as it was. */
export function billIn(
  old: Tx | undefined,
  id: ID,
  c: BillContent,
  toMe: Map1,
  groupId: ID | undefined,
  at: number,
  accounts: Data['accounts'],
): Tx {
  if (!isBill(c)) return throughIn(old, id, c, toMe, groupId!, at);
  const t: Tx = {
    ...(old ?? { id, tags: [], status: 'cleared', createdAt: at }),
    type: c.type,
    date: c.date,
    description: c.description,
    amount: c.amount,
    currency: c.currency,
    shared: {
      payers: mapKeys(c.payers, toMe),
      shares: mapKeys(c.shares, toMe),
      mode: c.mode,
      inputs: c.inputs && mapKeys(c.inputs, toMe),
      items: c.items?.map(i => ({ ...i, people: i.people.map(toMe) })),
      groupId,
      categories: c.categories,
    },
  };
  if (c.accounts)
    t.shared!.accounts = rightAccounts({ ...t, shared: { ...t.shared!, accounts: c.accounts } }, accounts);
  if (old && !isBill(old)) {
    // It went through a joint account before. That one is said above now.
    for (const k of ['accountId', 'toAccountId', 'toAmount', 'action'] as const) delete t[k];
  }
  if (t.tagSplits && old && old.amount !== t.amount) {
    const parts = distribute(
      t.amount,
      t.tagSplits.map(x => x.amount),
    );
    t.tagSplits = t.tagSplits.map((x, i) => ({ ...x, amount: parts[i] }));
  }
  const now = moved(t),
    account = accounts.find(a => a.id === t.accountId);
  if (account && account.currency !== t.currency) delete t.accountId;
  if (!t.accountId || !now) delete t.accountSplits;
  if (!now) {
    delete t.accountId;
    if (t.check === 'account') delete t.check;
  } else if (!t.accountId && (!old || !moved(old) || account)) t.check = 'account';
  else if (old && t.accountSplits && now !== moved(old)) {
    // Spread as before. Only I know which account it really was, so I am asked to look.
    const parts = distribute(
      Math.abs(now),
      t.accountSplits.map(x => x.amount),
    );
    t.accountSplits = t.accountSplits.map((x, i) => ({ ...x, amount: parts[i] }));
    t.check = 'account';
  } else if (old && old.status === 'reconciled' && now !== moved(old)) t.check = 'changed';
  return t;
}

/** Puts a member's version of a repeating payment into my record. My account, tags and note stay as they were. */
export function repeatIn(
  old: Recurring | undefined,
  id: ID,
  c: RepeatContent,
  toMe: Map1,
  groupId: ID,
  accounts: Data['accounts'],
): Recurring {
  const {
    id: _,
    date,
    createdAt: __,
    check,
    ...template
  } = billIn(old && asTx(old), id, c.bill, toMe, groupId, 0, accounts);
  return {
    id,
    // Nobody but me can say which account of mine it comes from. Each payment asks for it until I have said it here.
    template: { ...template, ...(check === 'account' && { check }) },
    freq: c.freq,
    startDate: date,
    until: c.until,
    autoAdd: c.autoAdd,
    doneThrough: c.doneThrough,
  };
}

/** Puts in what a friend sent of money that goes through a joint account. My own side of it, if there is one, stays. */
function throughIn(old: Tx | undefined, id: ID, c: BillContent, toMe: Map1, g: ID, at: number): Tx {
  const { toAccountId: _, toAmount: __, accountSplits: ___, clash: ____, action: _____, ...rest } = old ?? ({} as Tx),
    payers = mapKeys(c.payers, toMe),
    shares = mapKeys(c.shares, toMe),
    same = old && !isBill(old) && old.shared?.groupId === g ? old : undefined,
    /** Whether this side was mine before, and is still. */
    still = (side: 'payers' | 'shares') => !!same?.shared && ME in same.shared[side],
    from = c.accounts?.[g],
    t: Tx = {
      ...(old ? rest : { id, tags: [], status: 'cleared', createdAt: at }),
      type: c.type,
      date: c.date,
      description: c.description,
      amount: c.amount,
      currency: c.currency,
      accountId: from,
      ...(c.type === 'investment' && { action: c.action }),
      shared: { payers, shares, mode: 'equal', groupId: g, categories: c.categories },
    };
  if (c.type === 'transfer') {
    t.toAccountId = c.to;
    t.toAmount = c.toAmount ?? c.amount;
    if (ME in payers) {
      if (still('payers')) {
        t.accountId = same!.accountId;
        const was = jointSide(same!);
        if (same!.shared!.arrives === c.currency && same!.currency !== c.currency) {
          // From an account of mine in another currency. What left it changes in proportion.
          t.currency = same!.currency;
          t.amount = Math.max(1, Math.round((same!.amount * c.amount) / was.amount));
          t.shared = { ...t.shared!, payers: { [ME]: t.amount }, shares: { [g]: t.amount }, arrives: c.currency };
        }
        if (was.amount !== c.amount && t.accountId) t.check = 'account';
        if (was.currency !== c.currency) delete t.accountId;
      }
      if (!t.accountId && !(same && still('payers') && !same.accountId)) t.check = 'account';
    } else if (ME in shares) {
      if (still('shares')) {
        t.toAccountId = same!.toAccountId;
        if (same!.toAccountId && same!.toAmount !== undefined && same!.toAmount !== same!.amount)
          t.toAmount = Math.max(1, Math.round((same!.toAmount * c.amount) / same!.amount));
        if (same!.amount !== c.amount && t.toAccountId) t.check = 'account';
        if (same!.currency !== c.currency) delete t.toAccountId;
      }
      if (!t.toAccountId && !(same && still('shares') && !same.toAccountId)) t.check = 'account';
    } else if (t.check === 'account') delete t.check;
  } else if (t.check === 'account') delete t.check;
  if (old?.status === 'reconciled' && !t.check && old.amount !== t.amount) t.check = 'changed';
  if (t.tagSplits && old && old.amount !== t.amount) {
    const parts = distribute(
      t.amount,
      t.tagSplits.map(x => x.amount),
    );
    t.tagSplits = t.tagSplits.map((x, i) => ({ ...x, amount: parts[i] }));
  }
  return t;
}
/**
 * What a friend sent, with the joint accounts and the categories I know of if they are missing: older versions of ExFin
 * leave them out, and that does not mean that the money went elsewhere.
 */
export function withKnown(c: BillContent, old: Tx | undefined, accounts: Account[]): BillContent {
  const said = old?.shared?.categories;
  if (said && !c.categories) {
    const people = peopleIn(c),
      kept = Object.entries(said).filter(([g]) => g === old.shared!.groupId || people.includes(g));
    if (kept.length && c.type !== 'transfer') c = { ...c, categories: Object.fromEntries(kept) };
  }
  if (c.accounts || !isBill(c) || !old?.shared?.accounts) return c;
  const known = rightAccounts(
    { type: c.type, currency: c.currency, shared: { ...c, accounts: old.shared.accounts } },
    accounts,
  );
  return Object.keys(known).length ? { ...c, accounts: known } : c;
}

/* ---------- Two people changed the same thing ---------- */
const MONEY = [
  'type',
  'action',
  'amount',
  'currency',
  'payers',
  'shares',
  'mode',
  'inputs',
  'items',
  'accounts',
  'to',
  'toAmount',
] as const;
const money = (c: BillContent) => Object.fromEntries(MONEY.map(k => [k, c[k]]));
/**
 * Keeps both changes where they are about different things. The money part moves as one, so a mix can never
 * make a bill that does not add up. Where both changed the same part, the version saved first stands.
 */
export function merge(was: BillContent, mine: BillContent, theirs: BillContent): { c: BillContent; clash: boolean } {
  const one = <T>(a: T, b: T, c: T) => (same(b, a) ? c : same(c, a) ? b : c);
  const iDid = !same(money(mine), money(was)),
    theyDid = !same(money(theirs), money(was));
  return {
    c: {
      ...(iDid && !theyDid ? mine : theirs),
      date: one(was.date, mine.date, theirs.date),
      description: one(was.description, mine.description, theirs.description),
      categories: one(was.categories, mine.categories, theirs.categories),
    },
    clash: iDid && theyDid && !same(money(mine), money(theirs)),
  };
}
/**
 * Combines two changes to a group. Members added or removed by either side count.
 * @param was the version both started from
 */
export function mergeGroup(was: GroupContent, mine: GroupContent, theirs: GroupContent): GroupContent {
  const added = mine.members.filter(m => !was.members.includes(m)),
    removed = was.members.filter(m => !mine.members.includes(m)),
    members = [...new Set([...theirs.members.filter(m => !removed.includes(m)), ...added])].sort();
  return {
    name: mine.name === was.name ? theirs.name : theirs.name === was.name ? mine.name : theirs.name,
    members,
    // A friend with an older version sends none. That does not mean it is gone.
    trip: !theirs.trip || same(theirs.trip, was.trip) ? (mine.trip ?? theirs.trip) : theirs.trip,
    joint:
      theirs.joint && mine.joint ? mergeJoint(was.joint ?? {}, mine.joint, theirs.joint) : (theirs.joint ?? mine.joint),
    sides: mergeSides(was.sides ?? { of: {} }, mine.sides, theirs.sides, members),
  };
}
/** Combines two changes to who takes part in an activity as one, person by person. */
function mergeSides(was: Sides, mine: Sides | undefined, theirs: Sides | undefined, members: ID[]): Sides | undefined {
  if (!mine || !theirs) return (theirs ?? mine) && tidySides((theirs ?? mine)!, members);
  const people = [...new Set([...Object.keys(mine.of), ...Object.keys(theirs.of)])],
    of = people.flatMap(p => {
      const side = theirs.of[p] === was.of[p] ? mine.of[p] : theirs.of[p];
      return side ? [[p, side] as const] : [];
    }),
    heads = theirs.heads === was.heads ? mine.heads : theirs.heads;
  return tidySides({ of: Object.fromEntries(of), ...(heads && { heads }) }, members);
}
/**
 * Keeps both changes to a list. Of a record that both changed, the version saved first stands. One that someone deleted
 * while the other changed it stays.
 */
function mergeList<T extends { id: ID }>(was: T[] = [], mine: T[] = [], theirs: T[] = []): T[] {
  const get = (list: T[], id: ID) => list.find(x => x.id === id);
  return [...new Set([...theirs, ...mine].map(x => x.id))]
    .flatMap(id => {
      const [w, m, t] = [get(was, id), get(mine, id), get(theirs, id)],
        now = same(t, w) ? m : same(m, w) ? t : (t ?? m);
      return now ? [now] : [];
    })
    .slice(0, MOST_OF_A_GROUP); // or nobody could read the group any more
}
/** Combines two changes to what makes a group a joint one, budget by budget and category by category. */
function mergeJoint(was: Joint, mine: Joint, theirs: Joint): Joint {
  const one = <K extends keyof Joint>(k: K) => (same(theirs[k], was[k]) ? mine[k] : theirs[k]),
    categories = mergeList(was.categories, mine.categories, theirs.categories);
  return mapJoint(
    {
      parts: one('parts'),
      noDebts: one('noDebts'),
      categories,
      budgets: mergeList(was.budgets, mine.budgets, theirs.budgets).filter(
        b => !b.tagId || categories.some(c => c.id === b.tagId),
      ),
    },
    id => id,
  );
}

/** Combines two changes to a joint account, field by field. Where both changed the same one, the first saved stands. */
export function mergeAccount(was: AccountContent, mine: AccountContent, theirs: AccountContent): AccountContent {
  const out: Record<string, unknown> = { ...theirs };
  for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)]) as Set<keyof AccountContent>)
    if (same(theirs[k], was[k])) out[k] = mine[k];
  return out as unknown as AccountContent;
}
/**
 * Combines two changes to a holding. How much there is of it, what it cost and since when belong together, and so do a
 * price and its day. Where both changed the same, the first saved stands. Of two new prices, the later one counts.
 */
export function mergeHolding(was: HoldingContent, mine: HoldingContent, theirs: HoldingContent): HoldingContent {
  const differs = (a: HoldingContent, ...keys: (keyof HoldingContent)[]) => keys.some(k => !same(a[k], was[k])),
    from = (...keys: (keyof HoldingContent)[]) => (differs(theirs, ...keys) ? theirs : mine),
    much = from('quantity', 'cost', 'bought'),
    both = differs(mine, 'price', 'priced') && differs(theirs, 'price', 'priced'),
    { price, priced } = both && (mine.priced ?? '') > (theirs.priced ?? '') ? mine : from('price', 'priced');
  return {
    account: from('account').account,
    symbol: from('symbol').symbol,
    kind: from('kind').kind,
    quantity: much.quantity,
    cost: much.cost,
    bought: much.bought,
    price,
    priced,
  };
}
/**
 * Combines two changes to a repeating payment, field by field. When both added some of the payments, the later day
 * counts.
 */
export function mergeRepeat(was: RepeatContent, mine: RepeatContent, theirs: RepeatContent): RepeatContent {
  const one = <K extends keyof RepeatContent>(k: K) => (same(theirs[k], was[k]) ? mine[k] : theirs[k]),
    both = was.doneThrough !== mine.doneThrough && was.doneThrough !== theirs.doneThrough,
    later = (mine.doneThrough ?? '') > (theirs.doneThrough ?? '') ? mine.doneThrough : theirs.doneThrough;
  return {
    bill: merge(was.bill, mine.bill, theirs.bill).c,
    freq: one('freq'),
    until: one('until'),
    autoAdd: one('autoAdd'),
    doneThrough: both ? later : one('doneThrough'),
  };
}

/* ---------- Where a bill belongs ---------- */
const sameSet = (a: ID[], b: ID[]) => a.length === b.length && a.every(x => b.includes(x));
/** The shared space for a bill: one that exists, one to make for these people, or none. */
export type Home = { s: ID } | { make: ID[] } | null;
/** Who can be shared with, and where. */
export interface Circle {
  me: ID;
  people: Person[];
  groups: Group[];
  spaces: Space[];
}
/**
 * Whether a shared bill has to move because of a joint group in it: a member joined, or has an account only now, and
 * does not see it yet. Only where I can reach everyone who sees it now, so that nobody loses it.
 */
export function mustMove(t: Tx, x: Circle): boolean {
  const here = t.share?.s && !t.shared?.groupId && canShare(t) && x.spaces.find(s => s.id === t.share!.s);
  if (!here || here.group) return false;
  const joint = jointOf(x.groups),
    members = joint.size
      ? new Set(peopleIn(t.shared!).flatMap(id => (joint.has(id) ? joint.get(id)!.memberIds : [])))
      : new Set<ID>(),
    near = x.people.filter(p => p.user && p.link);
  return (
    near.some(p => members.has(p.id) && !here.users.includes(p.user!)) &&
    here.users.every(u => u === x.me || near.some(p => p.user === u))
  );
}
/** The space a bill has to be in, so that exactly the connected people in it can see it. */
export function homeOf(t: Tx, x: Circle): Home {
  if (!canShare(t)) return null;
  const known = (id?: ID) => x.spaces.find(s => s.id === id);
  if (t.shared!.groupId) {
    const s = known(x.groups.find(g => g.id === t.shared!.groupId)?.share?.s);
    return s ? { s: s.id } : null;
  }
  const out = idOut(x.me, x.people),
    joint = jointOf(x.groups),
    // A joint group stands for everyone in it, and each of them sees the bill.
    everyone = (ids: ID[]) => [
      ...new Set(ids.flatMap(id => (joint.has(id) ? membersOf(joint.get(id)!).map(out) : [id]))),
    ],
    users = everyone(peopleIn(t.shared!).map(out));
  const here = known(t.share?.s);
  let watching: ID[] = [];
  if (here && !here.group && t.share?.was) {
    // As it was sent: someone who has an account only now is still there by name, and the bill has to move.
    const before = everyone(peopleIn(t.share.was as BillContent));
    if (sameSet(before, users) && !mustMove(t, x)) return { s: here.id };
    watching = here.users.filter(u => !before.includes(u)); // saw it without being in it, such as whoever added it
  }
  const inBill = x.people.filter(p => p.user && users.includes(p.user));
  const find = (set: ID[]) => x.spaces.find(s => !s.group && sameSet(s.users, set));
  const all = [...new Set([x.me, ...inBill.map(p => p.user!), ...watching])];
  if (all.length < 2) return null;
  const exact = find(all);
  if (exact) return { s: exact.id };
  const reach = [x.me, ...x.people.filter(p => p.user && p.link && all.includes(p.user)).map(p => p.user!)];
  if (reach.length < 2) return null;
  const near = find(reach);
  return near ? { s: near.id } : { make: reach };
}

/* ---------- A friend's device can send anything ---------- */
const MODES = ['equal', 'exact', 'percent', 'shares', 'adjust', 'items'];
const MOST = 1e13;
const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= MOST;
/** Not "me", and nothing that means something to JavaScript itself. */
export const goodId = (v: unknown): v is ID =>
  str(v, 64) && /^[A-Za-z0-9][\w-]*$/.test(v) && v !== ME && !(v in Object.prototype);
const perPerson = (v: unknown, ok: (n: unknown) => boolean) =>
  obj(v) && Object.keys(v).length <= 100 && Object.entries(v).every(([k, n]) => goodId(k) && ok(n));
const adds = (v: unknown, total: unknown) =>
  perPerson(v, n => Number.isSafeInteger(n) && (n as number) >= 0) &&
  Object.values(v as object).reduce((a, b) => a + b, 0) === total;
const cur = (v: unknown): v is string => str(v, 3) && /^[A-Z]{3}$/.test(v);
/** Money that goes through an account of this joint group, and nothing else. */
const through = (c: Record<string, unknown>, group: ID | undefined) => {
  const one = (v: unknown) => (obj(v) ? Object.keys(v) : []),
    [payer, ...payers] = one(c.payers),
    [share, ...shares] = one(c.shares),
    from = obj(c.accounts) ? c.accounts[group!] : undefined;
  if (!group || payers.length || shares.length || one(c.accounts).some(g => g !== group)) return false;
  // An income, a refund or an investment is the group's own, and goes through one of its accounts.
  if (c.type !== 'transfer') return payer === group && share === group && !!from && c.to === undefined;
  return (
    (payer === group || share === group) &&
    // An account on the group's side, and only there. With the group on both sides, one of them can be outside.
    (payer === group ? share === group || !!from : !from) &&
    (share === group ? payer === group || !!c.to : !c.to) &&
    (!!from || !!c.to) &&
    from !== c.to
  );
};
/**
 * Whether a bill from a friend makes sense. Anything else is ignored.
 * @param group the group it was sent to. Transfers, incomes, refunds and investments are only right in a joint one.
 */
export function goodBill(c: unknown, realDate: (v: unknown) => boolean, group?: ID): c is BillContent {
  return (
    obj(c) &&
    (KINDS.includes(c.type as string)
      ? c.to === undefined && c.toAmount === undefined
      : WITHIN.includes(c.type as string) && through(c, group)) &&
    (c.type === 'investment' ? ['buy', 'sell', 'dividend'].includes(c.action as string) : c.action === undefined) &&
    (c.accounts === undefined ||
      (obj(c.accounts) &&
        Object.keys(c.accounts).length <= 100 &&
        Object.entries(c.accounts).every(([g, id]) => goodId(g) && goodId(id)))) &&
    (c.categories === undefined ||
      (obj(c.categories) &&
        Object.keys(c.categories).length <= 100 &&
        Object.entries(c.categories).every(([g, id]) => goodId(g) && goodId(id)))) &&
    (c.to === undefined || goodId(c.to)) &&
    (c.toAmount === undefined ||
      (Number.isSafeInteger(c.toAmount) && (c.toAmount as number) > 0 && (c.toAmount as number) <= MOST)) &&
    realDate(c.date) &&
    str(c.description, 1000) &&
    Number.isSafeInteger(c.amount) &&
    (c.amount as number) > 0 &&
    (c.amount as number) <= MOST &&
    cur(c.currency) &&
    adds(c.payers, c.amount) &&
    adds(c.shares, c.amount) &&
    MODES.includes(c.mode as string) &&
    (c.inputs === undefined || perPerson(c.inputs, num)) &&
    (c.items === undefined ||
      (Array.isArray(c.items) &&
        c.items.length <= 300 &&
        c.items.every(
          i =>
            obj(i) &&
            str(i.name, 300) &&
            num(i.amount) &&
            Array.isArray(i.people) &&
            i.people.length <= 100 &&
            i.people.every(goodId),
        )))
  );
}
/** Whether the details of an activity make sense. */
export const goodTrip = (t: unknown, realDate: (v: unknown) => boolean): t is Trip =>
  obj(t) &&
  (t.from === undefined || realDate(t.from)) &&
  (t.to === undefined || realDate(t.to)) &&
  (t.budget === undefined ||
    (Number.isSafeInteger(t.budget) && (t.budget as number) >= 0 && (t.budget as number) <= MOST)) &&
  (t.currency === undefined || cur(t.currency));
/** Whether a number can be someone's part. Parts are weights: with huge ones, sums would not be exact. */
export const goodPart = (n: unknown) => num(n) && (n as number) >= 0 && (n as number) <= 1e6;
/** How many categories, and how many budgets, a joint group can have. All of them travel together with the group. */
export const MOST_OF_A_GROUP = 100;
const goodList = (v: unknown, ok: (x: Record<string, unknown>) => boolean) =>
  v === undefined ||
  (Array.isArray(v) &&
    v.length <= MOST_OF_A_GROUP &&
    v.every(x => obj(x) && goodId(x.id) && ok(x)) &&
    new Set(v.map(x => x.id)).size === v.length);
/** Whether the categories and budgets of a joint group make sense. */
export const goodPlans = (j: Record<string, unknown>, realDate: (v: unknown) => boolean) =>
  goodList(j.categories, c => str(c.name, 100) && !!c.name.trim() && (c.icon === undefined || str(c.icon, 32))) &&
  goodList(
    j.budgets,
    b =>
      ['expense', 'income', 'saving', 'invest'].includes(b.kind as string) &&
      ['week', 'month', 'year'].includes(b.period as string) &&
      Number.isSafeInteger(b.amount) &&
      (b.amount as number) > 0 &&
      (b.amount as number) <= MOST &&
      cur(b.currency) &&
      typeof b.rollover === 'boolean' &&
      realDate(b.startDate) &&
      [b.tagId, b.accountId].every(id => id === undefined || goodId(id)) &&
      (b.starts === undefined ||
        (Number.isInteger(b.starts) && (b.starts as number) >= 0 && (b.starts as number) <= 28)),
  );
/** Whether what a friend sent makes sense as what makes a group a joint one. */
const goodJoint = (j: unknown, realDate: (v: unknown) => boolean): j is Joint =>
  obj(j) &&
  (j.parts === undefined || perPerson(j.parts, goodPart)) &&
  (j.noDebts === undefined || j.noDebts === true) &&
  goodPlans(j, realDate);
/** Whether it makes sense who takes part in an activity with which joint group. */
export const goodSides = (s: unknown, id: (v: unknown) => boolean): s is Sides =>
  obj(s) &&
  obj(s.of) &&
  Object.keys(s.of).length <= 100 &&
  Object.entries(s.of).every(([p, side]) => id(p) && goodId(side)) &&
  (s.heads === undefined || s.heads === true);
const tidyTrip = (t: Trip): Trip => ({ from: t.from, to: t.to, budget: t.budget, currency: t.currency });
/** Whether a group from a friend makes sense. */
export const goodGroup = (c: unknown, realDate: (v: unknown) => boolean): c is GroupContent =>
  obj(c) &&
  str(c.name, 200) &&
  !!c.name.trim() &&
  Array.isArray(c.members) &&
  c.members.length <= 100 &&
  c.members.every(goodId) &&
  (c.trip === undefined || goodTrip(c.trip, realDate)) &&
  (c.joint === undefined || goodJoint(c.joint, realDate)) &&
  (c.sides === undefined || goodSides(c.sides, goodId));
/** Keeps only the fields of a group that ExFin knows. */
export const tidyGroup = (c: GroupContent): GroupContent => ({
  name: c.name,
  members: c.members,
  ...(c.trip && { trip: tidyTrip(c.trip) }),
  ...(c.joint && { joint: mapJoint(c.joint, id => id) }),
  ...(c.sides && { sides: tidySides(c.sides, c.members) }),
});
const ACCOUNTS: AccountType[] = [
  'checking',
  'savings',
  'cash',
  'wallet',
  'credit',
  'loan',
  'investment',
  'house',
  'vehicle',
  'other',
];
/** Whether an account of a joint group makes sense. */
export const goodAccount = (c: unknown): c is AccountContent =>
  obj(c) &&
  str(c.name, 200) &&
  !!c.name.trim() &&
  ACCOUNTS.includes(c.type as AccountType) &&
  cur(c.currency) &&
  Number.isSafeInteger(c.openingBalance) &&
  num(c.openingBalance) &&
  (['creditLimit', 'apy', 'lowAlert'] as const).every(k => c[k] === undefined || num(c[k])) &&
  (c.archived === undefined || c.archived === true) &&
  num(c.order);
/** Keeps only the fields of an account that ExFin knows. */
export const tidyAccount = (c: AccountContent): AccountContent => accountOut({ ...c, id: '' });
const HOLDINGS: HoldingKind[] = ['stock', 'fund', 'bond', 'crypto', 'cash', 'other'];
/** Whether something that an account of a joint group holds makes sense. */
export const goodHolding = (c: unknown, realDate: (v: unknown) => boolean): c is HoldingContent =>
  obj(c) &&
  goodId(c.account) &&
  str(c.symbol, 200) &&
  !!c.symbol.trim() &&
  HOLDINGS.includes(c.kind as HoldingKind) &&
  [c.quantity, c.price, c.cost].every(n => num(n) && (n as number) >= 0) &&
  num((c.quantity as number) * (c.price as number)) &&
  [c.bought, c.priced].every(x => x === undefined || realDate(x));
/** Keeps only the fields of a holding that ExFin knows. */
export const tidyHolding = ({ account, ...c }: HoldingContent): HoldingContent =>
  holdingOut({ ...c, accountId: account, id: '' });
/** Of one repeating payment, no more than this can be due at once. A wrong first day would fill everyone's list. */
const MOST_DUE = 1000;
/**
 * Whether a repeating payment of a joint group makes sense.
 * @param group the joint group it was sent to
 */
export const goodRepeat = (c: unknown, realDate: (v: unknown) => boolean, group: ID): c is RepeatContent => {
  if (!obj(c) || !goodBill(c.bill, realDate, group) || !isFreq(c.freq) || typeof c.autoAdd !== 'boolean') return false;
  if (![c.until, c.doneThrough].every(x => x === undefined || realDate(x))) return false;
  const done = c.doneThrough as string | undefined,
    from = done && done >= c.bill.date ? addDays(done, 1) : c.bill.date;
  return (daysBetween(from, today()) * perYear(c.freq)) / 365 <= MOST_DUE;
};
/** Keeps only the fields of a repeating payment that ExFin knows. */
export const tidyRepeat = (c: RepeatContent): RepeatContent => ({
  bill: tidyBill(c.bill),
  freq: c.freq,
  until: c.until,
  autoAdd: c.autoAdd,
  doneThrough: c.doneThrough,
});
/** Whether the names that come with a bill make sense. */
export const goodNames = (v: unknown): v is Mirror['names'] =>
  obj(v) &&
  Object.keys(v).length <= 300 &&
  Object.entries(v).every(
    ([k, x]) =>
      goodId(k) && obj(x) && str(x.n, 200) && (x.o === undefined || goodId(x.o)) && (x.g === undefined || x.g === true),
  );
/** Keeps only the fields ExFin knows, so nothing else a friend sends is ever stored. */
export const tidyBill = (c: BillContent): BillContent => ({
  type: c.type,
  action: c.action,
  date: c.date,
  description: c.description,
  amount: c.amount,
  currency: c.currency,
  payers: c.payers,
  shares: c.shares,
  mode: c.mode,
  inputs: c.inputs,
  items: c.items?.map(i => ({ name: i.name, amount: i.amount, people: i.people })),
  accounts: c.accounts,
  categories: c.categories,
  to: c.to,
  toAmount: c.toAmount,
});
