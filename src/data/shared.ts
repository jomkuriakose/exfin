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
  accountOut,
  billIn,
  billOut,
  canShare,
  goodAccount,
  goodBill,
  goodGroup,
  goodHolding,
  goodRepeat,
  tidyGroup,
  goodId,
  goodNames,
  groupOut,
  holdingOut,
  homeOf,
  idIn,
  idOut,
  mapJoint,
  mapSides,
  merge,
  mergeAccount,
  mergeGroup,
  mergeHolding,
  mergeRepeat,
  mirrorId,
  mustMove,
  peopleIn,
  canRepeat,
  repeatIn,
  repeatOut,
  same,
  sameHolding,
  sameRepeat,
  tidyAccount,
  tidyBill,
  tidyHolding,
  tidyRepeat,
  tidySides,
  withKnown,
  type AccountContent,
  type BillContent,
  type Content,
  type GroupContent,
  type HoldingContent,
  type Link,
  type Mirror,
  type RepeatContent,
  type Self,
  type SharedKind,
  type Space,
  type Version,
} from '../lib/sharing';
import { holderOf, jointOf, peopleWith, repeatsIn } from '../lib/joint';
import { occurrenceOf, recurringTx } from '../lib/planning';
import {
  ME,
  type Account,
  type Group,
  type Holding,
  type ID,
  type Person,
  type Recurring,
  type Tx,
} from '../lib/types';
import { dropAccount } from './actions';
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
  t: SharedKind;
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
    const good = (c: unknown) =>
      e.t === 'bill'
        ? goodBill(c, realDate, s.group)
        : e.t === 'group'
          ? goodGroup(c, realDate)
          : e.t === 'repeat'
            ? !!s.group && goodRepeat(c, realDate, s.group)
            : e.t === 'holding'
              ? !!s.group && goodHolding(c, realDate)
              : e.t === 'account' && !!s.group && goodAccount(c);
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
    const tidy = (c: Content): Content =>
      e.t === 'bill'
        ? tidyBill(c as BillContent)
        : e.t === 'group'
          ? tidyGroup(c as GroupContent)
          : e.t === 'repeat'
            ? tidyRepeat(c as RepeatContent)
            : e.t === 'holding'
              ? tidyHolding(c as HoldingContent)
              : tidyAccount(c as AccountContent);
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
/** The bill in a shared record that is one, or that says which bills will come. */
const billOf = (t: SharedKind, c: Content) => (t === 'repeat' ? (c as RepeatContent).bill : (c as BillContent));
/** Adds anyone in a bill who is not in your list yet. */
function meet(w: Writer, m: Mirror) {
  const { me, people, groups } = circle(w),
    joint = jointOf(groups),
    ids = m.t === 'group' ? (m.c as GroupContent).members : peopleIn(billOf(m.t, m.c));
  for (const id of ids) {
    if (id === me || joint.has(id) || people.some(p => p.user === id || p.id === id)) continue;
    const about = m.names[id],
      before = about?.o && people.find(p => p.id === about.o && !p.user);
    if (before) {
      const known = { ...before, user: id, goesBy: about.n }; // someone who had only a name until now
      people[people.indexOf(before)] = known;
      w.put('people', known);
      continue;
    }
    // Two families may well have the same name. Then it says whose this one is, the same for everyone.
    const family = m.t === 'group' ? Object.entries((m.c as GroupContent).sides?.of ?? {}) : [],
      near = family.flatMap(([p, side]) => (side === id && m.names[p]?.o ? [m.names[p].n] : [])),
      from = near.sort()[0] ?? people.find(p => p.user === m.by)?.name,
      taken = (n: string) => [...people, ...joint.values()].some(p => p.name.trim().toLowerCase() === n.toLowerCase());
    let name = about?.n.trim() || 'Someone';
    if (taken(name)) name = `${name} (${from ? `${from}’s` : '2'})`;
    const p: Person = { id, name, ...(about?.o ? { user: id, goesBy: about.n } : about?.g && { joint: true }) };
    people.push(p);
    w.put('people', p);
  }
}
/** A friend's family with the same name as mine gets a word more, as soon as it is known who is in it. */
function tellApart(w: Writer) {
  const mine = [...jointOf(w.all('groups')).values()].map(g => g.name.trim().toLowerCase()),
    people = w.all('people');
  for (const p of people)
    if (p.joint && mine.includes(p.name.trim().toLowerCase())) {
      const near = w
        .all('groups')
        .flatMap(g => peopleWith(g, p.id))
        .flatMap(id => people.find(x => x.id === id && x.user)?.name ?? [])
        .sort()[0];
      if (near) w.put('people', { ...p, name: `${p.name} (${near}’s)` });
    }
}
/** Friends' IDs are used as they are unless they are marked, so say which of them are accounts. */
function names(w: Writer, t: SharedKind, c: Content): Mirror['names'] {
  if (t === 'account' || t === 'holding') return {}; // nobody is named in it
  const { me, people, groups } = circle(w),
    joint = jointOf(groups),
    out: Mirror['names'] = {};
  for (const id of t === 'group' ? (c as GroupContent).members : peopleIn(billOf(t, c))) {
    if (id === me) out[id] = { n: w.get('settings', 'main')?.name ?? 'Someone', o: me };
    else if (joint.has(id)) out[id] = { n: joint.get(id)!.name, g: true };
    else {
      const p = people.find(x => x.user === id) ?? people.find(x => x.id === id);
      // What you call a friend stays with you; they see the name they chose.
      if (p) out[id] = p.user ? { n: p.goesBy ?? p.name, o: p.id } : { n: p.name, ...(p.joint && { g: true }) };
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
  for (const g of w.all('groups')) {
    if (g.share?.s && !w.get('spaces', g.share.s)) w.put('groups', { ...g, share: { s: '', r: 0 } });
    // A bill with the group in it came before the group did, when it still looked like a person.
    if (g.joint && w.get('people', g.id)) w.remove('people', g.id);
  }
  tellApart(w);
  for (const a of w.all('accounts'))
    if (a.share?.s && !w.get('spaces', a.share.s)) w.put('accounts', { ...a, share: { s: '', r: 0 } });
  for (const h of w.all('holdings'))
    if (h.share?.s && !w.get('spaces', h.share.s)) w.put('holdings', { ...h, share: { s: '', r: 0 } });
  for (const r of w.all('recurring'))
    if (r.share?.s && !w.get('spaces', r.share.s)) {
      // I am not in the group any more. What it goes on paying is not known here, so nothing is added without asking.
      w.put('recurring', { ...r, autoAdd: false, share: { s: '', r: 0 } });
    }
  // After the groups they belong to, and before what went through them. Deleted ones come last: by then it is clear
  // whether anything still goes through them.
  const all = (t: SharedKind) => w.all('mirror').filter(m => m.t === t),
    accounts = all('account'),
    holdings = all('holding'),
    repeats = all('repeat');
  for (const m of accounts) if (!m.gone) accountFrom(w, m);
  for (const m of holdings) if (!m.gone) holdingFrom(w, m);
  // Before the bills that come from them: those get my account and my tags from here.
  for (const m of repeats) if (!m.gone) repeatFrom(w, m);
  for (const t of w.all('transactions')) if (t.share?.s && !bills.has(t.id)) bills.set(t.id, []);
  for (const [id, list] of bills) billFrom(w, id, list);
  for (const m of repeats) if (m.gone) repeatFrom(w, m);
  // One that went from one of my groups to another.
  for (const m of repeats) if (!m.gone) repeatFrom(w, m);
  for (const m of holdings) if (m.gone) holdingFrom(w, m);
  for (const m of holdings) if (!m.gone) holdingFrom(w, m);
  for (const m of accounts) if (m.gone) accountFrom(w, m);
}
/**
 * Whether an ID is that of a person of my own: someone with an account, or in a bill I share with nobody. Anyone else
 * may have come from a friend, whose older version of ExFin could not say that it is a joint group.
 */
const isPerson = (w: Writer, id: ID) => {
  const p = w.get('people', id);
  return (
    !!p &&
    !p.joint &&
    (!!p.user || w.all('transactions').some(t => t.shared && !t.share?.s && peopleIn(t.shared).includes(id)))
  );
};
function groupFrom(w: Writer, m: Mirror) {
  const g = w.get('groups', m.x),
    { me, people } = circle(w),
    said = m.c as GroupContent,
    // A friend can't turn a person of mine into a group: my own bills with them would count differently.
    theirs = said.joint && isPerson(w, m.x) ? { ...said, joint: undefined } : said;
  // The second time for a version that was read before ExFin knew joint groups, or that they can take part as one.
  if (g?.share?.s === m.s && g.share.r === m.r && (g.joint || !theirs.joint) && (g.sides || !theirs.sides)) return;
  // My own group, shared for the first time, or one I was in before.
  meet(w, m);
  const mine = g && groupOut(g, idOut(me, people)),
    merged = g?.share?.was ? mergeGroup(g.share.was as GroupContent, mine!, theirs) : theirs,
    // A friend with an older version of ExFin leaves out that the group is a joint one, or who takes part as one. It is
    // said again then.
    c = {
      ...merged,
      joint: merged.joint ?? mine?.joint,
      sides: merged.sides ?? (mine?.sides && tidySides(mine.sides, merged.members)),
    };
  const back = idIn(me, w.all('people'));
  w.put('groups', {
    ...g,
    id: m.x,
    name: c.name,
    memberIds: c.members.map(back).filter(p => p !== ME),
    trip: c.trip ?? g?.trip,
    joint: c.joint && mapJoint(c.joint, back),
    sides: c.sides && mapSides(c.sides, back),
    share: { s: m.s, r: m.r, ...(!same(c, theirs) && { was: theirs }) },
  });
}
/** Everything that goes through an account. */
const uses = (t: Pick<Tx, 'accountId' | 'toAccountId' | 'shared'>, id: ID) =>
  t.accountId === id || t.toAccountId === id || Object.values(t.shared?.accounts ?? {}).includes(id);
function accountFrom(w: Writer, m: Mirror) {
  const group = w.get('spaces', m.s)?.group,
    gone = w.get('gone', m.x),
    old = w.get('accounts', m.x);
  // A group that is no joint one yet has no accounts. A friend can never take over one of my own.
  if (!group || !w.get('groups', group)?.joint || (old && old.groupId !== group)) return;
  if (gone) {
    if (m.r <= gone.r) return; // still has to be told
    w.remove('gone', m.x);
    if (m.gone) return;
  }
  if (old?.share?.s === m.s && old.share.r >= m.r) return;
  const said = m.c as AccountContent;
  if (m.gone) {
    if (!old) return;
    // Someone deleted it while something was being added to it. It is still needed, so it comes back.
    if (
      w.all('transactions').some(t => uses(t, m.x)) ||
      w.all('holdings').some(h => h.accountId === m.x) ||
      w.all('recurring').some(r => repeatsIn(r, w.all('groups')) && uses(r.template, m.x))
    )
      w.put('accounts', { ...old, share: { s: m.s, r: m.r, was: said } });
    else {
      w.remove('accounts', m.x);
      // One of mine alone, for a bill with someone from outside the group: nobody else could know of it.
      w.edit('recurring', r => dropAccount(r.template, m.x));
      w.remove(
        'budgets',
        ...w
          .all('budgets')
          .filter(b => b.accountId === m.x)
          .map(b => b.id),
      );
    }
    return;
  }
  const was = old?.share?.was as AccountContent | undefined,
    c = was ? mergeAccount(was, accountOut(old!), said) : said;
  w.put('accounts', {
    ...c,
    id: m.x,
    groupId: group,
    share: { s: m.s, r: m.r, ...(!same(c, said) && { was: said }) },
  });
}
/** The joint group of the account that a holding is in. */
const holder = (w: Writer, h: Pick<Holding, 'accountId'>) =>
  holderOf(h, { accounts: w.all('accounts'), groups: w.all('groups') })?.id;
function holdingFrom(w: Writer, m: Mirror) {
  const group = w.get('spaces', m.s)?.group,
    gone = w.get('gone', m.x),
    said = m.c as HoldingContent;
  let old = w.get('holdings', m.x);
  // A friend can never take over one of my own, or that I have just moved to an account of mine.
  if (!group || (old && holder(w, old) !== group)) return;
  if (gone?.holding) {
    if (m.r <= gone.r) return; // still has to be told
    const before = (gone.holding.share?.was as HoldingContent | undefined) ?? holdingOut(gone.holding);
    if (!m.gone && sameHolding(before, said)) {
      // Someone only entered a new price. It still goes.
      w.put('gone', { ...gone, r: m.r });
      return;
    }
    w.remove('gone', m.x);
    if (m.gone) return;
    old = undefined; // someone changed it after I last saw it, so it stays
  } else if (old?.share?.s === m.s && old.share.r >= m.r) return;
  const was = old?.share?.was as HoldingContent | undefined;
  if (m.gone) {
    if (!old?.share) return;
    // Someone deleted it while I was changing it. Then it stays, unless all I changed is the price.
    if (was && !sameHolding(was, holdingOut(old))) w.put('holdings', { ...old, share: { s: m.s, r: m.r, was: said } });
    else w.remove('holdings', m.x);
    return;
  }
  const c = was ? mergeHolding(was, holdingOut(old!), said) : said;
  // Its account is not here yet, or is none of the group's.
  if (holder(w, { accountId: c.account }) !== group) return;
  const { account, ...rest } = c;
  w.put('holdings', {
    ...rest,
    id: m.x,
    accountId: account,
    share: { s: m.s, r: m.r, ...(!same(c, said) && { was: said }) },
  });
}
function repeatFrom(w: Writer, m: Mirror) {
  const group = w.get('spaces', m.s)?.group,
    gone = w.get('gone', m.x),
    { me, people, groups } = circle(w),
    out = idOut(me, people),
    said = m.c as RepeatContent;
  let old = w.get('recurring', m.x);
  // A friend can never take over one that is mine alone, or that I have just taken out of the group.
  if (!group || !w.get('groups', group)?.joint || (old && repeatsIn(old, groups)?.id !== group)) return;
  if (gone?.repeat) {
    if (m.r <= gone.r) return; // still has to be told
    const before = (gone.repeat.share?.was as RepeatContent | undefined) ?? repeatOut(gone.repeat, out);
    if (!m.gone && sameRepeat(before, said)) {
      // Someone's ExFin only added what was due. It still stops.
      w.put('gone', { ...gone, r: m.r });
      return;
    }
    w.remove('gone', m.x);
    if (m.gone) return;
    old = gone.repeat; // someone changed it after I last saw it, so it stays, with my own account and tags
  } else if (old?.share?.s === m.s && old.share.r >= m.r) return;
  const was = old?.share?.was as RepeatContent | undefined,
    mine = was && !gone ? repeatOut(old!, out) : undefined;
  if (m.gone) {
    // Without a mark it is no copy of theirs: I had taken it out of the group, and have just put it back.
    if (!old?.share) return;
    // Someone stopped it while I was changing it. Then it stays. Having added one of them is no change to it.
    if (mine && !sameRepeat(was!, mine)) w.put('recurring', { ...old, share: { s: m.s, r: m.r, was: said } });
    else w.remove('recurring', m.x);
    return;
  }
  meet(w, m);
  const c = mine ? mergeRepeat(was!, mine, said) : said;
  w.put('recurring', {
    ...repeatIn(old, m.x, c, idIn(me, w.all('people')), group, w.all('accounts')),
    share: { s: m.s, r: m.r, ...(!same(c, said) && { was: said }) },
  });
}
/** A payment of the group that someone else's ExFin added, as mine would have: from my account, and with my tags. */
function expected(w: Writer, id: ID, m: Mirror | undefined): Tx | undefined {
  const o = m && occurrenceOf(id),
    r = o && w.get('recurring', o.id);
  return r?.share && r.share.s === m!.s
    ? { ...recurringTx(r, o!.date), createdAt: m!.at, share: { s: m!.s, r: 0 } }
    : undefined;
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
    // Someone else added this one of a repeating payment too, and deleted it.
    if (tx && !tx.share && occurrenceOf(id) && list.some(y => y.gone)) w.remove('transactions', id);
    if (!tx?.share?.s || tx.share.was) return;
    const note = list.find(y => y.s === tx!.share!.s);
    if (note && note.r > tx.share.r) w.remove('transactions', id);
    else if (!w.get('spaces', tx.share.s)) w.put('transactions', { ...tx, share: { s: '', r: 0 } });
    return;
  }
  tx ??= expected(w, id, m);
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
    accounts = w.all('accounts'),
    was = tx?.share?.was as BillContent | undefined,
    mine = was && canShare(tx!) ? billOut(tx!, idOut(x.me, people)) : null,
    said = withKnown(m.c, tx, accounts),
    out = mine ? merge(was!, mine, said) : { c: said, clash: false };
  const space = w.get('spaces', m.s)!,
    kept = tx?.shared?.groupId,
    groupId = space.group ?? (kept && !w.get('groups', kept)?.share?.s ? kept : undefined);
  const next = billIn(tx, id, out.c, idIn(x.me, people), groupId, m.at, accounts);
  next.share = { s: m.s, r: m.r, ...(!same(out.c, m.c) && { was: m.c }) };
  if (space.group && w.get('groups', space.group)?.joint) next.recurringId ??= occurrenceOf(id)?.id;
  if (out.clash) next.clash = mine;
  w.put('transactions', next);
}

/* ---------- What friends still have to be told ---------- */
/** A change to send to friends. */
export interface Out {
  s: ID;
  t: SharedKind;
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
/** Where each kind of shared record is kept. */
const TABLE = {
  bill: 'transactions',
  group: 'groups',
  account: 'accounts',
  holding: 'holdings',
  repeat: 'recurring',
} as const;
/** Runs inside a change, so that it sees one consistent state. */
export function outgoing(w: Writer): Plan {
  const x = circle(w),
    out = idOut(x.me, x.people),
    plan: Plan = { push: [], make: [], add: [], drop: [] };
  const mirrors = new Map<ID, Mirror[]>();
  for (const m of w.all('mirror')) mirrors.set(m.x, [...(mirrors.get(m.x) ?? []), m]);
  /** `quiet`: nobody's phone has to ring for it. */
  const send = (s: ID, t: Out['t'], id: ID, c: Content, gone?: boolean, quiet?: boolean) => {
    const all = (mirrors.get(id) ?? []).filter(m => m.t === t),
      here = all.find(m => m.s === s),
      last = latest(all) ?? here;
    // Nothing new: what is there says the same already.
    if (here && !here.redo && !!here.gone === !!gone && same(here.c, c)) return false;
    plan.push.push({
      news: !quiet && (!here || !!here.gone !== !!gone || !same(here.c, c)),
      s,
      t,
      x: id,
      b: here?.r ?? 0,
      n: Math.max(0, ...all.map(m => m.n)) + 1,
      c,
      gone,
      // Only of bills: nobody is shown earlier versions of anything else, and a group with its budgets can be large.
      h:
        t !== 'bill'
          ? []
          : last
            ? same(last.c, c)
              ? last.h
              : [{ by: last.by, at: last.at, c: last.c }, ...last.h].slice(0, HISTORY)
            : [],
      names: names(w, t, c),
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
  for (const a of w.all('accounts')) {
    const g = a.groupId ? w.get('groups', a.groupId) : undefined,
      s = g?.joint && g.share?.s ? w.get('spaces', g.share.s) : undefined;
    if (!s) continue; // nobody to tell, or nobody any more
    const m = w.get('mirror', mirrorId(s.id, 'account', a.id));
    if (a.share?.s === s.id && !a.share.was && !m?.redo) continue;
    if (!send(s.id, 'account', a.id, accountOut(a))) w.put('accounts', { ...a, share: { s: s.id, r: m!.r } });
  }
  /**
   * Whether a holding or a repeating payment that is mine alone now, or another group's, is still in a group. It is one
   * thing and can't be in two places, so the group is told that it went, also if someone changed it meanwhile.
   */
  const left = (t: 'holding' | 'repeat', id: ID, s: Space | undefined): boolean => {
    const list = (mirrors.get(id) ?? []).filter(m => m.t === t && !m.gone && m.s !== s?.id && w.get('spaces', m.s));
    for (const m of list) send(m.s, t, id, m.c, true);
    return list.length > 0;
  };
  for (const h of w.all('holdings')) {
    const g = w.get('groups', holder(w, h) ?? ''),
      s = g?.share?.s ? w.get('spaces', g.share.s) : undefined;
    if (!w.get('accounts', h.accountId)) continue; // not here yet
    // Marked as shared until the others have been told.
    const waits = left('holding', h.id, s);
    if (!s) {
      if (h.share?.s && !waits) {
        const { share: _, ...rest } = h;
        w.put('holdings', rest);
      }
      continue;
    }
    const m = w.get('mirror', mirrorId(s.id, 'holding', h.id));
    if (h.share?.s === s.id && !h.share.was && !m?.redo) continue;
    const c = holdingOut(h),
      // A new price is no news.
      quiet = !!m && !m.gone && sameHolding(m.c as HoldingContent, c);
    if (!send(s.id, 'holding', h.id, c, false, quiet)) w.put('holdings', { ...h, share: { s: s.id, r: m!.r } });
  }
  for (const r of w.all('recurring')) {
    const g = canRepeat(r) ? repeatsIn(r, x.groups) : undefined,
      s = g?.share?.s ? w.get('spaces', g.share.s) : undefined,
      waits = left('repeat', r.id, s);
    if (!s) {
      if (r.share?.s && !waits) {
        const { share: _, ...rest } = r;
        w.put('recurring', rest);
      }
      continue;
    }
    const m = w.get('mirror', mirrorId(s.id, 'repeat', r.id));
    if (r.share?.s === s.id && !r.share.was && !m?.redo) continue;
    const c = repeatOut(r, out),
      quiet = !!m && !m.gone && sameRepeat(m.c as RepeatContent, c);
    if (!send(s.id, 'repeat', r.id, c, false, quiet)) w.put('recurring', { ...r, share: { s: s.id, r: m!.r } });
  }
  const leave = (t: Tx) => {
    const m = t.share?.s && w.get('mirror', mirrorId(t.share.s, 'bill', t.id));
    if (m && !m.gone && w.get('spaces', m.s)) send(m.s, 'bill', t.id, m.c, true);
  };
  for (const t of w.all('transactions')) {
    const here = t.share?.s ? w.get('mirror', mirrorId(t.share.s, 'bill', t.id)) : undefined;
    if (t.share && !t.share.was) {
      if (here?.redo) send(here.s, 'bill', t.id, here.c, here.gone);
      if (here?.redo || !mustMove(t, x)) continue;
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
      // One that ExFin adds by itself was expected, and everyone has reminders of their own for it.
      const from = !t.share && occurrenceOf(t.id),
        r = from && w.get('recurring', from.id),
        sent = send(home.s, 'bill', t.id, billOut(t, out), false, !!r && r.autoAdd && !!repeatsIn(r, x.groups));
      if (t.share?.s && t.share.s !== home.s) leave(t);
      if (!sent) {
        const m = w.get('mirror', mirrorId(home.s, 'bill', t.id))!;
        w.put('transactions', { ...t, share: { s: home.s, r: m.r } });
      }
    }
  }
  for (const g of w.all('gone')) {
    const kind = g.account ? 'account' : g.holding ? 'holding' : g.repeat ? 'repeat' : 'bill',
      m = w.get('mirror', mirrorId(g.s, kind, g.id));
    if (m && !m.gone && w.get('spaces', g.s)) send(g.s, kind, g.id, m.c, true);
    else if (!m || m.gone) w.remove('gone', g.id);
  }
  for (const m of w.all('mirror')) if (m.redo && m.gone && !w.get(TABLE[m.t], m.x)) send(m.s, m.t, m.x, m.c, true);
  // Two people moved the same bill to different places at once. Whoever sees both leaves the latest.
  for (const all of mirrors.values())
    for (const m of all)
      if (['bill', 'holding', 'repeat'].includes(m.t) && !m.gone && m.s !== latest(all).s)
        send(m.s, m.t, m.x, m.c, true);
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
      // Brought back by Undo in the meantime, which is newer.
      const h = o.t === 'holding' ? w.get('holdings', o.x) : undefined;
      if (h?.share?.s === o.s && holder(w, h) === w.get('spaces', o.s)?.group)
        w.put('holdings', { ...h, share: { s: o.s, r, was: h.share.was ?? holdingOut(h) } });
      continue;
    }
    const t = TABLE[o.t],
      rec = w.get(t, o.x);
    if (!rec) continue;
    const now =
      o.t === 'bill'
        ? canShare(rec as Tx)
          ? billOut(rec as Tx, out)
          : null
        : o.t === 'group'
          ? groupOut(rec as Group, out)
          : o.t === 'repeat'
            ? canRepeat(rec as Recurring)
              ? repeatOut(rec as Recurring, out)
              : null
            : o.t === 'holding'
              ? holdingOut(rec as Holding)
              : accountOut(rec as Account);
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
  w.edit('groups', g => {
    g.memberIds = [...new Set(g.memberIds.map(swap))];
    if (g.joint?.parts) g.joint.parts = keys(g.joint.parts);
    if (g.sides) g.sides = mapSides(g.sides, swap);
  });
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
    w.edit('recurring', r => {
      if (r.share && canRepeat(r) && peopleIn(r.template.shared!).includes(p)) r.share.was ??= repeatOut(r, before);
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
  const own = (r: Tx | Group | Account | Holding | Recurring) => {
    delete r.share;
  };
  w.edit('transactions', own);
  w.edit('groups', own);
  w.edit('accounts', own);
  w.edit('holdings', own);
  w.edit('recurring', own);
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
