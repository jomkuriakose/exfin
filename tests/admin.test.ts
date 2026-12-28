import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { limit, LIMITS } from '../server/limit';
import { newSecret, toWords } from '../src/crypto/words';
import { data, tx } from './helpers';
import { Browser, filesAreRight, makeDevice, makeServer, totalsAreRight, type Device, type Server } from './server';

let server: Server;
const secrets = new Map<Device, string>();
beforeEach(() => void (server = makeServer()));
afterEach(() => {
  vi.unstubAllGlobals();
  totalsAreRight(server);
  filesAreRight(server);
});
/** A device whose person has an account. */
async function person(email: string) {
  const d = (await makeDevice(server)).as(email),
    secret = newSecret();
  await d.app.file.saveWords(secret);
  secrets.set(d, (await toWords(secret)).join(' '));
  await d.app.store.change(w => {
    w.put('settings', data().settings);
    w.put('accounts', ...data().accounts);
    w.put('transactions', tx({ id: 'one', amount: 1 }));
  });
  await d.app.account.createAccount(await d.signIn());
  return d;
}
const ask = async (d: Device, method: string, path: string, body?: object) => {
  const r = await d.browser.fetch(`/api${path}`, {
    method,
    headers: { 'X-ExFin': '1' },
    body: body && JSON.stringify(body),
  });
  return { status: r.status, ...((await r.json()) as any) };
};
const state = (d: Device) => d.app.engine.currentSync();

