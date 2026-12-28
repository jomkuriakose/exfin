/**
 * ExFin's server: Google sign-in, the list of signed-in devices, and a store of encrypted records.
 * It never receives a key, a recovery word, an amount or a name. Nothing from a request is ever logged.
 * @module
 */
import { coded, newKeys, PAGE, Refused, whole, type Database, type FileStore, type Statement } from './common';
import {
  accessName,
  askers,
  decide,
  hideAddress,
  IN,
  invitedIn,
  letInvitedIn,
  tellAdmins,
  waiting,
  WAITING,
} from './access';
import { admin, serverState } from './admin';
import { limit } from './limit';
import { push, tell, wake } from './push';
import { emptySpaces, sharing } from './sharing';
export type { Database, Statement };

/** What Cloudflare gives the server: its storage, and the settings made in the dashboard. */
export interface Env {
  DB?: Database;
  /** Receipts, in Cloudflare R2. Without it they are kept in the database. */
  FILES?: FileStore;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Long and random. Scrambles Google IDs, so a stolen database does not say who has an account. */
  AUTH_SECRET?: string;
  MAX_USERS?: string;
  /** Who may open the admin page: Google addresses, with commas between them. */
  ADMIN_EMAILS?: string;
  /** Who runs this server and how to reach them. Everyone sees it on the Privacy page. */
  OPERATOR?: string;
  /** The name of a Buy Me a Coffee page. Without it, ExFin asks nobody for money. */
  COFFEE?: string;
  /** Tests only, and ignored unless ExFin runs on this computer. */
  GOOGLE_STANDIN?: string;
}
interface Session {
  id: string;
  user: string;
  joined: number;
  created: number;
  seen: number;
  email: string | null;
  /** Paused by whoever runs the server. */
  blocked: number;
  /** Whether this person was let in (access.ts). */
  access: number;
  /** The message, during maintenance. */
  closed: string | null;
}

const DAY = 864e5,
  SESSION = 90 * DAY,
  HISTORY = 180 * DAY,
  FRESH = 10 * 60_000,
  MAX_BODY = 2_000_000,
  MAX_RECORD = 350_000,
  MAX_RECORDS = 100_000,
  MAX_FILES = 300_000_000;

const utf8 = new TextEncoder();
const b64url = (u: Uint8Array) =>
  btoa(String.fromCharCode(...u))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const random = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
const sha256 = async (s: string) => b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', utf8.encode(s))));
async function keyedHash(secret: string, s: string) {
  const key = await crypto.subtle.importKey('raw', utf8.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, utf8.encode(s))));
}

const HEADERS = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000',
};
const json = (body: unknown, status = 200, cookies: string[] = []) => {
  const h = new Headers({ ...HEADERS, 'Content-Type': 'application/json' });
  for (const c of cookies) h.append('Set-Cookie', c);
  return new Response(JSON.stringify(body), { status, headers: h });
};
const redirect = (to: string, cookies: string[] = []) => {
  const h = new Headers({ ...HEADERS, Location: to });
  for (const c of cookies) h.append('Set-Cookie', c);
  return new Response(null, { status: 302, headers: h });
};

/** Where people come back to from Google. The mark tells the offline worker to leave this one to the server (vite.config.ts). */
const HOME = '/?from=google#';

/** Gmail ignores dots and anything after a plus, so the address a friend types may differ from Google's. */
const emailHash = (env: Env, address: string) => {
  let [box, host] = address
    .trim()
    .toLowerCase()
    .split(/@(?=[^@]*$)/);
  if (host === 'googlemail.com') host = 'gmail.com';
  if (host === 'gmail.com') box = box.replace(/\+.*/, '').replace(/\./g, '');
  return keyedHash(env.AUTH_SECRET!, `email/${box}@${host}`);
};
const people = (env: Env) => Number(env.MAX_USERS || 100);
/** Whether this session is of someone who runs the server. Google confirmed the address, and the device has the key. */
async function runsServer(env: Env, me: Session) {
  if (!me.email || !me.joined) return false;
  return (await admins(env)).includes(me.email);
}
/** The addresses of those who run the server, scrambled like everyone's. */
const admins = (env: Env) =>
  Promise.all(
    (env.ADMIN_EMAILS ?? '')
      .split(',')
      .filter(a => a.includes('@'))
      .map(a => emailHash(env, a)),
  );
