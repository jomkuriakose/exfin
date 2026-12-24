/** Notifications: who gets one, who doesn't, and what the services that deliver them could learn. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newSecret } from '../src/crypto/words';
import { ME } from '../src/lib/types';
import { data, tx } from './helpers';
import { makeDevice, makeServer, ORIGIN, type Device, type Server } from './server';

let server: Server, ann: Device, bob: Device;
async function person(email: string) {
  const d = (await makeDevice(server)).as(email);
  await d.app.file.saveWords(newSecret());
  await d.app.store.change(w => {
    w.put('settings', { ...data().settings, baseCurrency: 'USD' });
    w.put('accounts', ...data().accounts);
  });
  await d.app.account.createAccount(await d.signIn());
  return d;
}
const settle = async () => {
  for (let i = 0; i < 3; i++) for (const x of [ann, bob]) await x.sync();
};
const ask = (d: Device, method: string, body?: object) =>
  d.browser.fetch('/api/push', { method, headers: { 'X-ExFin': '1' }, body: body && JSON.stringify(body) });
const address = (n: string) => `https://fcm.googleapis.com/fcm/send/${n}`;
const turnOn = async (d: Device, n: string) => expect((await ask(d, 'PUT', { to: address(n) })).status).toBe(200);
const rows = () => server.sql.prepare('SELECT * FROM push').all() as { told: number; box: string; hash: string }[];
const bill = (id: string, amount: number) =>
  tx({
    id,
    type: 'shared',
    amount,
    shared: { payers: { [ME]: amount }, shares: { [ME]: amount / 2, b: amount / 2 }, mode: 'exact' },
  });
/** A change by Ann, sent, before Bob opens ExFin. */
async function annAdds(id: string, amount = 1000) {
  ann.use();
  await ann.app.store.put('transactions', bill(id, amount));
  await ann.sync();
}
beforeEach(async () => {
  server = makeServer();
  ann = await person('ann@example.com');
  bob = await person('bob@example.com');
  ann.use();
  await ann.app.store.put('people', { id: 'b', name: 'Bob' });
  const link = await ann.app.share.invite('b', 'bob@example.com', 'Ann');
  bob.use();
  await bob.app.share.acceptInvite(await bob.app.share.readInvite(bob.app.share.secretIn(link)!), undefined, 'Bob');
  await settle();
  // The bills' space exists before the tests begin.
  await annAdds('first');
  await settle();
});
afterEach(() => void vi.unstubAllGlobals());

