/**
 * Brings shared bills and your own records into line, in both directions. Network-free: `sync/share.ts` talks
 * to the server. What friends send arrives as Mirrors; `reconcile` puts them into your records, and `outgoing`
 * lists what they still have to be told.
 * @module
 */
import {
  b64,
  hiddenName,
  newPair,
  open,
  openKeys,
  pairSecret,
  random,
  seal,
  unb64,
  type Bytes,
  type Keys,
} from '../crypto/box';
import {
  billIn,
  billOut,
  canShare,
  goodBill,
  goodGroup,
  tidyGroup,
  goodId,
  goodNames,
  groupOut,
  homeOf,
  idIn,
  idOut,
  merge,
  mergeGroup,
  mirrorId,
  peopleIn,
  same,
  tidyBill,
  type BillContent,
  type Content,
  type GroupContent,
  type Link,
  type Mirror,
  type Self,
  type Space,
  type Version,
} from '../lib/sharing';
import { ME, type Group, type ID, type Person, type Tx } from '../lib/types';
import { realDate } from './check';
import { change, getData, pad, records, type Writer } from './store';

const HISTORY = 10;
const decode = (b: Bytes) => JSON.parse(new TextDecoder().decode(b));

/* ---------- Keys and boxes ---------- */
/** A random key for a connection or a space. */
export const newKey = () => b64(random(32));
const opened = new Map<string, Promise<Keys>>();
const keysOf = (key: string) => {
  let k = opened.get(key);
  if (!k) opened.set(key, (k = openKeys(unb64(key))));
  return k;
};
/**
 * Encrypts a value with a key that people share.
 * @param label what it is for. It opens only under the same label.
 */
export const lockBox = async (key: string, label: string, value: unknown) =>
  b64(await seal((await keysOf(key)).data, pad(JSON.stringify(value)), label));
/** Reads what {@link lockBox} made. */
export const openBox = async (key: string, label: string, box: string) =>
  decode(await open((await keysOf(key)).data, unb64(box), label));
/** My newest key pair first. */
const selves = () => records('self').sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1));
/** A new key pair for this account, for receiving keys from friends. */
export const newSelf = async (): Promise<Self> => ({ id: crypto.randomUUID(), at: Date.now(), ...(await newPair()) });
/** My public key. Made when it is first needed. */
export async function myPub(): Promise<string> {
  if (!records('self').length) {
    const s = await newSelf();
    await change(w => void (w.all('self').length || w.put('self', s)));
  }
  return selves()[0].pub;
}
const pairs = new Map<string, Promise<string>>();
const between = (me: Self, pub: string) => {
  const name = `${me.id}/${pub}`;
  let k = pairs.get(name);
  if (!k) pairs.set(name, (k = pairSecret(me.priv, pub).then(b64)));
  return k;
};
/** Only the owner of `pub` can open it, and it can only have come from me. */
export const lockFor = async (pub: string, label: string, value: unknown) =>
  lockBox(await between(selves()[0], pub), label, value);
/** `pubs`: what the sender's public key is, or was. */
export async function openFrom(pubs: string[], label: string, box: string | null) {
  if (box)
    for (const me of selves())
      for (const pub of pubs) {
        const v = await between(me, pub)
          .then(k => openBox(k, label, box))
          .catch(() => null);
        if (v) return v;
      }
  return null;
}
/** My public keys, newest first. */
export const myPubs = () => selves().map(s => s.pub);
/** A public key locked with a key the others have, so that the server cannot put another in its place. */
const readPubs = new Map<string, string>();
/**
 * Reads and remembers someone's public key.
 * @returns the key, or undefined if it is missing or not genuine
 */
export async function openPub(key: string, where: string, user: ID, box: string | null | undefined) {
  if (!box) return;
  const name = `${where}/${user}/${box}`;
  let pub = readPubs.get(name);
  if (!pub) {
    const v = await openBox(key, `${where}/pub/${user}`, box).catch(() => null);
    if (typeof v?.pub !== 'string') return;
    readPubs.set(name, (pub = v.pub as string));
  }
  return pub;
}
/** Encrypts a public key, so the server can't swap it for another. */
export const lockPub = (key: string, where: string, user: ID, pub: string) =>
  lockBox(key, `${where}/pub/${user}`, { pub });

