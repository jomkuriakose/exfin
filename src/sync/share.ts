/**
 * Exchanges shared bills with friends: invitations, connections, and the records themselves.
 * @module
 */
import {
  arrived,
  connect,
  inviteId,
  lockBox,
  lockFor,
  lockPub,
  myPub,
  myPubs,
  nameOf,
  newKey,
  openBox,
  openFrom,
  openPub,
  outgoing,
  readFar,
  reconcile,
  sealOut,
  type Far,
  type Out,
  type Plan,
} from '../data/shared';
import { noteFriends } from '../data/note';
import { change, getData, local, records, uid, type Writer } from '../data/store';
import { mirrorId, type Mirror, type Space } from '../lib/sharing';
import type { ID } from '../lib/types';
import { api, ServerError } from './api';

type Cursor = [r: number, k: string];
interface Reply {
  links: { id: ID; user: ID; hello: string | null; pub: string | null; mine: string | null }[];
  invites: ID[];
  spaces: {
    id: ID;
    rev: number;
    grp: number;
    users: ID[];
    /** How often its key has changed, which is also how many newer keys a device should have. */
    epoch: number;
    /** Someone who has the current key is not in it any more. */
    stale: number;
    /** The first key, and any newer ones there were then. `via` is who locked it. */
    box: string;
    via: ID | null;
    nbox: string | null;
    nvia: ID | null;
    pubs: Record<ID, string | null>;
  }[];
  rows: Far[];
  more: boolean;
}
/** What one look at the server found, besides what is now in the records. */
interface News {
  touched: boolean;
  links: Reply['links'];
  spaces: Map<ID, Reply['spaces'][number] & { open: Record<ID, string | undefined> }>;
  /** Spaces I do not have the current key of, so I must neither read nor write there. */
  behind: Set<ID>;
}

/** Says whether anything of my own changed, so that my other devices hear of it too. */
export async function shareBills(): Promise<boolean> {
  if (!records('links').length && !records('spaces').length) return false;
  let touched = false;
  for (let round = 0; round < 12; round++) {
    const news = await fetchNews();
    if (news.touched) touched = true;
    await sendPubs(news);
    // Before anything is sent: what is new must not be locked with a key that others still have.
    if (await renewKeys(news)) touched = true;
    const plan = await change(w => outgoing(w), 'sync');
    if (!(await carryOut(plan, news))) return touched;
    touched = true;
  }
  return touched;
}
const epochOf = (s: Space) => s.keys?.length ?? 0;

/** My public key, wherever others need it. */
async function sendPubs({ links, spaces }: News) {
  const pub = await myPub(),
    me = getData().device.user as ID,
    out = { links: [] as object[], spaces: [] as object[] };
  for (const l of links) {
    const key = records('links').find(x => x.id === l.id)?.key;
    if (key && (await openPub(key, l.id, me, l.mine)) !== pub)
      out.links.push({ id: l.id, pub: await lockPub(key, l.id, me, pub) });
  }
  for (const s of records('spaces'))
    if (spaces.has(s.id) && spaces.get(s.id)!.open[me] !== pub) {
      out.spaces.push({ s: s.id, pub: await lockPub(s.key, s.id, me, pub) });
      spaces.get(s.id)!.open[me] = pub;
    }
  if (out.links.length || out.spaces.length) await api('POST', '/pubs', out);
}
/** Someone left, or a device of mine was lost: a new key, for exactly the people who are in it now. */
async function renewKeys({ spaces, behind }: News) {
  let did = false;
  for (const s of records('spaces')) {
    const there = spaces.get(s.id);
    // Fewer keys on the server than here: it went back to an earlier state.
    if (!there || behind.has(s.id) || !(there.stale || s.renew || there.epoch < epochOf(s))) continue;
    if (there.users.some(u => !there.open[u])) continue; // has not been told everyone's public key yet
    const keys = [...(s.keys ?? []), newKey()],
      boxes = await Promise.all(
        there.users.map(async user => ({
          user,
          // The first key too: a friend may not have been able to open it, if I changed mine twice since they looked.
          box: await lockFor(there.open[user]!, `${s.id}/keys/${user}`, { keys, key: s.key, group: s.group }),
        })),
      );
    const { done } = await api<{ done: boolean }>('POST', '/spaces/key', {
      s: s.id,
      from: there.epoch,
      to: keys.length,
      boxes,
    }).catch(e => (gone(e), { done: false }));
    // Not done: someone else was first, or someone came or went. The next look at the server shows it.
    if (!done) continue;
    did = true;
    await change(w => {
      const now = w.get('spaces', s.id);
      if (now) w.put('spaces', { ...now, keys, renew: undefined });
    }, 'sync');
  }
  return did;
}