const isLocal = (u: URL) => u.hostname === 'localhost' || u.hostname === '127.0.0.1';
/** Browsers accept a `__Host-` cookie only over HTTPS, which this computer's own address does not have. */
const cookieName = (u: URL, n: string) => (u.protocol === 'https:' ? `__Host-exfin-${n}` : `exfin-${n}`);
const cookie = (u: URL, n: string, value: string, seconds: number) =>
  `${cookieName(u, n)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${u.protocol === 'https:' ? '; Secure' : ''}`;
const readCookie = (req: Request, u: URL, n: string) =>
  (req.headers.get('Cookie') ?? '')
    .split(/;\s*/)
    .find(c => c.startsWith(cookieName(u, n) + '='))
    ?.slice(cookieName(u, n).length + 1);

async function bodyText(req: Request, max = MAX_BODY) {
  if (Number(req.headers.get('Content-Length') ?? 0) > max) throw new Refused(413, 'Too large.');
  const s = await req.text();
  if (s.length > max) throw new Refused(413, 'Too large.');
  return s;
}
async function body(req: Request): Promise<Record<string, unknown>> {
  try {
    const v = JSON.parse(await bodyText(req));
    if (v && typeof v === 'object' && !Array.isArray(v)) return v;
  } catch (e) {
    if (e instanceof Refused) throw e;
  }
  throw new Refused(400, 'Not understood.');
}
const lockOf = (v: unknown): string => {
  const l = (v ?? {}) as Record<string, unknown>;
  return JSON.stringify({ salt: coded(l.salt, 64), box: coded(l.box, 200), seal: coded(l.seal, 400) });
};

/**
 * Answers every request to /api.
 * @param req the request
 * @param env storage and settings
 * @param later keeps the server awake for work after the answer. Without it, the answer waits for that work.
 * @returns the answer, always JSON or a redirect
 */
