/** The Notifications page: what is noted on which device, reminders, and waking a device for them. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newSecret, toWords } from '../src/crypto/words';
import { clean } from '../src/data/check';
import { txChanges } from '../src/lib/notices';
import { newReleases, notesBetween, releases } from '../src/lib/releases';
import { MOST_WAKES, reminders, wakes } from '../src/lib/reminders';
import { ME, type Budget, type Recurring, type Tx } from '../src/lib/types';
import { wake } from '../server/push';
import { ask } from '../wake/worker';
import { data, tx } from './helpers';
import { makeDevice, makeServer, ORIGIN, type Device, type Server } from './server';

/* ---------- Reminders ---------- */
const at = (day: string, hour: number) => new Date(`${day}T${String(hour).padStart(2, '0')}:00:00`).getTime();
const rent = (o: Partial<Recurring> = {}): Recurring => {
  const { id: _i, date: _d, createdAt: _c, ...template } = tx({ amount: 900_00, description: 'Rent' });
  return {
    id: 'rent',
    template,
    freq: 'month',
    startDate: '2026-01-05',
    autoAdd: false,
    doneThrough: '2026-12-05',
    ...o,
  };
};
const budget = (o: Partial<Budget> = {}): Budget => ({
  id: 'b',
  kind: 'expense',
  tagId: 'food',
  period: 'month',
  amount: 100_00,
  rollover: false,
  startDate: '2026-01-01',
  ...o,
});
const spent = (amount: number, date = '2026-12-02') => tx({ amount, date, tags: ['lunch'] });
const remind = (o: object) => ({ ...data().settings, remind: { pay: 1, budgets: true, hour: 9, ...o } });