it('a friend hears once about a change, and again only after ExFin was open there', async () => {
  await turnOn(ann, 'ann');
  await turnOn(bob, 'bob');
  await annAdds('t1');
  expect(server.pushed.map(p => p.to)).toEqual([address('bob')]); // not the one who made it
  await annAdds('t2');
  await annAdds('t3');
  expect(server.pushed).toHaveLength(1);
  await bob.sync();
  expect(server.pushed).toHaveLength(1); // looking is not a change
  await annAdds('t4');
  expect(server.pushed).toHaveLength(2);
});
it('says nothing: no words, and nobody is named', async () => {
  await turnOn(bob, 'bob');
  await annAdds('t1');
  const [{ init }] = server.pushed,
    h = init.headers as Record<string, string>;
  expect(init.body).toBeUndefined();
  expect(Object.keys(h).sort()).toEqual(['Authorization', 'TTL', 'Topic', 'Urgency']);
  // Signed for this service only, by this server, and it runs out.
  const [, t, k] = /^vapid t=(.+), k=(.+)$/.exec(h.Authorization)!,
    [head, claims, mark] = t.split('.'),
    bytes = (s: string) => new Uint8Array(Buffer.from(s, 'base64url')),
    said = JSON.parse(Buffer.from(claims, 'base64url').toString());
  expect(said).toEqual({ aud: 'https://fcm.googleapis.com', exp: expect.any(Number), sub: ORIGIN });
  expect(said.exp * 1000 - Date.now()).toBeLessThan(24 * 3600_000);
  expect((await (await ask(bob, 'GET')).json()).key).toBe(k);
  const key = await crypto.subtle.importKey('raw', bytes(k), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  expect(
    await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      bytes(mark),
      new TextEncoder().encode(`${head}.${claims}`),
    ),
  ).toBe(true);
});
it('a stolen database shows no address and no key to send with', async () => {
  await ask(bob, 'GET');
  await turnOn(bob, 'bob-secret-address');
  const all = JSON.stringify([rows(), server.sql.prepare('SELECT * FROM state').all()]);
  expect(all).not.toContain('bob-secret-address');
  expect(all).not.toContain('googleapis');
  expect(all).not.toContain('"d"');
  expect(JSON.parse((server.sql.prepare("SELECT v FROM state WHERE k = 'push'").get() as { v: string }).v)).toEqual({
    open: expect.any(String),
    box: expect.any(String),
  });
});
it('sends only to the delivery services of browsers', async () => {
  for (const to of [
    'http://fcm.googleapis.com/x',
    'https://fcm.googleapis.com.evil.com/x',
    'https://fcm.googleapis.com:8443/x',
    'https://evil.com/fcm.googleapis.com',
    'https://evil.com\\@fcm.googleapis.com/',
    'https://user@evil.com/',
    'http://localhost:5196/x',
    'https://169.254.169.254/x',
    'https://push.apple.com.evil.com/x',
    'file:///etc/passwd',
    `https://fcm.googleapis.com/${'x'.repeat(1001)}`,
    '',
    7,
    null,
  ])
    expect((await ask(bob, 'PUT', { to })).status, String(to)).toBe(400);
  expect(rows()).toEqual([]);
  for (const to of [
    'https://web.push.apple.com/Qx',
    'https://updates.push.services.mozilla.com/wpush/v2/x',
    'https://wns2-by3p.notify.windows.com/w/?token=x',
  ])
    expect((await ask(bob, 'PUT', { to })).status, to).toBe(200);
  expect(rows()).toHaveLength(1);
});
it('forgets a device whose permission is gone, and tries again after a fault', async () => {
  await turnOn(bob, 'bob');
  server.pushAnswer = 503;
  await annAdds('t1');
  expect(rows()).toMatchObject([{ told: 0 }]);
  server.pushAnswer = 201;
  await annAdds('t2');
  expect(server.pushed).toHaveLength(2);
  await bob.sync();
  server.pushAnswer = 410;
  await annAdds('t3');
  expect(rows()).toEqual([]);
  await annAdds('t4');
  expect(server.pushed).toHaveLength(3);
});
it('stops when turned off, signed out, or on another account in the same browser', async () => {
  await turnOn(bob, 'bob');
  await ask(bob, 'DELETE');
  expect(rows()).toEqual([]);
  await turnOn(bob, 'bob');
  await turnOn(ann, 'bob'); // the same browser, now Ann's
  expect(rows()).toHaveLength(1);
  await annAdds('t1');
  expect(server.pushed).toEqual([]);
  await turnOn(bob, 'bob');
  bob.use();
  await bob.app.account.signOut();
  expect(rows()).toEqual([]);
  await annAdds('t2');
  expect(server.pushed).toEqual([]);
});
it('sending the same address again changes nothing, and a new one replaces it', async () => {
  await turnOn(bob, 'bob');
  await annAdds('t1');
  const [was] = rows();
  await turnOn(bob, 'bob');
  expect(rows()).toEqual([was]);
  await turnOn(bob, 'new');
  expect(rows()).toMatchObject([{ told: 0 }]);
  await annAdds('t2');
  expect(server.pushed.map(p => p.to)).toEqual([address('bob'), address('new')]);
});
it('what ExFin only sends again is not news', async () => {
  await turnOn(bob, 'bob');
  // The server lost the bills, and Ann's device puts them back.
  server.sql.exec('DELETE FROM shared; UPDATE spaces SET rev = 0, entries = 0');
  await ann.sync();
  await ann.sync();
  expect((server.sql.prepare('SELECT count(*) AS n FROM shared').get() as { n: number }).n).toBeGreaterThan(0);
  expect(server.pushed).toEqual([]);
});
it('needs a signed-in device, and a failing service does not fail the change', async () => {
  const stranger = await makeDevice(server);
  for (const m of ['GET', 'PUT', 'DELETE'])
    expect((await ask(stranger, m, m === 'PUT' ? {} : undefined)).status).toBe(401);
  await turnOn(bob, 'bob');
  server.pushAnswer = 0 as number; // no such answer: the request itself throws
  await annAdds('t1');
  await bob.sync();
  expect(bob.txs()).toMatchObject({ t1: 1000 });
});