export async function handle(req: Request, env: Env, later?: (work: Promise<unknown>) => void): Promise<Response> {
  const url = new URL(req.url),
    path = url.pathname.replace(/^\/api/, ''),
    at = `${req.method} ${path}`;
  try {
    if (!env.DB || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || (env.AUTH_SECRET ?? '').length < 32)
      return path === '/me' ? json({ ready: false }) : json({ error: 'Login is not set up on this server.' }, 503);
    const db = env.DB,
      address = req.headers.get('CF-Connecting-IP');
    // Before anything that costs a database request. Tests on this computer all come from one address.
    if (address && !isLocal(url)) {
      limit('address', address);
      if (path.startsWith('/auth/')) limit('login', address);
    }
    if (at === 'GET /auth/google') return startSignIn(url, env);
    if (at === 'GET /auth/drive') return startDrive(url, env);
    if (at === 'GET /auth/callback') return driveReturn(req, url) ?? (await finishSignIn(req, url, env, db, later));

    // Asked by a clock every few minutes (wake/). It is safe for anyone to ask: only what is due goes out, once.
    if (at === 'POST /wake') return json(await wake(db, env, url));

    // Another website can make the browser send a request here, but not with this address or this header.
    if (req.method !== 'GET' && (req.headers.get('Origin') !== url.origin || req.headers.get('X-ExFin') !== '1'))
      throw new Refused(403, 'Refused.');
    if (at === 'POST /auth/drive') return await driveAccess(req, url, env);
    if (at === 'POST /auth/drive/renew') return await renewDrive(url, env, await body(req));

    const me = await session(req, url, db);
    if (me) limit('account', me.user);
    if (at === 'GET /me') {
      const email = readCookie(req, url, 'email'),
        user =
          me && (await db.prepare('SELECT proof FROM users WHERE id = ?').bind(me.user).first<{ proof: string }>()),
        runs = !!me && (await runsServer(env, me));
      return json(
        {
          ready: true,
          user: me?.user ?? null,
          joined: !!me?.joined,
          fresh: !!me && Date.now() - me.created < FRESH - 2 * 60_000,
          account: !!user?.proof,
          email: (me && email && decodeURIComponent(email)) || undefined,
          operator: env.OPERATOR || undefined,
          coffee: /^[\w.-]{1,60}$/.test(env.COFFEE ?? '') ? env.COFFEE : undefined,
          closed: (me ? me.closed : (await serverState(db)).closed) ?? undefined,
          admin: runs || undefined,
          access: me ? accessName(me.access) : undefined,
          asks: runs ? await waiting(db) : undefined,
          asksFirst: (!me && (await asksFirst(env, db))) || undefined,
        },
        200,
        email ? [cookie(url, 'email', '', 0)] : [],
      );
    }
    if (!me) throw new Refused(401, 'Sign in again.');

    if (at === 'POST /auth/signout') {
      await db.batch([
        endLogin(db, me.user, me.id, 'out'),
        db.prepare('DELETE FROM sessions WHERE id = ?').bind(me.id),
      ]);
      return json({}, 200, [cookie(url, 'session', '', 0)]);
    }
    // Leaving and deleting always work, and so does the admin page: it is where this is ended.
    const runs = me.closed !== null || path.startsWith('/admin') ? await runsServer(env, me) : false;
    if (at !== 'DELETE /account') {
      if (me.closed !== null && !runs) throw new Refused(503, `ExFin’s server is being worked on. ${me.closed}`.trim());
      if (me.blocked)
        throw new Refused(423, 'This account was paused by whoever runs this server. Your data stays on this device.');
    }
    // Someone who waits, or was not let in, can only hear the answer and take the request back.
    if (/^\/push(\/why)?$/.test(path) && (me.access !== IN || path === '/push/why'))
      return json((await push(at, () => body(req), me, db, env, url)) ?? {});
    if (me.access !== IN && at !== 'DELETE /account')
      throw new Refused(
        423,
        me.access === WAITING
          ? 'Whoever runs this server has not let you in yet.'
          : 'Whoever runs this server did not let you in.',
      );
    if (at === 'GET /account') {
      const u = await db.prepare('SELECT lock FROM users WHERE id = ?').bind(me.user).first<{ lock: string | null }>();
      return json({ lock: u?.lock ? JSON.parse(u.lock) : null });
    }
    if (at === 'POST /account') {
      const b = await body(req),
        lock = lockOf(b.lock),
        proof = await sha256(coded(b.proof, 64)),
        name = coded(b.name, 1000);
      // Only the first device to get here creates the account. A second one has to join it.
      const made = await db
        .prepare('UPDATE users SET lock = ?, proof = ? WHERE id = ? AND proof IS NULL RETURNING id')
        .bind(lock, proof, me.user)
        .first();
      if (!made) throw new Refused(409, 'This account is already in use on another device.');
      await db.batch(joinIn(db, me.id, name));
      return json({});
    }
    if (at === 'POST /account/join') {
      const b = await body(req),
        proof = await sha256(coded(b.proof, 64)),
        name = coded(b.name, 1000);
      const ok = await db.prepare('SELECT id FROM users WHERE id = ? AND proof = ?').bind(me.user, proof).first();
      if (!ok) throw new Refused(403, 'This device does not have the key to the account.');
      await db.batch(joinIn(db, me.id, name));
      return json({});
    }
    // A device was lost: a new account key. Every other device is signed out, and what the old key opens is deleted.
    // The device already has everything under the new key, and asks again until it hears that this was done.
    if (at === 'POST /account/key') {
      const b = await body(req),
        was = await sha256(coded(b.was, 64)),
        proof = await sha256(coded(b.proof, 64)),
        lock = lockOf(b.lock),
        name = coded(b.name, 1000),
        u = await db.prepare('SELECT proof FROM users WHERE id = ?').bind(me.user).first<{ proof: string | null }>();
      if (u?.proof !== proof) {
        if (u?.proof !== was) throw new Refused(403, 'The account’s key was changed on another device.');
        if (Date.now() - me.created > FRESH) throw new Refused(428, 'Sign in again first, to show it is you.');
        const now = 'EXISTS (SELECT 1 FROM users WHERE id = ?1 AND proof = ?2)';
        const [changed] = await db.batch([
          db
            .prepare('UPDATE users SET lock = ?, proof = ?, entries = 0 WHERE id = ? AND proof = ? RETURNING id')
            .bind(lock, proof, me.user, was),
          // Names of devices are locked with the old key.
          db.prepare(`UPDATE logins SET name = NULL WHERE user = ?1 AND ${now}`).bind(me.user, proof),
          db
            .prepare(
              `UPDATE logins SET ended = ?4, how = 'key' WHERE user = ?1 AND id <> ?3 AND ended IS NULL AND ${now}`,
            )
            .bind(me.user, proof, me.id, Date.now()),
          db.prepare(`DELETE FROM sessions WHERE user = ?1 AND id <> ?3 AND ${now}`).bind(me.user, proof, me.id),
          db.prepare(`DELETE FROM records WHERE user = ?1 AND ${now}`).bind(me.user, proof),
          db.prepare(`DELETE FROM files WHERE user = ?1 AND ${now}`).bind(me.user, proof),
        ]);
        // Only by the request that made the change: the device sends receipts under the new key after it.
        if (changed.results.length) await removeFiles(env.FILES, `${me.user}/`);
      }
      const done = await db
        .prepare(
          `UPDATE sessions SET joined = 1, name = ?1 WHERE id = ?2
           AND EXISTS (SELECT 1 FROM users WHERE id = ?3 AND proof = ?4) RETURNING id`,
        )
        .bind(name, me.id, me.user, proof)
        .first();
      if (!done) throw new Refused(403, 'The account’s key was changed on another device.');
      await db.prepare('UPDATE logins SET joined = 1, name = ? WHERE id = ?').bind(name, me.id).run();
      return json({});
    }
    // Possible without the key, for someone who has lost their words. It reveals nothing.
    if (at === 'DELETE /account') {
      if (me.access === IN && Date.now() - me.created > FRESH)
        throw new Refused(428, 'Sign in again first, to show it is you.');
      await removeUser(env, db, me.user);
      return json({}, 200, [cookie(url, 'session', '', 0)]);
    }

    // Everything below needs the account key, not just a Google login. One check, for all of it.
    if (!me.joined) throw new Refused(403, 'This device has not joined the account yet.');
    if (at === 'PUT /account/lock') {
      await db
        // Not from a device that was signed out a moment ago: its lock may be on an older key.
        .prepare('UPDATE users SET lock = ?1 WHERE id = ?2 AND EXISTS (SELECT 1 FROM sessions WHERE id = ?3)')
        .bind(lockOf((await body(req)).lock), me.user, me.id)
        .run();
      return json({});
    }
    if (at === 'GET /devices') {
      const { results } = await db
        .prepare('SELECT id, name, created, seen FROM sessions WHERE user = ? AND joined = 1 ORDER BY seen DESC')
        .bind(me.user)
        .all<object>();
      return json({ devices: results, here: me.id });
    }
    if (at === 'DELETE /devices') {
      const id = url.searchParams.get('id') ?? '';
      await db.batch([
        endLogin(db, me.user, id, 'removed'),
        db.prepare('DELETE FROM sessions WHERE id = ? AND user = ?').bind(id, me.user),
      ]);
      return json({});
    }
    if (at === 'GET /logins') {
      const { results } = await db
        .prepare(
          `SELECT id, name, at, joined, ended, how, (SELECT seen FROM sessions WHERE id = logins.id) AS seen
           FROM logins WHERE user = ? ORDER BY at DESC LIMIT 50`,
        )
        .bind(me.user)
        .all<object>();
      return json({ logins: results, here: me.id });
    }
    if (path.startsWith('/admin')) {
      const r =
        runs &&
        (await admin(at, () => body(req), me.user, db, people(env), {
          remove: id => removeUser(env, db, id),
          decide: b => decide(db, env, url, b, me.user),
          ask: db => askers(db, env),
        }));
      if (r) return json(r);
    }
    if (at === 'POST /sync') {
      const answer = await sync(db, me, await body(req));
      return json((await runsServer(env, me)) ? { ...answer, asks: await waiting(db) } : answer);
    }
    const news = await push(at, () => body(req), me, db, env, url);
    if (news) return json(news);
    const changed: string[] = [];
    const shared = await sharing(
      at,
      url.searchParams,
      () => body(req),
      me,
      db,
      a => emailHash(env, a),
      space => changed.push(space),
    );
    if (shared && at === 'POST /invites' && (await asksFirst(env, db))) {
      // Whoever runs the server has decided by inviting someone. A friend of anyone else has to ask first.
      const free = await runsServer(env, me);
      if (free) await letInvitedIn(db, env, url, me.user);
      return json({ ...shared, asksFirst: !free });
    }
    if (shared) {
      const work = Promise.all(changed.map(s => tell(db, env, url, s, me.user))).catch(() => {});
      if (later) later(work);
      else await work;
      return json(shared);
    }
    if (path === '/file') return await file(req, url, db, env.FILES, me.user);
    throw new Refused(404, 'Not found.');
  } catch (e) {
    if (e instanceof Refused) return json({ error: e.message }, e.status);
    console.error('request failed', at, (e as Error)?.name); // never the message: it may quote data
    return json({ error: 'The server had a problem. Try again later.' }, 500);
  }
}

