import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { folder, migrate, serve } from '../server/node';

let dir: string, stop: (() => Promise<void>) | null, base: string;
const env = { GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'sec', AUTH_SECRET: 'x'.repeat(40) };
async function begin(o: object = {}) {
  const s = await serve({
    app: join(dir, 'app'),
    migrations: 'migrations',
    data: join(dir, 'data'),
    port: 0,
    address: 'https://money.test',
    env,
    ...o,
  });
  stop = s.stop;
  base = `http://localhost:${(s.server.address() as AddressInfo).port}`;
  return s;
}
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'exfin-'));
  mkdirSync(join(dir, 'app/assets'), { recursive: true });
  writeFileSync(join(dir, 'app/index.html'), '<title>app</title>');
  writeFileSync(join(dir, 'app/sw.js'), '1');
  writeFileSync(join(dir, 'app/assets/a.js'), '2');
  writeFileSync(join(dir, 'app/.hidden'), 'no');
  writeFileSync(join(dir, 'app/_headers'), readFileSync('public/_headers'));
  writeFileSync(join(dir, 'secret.txt'), 'top secret');
});
afterEach(async () => {
  await stop?.();
  stop = null;
  rmSync(dir, { recursive: true });
});
/** As typed: fetch would tidy the path up first. */
const raw = (path: string) =>
  new Promise<{ status: number; text: string }>((ok, no) =>
    request(base, { path }, r => {
      let text = '';
      r.on('data', d => (text += d)).on('end', () => ok({ status: r.statusCode!, text }));
    })
      .on('error', no)
      .end(),
  );

it('the app’s files come with the security rules, and nothing else can be fetched', async () => {
  await begin();
  const home = await fetch(base);
  expect(await home.text()).toBe('<title>app</title>');
  expect(home.headers.get('Content-Type')).toContain('text/html');
  expect(home.headers.get('Content-Security-Policy')).toContain("default-src 'self'");
  expect((await fetch(`${base}/sw.js`)).headers.get('Cache-Control')).toBe('no-cache');
  expect((await fetch(`${base}/assets/a.js`)).headers.get('Cache-Control')).toContain('immutable');
  expect((await fetch(base, { method: 'POST' })).status).toBe(405);
  for (const p of [
    '/../secret.txt',
    '/assets/../../secret.txt',
    '/%2e%2e/secret.txt',
    '/..%2fsecret.txt',
    '/_headers',
    '/.hidden',
    '/data/exfin.db',
    '//evil.test/',
    '/%',
  ])
    expect([p, (await raw(p)).status, (await raw(p)).text.includes('secret')]).toEqual([p, 404, false]);
});
it('login uses the given address, whatever the request claims, and cookies are the safe kind', async () => {
  await begin();
  const r = await fetch(`${base}/api/auth/google`, {
    redirect: 'manual',
    headers: { 'X-Forwarded-Host': 'evil.test' },
  });
  expect(r.status).toBe(302);
  expect(new URL(r.headers.get('Location')!).searchParams.get('redirect_uri')).toBe(
    'https://money.test/api/auth/callback',
  );
  expect(r.headers.getSetCookie()[0]).toMatch(/^__Host-exfin-start=.*HttpOnly.*Secure/);
  expect(await (await fetch(`${base}/api/me`)).json()).toMatchObject({ ready: true, user: null });
  // Another website is refused, and so is a very large request.
  expect((await fetch(`${base}/api/auth/signout`, { method: 'POST', headers: { 'X-ExFin': '1' } })).status).toBe(403);
  const big = await fetch(`${base}/api/sync`, { method: 'POST', body: 'x'.repeat(2_200_000) }).catch(() => null);
  expect(big === null || big.status === 413).toBe(true);
});
it('an invented address does not get around the limits', async () => {
  // The server counts by the minute on the clock. So close to the next one, it would begin again in the middle of this.
  const left = 60_000 - (Date.now() % 60_000);
  if (left < 4000) await new Promise(done => setTimeout(done, left));
  await begin();
  let last = 0;
  for (let i = 0; i < 40; i++)
    last = (
      await fetch(`${base}/api/auth/google`, {
        redirect: 'manual',
        headers: { 'CF-Connecting-IP': `10.0.0.${i}`, 'X-Forwarded-For': `10.0.1.${i}` },
      })
    ).status;
  expect(last).toBe(429);
  await stop!();
  await begin({ proxy: true });
  const from = (ip: string) =>
    fetch(`${base}/api/auth/google`, { redirect: 'manual', headers: { 'X-Forwarded-For': `1.2.3.4, ${ip}` } });
  for (let i = 0; i < 31; i++) last = (await from('198.51.100.1')).status;
  expect(last).toBe(429);
  expect((await from('198.51.100.2')).status).toBe(302);
}, 15_000);
it('without Google the app still works, and says that login is not set up', async () => {
  await begin({ env: {} });
  expect(await (await fetch(`${base}/api/me`)).json()).toEqual({ ready: false });
});
it('tables are made once, kept after a restart, and a broken change is undone whole', async () => {
  expect((await begin()).updated).toEqual(readdirSync('migrations').sort());
  await stop!();
  expect((await begin()).updated).toEqual([]);
  const sql = new DatabaseSync(':memory:'),
    m = join(dir, 'm');
  mkdirSync(m);
  writeFileSync(join(m, '1.sql'), 'CREATE TABLE a (x)');
  writeFileSync(join(m, '2.sql'), 'CREATE TABLE b (x); CREATE TABLE a (x)');
  expect(() => migrate(sql, m)).toThrow();
  expect(sql.prepare("SELECT name FROM sqlite_master WHERE name IN ('a', 'b')").all()).toMatchObject([{ name: 'a' }]);
  writeFileSync(join(m, '2.sql'), 'CREATE TABLE b (x)');
  expect(migrate(sql, m)).toEqual(['2.sql']);
});
it('receipts: written, listed and deleted by account, and never outside the folder', async () => {
  const f = folder(join(dir, 'r'));
  await f.put('u1/abc_-=/0', 'one');
  await f.put('u1/abc_-=/1', 'two');
  await f.put('u2/x/0', 'other');
  await f.put('u1/abc_-=/0', 'one again');
  expect(await (await f.get('u1/abc_-=/0'))!.text()).toBe('one again');
  expect(await f.get('u1/none/0')).toBeNull();
  expect((await f.list({ prefix: 'u1/' })).objects.map(o => o.key).sort()).toEqual(['u1/abc_-=/0', 'u1/abc_-=/1']);
  expect((await f.list({ prefix: 'u9/' })).objects).toEqual([]);
  await f.delete(['u1/abc_-=/0', 'u1/abc_-=/1', 'u1/none/0']);
  expect((await f.list({ prefix: 'u1/' })).objects).toEqual([]);
  expect(await (await f.get('u2/x/0'))!.text()).toBe('other');
  await expect(f.put('../out/0', 'x')).rejects.toThrow();
  await expect(f.get('/etc/hosts')).rejects.toThrow();
  expect(existsSync(join(dir, 'out'))).toBe(false);
});
