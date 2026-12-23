/**
 * Bills shared between people. The server knows who is connected to whom and which of them share a space,
 * and passes encrypted records between them. It cannot read a name, an amount or a key.
 *
 * Every request about a space goes through `inSpace`, and about a connection through `myLink`.
 * @module
 */
import { coded, newKeys, PAGE, Refused, whole, type Database, type Statement } from './common';
import { seen } from './push';

const WEEK = 7 * 864e5,
  MAX_INVITES = 20,
  MAX_LINKS = 200,
  MAX_SPACES = 500,
  MAX_FROM_ONE = 100, // spaces one friend can put me in
  MAX_MEMBERS = 20,
  MAX_SHARED = 50_000,
  MAX_BILL = 150_000,
  MAX_KEYS = 20_000;

/** The person making the request. */
export interface Who {
  /** The signed-in device. */
  id: string;
  user: string;
  /** Keyed hash of the address Google confirmed at sign-in. */
  email: string | null;
}
const name = (v: unknown): string => {
  if (typeof v !== 'string' || !/^[\w-]{16,64}$/.test(v)) throw new Refused(400, 'Not understood.');
  return v;
};
const count = async (db: Database, sql: string, ...v: unknown[]) =>
  (await db
    .prepare(`SELECT count(*) AS n FROM ${sql}`)
    .bind(...v)
    .first<{ n: number }>())!.n;
async function inSpace(db: Database, user: string, space: unknown): Promise<string> {
  const s = name(space),
    ok = await db.prepare('SELECT 1 AS ok FROM members WHERE space = ? AND user = ?').bind(s, user).first();
  if (!ok) throw new Refused(404, 'This is no longer shared with you.');
  return s;
}
/**
 * Counts for everyone, not only the one who asks, and for each friend apart:
 * a hostile friend must not be able to use up all my room.
 */
async function roomFor(db: Database, me: string, others: string[], links: string[]) {
  const [all, mine] = await db.batch([
    db
      .prepare(
        `SELECT count(*) AS n FROM members WHERE user IN (SELECT value FROM json_each(?))
         GROUP BY user ORDER BY n DESC LIMIT 1`,
      )
      .bind(JSON.stringify([me, ...others])),
    db
      .prepare(
        `SELECT count(*) AS n FROM members
         WHERE user IN (SELECT value FROM json_each(?)) AND link IN (SELECT value FROM json_each(?))
         GROUP BY user, link ORDER BY n DESC LIMIT 1`,
      )
      .bind(JSON.stringify(others), JSON.stringify(links)),
  ]);
  const most = (x: typeof all) => (x.results[0] as { n: number } | undefined)?.n ?? 0;
  if (most(all) >= MAX_SPACES || most(mine) >= MAX_FROM_ONE)
    throw new Refused(507, 'One of you shares with too many different groups of people.');
}
/** The other person in a connection of mine. */
async function myLink(db: Database, user: string, link: unknown): Promise<string> {
  const l = await db
    .prepare('SELECT a, b FROM links WHERE id = ?1 AND (a = ?2 OR b = ?2)')
    .bind(name(link), user)
    .first<{ a: string; b: string }>();
  if (!l) throw new Refused(404, 'You are not connected to this person.');
  return l.a === user ? l.b : l.a;
}
/** Spaces nobody is in any more. */
export const emptySpaces = (db: Database) =>
  db.prepare('DELETE FROM spaces WHERE id NOT IN (SELECT space FROM members)');

type Body = Record<string, unknown>;
/**
 * Null when the request is not about sharing.
 * @param news called with a space in which a person, and not only the app, changed something
 */