it('gives out the Buy Me a Coffee page only when its name is a plain one', async () => {
  const shown = async () => (await (await new Browser(server).fetch('/api/me')).json()).coffee;
  expect(await shown()).toBeUndefined();
  server.env.COFFEE = 'exfin';
  expect(await shown()).toBe('exfin');
  for (const bad of ['', 'https://example.com', '../evil', 'a b', 'x'.repeat(61)]) {
    server.env.COFFEE = bad;
    expect(await shown()).toBeUndefined();
  }
});
it('sign-in history: who joined, who only had Google, and how each ended', async () => {
  const a = await person('ann@example.com'),
    thief = new Browser(server);
  expect(await thief.signIn()).toBe('/?from=google#/account'); // has the Google password, but not the words
  expect((await thief.fetch('/api/logins')).status).toBe(403);
  const b = (await makeDevice(server)).as('ann@example.com'),
    me = await b.signIn();
  await b.app.account.joinWithWords(me, secrets.get(a)!, false);
  a.use();
  let list = await a.app.account.logins();
  expect(list).toHaveLength(3);
  expect(list.filter(l => l.joined)).toHaveLength(2);
  expect(list.find(l => !l.joined)!.name).toBe('A device');
  expect(list.find(l => l.here)).toMatchObject({ joined: true, ended: undefined });
  expect(list.find(l => l.here)!.name).toMatch(/ on |this device/);
  await a.app.account.signOutDevice(list.find(l => l.joined && !l.here)!.id);
  await a.app.account.signOutDevice('someone-else');
  list = await a.app.account.logins();
  expect(list.map(l => l.how).filter(Boolean)).toEqual(['removed']);
  // Signing in again on the same device ends the earlier sign-in.
  a.as('ann@example.com');
  await a.app.account.rejoin(await a.signIn());
  list = await a.app.account.logins();
  expect(list).toHaveLength(4);
  expect(
    list
      .map(l => l.how)
      .filter(Boolean)
      .sort(),
  ).toEqual(['again', 'removed']);
  // Names never reach the server in the open.
  expect(JSON.stringify(server.sql.prepare('SELECT * FROM logins').all())).not.toMatch(/ on |this device/);
  // Older than 180 days: gone with the next sign-in.
  server.sql.exec(`UPDATE logins SET at = at - ${200 * 864e5} WHERE how = 'removed'`);
  await a.app.account.rejoin(await a.signIn());
  expect((await a.app.account.logins()).some(l => l.how === 'removed')).toBe(false);
  await a.app.account.deleteAccount();
  expect(server.sql.prepare('SELECT * FROM logins').all()).toEqual([]);
});
it('sign-in history is one person’s own', async () => {
  const a = await person('ann@example.com');
  await person('bob@example.com');
  a.use();
  const [mine, ...rest] = await a.app.account.logins();
  expect(rest).toEqual([]);
  // Bob can't end Ann's sign-in, or write in her history.
  const bob = await person('cat@example.com');
  await ask(bob, 'DELETE', `/devices?id=${mine.id}`);
  a.use();
  expect((await a.app.account.logins())[0]).toMatchObject({ here: true, ended: undefined });
});
it('admin: only a confirmed address on the list, on a device that joined', async () => {
  const boss = await person('Boss@Example.com'),
    ann = await person('ann@example.com');
  expect((await ask(ann, 'GET', '/me')).admin).toBeUndefined();
  for (const [m, p, b] of [
    ['GET', '/admin'],
    ['PUT', '/admin', { closed: '', full: true }],
    ['PUT', '/admin/account', { id: 'x', blocked: 1 }],
  ] as const)
    expect((await ask(ann, m, p, b)).status).toBe(404);
  expect((await ask(boss, 'GET', '/me')).admin).toBe(true);
  const seen = await ask(boss, 'GET', '/admin');
  expect(seen).toMatchObject({ accounts: 2, week: 2, full: false, most: 100 });
  expect(JSON.stringify(seen)).not.toMatch(/example|google|proof|"lock"/i);
  expect(seen.list.every((x: any) => x.seen % 864e5 === 0 && x.created % 864e5 === 0)).toBe(true);
  // Google alone is not enough, and neither is an address Google did not confirm.
  const thief = new Browser(server);
  server.google = { sub: 'Boss@Example.com', email: 'boss@example.com', claims: {} };
  await thief.signIn();
  expect((await thief.fetch('/api/admin')).status).toBe(403);
  server.google = { sub: 'liar', email: 'boss@example.com', claims: { email_verified: false } };
  await thief.signIn();
  expect((await (await thief.fetch('/api/me')).json()).admin).toBeUndefined();
  // Another website can't use the admin's cookie.
  const r = await boss.browser.fetch('/api/admin', {
    method: 'PUT',
    headers: { 'X-ExFin': '1', Origin: 'https://evil.test' },
    body: '{}',
  });
  expect(r.status).toBe(403);
  // Nobody is admin when the setting is empty.
  server.env.ADMIN_EMAILS = undefined;
  expect((await ask(boss, 'GET', '/admin')).status).toBe(404);
});
it('maintenance: others wait and lose nothing, the admin can end it', async () => {
  const boss = await person('boss@example.com'),
    ann = await person('ann@example.com');
  expect((await ask(boss, 'PUT', '/admin', { closed: 'x'.repeat(301), full: false })).status).toBe(400);
  expect((await ask(boss, 'PUT', '/admin', { closed: 'Back at 6 pm.', full: false })).status).toBe(200);
  await ann.app.store.put('transactions', tx({ id: 'two', amount: 2 }));
  await ann.sync();
  expect(state(ann)).toMatchObject({ is: 'failed', waiting: 1 });
  expect(state(ann).error).toContain('Back at 6 pm.');
  expect(ann.data.device.account).toBeTruthy(); // still signed in
  expect((await ask(ann, 'GET', '/me')).closed).toBe('Back at 6 pm.');
  expect((await (await new Browser(server).fetch('/api/me')).json()).closed).toBe('Back at 6 pm.');
  await boss.sync();
  expect(state(boss).is).toBe('done');
  await ask(boss, 'PUT', '/admin', { closed: null, full: false });
  await ann.sync();
  expect(state(ann)).toMatchObject({ is: 'done', waiting: 0 });
});
it('no new accounts: those who have one still get in', async () => {
  const boss = await person('boss@example.com'),
    ann = await person('ann@example.com');
  await ask(boss, 'PUT', '/admin', { closed: null, full: true });
  server.google = { sub: 'new', email: 'new@example.com', claims: {} };
  expect(await new Browser(server).signIn()).toBe('/?from=google#/account?problem=full');
  ann.as('ann@example.com');
  expect((await ann.signIn()).user).toBeTruthy();
});
it('a paused account can’t sync, but keeps its data, can leave, and can come back', async () => {
  const boss = await person('boss@example.com'),
    ann = await person('ann@example.com'),
    id = (await ask(ann, 'GET', '/me')).user,
    own = (await ask(boss, 'GET', '/me')).user;
  expect((await ask(boss, 'PUT', '/admin/account', { id: own, blocked: 1 })).status).toBe(400);
  await ask(boss, 'PUT', '/admin/account', { id, blocked: 1 });
  await ann.sync();
  expect(state(ann)).toMatchObject({ is: 'failed' });
  expect(state(ann).error).toContain('paused');
  expect(ann.txs()).toEqual({ one: 1 });
  await ask(boss, 'PUT', '/admin/account', { id, blocked: 0 });
  await ann.sync();
  expect(state(ann).is).toBe('done');
  await ask(boss, 'PUT', '/admin/account', { id, blocked: 1 });
  ann.use();
  await ann.app.account.deleteAccount();
  expect((await ask(boss, 'GET', '/admin')).accounts).toBe(1);
});
it('the admin can remove a paused account, and nothing of it stays on the server', async () => {
  const boss = await person('boss@example.com'),
    ann = await person('ann@example.com'),
    id = (await ask(ann, 'GET', '/me')).user,
    own = (await ask(boss, 'GET', '/me')).user,
    remove = (who: Device, id: unknown) => ask(who, 'POST', '/admin/remove', { id });
  expect((await remove(ann, own)).status).toBe(404);
  expect((await remove(boss, own)).status).toBe(400);
  expect((await remove(boss, id)).status).toBe(409); // not paused
  expect((await ask(boss, 'GET', '/admin')).accounts).toBe(2);
  await ask(boss, 'PUT', '/admin/account', { id, blocked: 1 });
  expect((await remove(boss, id)).status).toBe(200);
  expect((await remove(boss, id)).status).toBe(200); // pressed twice
  const left = await ask(boss, 'GET', '/admin');
  expect(left).toMatchObject({ accounts: 1, list: [{ id: own }] });
  for (const t of ['records', 'files', 'sessions', 'logins', 'push', 'invites', 'members'])
    expect(server.sql.prepare(`SELECT count(*) AS n FROM ${t} WHERE user = ?`).get(id), t).toEqual({ n: 0 });
  await ann.sync();
  expect(ann.txs()).toEqual({ one: 1 });
  await boss.sync();
  expect(state(boss).is).toBe('done');
});
const closeDoor = () => server.sql.exec("DELETE FROM state WHERE k = 'open'");
it('someone new asks first, and the admin lets them in', async () => {
  const boss = await person('boss@example.com');
  closeDoor();
  await ask(boss, 'PUT', '/push', { to: 'https://fcm.googleapis.com/boss' });
  const ann = (await makeDevice(server)).as('ann@example.com'),
    secret = newSecret();
  await ann.app.file.saveWords(secret);
  await ann.app.store.change(w => {
    w.put('settings', data().settings);
    w.put('transactions', tx({ id: 'one', amount: 1 }));
  });
  const me = await ann.signIn();
  expect(me).toMatchObject({ access: 'waiting', joined: false, account: false });
  // The admin's device is woken, and can ask what for, once.
  expect(server.pushed.map(p => p.to)).toEqual(['https://fcm.googleapis.com/boss']);
  expect((await ask(boss, 'POST', '/push/why')).why).toBe('ask');
  expect((await ask(boss, 'POST', '/push/why')).why).toBeNull();
  // Nothing works yet, except hearing the answer.
  await expect(ann.app.account.createAccount(me)).rejects.toThrow('not let you in yet');
  for (const [m, p] of [
    ['GET', '/account'],
    ['POST', '/sync'],
    ['GET', '/admin'],
    ['GET', '/devices'],
  ])
    expect((await ask(ann, m, p, m === 'POST' ? {} : undefined)).status, p).toBe(423);
  expect((await ask(ann, 'PUT', '/push', { to: 'https://fcm.googleapis.com/ann' })).status).toBe(200);
  // Signing in again is not a second request.
  await ann.signIn();
  expect(server.pushed).toHaveLength(1);
  await ask(ann, 'PUT', '/push', { to: 'https://fcm.googleapis.com/ann' });

  const seen = await ask(boss, 'GET', '/admin');
  expect(seen).toMatchObject({ accounts: 1, asking: [{ id: me.user, who: 'ann@example.com' }] });
  expect(seen.list).toHaveLength(1);
  expect((await ask(boss, 'GET', '/me')).asks).toBe(1);
  await boss.sync();
  boss.use();
  expect(boss.app.store.getData().device.asks).toBe(1);
  const stored = JSON.stringify(server.sql.prepare('SELECT * FROM users').all());
  expect(stored).not.toContain('ann@');
  expect((await ask(ann, 'POST', '/admin/access', { id: me.user, yes: true })).status).toBe(423); // not by oneself
  expect((await ask(boss, 'POST', '/admin/access', { id: me.user })).status).toBe(400);
  expect((await ask(boss, 'POST', '/admin/access', { id: me.user, yes: true })).status).toBe(200);
  expect(server.sql.prepare('SELECT access, who FROM users WHERE id = ?').get(me.user!)).toEqual({
    access: 1,
    who: null,
  });
  expect(server.pushed.at(-1)!.to).toBe('https://fcm.googleapis.com/ann');
  expect((await ask(ann, 'POST', '/push/why')).why).toBe('yes');
  ann.use();
  await ann.app.account.createAccount((await ask(ann, 'GET', '/me')) as any);
  await ann.sync();
  expect(state(ann).is).toBe('done');
  await boss.sync();
  boss.use();
  expect(boss.app.store.getData().device.asks).toBe(0);
});
it('someone who is not let in stays out until the admin changes their mind, and can take a request back', async () => {
  const boss = await person('boss@example.com');
  closeDoor();
  const ann = (await makeDevice(server)).as('ann@example.com'),
    { user: id } = await ann.signIn();
  await ask(ann, 'PUT', '/push', { to: 'https://fcm.googleapis.com/ann' });
  await ask(boss, 'POST', '/admin/access', { id, yes: false });
  expect((await ask(ann, 'POST', '/push/why')).why).toBe('no');
  expect((await ask(ann, 'GET', '/me')).access).toBe('refused');
  // Not by signing in again, nor when others no longer have to ask.
  await ask(boss, 'PUT', '/admin', { closed: null, full: false, open: true });
  expect((await ann.signIn()).access).toBe('refused');
  expect((await ask(boss, 'GET', '/admin')).list).toContainEqual(expect.objectContaining({ id, access: 'refused' }));
  await ask(boss, 'POST', '/admin/access', { id, yes: true });
  expect((await ask(ann, 'GET', '/me')).access).toBeUndefined();

  await ask(boss, 'PUT', '/admin', { closed: null, full: false, open: false });
  const bob = (await makeDevice(server)).as('bob@example.com');
  expect((await bob.signIn()).access).toBe('waiting');
  expect((await ask(bob, 'DELETE', '/account')).status).toBe(200);
  expect((await ask(boss, 'GET', '/admin')).asking).toEqual([]);
  // Whoever runs the server never has to ask.
  const boss2 = (await makeDevice(server)).as('me2@example.com');
  expect((await boss2.signIn()).access).toBeUndefined();
  // Where nobody could answer, nobody has to ask.
  delete server.env.ADMIN_EMAILS;
  const cat = (await makeDevice(server)).as('cat@example.com');
  expect((await cat.signIn()).access).toBeUndefined();
});
it('someone the admin invited is in at once, and someone another person invited has to ask', async () => {
  const boss = await person('boss@example.com'),
    ann = await person('ann@example.com');
  const invite = async (from: Device, email: string) => {
    const id = crypto.randomUUID();
    return { id, ...(await ask(from, 'POST', '/invites', { id, box: 'AAAA', email })) };
  };
  const arrives = async (email: string) => (await (await makeDevice(server)).as(email).signIn()).access;
  // Where nobody has to ask, there is nothing to say about it.
  expect((await invite(ann, 'zoe@example.com')).asksFirst).toBeUndefined();
  closeDoor();

  // Before they sign in. Gmail's dots don't matter, as with any invitation.
  expect((await invite(boss, 'New.One@gmail.com')).asksFirst).toBe(false);
  expect(await arrives('newone@gmail.com')).toBeUndefined();
  expect((await invite(ann, 'bob@example.com')).asksFirst).toBe(true);
  expect(await arrives('bob@example.com')).toBe('waiting');
  expect(await arrives('stranger@example.com')).toBe('waiting');
  expect((await ask(boss, 'GET', '/admin')).asking).toHaveLength(2);

  // Someone who waits already, or was rejected, hears it. Nobody else is let in with them.
  const cat = (await makeDevice(server)).as('cat@example.com');
  await cat.signIn();
  const dan = (await makeDevice(server)).as('dan@example.com'),
    { user } = await dan.signIn();
  await ask(boss, 'POST', '/admin/access', { id: user, yes: false });
  await ask(cat, 'PUT', '/push', { to: 'https://fcm.googleapis.com/cat' });
  await invite(ann, 'cat@example.com');
  expect((await ask(cat, 'GET', '/me')).access).toBe('waiting');
  await invite(boss, 'cat@example.com');
  expect((await ask(cat, 'GET', '/me')).access).toBeUndefined();
  expect((await ask(cat, 'POST', '/push/why')).why).toBe('yes');
  expect((await ask(dan, 'GET', '/me')).access).toBe('refused');
  await invite(boss, 'dan@example.com');
  expect((await ask(dan, 'GET', '/me')).access).toBeUndefined();
  expect((await ask(boss, 'GET', '/admin')).asking).toHaveLength(2);

  // Not with an address that Google did not confirm, nor once it is cancelled or over a week old.
  await invite(boss, 'eve@example.com');
  const liar = new Browser(server);
  server.google = { sub: 'liar', email: 'eve@example.com', claims: { email_verified: false } };
  await liar.signIn();
  expect((await (await liar.fetch('/api/me')).json()).access).toBe('waiting');
  const off = await invite(boss, 'fay@example.com');
  await ask(boss, 'DELETE', `/invites?id=${off.id}`);
  expect(await arrives('fay@example.com')).toBe('waiting');
  const old = await invite(boss, 'gus@example.com');
  server.sql.prepare('UPDATE invites SET until = 1 WHERE id = ?').run(old.id);
  expect(await arrives('gus@example.com')).toBe('waiting');
  // Nor from someone who does not run the server any more, and never when no new accounts are allowed.
  await invite(boss, 'hal@example.com');
  server.env.ADMIN_EMAILS = 'other@example.com';
  expect(await arrives('hal@example.com')).toBe('waiting');
  server.env.ADMIN_EMAILS = 'boss@example.com';
  await invite(boss, 'ida@example.com');
  await ask(boss, 'PUT', '/admin', { closed: null, full: true, open: false });
  const ida = new Browser(server);
  server.google = { sub: 'ida', email: 'ida@example.com', claims: {} };
  expect(await ida.signIn()).toContain('problem=full');
});
it('limits: by the minute, each address and account by itself, and nothing is stored', async () => {
  const now = 1e12;
  for (let i = 0; i < LIMITS.login; i++) limit('login', 'a', now);
  expect(() => limit('login', 'a', now)).toThrow('Too many');
  limit('login', 'b', now);
  limit('address', 'a', now);
  limit('login', 'a', now + 60_000);
  // Through the server, before the database is asked.
  const b = new Browser(server),
    go = () => b.fetch('/api/auth/google', { headers: { 'CF-Connecting-IP': '203.0.113.9' } });
  let last = 0;
  for (let i = 0; i <= LIMITS.login; i++) last = (await go()).status;
  expect(last).toBe(429);
  expect((await b.fetch('/api/auth/google', { headers: { 'CF-Connecting-IP': '203.0.113.10' } })).status).toBe(302);
  const tables = server.sql.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
  for (const t of tables)
    expect(JSON.stringify(server.sql.prepare(`SELECT * FROM ${t.name}`).all())).not.toContain('203.0.113');
});
it('updating the database gives devices that are signed in a history', () => {
  const sql = new DatabaseSync(':memory:'),
    run = (f: string) => sql.exec(readFileSync(`migrations/${f}`, 'utf8')),
    files = readdirSync('migrations').sort();
  files.filter(f => f < '0005').forEach(run);
  sql.exec("INSERT INTO users (id, google, created) VALUES ('u', 'g', 1)");
  sql.exec("INSERT INTO sessions (id, hash, user, joined, name, created, seen) VALUES ('s', 'h', 'u', 1, 'n', 5, 6)");
  files.filter(f => f >= '0005').forEach(run);
  expect(sql.prepare('SELECT * FROM logins').all()).toMatchObject([
    { id: 's', user: 'u', name: 'n', at: 5, joined: 1 },
  ]);
  expect(sql.prepare('SELECT blocked FROM users').get()).toMatchObject({ blocked: 0 });
});