/** The name an invitation has on the server. It is made from the secret, and the secret cannot be worked out from it. */
export const inviteId = async (secret: string) =>
  (await hiddenName((await keysOf(secret)).index, 'exfin/invite')).replace(/\+/g, '-').replace(/\//g, '_');

interface Envelope {
  t: 'bill' | 'group';
  id: ID;
  n: number;
  by: ID;
  at: number;
  gone?: boolean;
  c: Content;
  names: Mirror['names'];
  h: Version[];
}
const recordName = async (s: Space, t: string, id: ID) => hiddenName((await keysOf(s.key)).index, `${t}/${id}`);
/** A shared record as the server sends it. */
export interface Far {
  s: ID;
  k: string;
  r: number;
  by: ID;
  v: string;
}
/** Opens and checks what came from a friend's device. Null: not right, so it is not used. */
export async function readFar(s: Space, far: Far): Promise<Mirror | null> {
  try {
    const box = unb64(far.v),
      label = `${s.id}/${far.k}`;
    let inside: Bytes | undefined;
    for (const key of [s.key, ...(s.keys ?? [])].reverse())
      if ((inside = await open((await keysOf(key)).data, box, label).catch(() => undefined))) break;
    if (!inside) return null;
    const e = decode(inside) as Envelope;
    const good = (c: unknown) => (e.t === 'bill' ? goodBill(c, realDate) : e.t === 'group' && goodGroup(c, realDate));
    if (
      !goodId(e.id) ||
      far.k !== (await recordName(s, e.t, e.id)) ||
      (e.t === 'group' && e.id !== s.group) ||
      e.by !== far.by ||
      !Number.isSafeInteger(e.n) ||
      e.n < 1 ||
      !Number.isSafeInteger(e.at) ||
      e.at < 0 ||
      !good(e.c) ||
      !goodNames(e.names) ||
      !Array.isArray(e.h)
    )
      return null;
    const tidy = (c: Content): Content => (e.t === 'bill' ? tidyBill(c as BillContent) : tidyGroup(c as GroupContent));
    return {
      id: mirrorId(s.id, e.t, e.id),
      s: s.id,
      t: e.t,
      x: e.id,
      r: far.r,
      n: e.n,
      by: e.by,
      // A wrong clock must not push a bill to the top for ever.
      at: Math.min(e.at, Date.now()),
      gone: !!e.gone || undefined,
      c: tidy(e.c),
      names: e.names,
      h: e.h
        .filter(v => goodId(v?.by) && Number.isSafeInteger(v.at) && good(v.c))
        .slice(0, HISTORY)
        .map(v => ({ by: v.by, at: v.at, c: tidy(v.c) })),
    };
  } catch {
    return null;
  }
}
/** The record's name on the server, for one that arrived unreadable. */
export const nameOf = (s: Space, m: Mirror) => recordName(s, m.t, m.x);

/* ---------- Putting what friends did into your records ---------- */
const circle = (w: Writer) => ({
  me: w.get('device', 'user')!.value as ID,
  people: w.all('people'),
  groups: w.all('groups'),
  spaces: w.all('spaces'),
});
/** Adds anyone in a bill who is not in your list yet. */
function meet(w: Writer, m: Mirror) {
  const { me, people } = circle(w),
    c = m.c as BillContent & GroupContent,
    ids = m.t === 'group' ? c.members : peopleIn(c);
  for (const id of ids) {
    if (id === me || people.some(p => p.user === id || p.id === id)) continue;
    const about = m.names[id],
      before = about?.o && people.find(p => p.id === about.o && !p.user);
    if (before) {
      const known = { ...before, user: id, goesBy: about.n }; // someone who had only a name until now
      people[people.indexOf(before)] = known;
      w.put('people', known);
      continue;
    }
    const from = people.find(p => p.user === m.by),
      taken = (n: string) => people.some(p => p.name.toLowerCase() === n.toLowerCase());
    let name = about?.n.trim() || 'Someone';
    if (taken(name)) name = `${name} (${from ? `${from.name}’s` : '2'})`;
    const p: Person = { id, name, ...(about?.o && { user: id, goesBy: about.n }) };
    people.push(p);
    w.put('people', p);
  }
}
/** Friends' IDs are used as they are unless they are marked, so say which of them are accounts. */
function names(w: Writer, c: Content): Mirror['names'] {
  const { me, people } = circle(w),
    b = c as BillContent & GroupContent,
    out: Mirror['names'] = {};
  for (const id of b.members ?? peopleIn(b)) {
    if (id === me) out[id] = { n: w.get('settings', 'main')?.name ?? 'Someone', o: me };
    else {
      const p = people.find(x => x.user === id) ?? people.find(x => x.id === id);
      // What you call a friend stays with you; they see the name they chose.
      if (p) out[id] = p.user ? { n: p.goesBy ?? p.name, o: p.id } : { n: p.name };
    }
  }
  return out;
}
/** Where two spaces have the same bill, for a moment while it moves, everyone picks the same one. */
const latest = (list: Mirror[]) => list.filter(m => !m.gone).sort((a, b) => b.n - a.n || (a.s < b.s ? -1 : 1))[0];

/** Brings transactions and shared bills into line after either changed. */
export function reconcile(w: Writer) {
  if (!w.get('device', 'user')) return;
  const bills = new Map<ID, Mirror[]>();
  for (const m of w.all('mirror')) {
    if (!w.get('spaces', m.s)) {
      w.remove('mirror', m.id);
      continue;
    }
    if (m.t === 'bill') bills.set(m.x, [...(bills.get(m.x) ?? []), m]);
  }
  for (const s of w.all('spaces')) {
    const m = s.group && w.get('mirror', mirrorId(s.id, 'group', s.group));
    if (m) groupFrom(w, m);
  }
  for (const g of w.all('groups'))
    if (g.share?.s && !w.get('spaces', g.share.s)) w.put('groups', { ...g, share: { s: '', r: 0 } });
  for (const t of w.all('transactions')) if (t.share?.s && !bills.has(t.id)) bills.set(t.id, []);
  for (const [id, list] of bills) billFrom(w, id, list);
}
function groupFrom(w: Writer, m: Mirror) {
  const g = w.get('groups', m.x),
    { me, people } = circle(w);
  if (g?.share?.s === m.s && g.share.r === m.r) return;
  // My own group, shared for the first time, or one I was in before.
  meet(w, m);
  const theirs = m.c as GroupContent;
  const mine = g?.share?.was ? groupOut(g, idOut(me, people)) : null,
    c = mine ? mergeGroup(g!.share!.was as GroupContent, mine, theirs) : theirs;
  const back = idIn(me, w.all('people'));
  w.put('groups', {
    ...g,
    id: m.x,
    name: c.name,
    memberIds: c.members.map(back).filter(p => p !== ME),
    trip: c.trip ?? g?.trip,
    share: { s: m.s, r: m.r, ...(!same(c, theirs) && { was: theirs }) },
  });
}
function billFrom(w: Writer, id: ID, list: Mirror[]) {
  const x = circle(w),
    m = latest(list) as Mirror<BillContent> | undefined,
    g = w.get('gone', id);
  let tx = w.get('transactions', id);
  if (g) {
    const changed = m && (m.s !== g.s || m.r > g.r);
    if (!changed && m) return; // still has to be sent
    w.remove('gone', id);
    if (!m) return;
    tx = g.tx; // a friend changed it after I last saw it, so it stays, with my own tags and account
  }
  if (!m) {
    if (!tx?.share?.s || tx.share.was) return;
    const note = list.find(y => y.s === tx!.share!.s);
    if (note && note.r > tx.share.r) w.remove('transactions', id);
    else if (!w.get('spaces', tx.share.s)) w.put('transactions', { ...tx, share: { s: '', r: 0 } });
    return;
  }
  if (tx?.share?.s === m.s && tx.share.r >= m.r && !g) return;
  // A friend can only change a bill that is shared with them.
  if (tx && !tx.share) {
    const mine = [m, ...(m.h as Version<BillContent>[])].find(v => v.by === x.me);
    if (mine)
      // Another device of mine shared it while this one was changing it.
      tx = { ...tx, share: { s: m.s, r: 0, was: mine.c } };
    else {
      const home = homeOf(tx, x);
      if (!home || !('s' in home) || home.s !== m.s) return;
    }
  }
  if (tx?.share?.was && !canShare(tx) && same(tx.share.was, m.c)) {
    // I made it a private one, and nobody has changed it since.
    w.put('transactions', { ...tx, share: { s: m.s, r: m.r, was: m.c } });
    return;
  }
  meet(w, m);
  const people = w.all('people'),
    was = tx?.share?.was as BillContent | undefined,
    mine = was && canShare(tx!) ? billOut(tx!, idOut(x.me, people)) : null,
    out = mine ? merge(was!, mine, m.c) : { c: m.c, clash: false };
  const space = w.get('spaces', m.s)!,
    kept = tx?.shared?.groupId,
    groupId = space.group ?? (kept && !w.get('groups', kept)?.share?.s ? kept : undefined);
  const next = billIn(tx, id, out.c, idIn(x.me, people), groupId, m.at, w.all('accounts'));
  next.share = { s: m.s, r: m.r, ...(!same(out.c, m.c) && { was: m.c }) };
  if (out.clash) next.clash = mine;
  w.put('transactions', next);
}

/* ---------- What friends still have to be told ---------- */
/** A change to send to friends. */
export interface Out {
  s: ID;
  t: 'bill' | 'group';
  x: ID;
  /** The server's version this replaces. */
  b: number;
  n: number;
  c: Content;
  gone?: boolean;
  h: Version[];
  names: Mirror['names'];
  /** Not only sent again because the server lost it. */
  news: boolean;
}
/** Everything the server has to be told about sharing. */
export interface Plan {
  push: Out[];
  /** Sets of people who need a space first, with the group it is for. */
  make: { users: ID[]; group?: ID }[];
  add: { s: ID; user: ID }[];
  drop: { s: ID; user: ID }[];
}
/** Runs inside a change, so that it sees one consistent state. */
export function outgoing(w: Writer): Plan {
  const x = circle(w),
    out = idOut(x.me, x.people),
    plan: Plan = { push: [], make: [], add: [], drop: [] };
  const mirrors = new Map<ID, Mirror[]>();
  for (const m of w.all('mirror')) mirrors.set(m.x, [...(mirrors.get(m.x) ?? []), m]);
  const send = (s: ID, t: Out['t'], id: ID, c: Content, gone?: boolean) => {
    const all = (mirrors.get(id) ?? []).filter(m => m.t === t),
      here = all.find(m => m.s === s),
      last = latest(all) ?? here;
    // Nothing new: what is there says the same already.
    if (here && !here.redo && !!here.gone === !!gone && same(here.c, c)) return false;
    plan.push.push({
      news: !here || !!here.gone !== !!gone || !same(here.c, c),
      s,
      t,
      x: id,
      b: here?.r ?? 0,
      n: Math.max(0, ...all.map(m => m.n)) + 1,
      c,
      gone,
      h: last
        ? same(last.c, c)
          ? last.h
          : [{ by: last.by, at: last.at, c: last.c }, ...last.h].slice(0, HISTORY)
        : [],
      names: names(w, c),
    });
    return true;
  };
  for (const g of x.groups) {
    const members = x.people.filter(p => p.user && g.memberIds.includes(p.id)),
      near = members.filter(p => p.link),
      s = g.share?.s ? w.get('spaces', g.share.s) : undefined;
    if (!s) {
      if (near.length && (!g.share || g.share.was))
        plan.make.push({ users: [x.me, ...near.map(p => p.user!)], group: g.id });
      continue;
    }
    const m = w.get('mirror', mirrorId(s.id, 'group', g.id));
    if (!g.share!.was && m && !m.redo) continue;
    if (g.share!.was) {
      for (const p of near) if (!s.users.includes(p.user!)) plan.add.push({ s: s.id, user: p.user! });
      const was = (g.share!.was as GroupContent).members ?? [];
      for (const u of s.users)
        if (u !== x.me && was.includes(u) && !members.some(p => p.user === u)) plan.drop.push({ s: s.id, user: u });
    }
    if (!send(s.id, 'group', g.id, groupOut(g, out)) && g.share!.was)
      w.put('groups', { ...g, share: { s: s.id, r: m?.r ?? 0 } });
  }
  const leave = (t: Tx) => {
    const m = t.share?.s && w.get('mirror', mirrorId(t.share.s, 'bill', t.id));
    if (m && !m.gone && w.get('spaces', m.s)) send(m.s, 'bill', t.id, m.c, true);
  };
  for (const t of w.all('transactions')) {
    const here = t.share?.s ? w.get('mirror', mirrorId(t.share.s, 'bill', t.id)) : undefined;
    if (t.share && !t.share.was) {
      if (here?.redo) send(here.s, 'bill', t.id, here.c, here.gone);
      continue;
    }
    if (!t.share && !canShare(t)) continue;
    const home = homeOf(t, x);
    if (!home) {
      if (t.share?.s) {
        leave(t);
        const { share: _, ...rest } = t;
        w.put('transactions', { ...rest, ...(canShare(t) && { share: { s: '', r: 0 } }) });
      } else if (t.share && !t.shared?.groupId) w.put('transactions', { ...t, share: { s: '', r: 0 } });
    } else if ('make' in home) {
      if (!plan.make.some(m => !m.group && same([...m.users].sort(), [...home.make].sort())))
        plan.make.push({ users: home.make });
    } else {
      const sent = send(home.s, 'bill', t.id, billOut(t, out));
      if (t.share?.s && t.share.s !== home.s) leave(t);
      if (!sent) {
        const m = w.get('mirror', mirrorId(home.s, 'bill', t.id))!;
        w.put('transactions', { ...t, share: { s: home.s, r: m.r } });
      }
    }
  }
  for (const g of w.all('gone')) {
    const m = w.get('mirror', mirrorId(g.s, 'bill', g.id));
    if (m && !m.gone && w.get('spaces', g.s)) send(g.s, 'bill', g.id, m.c, true);
    else if (!m || m.gone) w.remove('gone', g.id);
  }
  for (const m of w.all('mirror')) if (m.redo && m.gone && !w.get('transactions', m.x)) send(m.s, m.t, m.x, m.c, true);
  // Two people moved the same bill to different places at once. Whoever sees both leaves the latest.
  for (const all of mirrors.values())
    for (const m of all) if (m.t === 'bill' && !m.gone && m.s !== latest(all).s) send(m.s, 'bill', m.x, m.c, true);
  // The new home first, and the old one told afterwards: a friend in both then never sees the bill vanish.
  plan.push.sort((a, b) => Number(!!a.gone) - Number(!!b.gone));
  return plan;
}
/** Encrypts one change for everyone in the space. */
export async function sealOut(s: Space, o: Out, me: ID, at: number): Promise<{ k: string; b: number; v: string }> {
  const keys = await keysOf(s.keys?.at(-1) ?? s.key),
    k = await recordName(s, o.t, o.x),
    e: Envelope = { t: o.t, id: o.x, n: o.n, by: me, at, gone: o.gone, c: o.c, names: o.names, h: o.h };
  return { k, b: o.b, v: b64(await seal(keys.data, pad(JSON.stringify(e)), `${s.id}/${k}`)) };
}
/** The server took these. A record changed again in the meantime stays marked. */
export function arrived(w: Writer, done: Out[], r: number, at: number) {
  const { me, people } = circle(w),
    out = idOut(me, people);
  for (const o of done) {
    const { b: _, ...m } = o;
    w.put('mirror', { ...m, id: mirrorId(o.s, o.t, o.x), r, by: me, at });
    if (o.gone) {
      if (w.get('gone', o.x)?.s === o.s) w.remove('gone', o.x);
      continue;
    }
    const t = o.t === 'bill' ? 'transactions' : 'groups',
      rec = w.get(t, o.x);
    if (!rec) continue;
    const now = o.t === 'bill' ? (canShare(rec as Tx) ? billOut(rec as Tx, out) : null) : groupOut(rec as Group, out);
    w.put(t, { ...rec, share: { s: o.s, r, ...(!same(now, o.c) && { was: o.c }) } } as any);
  }
}

/* ---------- Friends ---------- */
/** Two entries turned out to be one person. */
function mergePeople(w: Writer, from: ID, to: ID) {
  const swap = (p: ID) => (p === from ? to : p),
    keys = (o?: Record<ID, number>) => {
      if (!o || !(from in o)) return o;
      const { [from]: v, ...rest } = o;
      return { ...rest, [to]: (rest[to] ?? 0) + v };
    },
    inBill = (t: Pick<Tx, 'shared'>) => {
      if (!t.shared) return;
      const s = t.shared;
      s.payers = keys(s.payers)!;
      s.shares = keys(s.shares)!;
      s.inputs = keys(s.inputs);
      for (const i of s.items ?? []) i.people = [...new Set(i.people.map(swap))];
    };
  w.edit('transactions', inBill);
  w.edit('recurring', r => inBill(r.template));
  w.edit('groups', g => void (g.memberIds = [...new Set(g.memberIds.map(swap))]));
  w.remove('people', from);
}
/** Someone is now connected: their bills with me are shared from here on. */
export function connect(w: Writer, link: Link, user: ID, goesBy: string, pubs = link.pubs) {
  const { me, people } = circle(w),
    before = idOut(me, people);
  // Bills others can see already have to show the new account in place of the old name.
  const mark = (p: ID) => {
    w.edit('transactions', t => {
      if (t.share && canShare(t) && peopleIn(t.shared!).includes(p)) t.share.was ??= billOut(t, before);
    });
    w.edit('groups', g => {
      if (g.share && g.memberIds.includes(p)) g.share.was ??= groupOut(g, before);
    });
  };
  mark(link.person);
  const other = people.find(p => p.user === user && p.id !== link.person);
  if (other) {
    mark(other.id);
    mergePeople(w, other.id, link.person);
  }
  const p = w.get('people', link.person) ?? { id: link.person, name: goesBy };
  w.put('people', { ...p, user, link: link.id, goesBy, archived: false });
  w.put('links', { id: link.id, person: link.person, key: link.key, pubs });
}
/** This account's connections are gone, or it is another account now. The bills stay, as your own copies. */
export function forgetSharing(w: Writer) {
  for (const t of ['links', 'spaces', 'gone', 'mirror', 'self'] as const) w.clear(t);
  w.edit('people', p => {
    delete p.user;
    delete p.link;
  });
  const own = (r: Tx | Group) => {
    delete r.share;
  };
  w.edit('transactions', own);
  w.edit('groups', own);
  w.remove('device', 'user', 'cursors');
}

/* ---------- For the screens ---------- */
/** The server's copy of a shared bill, with its earlier versions. */
export const mirrorOf = (t: Tx): Mirror<BillContent> | undefined =>
  t.share?.s
    ? (records('mirror').find(m => m.id === mirrorId(t.share!.s, 'bill', t.id)) as Mirror<BillContent> | undefined)
    : undefined;
/** Uses an earlier version, or mine after a clash. It is sent to everyone like any other change. */
export const useVersion = (id: ID, c: BillContent) =>
  change(w => {
    const t = w.get('transactions', id);
    if (!t) return;
    const { clash: _, check: __, ...rest } = t,
      toMe = idIn(circle(w).me, w.all('people'));
    w.put('transactions', billIn(rest, id, c, toMe, t.shared?.groupId, t.createdAt, w.all('accounts')));
  });
const MONTH = 30 * 864e5;
/** Shared bills deleted by anyone in the last 30 days. */
export function deletedBills() {
  const spaces = new Set(records('spaces').map(s => s.id)),
    have = new Set(getData().transactions.map(t => t.id));
  return (records('mirror') as Mirror<BillContent>[])
    .filter(m => m.t === 'bill' && m.gone && m.at > Date.now() - MONTH && spaces.has(m.s) && !have.has(m.x))
    .sort((a, b) => b.at - a.at);
}
/** Restores a deleted shared bill for everyone in it. */
export const bringBack = (m: Mirror<BillContent>) =>
  change(w => {
    const me = circle(w).me,
      s = w.get('spaces', m.s);
    const t = billIn(undefined, m.x, m.c, idIn(me, w.all('people')), s?.group, Date.now(), w.all('accounts'));
    w.put('transactions', { ...t, share: { s: m.s, r: m.r } });
  });
/** The name of someone by account ID. */
export const whoIs = (user: ID): string => {
  const d = getData();
  return user === d.device.user ? 'You' : (d.people.find(p => p.user === user)?.name ?? 'Someone');
};
