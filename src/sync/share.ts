/** Exchanges shared bills with friends: invitations, connections, and the records themselves. */
import {
  arrived,
  connect,
  inviteId,
  lockBox,
  nameOf,
  newKey,
  openBox,
  outgoing,
  readFar,
  reconcile,
  sealOut,
  type Far,
  type Out,
  type Plan,
} from '../data/shared';
import { change, getData, local, records, uid } from '../data/store';
import { mirrorId, type Mirror, type Space } from '../lib/sharing';
import type { ID } from '../lib/types';
import { api, ServerError } from './api';

type Cursor = [r: number, k: string];
interface Reply {
  links: { id: ID; user: ID; hello: string | null }[];
  invites: ID[];
  spaces: { id: ID; rev: number; grp: number; link: ID | null; box: string; users: ID[] }[];
  rows: Far[];
  more: boolean;
}
const DONE = Symbol();

/** Says whether anything of my own changed, so that my other devices hear of it too. */
export async function shareBills(): Promise<boolean> {
  if (!records('links').length && !records('spaces').length) return false;
  let touched = false;
  for (let round = 0; round < 12; round++) {
    if (await fetchNews()) touched = true;
    const plan = await change(w => outgoing(w), 'sync');
    if ((await carryOut(plan)) === DONE) return touched || round > 0;
    touched = true;
  }
  return touched;
}