it('payments: from the hour on the day before, each once, and not after they were added', () => {
  const d = data({ recurring: [rent()] }),
    texts = (now: number, x = d) => reminders(x, now).map(r => r.text);
  expect(texts(at('2027-01-04', 8))).toEqual([]);
  expect(texts(at('2027-01-04', 9))).toEqual(['Rent is due tomorrow: $900.00.']);
  expect(texts(at('2027-01-05', 0))).toEqual(['Rent is due today: $900.00.']);
  expect(texts(at('2027-01-06', 9))).toEqual([]);
  expect(reminders(d, at('2027-01-04', 9))[0].id).toBe(reminders(d, at('2027-01-05', 12))[0].id);
  expect(texts(at('2027-01-04', 9), data({ recurring: [rent({ doneThrough: '2027-01-05' })] }))).toEqual([]);
  expect(texts(at('2027-01-04', 9), { ...d, settings: remind({ pay: -1 }) })).toEqual([]);
  expect(texts(at('2027-01-04', 9), { ...d, settings: remind({ pay: 0 }) })).toEqual([]);
  expect(texts(at('2026-12-29', 7), { ...d, settings: remind({ pay: 7, hour: 7 }) })).toEqual([
    expect.stringMatching(/^Rent is due on .*5.*: \$900\.00\.$/),
  ]);
  const pay = rent();
  pay.template.type = 'income';
  expect(texts(at('2027-01-04', 9), data({ recurring: [pay] }))).toEqual([]);
});
it('budgets: at 80%, and again when passed; targets shortly before their time is up', () => {
  const ids = (txs: Tx[], b: Budget, now: number, settings = data().settings) =>
    reminders(data({ transactions: txs, budgets: [b], settings }), now).map(r => r.id);
  const now = at('2026-12-10', 12);
  expect(ids([spent(79_99)], budget(), now)).toEqual([]);
  expect(ids([spent(80_00)], budget(), now)).toEqual(['budget/b/2026-12-01/near']);
  expect(ids([spent(100_00)], budget(), now)).toEqual(['budget/b/2026-12-01/near']);
  expect(ids([spent(100_01)], budget(), now)).toEqual(['budget/b/2026-12-01/over']);
  expect(ids([spent(100_01)], budget(), now, remind({ budgets: false }))).toEqual([]);
  expect(ids([spent(100_01, '2026-11-02')], budget(), now)).toEqual([]);
  const save = budget({ kind: 'saving', tagId: undefined });
  expect(ids([], save, at('2026-12-27', 8))).toEqual([]);
  expect(ids([], save, at('2026-12-27', 9))).toEqual(['budget/b/2026-12-01/target']);
  expect(ids([tx({ type: 'income', amount: 100_00, date: '2026-12-01' })], save, at('2026-12-27', 9))).toEqual([]);
});
it('the moments to be woken: only later ones, in order, each once, and not too many', () => {
  const now = at('2026-12-10', 12),
    d = data({
      recurring: [rent(), rent({ id: 'r2' }), rent({ id: 'r3', startDate: '2026-12-20', doneThrough: undefined })],
      budgets: [budget(), budget({ id: 't', kind: 'saving', tagId: undefined })],
    });
  expect(wakes(d, now)).toEqual([
    at('2026-12-19', 9),
    at('2026-12-27', 9),
    at('2027-01-04', 9),
    at('2027-01-19', 9),
    at('2027-02-04', 9),
  ]);
  expect(wakes({ ...d, settings: remind({ pay: -1, budgets: false }) }, now)).toEqual([]);
  expect(wakes(data({ recurring: [rent({ freq: 'day', doneThrough: undefined })] }), now)).toHaveLength(MOST_WAKES);
  // At each of these moments there is something to say, or the message would be about nothing.
  for (const t of wakes(d, now)) expect(reminders(d, t).length, new Date(t).toString()).toBeGreaterThan(0);
});
it('a backup can hold the wishes about reminders, but no nonsense', () => {
  const kept = (remind: unknown) =>
    (clean({ settings: [{ ...data().settings, remind }] }).tables.settings[0] as { remind?: unknown }).remind;
  expect(kept({ pay: -1, budgets: false, hour: 23 })).toEqual({ pay: -1, budgets: false, hour: 23 });
  for (const bad of [{ pay: 1 }, { pay: 99, budgets: true, hour: 9 }, { pay: 1, budgets: true, hour: 24 }, 'x', null])
    expect(kept(bad)).toBeUndefined();
});

/* ---------- What is new ---------- */
it('versions are read from the change log, and only later ones are news', () => {
  const log =
    '# Changes\n\n## Not released yet\n\n- Secret\n\n## 2 May: b\n\n**Added**\n- The `new` **one**.\n- And\n\n## 1 May: a\n\n- Old\n';
  const r = releases(log);
  expect(r).toEqual([
    { id: 'The new one.', name: '2 May: b', points: ['The new one.', 'And'] },
    { id: 'Old', name: '1 May: a', points: ['Old'] },
  ]);
  expect(newReleases(r, 'Old')).toEqual([r[0]]);
  expect(newReleases(r, r[0].id)).toEqual([]);
  expect(notesBetween(r.slice(1), r)).toEqual([r[0]]);
  expect(notesBetween(r, r)).toEqual([]);
  expect(newReleases(r, 'forgotten')).toEqual([r[0]]);
});

/* ---------- Changes to transactions ---------- */
it('names every part of a transaction that differs, and nothing else', () => {
  const d = data(),
    a = tx({ accountId: 'chk', tags: ['food'], memo: 'x' });
  expect(txChanges(a, { ...a, createdAt: 5, share: { s: 's', r: 1 } }, d)).toEqual([]);
  expect(
    txChanges(
      a,
      { ...a, amount: 250, description: 'y', accountId: 'sav', tags: ['lunch'], status: 'pending', memo: '' },
      d,
    ),
  ).toEqual([
    'Amount: $1.00 → $2.50',
    'Description: x → y',
    'Account: Checking → Savings',
    'Tags: Food → Food / Lunch',
    'Status: cleared → pending',
    'The note was changed.',
  ]);
});

