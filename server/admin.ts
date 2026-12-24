/**
 * For whoever runs the server: how much it is used, a switch for maintenance, and pausing or removing an account.
 * Accounts have only a random number here. The server knows no names, and an address only while someone asks to be let
 * in (access.ts).
 * @module
 */
import { accessName, type Asker, IN, WAITING } from './access';
import { Refused, whole, type Database } from './common';

const DAY = 864e5;
/** Only the day: when exactly someone uses ExFin is nobody's business. */
const day = (t: number | null) => (t === null ? null : t - (t % DAY));
/** What is set at the moment. */
export async function serverState(db: Database): Promise<{ closed?: string; full: boolean; open: boolean }> {
  const { results } = await db.prepare('SELECT k, v FROM state').all<{ k: string; v: string }>(),
    get = (k: string) => results.find(r => r.k === k)?.v;
  return { closed: get('closed'), full: get('full') === '1', open: get('open') === '1' };
}
/** One account, as the person running the server sees it. */
interface Usage {
  id: string;
  created: number;
  entries: number;
  blocked: number;
  access: number;
  seen: number | null;
  devices: number;
  files: number;
}
/**
 * Answers the requests of the admin page.
 * @param at the method and path
 * @param me the account asking, which was already found to be allowed to
 * @param others what other parts of the server do for this page: `remove` deletes everything there is of an account,
 *   `decide` answers someone who asks, and `ask` lists them
 * @returns the answer, or undefined if the request is for another part
 */
export async function admin(
  at: string,
  body: () => Promise<Record<string, unknown>>,
  me: string,
  db: Database,
  most: number,
  others: {
    remove(user: string): Promise<void>;
    decide(b: Record<string, unknown>): Promise<void>;
    ask(db: Database): Promise<Asker[]>;
  },
): Promise<object | undefined> {
  if (at === 'GET /admin') {
    const now = Date.now(),
      [accounts, active, totals] = await db.batch([
        db.prepare(
          `SELECT id, created, entries, blocked, access,
             (SELECT max(seen) FROM sessions WHERE user = users.id) AS seen,
             (SELECT count(*) FROM sessions WHERE user = users.id AND joined = 1) AS devices,
             (SELECT coalesce(sum(size), 0) FROM files WHERE user = users.id) AS files
           FROM users WHERE access <> ${WAITING} ORDER BY entries DESC, created LIMIT 500`,
        ),
        db
          .prepare(
            `SELECT count(DISTINCT CASE WHEN seen > ?1 THEN user END) AS week, count(DISTINCT user) AS month
             FROM sessions WHERE seen > ?2`,
          )
          .bind(now - 7 * DAY, now - 30 * DAY),
        db.prepare(
          `SELECT (SELECT count(*) FROM users WHERE access = ${IN}) AS accounts, (SELECT coalesce(sum(entries), 0) FROM users) AS entries,
             (SELECT coalesce(sum(size), 0) FROM files) AS files, (SELECT count(*) FROM spaces) AS spaces,
             (SELECT coalesce(sum(entries), 0) FROM spaces) AS shared`,
        ),
      ]);
    return {
      ...(await serverState(db)),
      ...totals.results[0],
      ...active.results[0],
      most,
      /** Only Cloudflare says how large the database is. */
      size: accounts.meta?.size_after,
      asking: (await others.ask(db)).map(a => ({ ...a, created: day(a.created) })),
      list: (accounts.results as Usage[]).map(u => ({
        ...u,
        created: day(u.created),
        seen: day(u.seen),
        blocked: !!u.blocked,
        access: accessName(u.access),
        me: u.id === me,
      })),
    };
  }
  if (at === 'PUT /admin') {
    const b = await body(),
      set = (k: string, v: string | null) =>
        v === null
          ? db.prepare('DELETE FROM state WHERE k = ?').bind(k)
          : db.prepare('INSERT OR REPLACE INTO state (k, v) VALUES (?, ?)').bind(k, v);
    if (typeof b.open !== 'boolean' && b.open !== undefined) throw new Refused(400, 'Not understood.');
    if (typeof b.full !== 'boolean' || !(b.closed === null || (typeof b.closed === 'string' && b.closed.length <= 300)))
      throw new Refused(400, 'Not understood.');
    await db.batch([set('closed', b.closed), set('full', b.full ? '1' : null)]);
    if (b.open !== undefined) await set('open', b.open ? '1' : null).run();
    return {};
  }
  if (at === 'PUT /admin/account') {
    const b = await body(),
      blocked = whole(b.blocked, 1);
    if (typeof b.id !== 'string' || b.id === me) throw new Refused(400, 'You can’t pause your own account.');
    await db.prepare('UPDATE users SET blocked = ? WHERE id = ?').bind(blocked, b.id).run();
    return {};
  }
  if (at === 'POST /admin/access') {
    await others.decide(await body());
    return {};
  }
  if (at === 'POST /admin/remove') {
    const { id } = await body();
    if (typeof id !== 'string' || id === me)
      throw new Refused(400, 'Your own account can only be deleted on the Account page.');
    // Paused first: two steps, because this can't be undone, and its devices then send nothing halfway.
    const u = await db
      .prepare('SELECT blocked, access FROM users WHERE id = ?')
      .bind(id)
      .first<{ blocked: number; access: number }>();
    if (u && !u.blocked && u.access === IN) throw new Refused(409, 'Pause this account first.');
    if (u) await others.remove(id);
    return {};
  }
}