/* ---------- Signing in with Google ---------- */
const google = (url: URL, env: Env) =>
  env.GOOGLE_STANDIN && isLocal(url)
    ? { start: `${env.GOOGLE_STANDIN}/auth`, token: `${env.GOOGLE_STANDIN}/token` }
    : { start: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token' };
const back = (url: URL) => `${url.origin}/api/auth/callback`;

async function startSignIn(url: URL, env: Env) {
  const [state, verifier, nonce] = [random(), random(), random()];
  const q = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!,
    redirect_uri: back(url),
    response_type: 'code',
    scope: 'openid email',
    state,
    nonce,
    code_challenge: await sha256(verifier),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  return redirect(`${google(url, env).start}?${q}`, [cookie(url, 'start', `${state}.${verifier}.${nonce}`, 600)]);
}
/** Whether someone new has to be let in. Only where somebody can do that. */
const asksFirst = async (env: Env, db: Database) =>
  (env.ADMIN_EMAILS ?? '').includes('@') && !(await serverState(db)).open;
async function finishSignIn(req: Request, url: URL, env: Env, db: Database, later?: (work: Promise<unknown>) => void) {
  const done = [cookie(url, 'start', '', 0)],
    problem = (p: string) => redirect(`${HOME}/account?problem=${p}`, done);
  const [state, verifier, nonce] = (readCookie(req, url, 'start') ?? '').split('.');
  const q = url.searchParams;
  if (!state || q.get('state') !== state) return problem('expired');
  if (!q.get('code')) return problem('denied');

  const res = await fetch(google(url, env).token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: q.get('code')!,
      client_id: env.GOOGLE_CLIENT_ID!,
      client_secret: env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: back(url),
      grant_type: 'authorization_code',
      code_verifier: verifier,
    }).toString(),
  });
  if (!res.ok) return problem('google');
  // This reply comes straight from Google over HTTPS, so Google's standard allows trusting it without
  // checking the signature. Everything else about it is checked.
  let who: Record<string, unknown>;
  try {
    const { id_token } = (await res.json()) as { id_token: string };
    const part = id_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    who = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part), c => c.charCodeAt(0))));
  } catch {
    return problem('google');
  }
  if (
    !['https://accounts.google.com', 'accounts.google.com'].includes(who.iss as string) ||
    who.aud !== env.GOOGLE_CLIENT_ID ||
    who.nonce !== nonce ||
    typeof who.exp !== 'number' ||
    who.exp * 1000 < Date.now() ||
    typeof who.sub !== 'string' ||
    !who.sub
  )
    return problem('google');

  // Only as a scrambled hash, to tell whether an invitation from a friend is for this person.
  const confirmed =
    typeof who.email === 'string' && (who.email_verified === true || who.email_verified === 'true')
      ? await emailHash(env, who.email)
      : null;
  const hash = await keyedHash(env.AUTH_SECRET!, `google/${who.sub}`),
    now = Date.now();
  const boss = await admins(env),
    chosen = !!confirmed && (boss.includes(confirmed) || (await invitedIn(db, confirmed, boss))),
    mayUse = chosen || !(await asksFirst(env, db));
  type User = { id: string; access: number };
  const find = () => db.prepare('SELECT id, access FROM users WHERE google = ?').bind(hash).first<User>();
  let user = await find();
  // Whoever runs the server, or was invited by them, is always in. The others are if nobody has to ask any more.
  if (user && user.access !== IN && mayUse && (user.access === WAITING || chosen))
    await db.prepare(`UPDATE users SET access = ${IN}, who = NULL WHERE id = ?`).bind(user.id).run();
  if (!user) {
    if ((await serverState(db)).full) return problem('full');
    const n = await db.prepare('SELECT count(*) AS n FROM users').first<{ n: number }>();
    if ((n?.n ?? 0) >= people(env)) return problem('full');
    const address = confirmed && !mayUse ? await hideAddress(env, (who.email as string).slice(0, 320)) : null,
      made = await db
        .prepare(
          `INSERT INTO users (id, google, created, access, who) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (google) DO NOTHING RETURNING id`,
        )
        .bind(crypto.randomUUID(), hash, now, mayUse ? IN : WAITING, address)
        .first();
    user = (await find())!;
    if (made && !mayUse) {
      const work = tellAdmins(db, env, url, boss).catch(() => {});
      if (later) later(work);
      else await work;
    }
  }
  // Signing in again on the same device replaces its earlier session.
  const old = readCookie(req, url, 'session'),
    was = old ? await sha256(old) : '',
    id = crypto.randomUUID(),
    token = random();
  await db.batch([
    db
      .prepare(
        `UPDATE logins SET ended = ?1, how = 'again'
         WHERE id = (SELECT id FROM sessions WHERE hash = ?2) AND ended IS NULL`,
      )
      .bind(now, was),
    db.prepare('DELETE FROM logins WHERE user = ? AND at < ?').bind(user.id, now - HISTORY),
    db.prepare('INSERT INTO logins (id, user, at) VALUES (?, ?, ?)').bind(id, user.id, now),
    db.prepare('DELETE FROM sessions WHERE hash = ? OR seen < ?').bind(was, now - SESSION),
    db
      .prepare('INSERT INTO sessions (id, hash, user, created, seen, email) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id, await sha256(token), user.id, now, now, confirmed),
  ]);
  // The address is not stored here. The device picks it up once, and keeps it encrypted.
  const email = typeof who.email === 'string' ? encodeURIComponent(who.email.slice(0, 320)) : '';
  return redirect(`${HOME}/account`, [
    ...done,
    cookie(url, 'session', token, SESSION / 1000),
    cookie(url, 'email', email, 300),
  ]);
}