let server: Server, ann: Device, bob: Device, words: string;
async function person(email: string) {
  const d = (await makeDevice(server)).as(email),
    secret = newSecret();
  words = (await toWords(secret)).join(' ');
  await d.app.file.saveWords(secret);
  await d.app.store.change(w => {
    w.put('settings', { ...data().settings });
    w.put('accounts', ...data().accounts);
  });
  await d.app.account.createAccount(await d.signIn());
  return d;
}
const settle = async (...d: Device[]) => {
  for (let i = 0; i < 3; i++) for (const x of d) await x.sync();
};
const said = (d: Device) => d.data.notices.map(n => `${n.kind}: ${n.text}`).sort();
const clear = (d: Device) => d.app.store.change(w => w.clear('notices'));
const bill = (id: string, amount: number, who = 'b', o: Partial<Tx> = {}) =>
  tx({
    id,
    type: 'shared',
    amount,
    description: 'Dinner',
    shared: { payers: { [ME]: amount }, shares: { [ME]: amount / 2, [who]: amount / 2 }, mode: 'exact' },
    ...o,
  });
beforeEach(async () => {
  server = makeServer();
  bob = await person('bob@example.com');
  ann = await person('ann@example.com');
});
afterEach(() => void vi.unstubAllGlobals());
async function befriend() {
  ann.use();
  await ann.app.store.put('people', { id: 'b', name: 'Bob' });
  const link = await ann.app.share.invite('b', 'bob@example.com', 'Ann');
  bob.use();
  await bob.app.share.acceptInvite(await bob.app.share.readInvite(bob.app.share.secretIn(link)!), undefined, 'Bob');
  await settle(ann, bob);
}

