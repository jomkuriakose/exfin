import { timeToAsk, type Pace } from '../src/sync/engine';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newSecret, toWords } from '../src/crypto/words';
import { receipt } from '../src/data/actions';
import {
  Browser,
  makeDevice,
  makeServer,
  ORIGIN,
  filesAreRight,
  totalsAreRight,
  type Device,
  type Server,
} from './server';
import { data, tx } from './helpers';

let server: Server, a: Device, words: string;
/** A first device with an account. */
beforeEach(async () => {
  server = makeServer();
  a = await makeDevice(server);
  const secret = newSecret();
  words = (await toWords(secret)).join(' ');
  await a.app.file.saveWords(secret);
  await a.app.store.change(w => {
    w.put('settings', { ...data().settings, baseCurrency: 'INR' });
    w.put('accounts', ...data().accounts);
    w.put('transactions', tx({ id: 'one', amount: 1, description: 'Zanzibar-dentist' }));
  });
  await a.app.account.createAccount(await a.signIn());
});
afterEach(() => {
  vi.unstubAllGlobals();
  totalsAreRight(server);
  filesAreRight(server);
});
async function second(keep = false, before?: (d: Device) => Promise<unknown>) {
  const b = await makeDevice(server);
  await before?.(b);
  const me = await b.signIn();
  expect(me).toMatchObject({ account: true, joined: false, email: 'me@example.com' });
  expect(await b.app.account.rejoin(me)).toBe(false);
  await b.app.account.joinWithWords(me, words, keep);
  await b.reload();
  await b.sync();
  return b;
}
const put = (d: Device, ...t: any[]) => d.app.store.put('transactions', ...t);
const count = (table: string) => (server.sql.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;

it('a second device gets everything, and changes go both ways', async () => {
  const b = await second();
  expect(b.txs()).toEqual({ one: 1 });
  expect(b.data.settings.baseCurrency).toBe('INR');
  expect(b.data.device).toMatchObject({ email: 'me@example.com' });
  await put(b, tx({ id: 'two', amount: 2 }));
  await b.app.store.remove('transactions', 'one');
  await b.sync();
  await a.sync();
  expect(a.txs()).toEqual({ two: 2 });
  expect(a.app.engine).toBeTruthy();
  await a.reload();
  expect(a.txs()).toEqual({ two: 2 });
});
it('a full copy of the server, and everything ever sent to it, tells nothing', async () => {
  await a.app.store.change(w => {
    w.put('attachments', { id: 'f', name: 'Zanzibar.png', mime: 'image/png' });
    w.putFile(receipt('f'), new TextEncoder().encode('Zanzibar receipt'));
    w.put('transactions', tx({ id: 'r', attachmentId: 'f', amount: 987654 }));
    w.put('device', { id: 'token', value: 'Zanzibar token' });
  });
  await a.sync();
  const all =
    server.sent.join('\n') +
    ['users', 'sessions', 'records', 'files']
      .map(t => JSON.stringify(server.sql.prepare(`SELECT * FROM ${t}`).all()))
      .join('\n') +
    JSON.stringify([...server.files]);
  expect(count('files')).toBe(1);
  expect(server.files.size).toBe(1);
  expect(all.length).toBeGreaterThan(5000);
  const plain = all + all.replace(/[A-Za-z0-9+/]{16,}={0,2}/g, s => atob(s.slice(0, s.length - (s.length % 4))));
  for (const s of [
    'Zanzibar',
    '987654',
    'transactions',
    'me@example.com',
    'Checking',
    ...words.split(' ').filter(w => w.length > 6),
  ])
    expect(plain, s).not.toContain(s);
  // Too short to look for inside encrypted text, where any three letters turn up by chance.
  for (const r of [/\bINR\b/, /\bg1"/]) expect(plain).not.toMatch(r);
  // What is for this device only is not sent at all.
  expect(count('records')).toBe(1 + 2 + 1 + 1 + 1);
});
it('wrong words do not open the account, and change nothing here', async () => {
  const b = await makeDevice(server);
  await put(b, tx({ id: 'mine' }));
  const me = await b.signIn(),
    wrong = (await toWords(newSecret())).join(' ');
  await expect(b.app.account.joinWithWords(me, wrong, false)).rejects.toThrow('not the recovery words for this');
  await b.reload();
  expect(b.txs()).toEqual({ mine: 100 });
});
it('what is already on the second device can be added, or dropped', async () => {
  const fill = (d: Device) =>
    d.app.store.change(w => {
      w.put('settings', data().settings);
      w.put('transactions', tx({ id: 'mine', amount: 5, attachmentId: 'g' }), tx({ id: 'one', amount: 999 }));
      w.put('attachments', { id: 'g', name: 'g', mime: 'm' });
      w.putFile(receipt('g'), new Uint8Array([7, 8]));
    });
  const b = await second(true, fill);
  expect(b.txs()).toEqual({ one: 1, mine: 5 }); // for the same record, the account's version stays
  expect(b.data.settings.baseCurrency).toBe('INR');
  await a.sync();
  expect(a.txs()).toEqual({ one: 1, mine: 5 });
  a.use();
  expect([...(await a.app.store.readFile(receipt('g')))!]).toEqual([7, 8]);
  const c = await second(false, d => put(d, tx({ id: 'junk' })));
  expect(c.txs()).toEqual({ one: 1, mine: 5 });
});
it('two devices change the same record: the later change wins on both', async () => {
  const b = await second(),
    edit = (d: Device, amount: number) => d.app.store.update('transactions', 'one', { amount });
  await edit(a, 10);
  await new Promise(r => setTimeout(r, 5));
  await edit(b, 20);
  await b.sync(); // the later one arrives first
  await a.sync();
  await b.sync();
  expect([a.txs(), b.txs()]).toEqual([{ one: 20 }, { one: 20 }]);
  await a.app.store.remove('transactions', 'one');
  await new Promise(r => setTimeout(r, 5));
  await edit(b, 30); // changed after the other deleted it
  await a.sync();
  await b.sync();
  await a.sync();
  expect([a.txs(), b.txs()]).toEqual([{ one: 30 }, { one: 30 }]);
});
it('offline changes are kept and sent later; a lost reply does no harm', async () => {
  const b = await second();
  a.browser.online = false;
  await put(a, tx({ id: 'off', amount: 3 }));
  await a.sync();
  expect(await a.app.account.unsent()).toBe(1);
  a.browser.online = true;
  const real = a.browser.fetch.bind(a.browser);
  a.browser.fetch = async (u, i) => {
    await real(u, i);
    throw new TypeError('connection lost');
  };
  await a.sync();
  a.browser.fetch = real;
  await a.sync();
  expect(await a.app.account.unsent()).toBe(0);
  await b.sync();
  expect(b.txs()).toEqual({ one: 1, off: 3 });
});
it('a change made while the last one is being sent is not lost', async () => {
  const b = await second(),
    real = a.browser.fetch.bind(a.browser);
  await a.app.store.update('transactions', 'one', { amount: 50 });
  a.browser.fetch = async (u, i) => {
    a.browser.fetch = real;
    const r = await real(u, i);
    await a.app.store.update('transactions', 'one', { amount: 51 });
    return r;
  };
  await a.sync();
  await a.sync();
  await b.sync();
  expect([a.txs(), b.txs()]).toEqual([{ one: 51 }, { one: 51 }]);
});
it('random work on three devices, often offline, ends the same everywhere', async () => {
  const all = [a, await second(), await second()],
    r = (n: number) => Math.floor(Math.random() * n);
  for (let i = 0; i < 150; i++) {
    const d = all[r(3)],
      id = `t${r(12)}`;
    if (r(5) === 0) await d.app.store.remove('transactions', id);
    else await put(d, tx({ id, amount: 1 + r(1e6) }));
    if (r(4) === 0) await d.sync();
  }
  for (let i = 0; i < 2; i++) for (const d of all) await d.sync();
  expect(all[1].txs()).toEqual(all[0].txs());
  expect(all[2].txs()).toEqual(all[0].txs());
  for (const d of all) expect([await d.app.account.unsent(), d.data.unreadable]).toEqual([0, 0]);
  for (const d of all) {
    const now = d.txs();
    await d.reload();
    expect(d.txs()).toEqual(now);
  }
}, 30_000);
it('large accounts are sent and fetched in parts', async () => {
  await put(a, ...Array.from({ length: 3000 }, (_, i) => tx({ id: `n${i}`, amount: i + 1 })));
  await a.sync();
  const b = await second();
  expect(Object.keys(b.txs())).toHaveLength(3001);
  expect(b.txs()).toEqual(a.txs());
}, 30_000);
it('a full account takes changes but nothing new, and the total survives repeats and refusals', async () => {
  const total = () => (server.sql.prepare('SELECT entries FROM users').get() as { entries: number }).entries,
    push = (...p: object[]) => post(a.browser, '/sync', { after: [0, ''], push: p }),
    start = total(),
    rev = async (r: Response) => (await r.json()).rev as number;
  expect(start).toBe(count('records'));
  const r = await rev(await push({ k: 'AAAA', b: 0, v: 'AAAA' }, { k: 'AAAA', b: 0, v: 'BBBB' }));
  await push({ k: 'AAAA', b: 0, v: 'CCCC' }); // sent again: a conflict
  expect(total()).toBe(start + 1);
  const fill = server.sql.prepare(
    `WITH RECURSIVE c(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM c WHERE i < ?)
     INSERT INTO records SELECT id, 'fill' || i, 0, 0, 'AAAA' FROM users, c`,
  );
  fill.run(100_000 - total());
  server.sql.exec('UPDATE users SET entries = 100000');
  expect((await push({ k: 'BBBB', b: 0, v: 'AAAA' })).status).toBe(507);
  expect((await push({ k: 'BBBB', b: 1, v: 'AAAA' })).status).toBe(507); // claiming it is a change
  const same = await push({ k: 'AAAA', b: r, v: 'DDDD' });
  expect(same.status).toBe(200);
  expect((await same.json()).accepted).toEqual(['AAAA']);
  expect(count('records')).toBe(100_000);
});
it('a large receipt arrives whole on the other device, and goes when deleted', async () => {
  const big = new Uint8Array(1_600_000).map((_, i) => (i * 7919) % 251);
  const b = await second();
  await a.app.store.change(w => {
    w.put('attachments', { id: 'f', name: 'n', mime: 'm' });
    w.putFile(receipt('f'), big);
    w.put('transactions', tx({ id: 'r', attachmentId: 'f' }));
  });
  await a.sync();
  expect(count('files')).toBe(3);
  expect(server.files.size).toBe(3);
  await b.sync();
  b.browser.online = false;
  await expect(b.app.store.readFile(receipt('f'))).rejects.toThrow('another device');
  await expect(b.app.file.encodeNow()).rejects.toThrow('another device'); // never a backup with a receipt missing
  b.browser.online = true;
  expect(Buffer.compare(Buffer.from((await b.app.store.readFile(receipt('f')))!), Buffer.from(big))).toBe(0);
  b.browser.online = false;
  expect(await b.app.store.readFile(receipt('f'))).toHaveLength(big.length); // kept from now on
  await a.app.store.remove('transactions', 'r');
  await a.app.actions.cleanReceipts();
  expect(a.app.store.records('attachments')).toHaveLength(1); // waits a day, in case of an undo elsewhere
  const day = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 2 * 864e5);
  await a.app.actions.cleanReceipts();
  day.mockRestore();
  await a.sync();
  expect(count('files')).toBe(0);
  expect(server.files.size).toBe(0);
});

it('receipts kept in the database before are moved to the file store when fetched', async () => {
  const env = server.env,
    store = env.FILES;
  env.FILES = undefined; // as before
  const b = await second();
  await a.app.store.change(w => {
    w.put('attachments', { id: 'f', name: 'n', mime: 'm' });
    w.putFile(receipt('f'), new Uint8Array([4, 5, 6]));
    w.put('transactions', tx({ id: 'r', attachmentId: 'f' }));
  });
  await a.sync();
  expect(server.sql.prepare("SELECT count(*) AS n FROM files WHERE v <> ''").get()).toEqual({ n: 1 });
  expect(server.files.size).toBe(0);
  env.FILES = store;
  await b.sync();
  expect([...(await b.app.store.readFile(receipt('f')))!]).toEqual([4, 5, 6]);
  expect(server.sql.prepare("SELECT count(*) AS n FROM files WHERE v <> ''").get()).toEqual({ n: 0 });
  expect(server.files.size).toBe(1);
  const c = await second();
  expect([...(await c.app.store.readFile(receipt('f')))!]).toEqual([4, 5, 6]); // now from the store
});
it('deleting the account empties the file store, even with more than a page of receipts', async () => {
  const user = (server.sql.prepare('SELECT id FROM users').get() as { id: string }).id;
  for (let i = 0; i < 2500; i++) {
    server.sql.prepare("INSERT INTO files VALUES (?, ?, 0, 1, 4, '')").run(user, `k${i}`);
    server.files.set(`${user}/k${i}/0`, 'AAAA');
  }
  server.files.set('someone-else/k/0', 'AAAA');
  expect(await a.app.account.rejoin(await a.signIn())).toBe(true);
  await a.app.account.deleteAccount();
  expect([...server.files.keys()]).toEqual(['someone-else/k/0']);
  server.files.clear();
});

/* ---------- A server that lies ---------- */
it('a server cannot slip in, swap or roll back records', async () => {
  await put(a, tx({ id: 'two', amount: 2 }));
  await a.sync();
  const old = server.sql.prepare('SELECT k, v FROM records').all() as { k: string; v: string }[];
  await a.app.store.update('transactions', 'one', { amount: 11 });
  await a.sync();
  const before = { ...a.txs() };
  const bump = (k: string, v: string) =>
    server.sql.exec(
      `UPDATE users SET rev = rev + 1; UPDATE records SET v = '${v}', r = (SELECT rev FROM users) WHERE k = '${k}'`,
    );
  for (const [i, o] of old.entries()) bump(o.k, old[(i + 1) % old.length].v); // swapped
  await a.sync();
  expect(a.txs()).toEqual(before);
  for (const o of old) bump(o.k, o.v); // rolled back
  await a.sync();
  expect(a.txs()).toEqual(before);
  for (const o of old) bump(o.k, 'AAAA'); // rubbish
  await a.sync();
  expect(a.txs()).toEqual(before);
  expect(a.data.unreadable).toBe(0);
  // This device has put the real versions back, so another one still gets them.
  expect((await second()).txs()).toEqual(before);
});
it('recovers when the server is restored from an old copy', async () => {
  await put(a, tx({ id: 'two', amount: 2 }));
  await a.sync();
  server.sql.exec('DELETE FROM records; UPDATE users SET rev = 1, entries = 0');
  await a.sync();
  expect((await second()).txs()).toEqual({ one: 1, two: 2 });
});
it('new recovery words reach the other devices; false ones do not', async () => {
  const b = await second(),
    fresh = newSecret();
  await b.app.file.saveWords(fresh);
  await b.sync();
  await a.sync();
  const box = async (d: Device) => (await d.app.outbox.sealedLock()).box;
  expect(await box(a)).toBe(await box(b));
  words = (await toWords(fresh)).join(' ');
  expect((await second()).txs()).toEqual({ one: 1 });
  const good = await box(a);
  server.sql.exec(`UPDATE users SET lock = '${JSON.stringify({ salt: 'AAAA', box: 'AAAA', seal: 'AAAA' })}'`);
  await a.sync();
  expect(await box(a)).toBe(good);
  expect((server.sql.prepare('SELECT lock FROM users').get() as any).lock).toContain(good);
});

/* ---------- Accounts and devices ---------- */
it('signing out keeps the data, and coming back needs no words', async () => {
  a.use();
  await a.app.account.signOut();
  expect(a.txs()).toEqual({ one: 1 });
  expect(a.data.device.account).toBeUndefined();
  await put(a, tx({ id: 'later', amount: 9 }));
  await a.sync();
  expect(await a.app.account.unsent()).toBe(1);
  expect(await a.app.account.rejoin(await a.signIn())).toBe(true);
  expect(await a.app.account.unsent()).toBe(0);
  expect((await second()).txs()).toEqual({ one: 1, later: 9 });
});
it('a device signed out from another one stops getting changes', async () => {
  const b = await second();
  a.use();
  const list = await a.app.account.devices();
  expect(list).toHaveLength(2);
  expect(list.filter(d => d.here)).toHaveLength(1);
  expect(list.every(d => / on |Browser/.test(d.name))).toBe(true);
  await a.app.account.signOutDevice(list.find(d => !d.here)!.id);
  await put(a, tx({ id: 'secret' }));
  await a.sync();
  await b.sync();
  expect(b.txs()).toEqual({ one: 1 });
  expect(b.data.device).toMatchObject({ expired: true });
  expect(b.data.device.account).toBeUndefined();
});
it('deleting the account needs a recent sign-in, empties the server and keeps the devices', async () => {
  await a.sync();
  server.sql.exec('UPDATE sessions SET created = created - 700000');
  a.use();
  await expect(a.app.account.deleteAccount()).rejects.toMatchObject({ status: 428 });
  const me = await a.signIn();
  expect(await a.app.account.rejoin(me)).toBe(true);
  await a.app.account.deleteAccount();
  for (const t of ['users', 'sessions', 'records', 'files']) expect(count(t), t).toBe(0);
  expect(server.files.size).toBe(0);
  expect(a.txs()).toEqual({ one: 1 });
  // And it can start again.
  const again = await a.signIn();
  expect(again.account).toBe(false);
  await a.app.account.createAccount(again);
  expect((await second()).txs()).toEqual({ one: 1 });
});

/* ---------- Attacks on the server ---------- */
const post = (b: Browser, path: string, body: object, headers: object = {}) =>
  b.fetch(`/api${path}`, {
    method: path.includes('devices') ? 'DELETE' : 'POST',
    body: JSON.stringify(body),
    headers: { 'X-ExFin': '1', ...headers },
  });
it('a stolen Google login alone reads and changes nothing', async () => {
  const thief = new Browser(server);
  await thief.signIn();
  for (const [path, body] of [
    ['/sync', { after: [0, ''], push: [] }],
    ['/devices?id=x', {}],
    ['/account/join', { proof: 'AAAA', name: 'AAAA' }],
  ] as const)
    expect((await post(thief, path, body)).status, path).toBe(403);
  expect((await thief.fetch('/api/devices')).status).toBe(403);
  expect((await thief.fetch('/api/file?k=AAAA')).status).toBe(403);
  const lock = { salt: 'AAAA', box: 'AAAA', seal: 'AAAA' };
  expect((await post(thief, '/account', { lock, proof: 'AAAA', name: 'AAAA' })).status).toBe(409);
});
it('one account cannot reach another', async () => {
  server.google = { sub: 'g2', email: 'other@example.com', claims: {} };
  const other = await makeDevice(server),
    secret = newSecret();
  await other.app.file.saveWords(secret);
  await other.app.store.put('transactions', tx({ id: 'theirs' }));
  await other.app.account.createAccount(await other.signIn());
  expect(other.txs()).toEqual({ theirs: 100 });
  const mine = server.sql
    .prepare('SELECT s.id FROM sessions s JOIN users u ON u.id = s.user ORDER BY u.created LIMIT 1')
    .get() as any;
  await post(other.browser, `/devices?id=${mine.id}`, {});
  await a.sync();
  expect(a.data.device.account).toBeTruthy();
  expect(a.txs()).toEqual({ one: 1 });
});
it('refuses requests from other websites, forged sign-ins and nonsense', async () => {
  const ok = { after: [0, ''], push: [] };
  expect((await post(a.browser, '/sync', ok)).status).toBe(200);
  expect((await post(a.browser, '/sync', ok, { Origin: 'https://evil.test' })).status).toBe(403);
  expect((await post(a.browser, '/sync', ok, { 'X-ExFin': '' })).status).toBe(403);
  for (const bad of [
    {},
    [],
    { after: [-1, ''], push: [] },
    { after: [0, ''], push: [{ k: "'; --", b: 0, v: 'AAAA' }] },
    { after: [0, ''], push: [{ k: 'AAAA', b: 0, v: 5 }] },
    { after: [0, ''], push: 'x' },
  ])
    expect((await post(a.browser, '/sync', bad)).status, JSON.stringify(bad)).toBe(400);
  const b = new Browser(server);
  expect(await b.signIn(q => q.set('state', 'forged'))).toContain('problem=expired');
  expect(await b.signIn(q => q.delete('code'))).toContain('problem=denied');
  for (const claims of [
    { aud: 'someone-else' },
    { iss: 'https://evil.test' },
    { nonce: 'x' },
    { exp: 1 },
    { sub: '' },
  ]) {
    server.google.claims = claims;
    expect(await b.signIn(), JSON.stringify(claims)).toContain('problem=google');
  }
  expect(b.jar.size).toBe(0);
  server.google.claims = {};
  server.env.MAX_USERS = '1';
  server.google.sub = 'new';
  expect(await b.signIn()).toContain('problem=full');
});
it('cookies are out of reach of scripts and other sites, and the Google request is minimal', async () => {
  const b = new Browser(server),
    r = await b.fetch('/api/auth/google'),
    to = new URL(r.headers.get('Location')!);
  expect(to.origin).toBe('https://accounts.google.com');
  expect(to.searchParams.get('scope')).toBe('openid email');
  expect(to.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/api/auth/callback`);
  for (const c of r.headers.getSetCookie()) expect(c).toMatch(/^__Host-.*Path=\/; HttpOnly; SameSite=Lax;.*; Secure$/);
  expect(r.headers.get('Cache-Control')).toBe('no-store');
  server.env.AUTH_SECRET = 'short';
  expect(await (await b.fetch('/api/me')).json()).toEqual({ ready: false });
  expect((await b.fetch('/api/auth/google')).status).toBe(503);
});

it('Drive: a separate permission for one folder, passed to the device and never kept on the server', async () => {
  const b = new Browser(server),
    POST = { method: 'POST', headers: { 'X-ExFin': '1' } },
    go = async () => new URL((await b.fetch('/api/auth/drive')).headers.get('Location')!).searchParams;
  let q = await go();
  expect(q.get('scope')).toBe('https://www.googleapis.com/auth/drive.appdata');
  expect([q.get('access_type'), q.get('prompt')]).toEqual(['offline', 'consent']);
  expect(q.get('redirect_uri')).toBe(`${ORIGIN}/api/auth/callback`);
  // Someone else's answer is not accepted.
  expect((await b.fetch('/api/auth/callback?state=forged&code=abc')).headers.get('Location')).toContain('problem=');
  expect(
    (await b.fetch(`/api/auth/callback?state=${q.get('state')}&error=access_denied`)).headers.get('Location'),
  ).toBe('/?from=google#error=access_denied');
  expect((await b.fetch(`/api/auth/callback?state=${q.get('state')}&code=a%2Fb`)).headers.get('Location')).toBe(
    '/?from=google#drive_code=a%2Fb',
  );
  let reply: object = { access_token: 'acc', expires_in: 3599, refresh_token: 'lasting', scope: q.get('scope') },
    status = 200;
  const sent: URLSearchParams[] = [];
  vi.stubGlobal('fetch', async (u: string, i: RequestInit) => {
    expect(u).toBe('https://oauth2.googleapis.com/token');
    sent.push(new URLSearchParams(String(i.body)));
    return Response.json(reply, { status });
  });
  const code = { ...POST, body: '{"code":"a/b"}' };
  // Without the cookie of the browser that asked, the code is worth nothing.
  expect((await new Browser(server).fetch('/api/auth/drive', code)).status).toBe(400);
  expect((await b.fetch('/api/auth/drive', { ...code, headers: {} })).status).toBe(403);
  expect(sent).toHaveLength(0);
  const got = await b.fetch('/api/auth/drive', code);
  expect(await got.json()).toEqual({ value: 'acc', seconds: 3599, refresh: 'lasting', scope: q.get('scope') });
  expect(sent[0].get('code_verifier')).toBeTruthy();
  expect(b.jar.size).toBe(0);
  expect((await b.fetch('/api/auth/drive', code)).status).toBe(400);

  reply = { access_token: 'acc2', expires_in: 3599 };
  const renew = { ...POST, body: '{"refresh":"lasting"}' };
  expect(await (await b.fetch('/api/auth/drive/renew', renew)).json()).toEqual({ value: 'acc2', seconds: 3599 });
  [reply, status] = [{ error: 'invalid_grant' }, 400];
  expect((await b.fetch('/api/auth/drive/renew', renew)).status).toBe(410);
  [reply, status] = [{ error: 'invalid_client', error_description: 'sec' }, 401];
  const bad = await b.fetch('/api/auth/drive/renew', renew);
  expect(bad.status).toBe(502);
  expect(await bad.text()).not.toContain('sec"');
  const tables = server.sql.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
  for (const t of tables)
    expect(JSON.stringify(server.sql.prepare(`SELECT * FROM ${t.name}`).all())).not.toContain('lasting');
});

/* ---------- One Google Drive connection for the whole account ---------- */
const drive = (d: Device) => d.data.drive;
it('Drive: connecting on one device connects the others, also ones that join later', async () => {
  const b = await second();
  expect(drive(b)).toBeUndefined();
  a.use();
  await a.app.drive.setLink({ refresh: 'Zanzibar-key', email: 'me@example.com', last: { at: 5, size: 6 } });
  await a.sync();
  await b.sync();
  expect(drive(b)).toEqual(drive(a));
  expect(b.app.drive.connected(b.data)).toBe(true);
  const c = await second();
  expect(drive(c)).toMatchObject({ on: true, refresh: 'Zanzibar-key', frequency: 'daily' });
  // The server has it only encrypted.
  expect(server.sent.join() + JSON.stringify(server.sql.prepare('SELECT * FROM records').all())).not.toContain(
    'Zanzibar',
  );
  // Turned off on one, off on all, and not offered again.
  c.use();
  await c.app.drive.setLink({ on: false, refresh: undefined });
  await c.sync();
  await a.sync();
  expect(drive(a)).toMatchObject({ on: false });
  expect(a.app.drive.connected(a.data)).toBe(false);
});
it('Drive: a device that joins keeps the connection of the account, or brings its own if there is none', async () => {
  const own = (d: Device) => d.app.drive.setLink({ refresh: 'from-b', frequency: 'weekly' });
  const b = await second(false, own);
  await a.sync();
  expect(drive(a)).toMatchObject({ refresh: 'from-b', frequency: 'weekly' });
  a.use();
  await a.app.drive.setLink({ refresh: 'from-a' });
  await a.sync();
  const c = await second(true, d => d.app.drive.setLink({ refresh: 'from-c' }));
  await b.sync();
  await a.sync();
  expect([a, b, c].map(d => drive(d)?.refresh)).toEqual(['from-a', 'from-a', 'from-a']);
});
/** Google accepts only this key. Requests to ExFin's server go through as usual. */
function googleAccepts(d: Device, good: string) {
  d.use();
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (u: string, i?: RequestInit) => {
    if (u !== '/api/auth/drive/renew') return d.browser.fetch(u, i);
    const { refresh } = JSON.parse(String(i!.body));
    asked.push(refresh);
    return refresh === good
      ? Response.json({ value: 'tok', seconds: 3599 })
      : Response.json({ error: 'ended' }, { status: 410 });
  });
  return asked;
}
it('Drive: connecting again on one device is enough, even while another still has the old key', async () => {
  a.use();
  await a.app.drive.setLink({ refresh: 'old' });
  await a.sync();
  const b = await second();
  a.use();
  await a.app.drive.setLink({ refresh: 'new' });
  await a.sync();
  // b has not heard of it yet, and must not undo it.
  const asked = googleAccepts(b, 'new');
  expect(await b.app.drive.token()).toBe('tok');
  expect(asked).toEqual(['old', 'new']);
  await a.sync();
  expect(drive(a)?.refresh).toBe('new');
  // When Google has really ended it, every device says so.
  await b.app.store.local.del('token');
  expect(googleAccepts(b, 'none') && (await b.app.drive.token())).toBeNull();
  await b.sync();
  await a.sync();
  for (const d of [a, b]) expect(d.app.drive.ended(d.data)).toBe(true);
});
it('Drive: a device that does not have everything yet makes no backup', async () => {
  a.use();
  await a.app.drive.setLink({ refresh: 'key' });
  await a.sync();
  const b = await makeDevice(server);
  await b.app.account.joinWithWords(await b.signIn(), words, false);
  await b.reload();
  b.use();
  b.browser.online = false;
  await expect(b.app.drive.backupNow()).rejects.toThrow('does not have all of your data yet');
  b.browser.online = true;
  await b.sync();
  expect(await b.app.store.local.get('complete')).toBe(true);
});
it('Drive: one device makes the backup for all, and changes that arrive later make the next one due', async () => {
  const day = 864e5;
  a.use();
  await a.app.drive.setLink({ refresh: 'key' });
  await a.sync();
  const b = await second();
  await put(b, tx({ id: 'late', amount: 2 }));
  // Meanwhile a makes a backup, without what b has not sent yet.
  a.use();
  await a.app.drive.setLink({ last: { at: Date.now() + 1, size: 9 } });
  await a.sync();
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 2 * day });
  try {
    a.use();
    expect(await a.app.drive.backupDueNow()).toBe(false);
    await b.sync();
    b.use();
    expect(await b.app.drive.backupDueNow()).toBe(true);
    a.use();
    await a.app.store.local.set('changedAt', Date.now());
    b.use();
    await b.app.drive.setLink({ last: { at: Date.now() + 1, size: 9 } });
    await b.sync();
    // It would be due here too, but b was first.
    a.use();
    expect(await a.app.drive.backupDue()).toBe(true);
    expect(await a.app.drive.backupDueNow()).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
it('Drive: erasing one device leaves the others connected; reporting one lost ends the access', async () => {
  a.use();
  await a.app.drive.setLink({ refresh: 'key' });
  await a.sync();
  const b = await second(),
    revoked: string[] = [];
  const watch = (d: Device) => {
    d.use();
    vi.stubGlobal('fetch', async (u: string, i?: RequestInit) => {
      if (!u.startsWith('https://oauth2.googleapis.com/revoke')) return d.browser.fetch(u, i);
      revoked.push(String(i!.body));
      return new Response();
    });
  };
  watch(b);
  await b.app.drive.eraseDevice();
  await new Promise(r => setTimeout(r, 20));
  expect(revoked).toEqual([]);
  await a.sync();
  expect(drive(a)?.refresh).toBe('key');

  await a.signIn();
  await a.app.account.rejoin(await a.app.api.whoAmI());
  watch(a);
  await a.app.newkey.changeAccountKey(newSecret());
  expect(revoked).toEqual(['token=key']);
  await a.reload();
  await a.sync();
  expect(a.app.drive.ended(a.data)).toBe(true);
});

it('asks for news more often while a friend is expected, and seldom when nobody uses the window', () => {
  const s = 1000,
    now = 1e9,
    every = (idle: number, pace?: Pace) => {
      let t = 5;
      while (!timeToAsk(now, now - idle * s, now - t * s, pace)) t += 5;
      return t;
    };
  expect([every(0), every(0, 'shared'), every(0, 'expected')]).toEqual([60, 15, 10]);
  // Left open: only an expected friend still counts.
  expect([every(600), every(600, 'shared'), every(600, 'expected')]).toEqual([300, 300, 10]);
});