/* ---------- Access to the person's own Google Drive ---------- */
/**
 * A separate permission from signing in, for ExFin's own hidden folder only. The server is needed because Google wants
 * its secret whenever access is given or renewed. It passes the result to the device and keeps and logs nothing.
 */
const DRIVE = 'https://www.googleapis.com/auth/drive.appdata';
async function startDrive(url: URL, env: Env) {
  const [state, verifier] = [random(), random()];
  const q = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!,
    redirect_uri: back(url),
    response_type: 'code',
    scope: DRIVE,
    state,
    code_challenge: await sha256(verifier),
    code_challenge_method: 'S256',
    // Without both of these Google gives access for one hour only.
    access_type: 'offline',
    prompt: 'consent',
  });
  return redirect(`${google(url, env).start}?${q}`, [cookie(url, 'drive', `${state}.${verifier}`, 600)]);
}
/** Google's answer, if it is about Drive. The one-time code is useless without the cookie and ExFin's secret. */
function driveReturn(req: Request, url: URL): Response | null {
  const [state] = (readCookie(req, url, 'drive') ?? '').split('.'),
    q = url.searchParams;
  if (!state || q.get('state') !== state) return null;
  const code = q.get('code');
  return redirect(
    `${HOME}${new URLSearchParams(code ? { drive_code: code } : { error: q.get('error') ?? 'no_code' })}`,
  );
}
async function driveAccess(req: Request, url: URL, env: Env) {
  const [, verifier] = (readCookie(req, url, 'drive') ?? '').split('.'),
    { code } = await body(req);
  if (!verifier || typeof code !== 'string') throw new Refused(400, 'That took too long. Connect again.');
  const t = await askGoogle(url, env, {
    code,
    redirect_uri: back(url),
    grant_type: 'authorization_code',
    code_verifier: verifier,
  });
  return json({ ...t.access, scope: t.scope, refresh: t.refresh }, 200, [cookie(url, 'drive', '', 0)]);
}
async function renewDrive(url: URL, env: Env, b: Record<string, unknown>) {
  if (typeof b.refresh !== 'string' || b.refresh.length > 2000) throw new Refused(400, 'Not understood.');
  return json((await askGoogle(url, env, { refresh_token: b.refresh, grant_type: 'refresh_token' })).access);
}
async function askGoogle(url: URL, env: Env, ask: Record<string, string>) {
  const res = await fetch(google(url, env).token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        ...ask,
        client_id: env.GOOGLE_CLIENT_ID!,
        client_secret: env.GOOGLE_CLIENT_SECRET!,
      }).toString(),
    }),
    r = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  // Google's way of saying that the person, or time, has ended this access.
  if (r.error === 'invalid_grant') throw new Refused(410, 'Google access has ended. Connect again.');
  if (!res.ok || typeof r.access_token !== 'string') throw new Refused(502, 'Google had a problem. Try again later.');
  return {
    access: { value: r.access_token, seconds: Number(r.expires_in) || 0 },
    scope: String(r.scope ?? ''),
    refresh: typeof r.refresh_token === 'string' ? r.refresh_token : undefined,
  };
}

