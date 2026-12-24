/**
 * Wakes a device when a friend has changed a shared bill, or when it asked to be woken for a reminder (Web Push,
 * RFC 8030 and 8292).
 *
 * The message is empty: the server could not say what changed even if it wanted to, and the company that delivers it
 * (Google, Apple, Mozilla or Microsoft, whoever made the browser) learns only that ExFin has news for that device.
 * A device gets one, and no other until ExFin has been open there again.
 * @module
 */
import { Refused, type Database } from './common';

/** What this part needs of the server's settings. */
export interface Secrets {
  AUTH_SECRET?: string;
  GOOGLE_STANDIN?: string;
}
/** Requests one change can cause. Cloudflare's free plan allows 50 for each request to the server. */
const MOST = 40;
const THREE_DAYS = 3 * 86_400;
/** Moments a device can ask to be woken at. */
const MOST_WAKES = 40;
/** The delivery services of the browsers. The server sends to no other address, whatever a device claims. */
const SERVICES =
  /^(fcm\.googleapis\.com|([\w-]+\.)+(push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com))$/;

const utf8 = new TextEncoder();
const code = (u: Uint8Array) =>
  btoa(String.fromCharCode(...u))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const decode = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

/** A keyed hash, for one purpose only. */
async function keyed(env: Secrets, s: string) {
  const k = await crypto.subtle.importKey(
    'raw',
    utf8.encode(env.AUTH_SECRET!),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, utf8.encode(s)));
}
/** A stolen database without the server's secret then says nothing about anyone's devices, and can't send to them. */
const ownKey = async (env: Secrets, use: string) =>
  crypto.subtle.importKey('raw', await keyed(env, use), 'AES-GCM', false, ['encrypt', 'decrypt']);
/** Encrypts something with a key made from the server's secret. Each use has a key of its own. */
export async function lock(env: Secrets, s: string, use = 'push/key') {
  const iv = crypto.getRandomValues(new Uint8Array(12)),
    v = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await ownKey(env, use), utf8.encode(s));
  return `${code(iv)}.${code(new Uint8Array(v))}`;
}
/** Opens what {@link lock} encrypted. */
export async function unlock(env: Secrets, s: string, use = 'push/key') {
  const [iv, v] = s.split('.').map(decode);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await ownKey(env, use), v));
}

const CURVE = { name: 'ECDSA', namedCurve: 'P-256' };
/** The pair that proves to a delivery service who is sending. Made the first time someone turns notifications on. */
async function pair(db: Database, env: Secrets): Promise<{ open: string; box: string }> {
  const get = () => db.prepare("SELECT v FROM state WHERE k = 'push'").first<{ v: string }>();
  let row = await get();
  if (!row) {
    const k = (await crypto.subtle.generateKey(CURVE, true, ['sign', 'verify'])) as CryptoKeyPair,
      open = code(new Uint8Array((await crypto.subtle.exportKey('raw', k.publicKey)) as ArrayBuffer)),
      box = await lock(env, JSON.stringify(await crypto.subtle.exportKey('jwk', k.privateKey)));
    // Two at the same moment: the first one counts, for both.
    await db
      .prepare("INSERT INTO state (k, v) VALUES ('push', ?) ON CONFLICT DO NOTHING")
      .bind(JSON.stringify({ open, box }))
      .run();
    row = await get();
  }
  return JSON.parse(row!.v);
}
/** The address, if it is one of a delivery service. */
function service(env: Secrets, here: URL, v: unknown): URL {
  let u: URL;
  try {
    u = new URL(v as string);
  } catch {
    throw new Refused(400, 'Not understood.');
  }
  const standIn = !!env.GOOGLE_STANDIN && here.hostname === 'localhost' && u.origin === env.GOOGLE_STANDIN;
  if (u.href.length > 1000 || !(standIn || (u.protocol === 'https:' && !u.port && SERVICES.test(u.hostname))))
    throw new Refused(400, 'ExFin can’t send notifications to this browser.');
  return u;
}

/**
 * A device turning notifications on or off.
 * @returns the answer, or null if the request is about something else
 */
export async function push(
  at: string,
  body: () => Promise<Record<string, unknown>>,
  me: { user: string; id: string },
  db: Database,
  env: Secrets,
  here: URL,
): Promise<object | null> {
  if (at === 'GET /push') return { key: (await pair(db, env)).open };
  if (at === 'PUT /push') {
    const to = service(env, here, (await body()).to).href,
      hash = code(await keyed(env, `push/${to}`));
    await db.batch([
      // The same browser, signed in as someone else before.
      db.prepare('DELETE FROM push WHERE hash = ? AND session <> ?').bind(hash, me.id),
      db
        .prepare(
          `INSERT INTO push (session, user, hash, box) SELECT id, user, ?2, ?3 FROM sessions WHERE id = ?1
           ON CONFLICT (session) DO UPDATE SET hash = excluded.hash, box = excluded.box, told = 0
           WHERE push.hash <> excluded.hash`,
        )
        .bind(me.id, hash, await lock(env, to)),
    ]);
    return {};
  }
  if (at === 'PUT /push/wakes') {
    const list = (await body()).at,
      now = Date.now();
    if (
      !Array.isArray(list) ||
      list.length > MOST_WAKES ||
      !list.every(t => Number.isSafeInteger(t) && t < now + 400 * 864e5)
    )
      throw new Refused(400, 'Not understood.');
    const [next = null, ...rest] = (list as number[]).filter(t => t > now).sort((a, b) => a - b);
    await db
      .prepare('UPDATE push SET next = ?, wakes = ? WHERE session = ?')
      .bind(next, rest.length ? JSON.stringify(rest) : null, me.id)
      .run();
    return {};
  }
  // The message itself is empty, so the device asks what it was about. Once: after that it is old news.
  if (at === 'POST /push/why') {
    const [was] = await db.batch([
      db.prepare('SELECT why FROM push WHERE session = ?').bind(me.id),
      db.prepare('UPDATE push SET why = NULL WHERE session = ? AND why IS NOT NULL').bind(me.id),
    ]);
    return { why: was.results[0]?.why ?? null };
  }
  if (at === 'DELETE /push') {
    await db.prepare('DELETE FROM push WHERE session = ?').bind(me.id).run();
    return {};
  }
  return null;
}
/** ExFin is open on this device, so the next change may be told again. */
export const seen = (db: Database, session: string) =>
  db.prepare('UPDATE push SET told = 0 WHERE session = ? AND told = 1').bind(session);