/**
 * Goes up when a version of ExFin understands more of what friends send than the one before. An older version has
 * left that out of the copy on this device, so everything shared is read once more. 2: joint groups, with their accounts,
 * categories, budgets, repeating payments and investments. 3: joint groups that take part in an activity as one.
 */
const READS = 3;
async function fetchNews(): Promise<News> {
  const start = ((await local.get('reads')) === READS && (await local.get<Record<ID, Cursor>>('cursors'))) || {},
    cursors = { ...start },
    far: Far[] = [];
  let r: Reply,
    back = new Set<ID>();
  for (;;) {
    r = await api<Reply>('POST', '/shared', { after: Object.entries(cursors).map(([s, [n, k]]) => [s, n, k]) });
    const old = r.spaces.filter(s => s.rev < (cursors[s.id]?.[0] ?? 0));
    if (old.length) {
      // The server went back to an earlier state: read it all again, and send what it lost.
      for (const s of old) {
        back.add(s.id);
        delete cursors[s.id];
      }
      far.length = 0;
      for (const s of r.spaces) delete cursors[s.id];
      continue;
    }
    far.push(...r.rows);
    for (const x of r.rows) cursors[x.s] = [x.r, x.k];
    if (!r.more) break;
  }
  for (const s of r.spaces) cursors[s.id] = [s.rev, '~'];
  for (const s of Object.keys(cursors)) if (!r.spaces.some(x => x.id === s)) delete cursors[s];

  // Open what is locked first: a change must not wait for anything.
  const links = new Map(records('links').map(l => [l.id, l])),
    spaces = new Map(records('spaces').map(s => [s.id, s])),
    joined: { id: ID; user: ID; name: string }[] = [],
    pubs = new Map<ID, string[]>(), // by connection
    learn = (l: { id: ID }, pub: unknown) => {
      const had = pubs.get(l.id) ?? links.get(l.id)?.pubs ?? [];
      pubs.set(l.id, typeof pub === 'string' ? [pub, ...had.filter(p => p !== pub)].slice(0, 4) : had);
    };
  for (const l of r.links) {
    const mine = links.get(l.id);
    learn(l, mine && (await openPub(mine.key, l.id, l.user, l.pub)));
    if (mine?.from?.user === l.user) joined.push({ id: l.id, ...mine.from });
    if (!mine?.secret || !l.hello) continue;
    const hello = await openBox(mine.key, `${l.id}/hello`, l.hello).catch(() => null);
    // Only someone who had the link can have written this, and it names the account the server must agree with.
    if (hello?.user !== l.user) continue;
    if (!pubs.get(l.id)!.length) learn(l, hello.pub);
    joined.push({ id: l.id, user: l.user, name: String(hello.name).slice(0, 100) });
  }
  const me = getData().device.user as ID,
    linkWith = (user: ID) =>
      r.links.find(l => l.user === user)?.id ?? getData().people.find(p => p.user === user)?.link,
    pubsOf = (user: ID) =>
      user === me ? myPubs() : (pubs.get(linkWith(user)!) ?? links.get(linkWith(user)!)?.pubs ?? []),
    found: News['spaces'] = new Map(),
    behind = new Set<ID>();
  for (const s of r.spaces) {
    let mine = spaces.get(s.id);
    if ((!mine || epochOf(mine) < s.epoch) && s.via) {
      const box = await openFrom(pubsOf(s.via), `${s.id}/key/${me}`, s.box);
      if (typeof box?.key === 'string' && epochOf(box) >= (mine ? epochOf(mine) : 0))
        mine = {
          ...(mine ?? { id: s.id, key: box.key, users: s.users, group: s.grp ? String(box.group) : undefined }),
          keys: box.keys,
        };
    }
    if (!mine && s.nvia) {
      const box = await openFrom(pubsOf(s.nvia), `${s.id}/keys/${me}`, s.nbox);
      if (typeof box?.key === 'string')
        mine = { id: s.id, key: box.key, keys: box.keys, users: s.users, group: s.grp ? String(box.group) : undefined };
    }
    const open: Record<ID, string | undefined> = {};
    if (mine) for (const u of s.users) open[u] = await openPub(mine.key, s.id, u, s.pubs[u]);
    if (mine && epochOf(mine) < s.epoch && s.nvia) {
      const from = [open[s.nvia], ...pubsOf(s.nvia)].filter(p => !!p) as string[],
        box = await openFrom(from, `${s.id}/keys/${me}`, s.nbox);
      if (epochOf(box ?? {}) > epochOf(mine)) mine = { ...mine, keys: box.keys };
    }
    if (mine) spaces.set(s.id, mine);
    if (!mine || epochOf(mine) < s.epoch) behind.add(s.id);
    found.set(s.id, { ...s, open });
  }
  // What I cannot read yet stays unread, and is asked for again.
  for (const s of behind)
    if (start[s] && !back.has(s)) cursors[s] = start[s];
    else delete cursors[s];
  for (let i = far.length; i--;) if (behind.has(far[i].s)) far.splice(i, 1);
  const news = await Promise.all(
    far.map(async f => ({ f, m: spaces.has(f.s) ? await readFar(spaces.get(f.s)!, f) : null })),
  );
  const nameless = news.some(n => !n.m) ? await hiddenNames([...spaces.values()]) : new Map<string, string>();

  return change(w => {
    const start = w.ops.size;
    if (joined.length) expectBills(w, 5); // their bills come next
    for (const j of joined) connect(w, w.get('links', j.id)!, j.user, j.name, pubs.get(j.id));
    for (const l of w.all('links')) {
      const there = r.links.some(x => x.id === l.id),
        known = pubs.get(l.id);
      if (there && !l.secret && known && known.join() !== (l.pubs ?? []).join()) w.put('links', { ...l, pubs: known });
      if (there || (l.secret && r.invites.includes(l.id))) continue;
      // Not there any more: cancelled, run out, or the friend stopped sharing.
      w.remove('links', l.id);
      const p = w.get('people', l.person);
      if (p?.link === l.id) {
        const { link: _, ...rest } = p;
        w.put('people', rest);
      }
    }
    for (const s of spaces.values()) {
      const there = r.spaces.find(x => x.id === s.id);
      if (!there) w.remove('spaces', s.id);
      else {
        const now = w.get('spaces', s.id);
        if (!now || there.users.join() !== now.users.join() || epochOf(now) < epochOf(s))
          w.put('spaces', { ...now, ...s, users: there.users });
      }
    }
    for (const s of back) {
      for (const m of w.all('mirror')) if (m.s === s) w.put('mirror', { ...m, r: 0, redo: true });
      w.edit('transactions', t => {
        if (t.share?.s === s) t.share.r = 0;
      });
      for (const t of ['groups', 'accounts', 'holdings', 'recurring'] as const)
        w.edit(t, r => {
          if (r.share?.s === s) r.share.r = 0;
        });
    }
    for (const { f, m } of news) {
      const id = m?.id ?? nameless.get(`${f.s}/${f.k}`),
        have = id ? w.get('mirror', id) : undefined;
      if (m && (!have || m.n > have.n || (m.n === have.n && m.by === have.by && m.at === have.at))) w.put('mirror', m);
      // Older than what I have seen, or not genuine: mine goes back up in its place.
      else if (have) w.put('mirror', { ...have, r: f.r, redo: true });
    }
    reconcile(w);
    const real = [...w.ops.values()].slice(start).some(o => o.t !== 'mirror');
    noteFriends(w);
    if (JSON.stringify(w.get('device', 'cursors')?.value) !== JSON.stringify(cursors))
      w.put('device', { id: 'cursors', value: cursors });
    if (w.get('device', 'reads')?.value !== READS) w.put('device', { id: 'reads', value: READS });
    return { touched: real, links: r.links, spaces: found, behind };
  }, 'sync');
}
/** Server name → record, for rows that cannot be read. */
async function hiddenNames(spaces: Space[]) {
  const out = new Map<string, string>();
  for (const m of records('mirror') as Mirror[]) {
    const s = spaces.find(x => x.id === m.s);
    if (s) out.set(`${s.id}/${await nameOf(s, m)}`, mirrorId(m.s, m.t, m.x));
  }
  return out;
}