/** Notes in the history that a sign-in is over. */
const endLogin = (db: Database, user: string, id: string, how: string) =>
  db
    .prepare('UPDATE logins SET ended = ?, how = ? WHERE id = ? AND user = ? AND ended IS NULL')
    .bind(Date.now(), how, id, user);
/** The device has shown that it holds the account's key. */
const joinIn = (db: Database, id: string, name: string) =>
  ['sessions', 'logins'].map(t => db.prepare(`UPDATE ${t} SET joined = 1, name = ? WHERE id = ?`).bind(name, id));

async function session(req: Request, url: URL, db: Database): Promise<Session | null> {
  const token = readCookie(req, url, 'session');
  if (!token) return null;
  const now = Date.now(),
    s = await db
      .prepare(
        `SELECT s.id, s.user, s.joined, s.created, s.seen, s.email, u.blocked, u.access,
           (SELECT v FROM state WHERE k = 'closed') AS closed
         FROM sessions s JOIN users u ON u.id = s.user WHERE s.hash = ?`,
      )
      .bind(await sha256(token))
      .first<Session>();
  if (!s || s.seen < now - SESSION) return null;
  if (s.seen < now - DAY / 24) await db.prepare('UPDATE sessions SET seen = ? WHERE id = ?').bind(now, s.id).run();
  return s;
}