export async function sharing(
  at: string,
  q: URLSearchParams,
  body: () => Promise<Body>,
  me: Who,
  db: Database,
  hashEmail: (address: string) => Promise<string>,
  news: (space: string) => void,
): Promise<object | null> {
  const now = Date.now();
  if (at === 'POST /pubs') {
    // My own public key, wherever others need it.
    const b = await body(),
      list = (v: unknown, id: string) =>
        JSON.stringify(
          (Array.isArray(v) ? (v as Body[]) : []).slice(0, MAX_SPACES * 2).map(x => ({
            id: name(x?.[id]),
            pub: coded(x?.pub, 1000),
          })),
        ),
      links = list(b.links, 'id'),
      pub = (table: string, id: string) =>
        `(SELECT value->>'pub' FROM json_each(?1) WHERE value->>'id' = ${table}.${id})`,
      mine = "IN (SELECT value->>'id' FROM json_each(?1))";
    await db.batch([
      db.prepare(`UPDATE links SET pa = ${pub('links', 'id')} WHERE a = ?2 AND id ${mine}`).bind(links, me.user),
      db.prepare(`UPDATE links SET pb = ${pub('links', 'id')} WHERE b = ?2 AND id ${mine}`).bind(links, me.user),
      db
        .prepare(`UPDATE members SET pub = ${pub('members', 'space')} WHERE user = ?2 AND space ${mine}`)
        .bind(list(b.spaces, 's'), me.user),
    ]);
    return {};
  }
  if (at === 'POST /invites') {
    const b = await body();
    if (typeof b.email !== 'string' || b.email.length > 320 || !/^\S+@\S+\.\S+$/.test(b.email.trim()))
      throw new Refused(400, 'Enter a full email address.');
    const email = await hashEmail(b.email);
    if (email === me.email) throw new Refused(400, 'That is your own address. Enter your friend’s.');
    await db.prepare('DELETE FROM invites WHERE until < ?').bind(now).run();
    if ((await count(db, 'invites WHERE user = ?', me.user)) >= MAX_INVITES)
      throw new Refused(429, 'You have too many open invitations. Cancel one first.');
    const until = now + WEEK;
    await db
      .prepare('INSERT INTO invites (id, user, email, box, until) VALUES (?, ?, ?, ?, ?)')
      .bind(name(b.id), me.user, email, coded(b.box, 4000), until)
      .run();
    return { until };
  }
  if (at === 'GET /invites' || at === 'POST /invites/accept') {
    const b = at === 'GET /invites' ? null : await body(),
      i = await db
        .prepare('SELECT id, user, email, box FROM invites WHERE id = ? AND until > ?')
        .bind(name(b ? b.id : q.get('id')), now)
        .first<{ id: string; user: string; email: string; box: string }>();
    if (!i) throw new Refused(404, 'This invitation was already used, cancelled or is over a week old.');
    if (i.user === me.user) throw new Refused(409, 'This is your own invitation. Send it to your friend.');
    if (i.email !== me.email)
      throw new Refused(409, 'This invitation is for another email address. Sign in to ExFin with that one.');
    if (!b) return { box: i.box };
    for (const u of [me.user, i.user])
      if ((await count(db, 'links WHERE a = ?1 OR b = ?1', u)) >= MAX_LINKS)
        throw new Refused(507, 'One of you is connected to too many people.');
    const twice = await db
      .prepare('SELECT 1 AS ok FROM links WHERE (a = ?1 AND b = ?2) OR (a = ?2 AND b = ?1)')
      .bind(me.user, i.user)
      .first();
    if (twice) throw new Refused(409, 'You two already share bills.');
    // Using the invitation up and making the connection happen together, so it works once. The box goes too:
    // an old chat message plus a stolen database must not open anything.
    const [made] = await db.batch([
      db
        .prepare('INSERT INTO links (id, a, b, hello) SELECT id, user, ?, ? FROM invites WHERE id = ? RETURNING id')
        .bind(me.user, coded(b.hello, 4000), i.id),
      db.prepare('DELETE FROM invites WHERE id = ?').bind(i.id),
    ]);
    if (!made.results.length) throw new Refused(404, 'This invitation was already used.');
    return { user: i.user };
  }
  if (at === 'DELETE /invites') {
    await db
      .prepare('DELETE FROM invites WHERE id = ? AND user = ?')
      .bind(name(q.get('id')), me.user)
      .run();
    return {};
  }
  if (at === 'DELETE /links') {
    const id = name(q.get('id')),
      other = await myLink(db, me.user, id);
    const both = `SELECT m.space FROM members m JOIN members o ON o.space = m.space JOIN spaces s ON s.id = m.space
                  WHERE m.user = ?1 AND o.user = ?2 AND s.grp = 0`;
    await db.batch([
      db.prepare('DELETE FROM links WHERE id = ?').bind(id),
      // Just the two of us: all of it goes. With others in it: the other person leaves.
      db
        .prepare(
          `DELETE FROM spaces WHERE id IN (${both}) AND (SELECT count(*) FROM members WHERE space = spaces.id) = 2`,
        )
        .bind(me.user, other),
      db.prepare(`DELETE FROM members WHERE user = ?2 AND space IN (${both})`).bind(me.user, other),
    ]);
    return {};
  }
  if (at === 'POST /spaces') {
    const b = await body(),
      id = name(b.id),
      own = coded(b.box, MAX_KEYS),
      others = Array.isArray(b.others) ? (b.others as Body[]) : [];
    if (!others.length || others.length >= MAX_MEMBERS) throw new Refused(400, 'Not understood.');
    const add: Statement[] = [],
      users: string[] = [],
      links: string[] = [];
    for (const o of others) {
      const user = await myLink(db, me.user, o?.link);
      users.push(user);
      links.push(name(o.link));
      add.push(
        db
          .prepare('INSERT INTO members (space, user, link, box, via, pub) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(id, user, name(o.link), coded(o.box, MAX_KEYS), me.user, coded(o.pub, 1000)),
      );
    }
    await roomFor(db, me.user, users, links);
    await db.batch([
      db.prepare('INSERT INTO spaces (id, grp, holders) VALUES (?, ?, ?)').bind(id, b.group ? 1 : 0, others.length + 1),
      db
        .prepare('INSERT INTO members (space, user, box, via, pub) VALUES (?1, ?2, ?3, ?2, ?4)')
        .bind(id, me.user, own, coded(b.pub, 1000)),
      ...add,
    ]);
    return {};
  }
  if (at === 'POST /spaces/members') {
    const b = await body(),
      s = await inSpace(db, me.user, b.s),
      user = await myLink(db, me.user, b.link);
    if ((await count(db, 'members WHERE space = ?', s)) >= MAX_MEMBERS) throw new Refused(507, 'This group is full.');
    await roomFor(db, me.user, [user], [name(b.link)]);
    // Only with the current key: the box would be of no use otherwise.
    const e = whole(b.e);
    await db.batch([
      db
        .prepare(
          `UPDATE spaces SET holders = holders + 1
           WHERE id = ?1 AND epoch = ?2 AND NOT EXISTS (SELECT 1 FROM members WHERE space = ?1 AND user = ?3)`,
        )
        .bind(s, e, user),
      db
        .prepare(
          `INSERT INTO members (space, user, link, box, via, pub)
           SELECT ?1, ?3, ?4, ?5, ?6, ?7 FROM spaces WHERE id = ?1 AND epoch = ?2 ON CONFLICT DO NOTHING`,
        )
        .bind(s, e, user, name(b.link), coded(b.box, MAX_KEYS), me.user, coded(b.pub, 1000)),
    ]);
    return {};
  }
  if (at === 'POST /spaces/key') {
    // A new key, in a box for each person who is in the space at this moment: nobody else, and nobody left out.
    const b = await body(),
      s = await inSpace(db, me.user, b.s),
      from = whole(b.from),
      to = whole(b.to, 1_000_000),
      boxes = (Array.isArray(b.boxes) ? (b.boxes as Body[]) : []).map(x => ({
        user: name(x?.user),
        box: coded(x?.box, MAX_KEYS),
      })),
      n = boxes.length,
      all = JSON.stringify(boxes),
      mark = crypto.randomUUID();
    if (!n || n > MAX_MEMBERS || to <= from || new Set(boxes.map(x => x.user)).size !== n)
      throw new Refused(400, 'Not understood.');
    const out = await db.batch([
      db
        .prepare(
          `UPDATE spaces SET epoch = ?3, holders = ?4, mark = ?5
           WHERE id = ?1 AND epoch = ?2 AND (SELECT count(*) FROM members WHERE space = ?1) = ?4
             AND (SELECT count(*) FROM members WHERE space = ?1
                  AND user IN (SELECT value->>'user' FROM json_each(?6))) = ?4
             AND EXISTS (SELECT 1 FROM members WHERE space = ?1 AND user = ?7)`,
        )
        .bind(s, from, to, n, mark, all, me.user),
      db
        .prepare(
          `UPDATE members SET nvia = ?3,
             nbox = (SELECT value->>'box' FROM json_each(?2) WHERE value->>'user' = members.user)
           WHERE space = ?1 AND EXISTS (SELECT 1 FROM spaces WHERE id = ?1 AND mark = ?4)`,
        )
        .bind(s, all, me.user, mark),
      db.prepare('SELECT 1 AS ok FROM spaces WHERE id = ? AND mark = ?').bind(s, mark),
    ]);
    return { done: out[2].results.length > 0 };
  }
  if (at === 'DELETE /spaces/members') {
    const s = await inSpace(db, me.user, q.get('s'));
    await db.batch([
      db.prepare('DELETE FROM members WHERE space = ? AND user = ?').bind(s, name(q.get('user'))),
      emptySpaces(db),
    ]);
    return {};
  }
  if (at === 'POST /spaces/push') {
    const b = await body(),
      s = await inSpace(db, me.user, b.s),
      e = whole(b.e),
      rows = (Array.isArray(b.push) ? (b.push as Body[]) : []).map(p => ({
        k: coded(p?.k, 40),
        b: whole(p?.b),
        v: coded(p?.v, MAX_BILL),
      }));
    if (!rows.length || rows.length > 500) throw new Refused(400, 'Not understood.');
    const keys = JSON.stringify(rows.map(r => r.k)),
      added = newKeys('shared', 'space'),
      n = await db
        .prepare(`SELECT entries, ${added} AS added FROM spaces WHERE id = ?1`)
        .bind(s, keys)
        .first<{ entries: number; added: number }>();
    if (n?.added && n.entries + n.added > MAX_SHARED) throw new Refused(507, 'This is full. Start a new group.');
    const allowed = `EXISTS (SELECT 1 FROM members WHERE space = ?1 AND user = ?3)
             AND EXISTS (SELECT 1 FROM spaces WHERE id = ?1 AND epoch = ?4
                         AND holders <= (SELECT count(*) FROM members WHERE space = ?1))`;
    const out = await db.batch([
      // The total goes up in the same step, and on the same conditions, as the writing below.
      db
        .prepare(
          `UPDATE spaces SET rev = rev + 1, entries = entries + CASE WHEN ${allowed} THEN ${added} ELSE 0 END
           WHERE id = ?1`,
        )
        .bind(s, keys, me.user, e),
      // Checked again here, in the same step as the writing: still a member, locked with the current key,
      // and nobody who has that key has left.
      db
        .prepare(
          `INSERT INTO shared (space, k, r, base, by, v)
           SELECT ?1, value->>'k', (SELECT rev FROM spaces WHERE id = ?1), value->>'b', ?3, value->>'v'
           FROM json_each(?2) WHERE ${allowed}
           ON CONFLICT (space, k) DO UPDATE SET r = excluded.r, base = excluded.base, by = excluded.by, v = excluded.v
           WHERE shared.r = excluded.base`,
        )
        .bind(s, JSON.stringify(rows), me.user, e),
      db.prepare('SELECT k, r FROM shared WHERE space = ?1 AND r = (SELECT rev FROM spaces WHERE id = ?1)').bind(s),
    ]);
    const done = out[2].results as { k: string; r: number }[];
    if (b.news === true && done.length) news(s);
    return { r: done[0]?.r ?? 0, accepted: done.map(d => d.k) };
  }
  if (at === 'POST /shared') {
    // Everything about me, and what is new in each space since the place the device has read up to.
    const b = await body(),
      after = Array.isArray(b.after) ? (b.after as unknown[][]) : null;
    if (!after || after.length > MAX_SPACES * 2) throw new Refused(400, 'Not understood.');
    const from = after.map(x => {
      if (!Array.isArray(x) || typeof x[2] !== 'string' || x[2].length > 40) throw new Refused(400, 'Not understood.');
      return { s: name(x[0]), r: whole(x[1]), k: x[2] };
    });
    const [links, open, spaces, members, rows] = (
      await db.batch([
        db
          .prepare(
            'SELECT id, CASE WHEN a = ?1 THEN b ELSE a END AS user, CASE WHEN a = ?1 THEN hello END AS hello, CASE WHEN a = ?1 THEN pb ELSE pa END AS pub, CASE WHEN a = ?1 THEN pa ELSE pb END AS mine FROM links WHERE a = ?1 OR b = ?1',
          )
          .bind(me.user),
        db.prepare('SELECT id FROM invites WHERE user = ? AND until > ?').bind(me.user, now),
        db
          .prepare(
            `SELECT s.id, s.rev, s.grp, s.epoch, m.box, m.via, m.nbox, m.nvia,
               (SELECT count(*) FROM members WHERE space = s.id) < s.holders AS stale
             FROM members m JOIN spaces s ON s.id = m.space WHERE m.user = ?`,
          )
          .bind(me.user),
        db
          .prepare(
            'SELECT o.space, o.user, o.pub FROM members m JOIN members o ON o.space = m.space WHERE m.user = ? ORDER BY o.user',
          )
          .bind(me.user),
        db
          .prepare(
            `SELECT x.space AS s, x.k, x.r, x.by, x.v
             FROM members m
             LEFT JOIN (SELECT value->>'s' AS s, value->>'r' AS r, value->>'k' AS k FROM json_each(?2)) c ON c.s = m.space
             JOIN shared x ON x.space = m.space AND (x.r, x.k) > (coalesce(c.r, 0), coalesce(c.k, ''))
             WHERE m.user = ?1 ORDER BY x.space, x.r, x.k LIMIT ?3`,
          )
          .bind(me.user, JSON.stringify(from), PAGE + 1),
        seen(db, me.id),
      ])
    ).map(x => x.results as any[]);
    return {
      links,
      invites: open.map(i => i.id),
      spaces: spaces.map(s => {
        const all = members.filter(m => m.space === s.id);
        return { ...s, users: all.map(m => m.user), pubs: Object.fromEntries(all.map(m => [m.user, m.pub])) };
      }),
      rows: rows.slice(0, PAGE),
      more: rows.length > PAGE,
    };
  }
  return null;
}