it('my own changes are noted, are not new, and many at once make one line', async () => {
  const { store } = ann.app;
  await store.put('transactions', tx({ id: 'a', amount: 500, description: 'Bread' }));
  await store.update('transactions', 'a', { amount: 700 });
  await store.update('transactions', 'a', { createdAt: 9 }); // nothing a person would see
  await store.remove('transactions', 'a');
  expect(said(ann)).toEqual([
    'mine: You added Bread, $5.00.',
    'mine: You changed Bread.',
    'mine: You deleted Bread, $7.00.',
  ]);
  expect(ann.data.notices.find(n => n.text.includes('changed'))).toMatchObject({
    more: ['Amount: $5.00 → $7.00'],
    to: 'transactions?tx=a',
  });
  await clear(ann);
  await store.put('transactions', ...Array.from({ length: 40 }, () => tx({})));
  expect(said(ann)).toEqual(['mine: You added 40 transactions.']);
  await clear(ann);
  await store.put(
    'recurring',
    rent({ autoAdd: true, startDate: '2025-12-05', doneThrough: '2025-12-05', until: '2026-01-06' }),
  );
  await ann.app.actions.postDue();
  expect(said(ann)).toEqual(['repeat: ExFin added Rent, $900.00.']);
  // They stay on this device, and last over a restart.
  await ann.sync();
  await ann.reload();
  expect(said(ann)).toHaveLength(1);
  expect(ann.app.store.isLocal('notices')).toBe(true);
});
it('the list does not grow for ever, and my own changes go first', async () => {
  const { store } = ann.app,
    { addNotices } = await import('../src/data/note');
  await store.change(w => {
    addNotices(w, [
      { kind: 'friend', text: 'f' },
      { kind: 'pay', text: 'p' },
    ]);
    for (let i = 0; i < 320; i++) addNotices(w, [{ kind: 'mine', text: `${i}` }]);
  });
  const kinds = ann.data.notices.map(n => n.kind);
  expect(kinds).toHaveLength(301); // 300, and the reminder
  expect(kinds).toContain('friend');
  expect(kinds).toContain('pay');
});
it('what a friend adds, changes, deletes and brings back is told, with what it means for me', async () => {
  await befriend();
  await clear(ann);
  await clear(bob);
  await ann.app.store.put('transactions', bill('x', 1000));
  await settle(ann, bob);
  expect(said(ann)).toEqual(['mine: You added Dinner, $10.00.']);
  expect(said(bob)).toEqual(['friend: Ann added Dinner, $10.00.']);
  expect(bob.data.notices[0].more!.at(-1)).toBe('You owe $5.00.');
  await clear(bob);
  await ann.app.store.change(w => w.put('transactions', { ...w.get('transactions', 'x')!, ...bill('x', 3000) }));
  await settle(ann, bob);
  expect(said(bob)).toEqual(['friend: Ann changed Dinner.']);
  expect(bob.data.notices[0].more).toEqual(['Amount: $10.00 → $30.00', 'Your part: $5.00 → $15.00', 'You owe $15.00.']);
  // Only what is shared: my friend's tags are not my business, and are not told.
  await clear(bob);
  await ann.app.store.update('transactions', 'x', { tags: ['fun'] });
  await settle(ann, bob);
  expect(said(bob)).toEqual([]);
  await ann.app.store.remove('transactions', 'x');
  await settle(ann, bob);
  expect(said(bob)).toEqual(['friend: Ann deleted Dinner, $30.00.']);
  await clear(bob);
  await ann.app.shared.bringBack(ann.app.shared.deletedBills()[0]);
  await settle(ann, bob);
  expect(said(bob)).toEqual(['friend: Ann brought back Dinner, $30.00.']);
});
it('a new connection with many bills is one line', async () => {
  ann.use();
  await ann.app.store.put('people', { id: 'b', name: 'Bob' });
  await ann.app.store.put('transactions', ...Array.from({ length: 25 }, (_, i) => bill(`o${i}`, 100)));
  await befriend();
  expect(said(bob)).toEqual(['friend: Ann added or changed 25 shared bills.']);
});
it('my other device: hears of my changes, has the friend’s name on theirs, and starts with an empty list', async () => {
  const annWords = words; // Ann was made last
  await befriend();
  await ann.app.store.put('transactions', bill('x', 1000));
  await settle(ann, bob);
  const two = (await makeDevice(server)).as('ann@example.com');
  await two.app.account.joinWithWords(await two.signIn(), annWords, false);
  await two.reload();
  await two.sync();
  expect(two.data.transactions).toHaveLength(1);
  expect(said(two)).toEqual([]);

  await ann.app.store.put('transactions', tx({ id: 'own', amount: 300, description: 'Tea' }));
  await ann.app.store.change(w => w.put('transactions', { ...w.get('transactions', 'x')!, ...bill('x', 3000) }));
  await settle(ann);
  await two.sync();
  expect(said(two)).toEqual([
    'mine: You added Tea, $3.00 on another device.',
    'mine: You changed Dinner on another device.',
  ]);
  // A friend's change reaches the second device through the first one too. It is told once, with the right name.
  await clear(two);
  bob.use();
  await bob.app.store.update('transactions', 'x', { description: 'Lunch' });
  await settle(bob, ann);
  await two.sync();
  await two.sync();
  expect(said(two)).toEqual(['friend: Bob changed Lunch.']);
});

/* ---------- Waking a device ---------- */
const call = (d: Device, path: string, body: object) =>
  d.browser.fetch(`/api${path}`, { method: 'PUT', headers: { 'X-ExFin': '1' }, body: JSON.stringify(body) });