/* ---------- Records ---------- */
/**
 * Takes a device's changes and returns what it has not seen. A change counts only if it was based on the
 * latest version; otherwise the device gets that version back and decides.
 * One statement handles the whole batch, because the free plan limits statements, not rows, per request.
 */
async function sync(db: Database, { user, id }: Session, b: Record<string, unknown>) {
  const after = b.after as unknown[],
    push = b.push as Record<string, unknown>[];
  if (!Array.isArray(after) || !Array.isArray(push) || push.length > 1000 || typeof after[1] !== 'string')
    throw new Refused(400, 'Not understood.');
  const from = whole(after[0]),
    rows = push.map(p => ({ k: coded(p?.k, 40), b: whole(p?.b), v: coded(p?.v, MAX_RECORD) }));
  const keys = JSON.stringify(rows.map(r => r.k)),
    added = newKeys('records', 'user');
  if (rows.length) {
    const n = await db
      .prepare(`SELECT entries, ${added} AS added FROM users WHERE id = ?1`)
      .bind(user, keys)
      .first<{ entries: number; added: number }>();
    if (n?.added && n.entries + n.added > MAX_RECORDS) throw new Refused(507, 'This account is full.');
  }
  const steps = rows.length
    ? [
        // The total goes up in the same step, and on the same condition, as the writing below.
        db
          .prepare(
            `UPDATE users SET rev = rev + 1, entries = entries +
               CASE WHEN EXISTS (SELECT 1 FROM sessions WHERE id = ?3) THEN ${added} ELSE 0 END WHERE id = ?1`,
          )
          .bind(user, keys, id),
        db
          .prepare(
            `INSERT INTO records (user, k, r, base, v)
             SELECT ?1, value->>'k', (SELECT rev FROM users WHERE id = ?1), value->>'b', value->>'v'
             FROM json_each(?2) WHERE EXISTS (SELECT 1 FROM sessions WHERE id = ?3) -- not signed out meanwhile
             ON CONFLICT (user, k) DO UPDATE SET r = excluded.r, base = excluded.base, v = excluded.v
             WHERE records.r = excluded.base`,
          )
          .bind(user, JSON.stringify(rows), id),
      ]
    : [];
  const out = await db.batch([
    ...steps,
    db.prepare('SELECT rev, lock FROM users WHERE id = ?').bind(user),
    db
      .prepare('SELECT k FROM records WHERE user = ?1 AND r = (SELECT rev FROM users WHERE id = ?1) AND ?2')
      .bind(user, rows.length ? 1 : 0),
    db
      .prepare('SELECT k, r, v FROM records WHERE user = ? AND (r, k) > (?, ?) ORDER BY r, k LIMIT ?')
      .bind(user, from, after[1], PAGE + 1),
  ]);
  const [u, mine, theirs] = out.slice(-3).map(x => x.results),
    rev: number = u[0].rev,
    more = theirs.length > PAGE,
    page = theirs.slice(0, PAGE),
    accepted = new Set(mine.map((m: { k: string }) => m.k)),
    last = page.at(-1);
  return {
    rev,
    lock: JSON.parse(u[0].lock),
    accepted: [...accepted],
    // The device already has what it has just sent.
    rows: page.filter((p: { k: string; r: number }) => !(p.r === rev && accepted.has(p.k))),
    after: more ? [last.r, last.k] : [rev, '~'],
    more,
  };
}