/** Says whether there was anything to do. */
async function carryOut(plan: Plan, { behind }: News): Promise<boolean> {
  let did = false;
  const d = getData(),
    me = d.device.user as ID,
    linkTo = (user: ID) => records('links').find(l => l.id === d.people.find(p => p.user === user)?.link);
  const boxFor = async (s: Space, user: ID) => {
    const l = linkTo(user),
      pub = user === me ? await myPub() : l?.pubs?.[0];
    return (
      pub && {
        link: l?.id,
        box: await lockFor(pub, `${s.id}/key/${user}`, { key: s.key, keys: s.keys ?? [], group: s.group }),
        pub: await lockPub(s.key, s.id, user, pub),
      }
    );
  };
  for (const m of plan.make) {
    const space: Space = { id: uid(), key: newKey(), users: m.users, group: m.group },
      others = (await Promise.all(m.users.filter(u => u !== me).map(u => boxFor(space, u)))).filter(x => !!x);
    if (!others.length) continue;
    did = true;
    // Saved here first. If the reply is lost, the next round finds it on the server, or drops it and starts again.
    await change(w => w.put('spaces', space), 'sync');
    await api('POST', '/spaces', { id: space.id, ...((await boxFor(space, me)) as object), others, group: !!m.group });
    if (m.group)
      await change(w => {
        const g = w.get('groups', m.group!);
        if (g) w.put('groups', { ...g, share: { s: space.id, r: 0, was: { name: '', members: [] } } });
      }, 'sync');
  }
  for (const a of plan.add) {
    const s = records('spaces').find(x => x.id === a.s),
      box = s && !behind.has(s.id) && (await boxFor(s, a.user));
    if (!box) continue;
    did = true;
    await api('POST', '/spaces/members', { s: a.s, e: epochOf(s), ...box });
  }
  for (const a of plan.drop)
    await api('DELETE', `/spaces/members?s=${a.s}&user=${encodeURIComponent(a.user)}`).catch(gone);
  // They still have the key. The next round makes a new one first, and then sends the rest.
  if (plan.drop.length) return true;
  for (const left = [...plan.push]; left.length;) {
    // One space, one kind at a time, so that the order of the plan is kept.
    const batch: Out[] = [],
      rows: { k: string; b: number; v: string }[] = [],
      first = left[0],
      space = records('spaces').find(s => s.id === first.s),
      at = Date.now();
    let size = 0;
    while (left[0]?.s === first.s && batch.length < 300 && size < 1_000_000) {
      const o = left.shift()!;
      if (!space || behind.has(space.id)) continue;
      const row = await sealOut(space, o, me, at);
      size += row.v.length;
      batch.push(o);
      rows.push(row);
    }
    if (!rows.length || !space) continue;
    did = true;
    const r = await api<{ r: number; accepted: string[] }>('POST', '/spaces/push', {
      s: first.s,
      e: epochOf(space),
      push: rows,
      news: batch.some(o => o.news),
    }).catch(gone);
    if (r)
      await change(
        w =>
          arrived(
            w,
            batch.filter((_, i) => r.accepted.includes(rows[i].k)),
            r.r,
            at,
          ),
        'sync',
      );
  }
  return did;
}
/** No longer shared with me. The next look at the server sorts it out. */
const gone = (e: unknown): undefined => {
  if (!(e instanceof ServerError && e.status === 404)) throw e;
};