async function fetchNews(): Promise<boolean> {
  const cursors = { ...((await local.get<Record<ID, Cursor>>('cursors')) ?? {}) },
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
    joined: { id: ID; user: ID; name: string }[] = [];
  for (const l of r.links) {
    const mine = links.get(l.id);
    if (mine?.from?.user === l.user) joined.push({ id: l.id, ...mine.from });
    if (!mine?.secret || !l.hello) continue;
    const hello = await openBox(mine.key, `${l.id}/hello`, l.hello).catch(() => null);
    // Only someone who had the link can have written this, and it names the account the server must agree with.
    if (hello?.user === l.user) joined.push({ id: l.id, user: l.user, name: String(hello.name).slice(0, 100) });
  }
  for (const s of r.spaces) {
    if (spaces.has(s.id) || !s.link) continue;
    const key = links.get(s.link)?.key,
      box = key && (await openBox(key, `${s.id}/key`, s.box).catch(() => null));
    if (typeof box?.key === 'string')
      spaces.set(s.id, { id: s.id, key: box.key, users: s.users, group: s.grp ? String(box.group) : undefined });
  }
  const news = await Promise.all(
    far.map(async f => ({ f, m: spaces.has(f.s) ? await readFar(spaces.get(f.s)!, f) : null })),
  );
  const nameless = news.some(n => !n.m) ? await hiddenNames([...spaces.values()]) : new Map<string, string>();

  return change(w => {
    const start = w.ops.size;
    for (const j of joined) connect(w, w.get('links', j.id)!, j.user, j.name);
    for (const l of w.all('links')) {
      const there = r.links.some(x => x.id === l.id);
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
      else if (!w.get('spaces', s.id) || there.users.join() !== s.users.join())
        w.put('spaces', { ...s, users: there.users });
    }
    for (const s of back) {
      for (const m of w.all('mirror')) if (m.s === s) w.put('mirror', { ...m, r: 0, redo: true });
      w.edit('transactions', t => {
        if (t.share?.s === s) t.share.r = 0;
      });
      w.edit('groups', g => {
        if (g.share?.s === s) g.share.r = 0;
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
    if (JSON.stringify(w.get('device', 'cursors')?.value) !== JSON.stringify(cursors))
      w.put('device', { id: 'cursors', value: cursors });
    return real;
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

async function carryOut(plan: Plan): Promise<typeof DONE | void> {
  if (!plan.push.length && !plan.make.length && !plan.add.length && !plan.drop.length) return DONE;
  const d = getData(),
    me = d.device.user as ID,
    linkTo = (user: ID) => records('links').find(l => l.id === d.people.find(p => p.user === user)?.link);
  const boxFor = async (s: ID, key: string, group: ID | undefined, user: ID) => {
    const l = linkTo(user);
    return l && { link: l.id, box: await lockBox(l.key, `${s}/key`, { key, group }) };
  };
  for (const m of plan.make) {
    const space: Space = { id: uid(), key: newKey(), users: m.users, group: m.group },
      others = (
        await Promise.all(m.users.filter(u => u !== me).map(u => boxFor(space.id, space.key, m.group, u)))
      ).filter(x => !!x);
    if (!others.length) continue;
    // Saved here first. If the reply is lost, the next round finds it on the server, or drops it and starts again.
    await change(w => w.put('spaces', space), 'sync');
    await api('POST', '/spaces', { id: space.id, box: await lockBox(space.key, 'own', {}), others, group: !!m.group });
    if (m.group)
      await change(w => {
        const g = w.get('groups', m.group!);
        if (g) w.put('groups', { ...g, share: { s: space.id, r: 0, was: { name: '', members: [] } } });
      }, 'sync');
  }
  for (const a of plan.add) {
    const s = records('spaces').find(x => x.id === a.s),
      box = s && (await boxFor(s.id, s.key, s.group, a.user));
    if (box) await api('POST', '/spaces/members', { s: a.s, ...box });
  }
  for (const a of plan.drop)
    await api('DELETE', `/spaces/members?s=${a.s}&user=${encodeURIComponent(a.user)}`).catch(gone);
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
      if (!space) continue;
      const row = await sealOut(space, o, me, at);
      size += row.v.length;
      batch.push(o);
      rows.push(row);
    }
    if (!rows.length) continue;
    const r = await api<{ r: number; accepted: string[] }>('POST', '/spaces/push', { s: first.s, push: rows }).catch(
      gone,
    );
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
}
/** No longer shared with me. The next look at the server sorts it out. */
const gone = (e: unknown) => {
  if (!(e instanceof ServerError && e.status === 404)) throw e;
};

/* ---------- Invitations ---------- */
const own = async () => {
  const user = await local.get<ID>('user');
  if (!user || !(await local.get('account'))) throw new Error('Sign in on the Account page first.');
  return user;
};
export const inviteLink = (secret: string) =>
  `${location.origin}${location.pathname}#/join/${secret.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
/** Accepts a whole link, or just its last part. */
export function secretIn(typed: string): string | null {
  const s = /(?:^|\/join\/)([\w-]{43})\s*$/.exec(typed.trim())?.[1];
  return s ? s.replace(/-/g, '+').replace(/_/g, '/') + '=' : null;
}
export async function invite(person: ID, email: string, myName: string): Promise<string> {
  const user = await own(),
    secret = newKey(),
    id = await inviteId(secret),
    key = newKey();
  const box = await lockBox(secret, `${id}/invite`, { key, name: myName, user });
  const { until } = await api<{ until: number }>('POST', '/invites', { id, box, email: email.trim() });
  await change(w => {
    w.put('links', { id, person, key, secret, email: email.trim(), until });
    w.update('settings', 'main', { name: myName });
  });
  return inviteLink(secret);
}
export async function cancelInvite(id: ID) {
  await api('DELETE', `/invites?id=${id}`);
  await change(w => w.remove('links', id));
}
export interface Invitation {
  id: ID;
  key: string;
  name: string;
  user: ID;
}
export async function readInvite(secret: string): Promise<Invitation> {
  await own();
  const id = await inviteId(secret),
    { box } = await api<{ box: string }>('GET', `/invites?id=${id}`),
    i = await openBox(secret, `${id}/invite`, box).catch(() => null);
  if (typeof i?.key !== 'string' || typeof i.user !== 'string') throw new Error('This invitation is damaged.');
  return { id, key: i.key, user: i.user, name: String(i.name ?? '').slice(0, 100) || 'Your friend' };
}
/** `person`: who they are in my list already, if they are. */
export async function acceptInvite(i: Invitation, person: ID | undefined, myName: string) {
  const user = await own(),
    link = { id: i.id, person: person ?? uid(), key: i.key },
    hello = await lockBox(i.key, `${i.id}/hello`, { name: myName, user });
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
    w.remove('device', 'invite');
  }, 'sync');
}
/** Both keep the bills they have, as their own copies. */
export async function stopSharing(link: ID) {
  await api('DELETE', `/links?id=${link}`);
}
export async function leaveGroup(space: ID) {
  await api('DELETE', `/spaces/members?s=${space}&user=${await own()}`);
}
