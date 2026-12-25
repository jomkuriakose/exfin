/**
 * Who may use the server. Someone new asks by signing in, and whoever runs the server lets them in or not. ExFin
 * itself needs no permission: it works on the device without an account.
 * @module
 */
import { Refused, type Database } from './common';
import { lock, notify, unlock, type Secrets } from './push';

/** What a person may do: wait for the decision, use the server, or go on without it. */
export const WAITING = 0,
  IN = 1,
  NOT_IN = 2;
/** How the app calls it. Nothing for those who are in. */
export const accessName = (n: number) => (n === WAITING ? 'waiting' : n === NOT_IN ? 'refused' : undefined);
/** Encrypts the address someone asks with. It is deleted when the request is answered. */
export const hideAddress = (env: Secrets, address: string) => lock(env, address, 'access/key');

/** How many people wait for an answer. */
export const waiting = async (db: Database) =>
  (await db.prepare(`SELECT count(*) AS n FROM users WHERE access = ${WAITING}`).first<{ n: number }>())!.n;
/** Someone who waits for an answer. */
export interface Asker {
  id: string;
  created: number;
  who: string | null;
}
/** Those who wait, the longest first, with their addresses. */
export async function askers(db: Database, env: Secrets): Promise<Asker[]> {
  const { results } = await db
    .prepare(`SELECT id, created, who FROM users WHERE access = ${WAITING} ORDER BY created LIMIT 100`)
    .all<Asker>();
  return Promise.all(
    results.map(async a => ({ ...a, who: a.who && (await unlock(env, a.who, 'access/key').catch(() => null)) })),
  );
}
/**
 * Whether someone who runs the server has invited this address, so there is nothing left to decide. Only while the
 * invitation is open, and only while whoever made it still runs the server.
 * @param email the scrambled address that Google confirmed
 * @param admins their scrambled addresses
 */
export const invitedIn = async (db: Database, email: string, admins: string[]) =>
  !!(await db
    .prepare(
      `SELECT 1 AS ok FROM invites WHERE email = ?1 AND until > ?2 AND user IN
         (SELECT user FROM sessions WHERE joined = 1 AND email IN (SELECT value FROM json_each(?3)))`,
    )
    .bind(email, Date.now(), JSON.stringify(admins))
    .first());
/**
 * Someone who runs the server has invited a person: if that person is waiting already, or was not let in before, they
 * are in now, and hear it.
 * @param me the account that made the invitation
 */
export async function letInvitedIn(db: Database, env: Secrets, here: URL, me: string) {
  const { results } = await db
    .prepare(
      `SELECT DISTINCT u.id FROM invites i JOIN sessions s ON s.email = i.email JOIN users u ON u.id = s.user
       WHERE i.user = ?1 AND i.until > ?2 AND u.access <> ${IN}`,
    )
    .bind(me, Date.now())
    .all<{ id: string }>();
  for (const { id } of results) await decide(db, env, here, { id, yes: true }, me);
}
/** Tells the devices of whoever runs the server that someone asks. `admins` are their scrambled addresses. */
export const tellAdmins = (db: Database, env: Secrets, here: URL, admins: string[]) =>
  notify(
    db,
    env,
    here,
    'ask',
    `SELECT id FROM sessions WHERE joined = 1 AND email IN (SELECT value FROM json_each(?2))`,
    JSON.stringify(admins),
  );
/** Lets someone in or not, forgets their address, and tells their devices. */
export async function decide(db: Database, env: Secrets, here: URL, b: Record<string, unknown>, me: string) {
  if (typeof b.id !== 'string' || typeof b.yes !== 'boolean' || b.id === me) throw new Refused(400, 'Not understood.');
  const to = b.yes ? IN : NOT_IN,
    changed = await db
      .prepare('UPDATE users SET access = ?2, who = NULL WHERE id = ?1 AND access <> ?2 RETURNING id')
      .bind(b.id, to)
      .first();
  if (changed) await notify(db, env, here, b.yes ? 'yes' : 'no', 'SELECT id FROM sessions WHERE user = ?2', b.id);
}