/* ---------- Receipts ---------- */
/**
 * The database keeps which parts there are and their size. With a file store, the encrypted parts go there,
 * and the database's copy is empty. Receipts from before are moved over the first time they are fetched.
 */
const fileKey = (user: string, k: string, part: number) =>
  `${user}/${k.replace(/\//g, '_').replace(/\+/g, '-')}/${part}`; // base64 has / and +; base64url does not
/** Deletes everything the server has of an account. Bills shared with others stay with them. */
async function removeUser(env: Env, db: Database, user: string) {
  // First: if this is cut off, it can still be asked again.
  await removeFiles(env.FILES, `${user}/`);
  await db.batch(
    ['files', 'records', 'logins', 'push', 'sessions', 'invites']
      .map(t => db.prepare(`DELETE FROM ${t} WHERE user = ?`).bind(user))
      .concat(
        db.prepare('DELETE FROM links WHERE a = ?1 OR b = ?1').bind(user),
        db.prepare('DELETE FROM members WHERE user = ?').bind(user),
        emptySpaces(db),
        db.prepare('DELETE FROM users WHERE id = ?').bind(user),
      ),
  );
}
async function removeFiles(store: FileStore | undefined, prefix: string) {
  if (!store) return;
  for (let cursor: string | undefined; ;) {
    const page = await store.list({ prefix, cursor, limit: 1000 });
    if (page.objects.length) await store.delete(page.objects.map(o => o.key));
    if (!page.truncated) return;
    cursor = page.cursor;
  }
}
async function file(req: Request, url: URL, db: Database, store: FileStore | undefined, user: string) {
  const k = coded(url.searchParams.get('k'), 40),
    part = whole(Number(url.searchParams.get('part') ?? 0), 99);
  if (req.method === 'GET') {
    const f = await db
      .prepare('SELECT parts, v FROM files WHERE user = ? AND k = ? AND part = ?')
      .bind(user, k, part)
      .first<{ parts: number; v: string }>();
    if (!f) throw new Refused(404, 'Not found.');
    if (store && f.v) {
      await store.put(fileKey(user, k, part), f.v);
      await db
        .prepare("UPDATE files SET v = '' WHERE user = ? AND k = ? AND part = ? AND v = ?")
        .bind(user, k, part, f.v)
        .run();
    } else if (!f.v) {
      const o = await store?.get(fileKey(user, k, part));
      if (!o) throw new Refused(404, 'Not found.');
      f.v = await o.text();
    }
    return json(f);
  }
  if (req.method === 'DELETE') {
    const f = await db
      .prepare('SELECT parts FROM files WHERE user = ? AND k = ?')
      .bind(user, k)
      .first<{ parts: number }>();
    if (store && f) await store.delete(Array.from({ length: f.parts }, (_, i) => fileKey(user, k, i)));
    await db.prepare('DELETE FROM files WHERE user = ? AND k = ?').bind(user, k).run();
    return json({});
  }
  if (req.method !== 'PUT') throw new Refused(404, 'Not found.');
  const parts = whole(Number(url.searchParams.get('parts')), 100),
    v = coded(await bodyText(req), 1_500_000);
  if (part >= parts) throw new Refused(400, 'Not understood.');
  const used = await db
    .prepare('SELECT coalesce(sum(size), 0) AS n FROM files WHERE user = ?')
    .bind(user)
    .first<{ n: number }>();
  if (used!.n + v.length > MAX_FILES) throw new Refused(507, 'There is no more room for receipts in this account.');
  if (store) await store.put(fileKey(user, k, part), v);
  await db
    .prepare('INSERT OR REPLACE INTO files (user, k, part, parts, size, v) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(user, k, part, parts, v.length, store ? '' : v)
    .run();
  return json({});
}
