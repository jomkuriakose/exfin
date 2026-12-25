/**
 * Rules for bills shared with friends who use ExFin. Calculations only: no storage, no network.
 *
 * A bill has a shared part (Content), the same for everyone in it, and a private part that stays in your own
 * record: accounts, tags, status, note, link and receipt. In the shared part people go by their account's ID,
 * or by a record ID if they have no account, so that "me" never leaves this device.
 * @module
 */
import { moved } from './ledger';
import { distribute } from './split';
import {
  ME,
  type Data,
  type Group,
  type ID,
  type Person,
  type SplitItem,
  type SplitMode,
  type Tx,
  type Trip,
} from './types';

/** What friends see of a bill. People are named by their account ID. Your account, tags and notes are never in it. */
export interface BillContent {
  type: 'shared' | 'loan' | 'settlement';
  date: string;
  description: string;
  amount: number;
  currency: string;
  payers: Record<ID, number>;
  shares: Record<ID, number>;
  mode: SplitMode;
  inputs?: Record<ID, number>;
  items?: SplitItem[];
}
/** What friends see of a group. */
export interface GroupContent {
  name: string;
  members: ID[];
  /** Missing for a group that is no activity, and from versions of ExFin that don't know activities. */
  trip?: Trip;
}
/** What can be shared: a bill or a group. */
export type Content = BillContent | GroupContent;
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
  t: 'bill' | 'group';
  x: ID;
  r: number;
  n: number;
  gone?: boolean;
  /** Names for IDs. `o`: the ID used before the person had an account. */
  names: Record<ID, { n: string; o?: ID }>;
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

const KINDS = ['shared', 'loan', 'settlement'];
/** Whether this kind of transaction can be shared. */
export const canShare = (t: Tx) => !!t.shared && KINDS.includes(t.type);
/** Everyone who paid or shares in a bill. */
export const peopleIn = (c: { payers: Record<ID, number>; shares: Record<ID, number> }) => [
  ...new Set([...Object.keys(c.payers), ...Object.keys(c.shares)]),
];
/** The part of a transaction that friends see. */
export function billOut(t: Tx, out: Map1): BillContent {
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
  };
}
/** The part of a group that friends see. */
export const groupOut = (g: Group, out: Map1): GroupContent => ({
  name: g.name,
  members: [ME, ...g.memberIds].map(out).sort(),
  trip: g.trip && tidyTrip(g.trip),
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
    },
  };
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

/* ---------- Two people changed the same thing ---------- */
const MONEY = ['type', 'amount', 'currency', 'payers', 'shares', 'mode', 'inputs', 'items'] as const;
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
    removed = was.members.filter(m => !mine.members.includes(m));
  return {
    name: mine.name === was.name ? theirs.name : theirs.name === was.name ? mine.name : theirs.name,
    members: [...new Set([...theirs.members.filter(m => !removed.includes(m)), ...added])].sort(),
    // A friend with an older version sends none. That does not mean it is gone.
    trip: !theirs.trip || same(theirs.trip, was.trip) ? (mine.trip ?? theirs.trip) : theirs.trip,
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
/** The space a bill has to be in, so that exactly the connected people in it can see it. */
export function homeOf(t: Tx, x: Circle): Home {
  if (!canShare(t)) return null;
  const known = (id?: ID) => x.spaces.find(s => s.id === id);
  if (t.shared!.groupId) {
    const s = known(x.groups.find(g => g.id === t.shared!.groupId)?.share?.s);
    return s ? { s: s.id } : null;
  }
  const users = (c: { payers: Record<ID, number>; shares: Record<ID, number> }) =>
    peopleIn(c).map(idOut(x.me, x.people));
  const here = known(t.share?.s);
  let watching: ID[] = [];
  if (here && !here.group && t.share?.was) {
    const before = peopleIn(t.share.was as BillContent);
    if (sameSet(before, users(t.shared!))) return { s: here.id };
    watching = here.users.filter(u => !before.includes(u)); // saw it without being in it, such as whoever added it
  }
  const inBill = x.people.filter(p => p.user && users(t.shared!).includes(p.user));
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
/** Whether a bill from a friend makes sense. Anything else is ignored. */
export function goodBill(c: unknown, realDate: (v: unknown) => boolean): c is BillContent {
  return (
    obj(c) &&
    KINDS.includes(c.type as string) &&
    realDate(c.date) &&
    str(c.description, 1000) &&
    Number.isSafeInteger(c.amount) &&
    (c.amount as number) > 0 &&
    (c.amount as number) <= MOST &&
    str(c.currency, 3) &&
    /^[A-Z]{3}$/.test(c.currency) &&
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
  (t.currency === undefined || (str(t.currency, 3) && /^[A-Z]{3}$/.test(t.currency)));
const tidyTrip = (t: Trip): Trip => ({ from: t.from, to: t.to, budget: t.budget, currency: t.currency });
/** Whether a group from a friend makes sense. */
export const goodGroup = (c: unknown, realDate: (v: unknown) => boolean): c is GroupContent =>
  obj(c) &&
  str(c.name, 200) &&
  !!c.name.trim() &&
  Array.isArray(c.members) &&
  c.members.length <= 100 &&
  c.members.every(goodId) &&
  (c.trip === undefined || goodTrip(c.trip, realDate));
/** Keeps only the fields of a group that ExFin knows. */
export const tidyGroup = (c: GroupContent): GroupContent => ({
  name: c.name,
  members: c.members,
  ...(c.trip && { trip: tidyTrip(c.trip) }),
});
/** Whether the names that come with a bill make sense. */
export const goodNames = (v: unknown): v is Mirror['names'] =>
  obj(v) &&
  Object.keys(v).length <= 300 &&
  Object.entries(v).every(([k, x]) => goodId(k) && obj(x) && str(x.n, 200) && (x.o === undefined || goodId(x.o)));
/** Keeps only the fields ExFin knows, so nothing else a friend sends is ever stored. */
export const tidyBill = (c: BillContent): BillContent => ({
  type: c.type,
  date: c.date,
  description: c.description,
  amount: c.amount,
  currency: c.currency,
  payers: c.payers,
  shares: c.shares,
  mode: c.mode,
  inputs: c.inputs,
  items: c.items?.map(i => ({ name: i.name, amount: i.amount, people: i.people })),
});