/**
 * Tells the others in a space that something changed. Meant to run after the answer has gone out.
 * @param me who made the change, and is not told
 */
export async function tell(db: Database, env: Secrets, here: URL, space: string, me: string): Promise<void> {
  // Marked first, in one step, so that two changes at the same moment don't send two.
  const { results } = await db
    .prepare(
      `UPDATE push SET told = 1 WHERE session IN (
         SELECT p.session FROM members m JOIN push p ON p.user = m.user
         WHERE m.space = ?1 AND m.user <> ?2 AND p.told = 0 LIMIT ${MOST})
       RETURNING session, box`,
    )
    .bind(space, me)
    .all<{ session: string; box: string }>();
  await send(db, env, here, results, 'UPDATE push SET told = 0 WHERE session = ?');
}
/**
 * Tells some devices about a request to use the server, or the answer to one.
 * @param why what the device will hear when it asks: ask, yes or no
 * @param sessions a query for the devices, with `value` as ?2
 */
export async function notify(
  db: Database,
  env: Secrets,
  here: URL,
  why: 'ask' | 'yes' | 'no',
  sessions: string,
  value: string,
): Promise<void> {
  const { results } = await db
    .prepare(
      `UPDATE push SET why = ?1 WHERE session IN (SELECT session FROM push WHERE session IN (${sessions}) LIMIT ${MOST})
       RETURNING session, box`,
    )
    .bind(why, value)
    .all<{ session: string; box: string }>();
  await send(db, env, here, results);
}
/**
 * Wakes the devices whose time has come. Anyone may ask for this: it sends only what is due, and each once.
 * @returns whether there may be more to do
 */
export async function wake(db: Database, env: Secrets, here: URL, now = Date.now()): Promise<{ more: boolean }> {
  // Taken off the list first, in one step, so that two requests at the same moment don't send two.
  const { results } = await db
    .prepare(
      `UPDATE push SET next = NULL WHERE session IN (SELECT session FROM push WHERE next <= ? ORDER BY next LIMIT ${MOST})
       RETURNING session, box, wakes`,
    )
    .bind(now)
    .all<{ session: string; box: string; wakes: string | null }>();
  const later = results.flatMap(r => {
    const [next, ...rest] = (JSON.parse(r.wakes ?? '[]') as number[]).filter(t => t > now);
    return next
      ? [
          db
            .prepare('UPDATE push SET next = ?, wakes = ? WHERE session = ? AND next IS NULL')
            .bind(next, rest.length ? JSON.stringify(rest) : null, r.session),
        ]
      : [];
  });
  if (later.length) await db.batch(later);
  await send(db, env, here, results);
  return { more: results.length === MOST };
}
/**
 * Sends an empty message to each device.
 * @param failed what to do for a device that could not be reached this time
 */
async function send(
  db: Database,
  env: Secrets,
  here: URL,
  to: { session: string; box: string }[],
  failed?: string,
): Promise<void> {
  if (!to.length) return;
  const { open, box } = await pair(db, env),
    k = await crypto.subtle.importKey('jwk', JSON.parse(await unlock(env, box)), CURVE, false, ['sign']),
    signed = async (to: URL) => {
      const part = (o: object) => code(utf8.encode(JSON.stringify(o))),
        text = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({
          aud: to.origin,
          exp: Math.floor(Date.now() / 1000) + 12 * 3600,
          sub: here.origin,
        })}`,
        mark = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k, utf8.encode(text));
      return `vapid t=${text}.${code(new Uint8Array(mark))}, k=${open}`;
    };
  await Promise.all(
    to.map(async r => {
      const status = await (async () => {
        const to = service(env, here, await unlock(env, r.box)),
          res = await fetch(to.href, {
            method: 'POST',
            headers: { Authorization: await signed(to), TTL: String(THREE_DAYS), Urgency: 'normal', Topic: 'exfin' },
            redirect: 'manual',
          });
        return res.status;
      })().catch(() => 0);
      if (status >= 200 && status < 300) return;
      // 404 and 410: the person took the permission back, or removed the app.
      const then = status === 404 || status === 410 ? 'DELETE FROM push WHERE session = ?' : failed;
      if (then) await db.prepare(then).bind(r.session).run();
    }),
  );
}