/* ---------- Invitations ---------- */
/**
 * For a while, this device looks for news every few seconds. When an invitation is accepted, the two devices take
 * turns: one has to see it and send its bills before the other can fetch them.
 */
const expectBills = (w: Writer, minutes: number) =>
  w.put('device', { id: 'expecting', value: Date.now() + minutes * 60_000 });
const own = async () => {
  const user = await local.get<ID>('user');
  if (!user || !(await local.get('account'))) throw new Error('Sign in on the Account page first.');
  return user;
};
/** The link to send to a friend. The secret is after the #, which browsers never send to a server. */
export const inviteLink = (secret: string) =>
  `${location.origin}${location.pathname}#/join/${secret.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
/** Accepts a whole link, or just its last part. */
export function secretIn(typed: string): string | null {
  const s = /(?:^|\/join\/)([\w-]{43})\s*$/.exec(typed.trim())?.[1];
  return s ? s.replace(/-/g, '+').replace(/_/g, '/') + '=' : null;
}
/**
 * Makes an invitation.
 * @param email only someone who signs in to Google with this address can accept it
 * @returns the secret for the link
 */
export async function invite(person: ID, email: string, myName: string): Promise<string> {
  const user = await own(),
    secret = newKey(),
    id = await inviteId(secret),
    key = newKey();
  const box = await lockBox(secret, `${id}/invite`, { key, name: myName, user, pub: await myPub() });
  const { until, asksFirst } = await api<{ until: number; asksFirst?: boolean }>('POST', '/invites', {
    id,
    box,
    email: email.trim(),
  });
  await change(w => {
    w.put('links', { id, person, key, secret, email: email.trim(), until, asksFirst });
    expectBills(w, 15);
    w.update('settings', 'main', { name: myName });
  });
  return inviteLink(secret);
}
/** Withdraws an invitation. */
export async function cancelInvite(id: ID) {
  await api('DELETE', `/invites?id=${id}`);
  await change(w => w.remove('links', id));
}
/** What an invitation says about the person who made it. */
export interface Invitation {
  id: ID;
  key: string;
  name: string;
  user: ID;
  pub: string;
}
/** Opens an invitation, without accepting it. */
export async function readInvite(secret: string): Promise<Invitation> {
  await own();
  const id = await inviteId(secret),
    { box } = await api<{ box: string }>('GET', `/invites?id=${id}`),
    i = await openBox(secret, `${id}/invite`, box).catch(() => null);
  if (typeof i?.key !== 'string' || typeof i.user !== 'string' || typeof i.pub !== 'string')
    throw new Error('This invitation is damaged.');
  return { id, key: i.key, user: i.user, pub: i.pub, name: String(i.name ?? '').slice(0, 100) || 'Your friend' };
}
/** `person`: who they are in my list already, if they are. */
export async function acceptInvite(i: Invitation, person: ID | undefined, myName: string) {
  const user = await own(),
    link = { id: i.id, person: person ?? uid(), key: i.key, pubs: [i.pub] },
    hello = await lockBox(i.key, `${i.id}/hello`, { name: myName, user, pub: await myPub() });
  // Saved first: if the answer gets lost on the way, the next sync finishes it.
  await change(w => {
    w.update('settings', 'main', { name: myName });
    w.put('links', { ...link, from: { user: i.user, name: i.name } });
  });
  try {
    const r = await api<{ user: ID }>('POST', '/invites/accept', { id: i.id, hello });
    if (r.user !== i.user) throw new ServerError(400, 'This invitation is damaged.');
  } catch (e) {
    if (e instanceof ServerError) await change(w => w.remove('links', i.id));
    throw e;
  }
  await change(w => {
    connect(w, link, i.user, i.name);
    expectBills(w, 15);
    w.remove('device', 'invite');
  }, 'sync');
}
/** Both keep the bills they have, as their own copies. */
export async function stopSharing(link: ID) {
  await api('DELETE', `/links?id=${link}`);
}
/** Leaves a shared group. The others get a new key. */
export async function leaveGroup(space: ID) {
  await api('DELETE', `/spaces/members?s=${space}&user=${await own()}`);
}