const clock = () => new URL(`${ORIGIN}/api/wake`);
it('a device is woken once for each moment it asked for, and nobody else is', async () => {
  const to = 'https://fcm.googleapis.com/fcm/send/';
  await call(ann, '/push', { to: `${to}ann` });
  await call(bob, '/push', { to: `${to}bob` });
  const now = Date.now(),
    hour = 3600_000;
  expect((await call(ann, '/push/wakes', { at: [now + 2 * hour, now - 5, now + hour] })).status).toBe(200);
  ann.use();
  const go = (t: number) => wake(server.env.DB!, server.env, clock(), t);
  expect(await go(now)).toEqual({ more: false });
  expect(server.pushed).toEqual([]);
  await Promise.all([go(now + hour), go(now + hour)]);
  expect(server.pushed.map(p => p.to)).toEqual([`${to}ann`]);
  expect(server.pushed[0].init.body).toBeUndefined();
  await go(now + 3 * hour);
  await go(now + 9 * hour);
  expect(server.pushed).toHaveLength(2);
  // Two moments that passed together make one message.
  await call(ann, '/push/wakes', { at: [now + hour, now + 2 * hour] });
  await go(now + 5 * hour);
  await go(now + 5 * hour);
  expect(server.pushed).toHaveLength(3);
  // An empty list, and turning notifications off, both end it.
  await call(ann, '/push/wakes', { at: [now + hour] });
  await call(ann, '/push/wakes', { at: [] });
  await go(now + 5 * hour);
  expect(server.pushed).toHaveLength(3);
  // The database holds times, and nothing about what they are for.
  await call(ann, '/push/wakes', { at: [now + hour] });
  const row = server.sql.prepare('SELECT next, wakes FROM push WHERE next IS NOT NULL').all();
  expect(row.map(r => ({ ...r }))).toEqual([{ next: now + hour, wakes: null }]);
  // The app was removed from that phone.
  server.pushAnswer = 410;
  await go(now + 5 * hour);
  expect(server.sql.prepare('SELECT count(*) AS n FROM push').get()!.n).toBe(1);
});
it('refuses lists that are not times, and strangers', async () => {
  await call(ann, '/push', { to: 'https://fcm.googleapis.com/fcm/send/ann' });
  for (const at of ['x', [1.5], ['1'], [Date.now() + 500 * 864e5], Array(41).fill(Date.now() + 1000), undefined])
    expect((await call(ann, '/push/wakes', { at })).status, String(at)).toBe(400);
  const nobody = (await makeDevice(server)).browser;
  expect(
    (await nobody.fetch('/api/push/wakes', { method: 'PUT', headers: { 'X-ExFin': '1' }, body: '{"at":[]}' })).status,
  ).toBe(401);
});
it('the clock asks until nothing is left, over the real address', async () => {
  const now = Date.now();
  await call(ann, '/push', { to: 'https://fcm.googleapis.com/fcm/send/ann' });
  await call(ann, '/push/wakes', { at: [now + 60_000] });
  server.sql.prepare('UPDATE push SET next = ?').run(now - 1);
  // 90 more devices that are due as well.
  const r = server.sql.prepare('SELECT * FROM push').get() as Record<string, string | number>,
    s = server.sql.prepare('SELECT * FROM sessions WHERE id = ?').get(r.session as string) as Record<
      string,
      string | number
    >;
  for (let i = 0; i < 90; i++) {
    const cols = Object.keys(s);
    server.sql
      .prepare(`INSERT INTO sessions (${cols.join()}) VALUES (${cols.map(() => '?').join()})`)
      .run(...cols.map(c => (c === 'id' || c === 'hash' ? `s${i}` : s[c])));
    server.sql
      .prepare('INSERT INTO push (session, user, hash, box, next) VALUES (?, ?, ?, ?, ?)')
      .run(`s${i}`, r.user, `h${i}`, r.box, now - 1);
  }
  ann.use();
  const app = (await makeDevice(server)).browser;
  // The Worker has no cookie, no Origin and no header of ours.
  const n = await ask(ORIGIN, (u, i) => app.fetch(String(u).replace(ORIGIN, ''), { ...i, headers: { Origin: 'x' } }));
  expect(n).toBe(3);
  expect(server.pushed).toHaveLength(91);
});
