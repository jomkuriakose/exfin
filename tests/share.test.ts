import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newSecret, toWords } from '../src/crypto/words';
import { goodBill, homeOf, merge, type BillContent } from '../src/lib/sharing';
import { personBalances } from '../src/lib/ledger';
import { realDate } from '../src/data/check';
import { receipt } from '../src/data/actions';
import { ME, type Tx } from '../src/lib/types';
import { makeDevice, makeServer, filesAreRight, totalsAreRight, type Device, type Server } from './server';
import { data, tx } from './helpers';
import { unb64 } from '../src/crypto/box';

let server: Server, ann: Device, bob: Device;
const words = new Map<Device, string>();
async function person(email: string) {
  const d = (await makeDevice(server)).as(email),
    secret = newSecret();
  words.set(d, (await toWords(secret)).join(' '));
  await d.app.file.saveWords(secret);
  await d.app.store.change(w => {
    w.put('settings', { ...data().settings, baseCurrency: 'USD' });
    w.put('accounts', ...data().accounts);
  });
  await d.app.account.createAccount(await d.signIn());
  return d;
}
/** A second device of the same person. */
async function alsoOf(d: Device, email: string) {
  const e = (await makeDevice(server)).as(email),
    me = await e.signIn();
  await e.app.account.joinWithWords(me, words.get(d)!, false);
  await e.reload();
  await e.sync();
  return e;
}
async function befriend(a: Device, b: Device, pid: string, email: string, aName: string, bName: string, as?: string) {
  a.use();
  if (!a.data.people.some(p => p.id === pid)) await a.app.store.put('people', { id: pid, name: bName });
  const link = await a.app.share.invite(pid, email, aName);
  b.use();
  const i = await b.app.share.readInvite(b.app.share.secretIn(link)!);
  expect(i.name).toBe(aName);
  await b.app.share.acceptInvite(i, as, bName);
  await settle(a, b);
  return link;
}
const settle = async (...d: Device[]) => {
  for (let i = 0; i < 3; i++) for (const x of d) await x.sync();
  for (const x of d) expect(x.app.engine).toBeTruthy();
};
const bill = (
  id: string,
  payers: Record<string, number>,
  shares: Record<string, number>,
  o: Partial<Tx> = {},
  groupId?: string,
) =>
  tx({
    id,
    type: 'shared',
    amount: Object.values(payers).reduce((a, b) => a + b, 0),
    description: id,
    shared: { payers, shares, mode: 'exact', groupId },
    ...o,
  });
const put = (d: Device, ...t: Tx[]) => d.app.store.put('transactions', ...t);
const get = (d: Device, id: string) => d.data.transactions.find(t => t.id === id)!;
const who = (d: Device, name: string) => d.data.people.find(p => p.name === name)!.id;
const bal = (d: Device, name: string) => personBalances(d.data.transactions)[who(d, name)]?.USD ?? 0;
const n = (table: string) => (server.sql.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
const pause = () => new Promise(r => setTimeout(r, 3));

beforeEach(async () => {
  server = makeServer();
  ann = await person('ann@example.com');
  bob = await person('bob@example.com');
});
afterEach(() => {
  vi.unstubAllGlobals();
  totalsAreRight(server);
  filesAreRight(server);
});

it('earlier and new bills appear for the friend, from their side', async () => {
  await ann.app.store.put('people', { id: 'b', name: 'Bob' });
  await put(
    ann,
    bill(
      'old',
      { me: 100 },
      { me: 40, b: 60 },
      {
        accountId: 'chk',
        accountSplits: [
          { accountId: 'chk', amount: 70 },
          { accountId: 'sav', amount: 30 },
        ],
        tags: ['food'],
        memo: 'secret memo',
      },
    ),
  );
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bobby');
  expect(get(bob, 'old')).toMatchObject({ amount: 100, tags: [], description: 'old', status: 'cleared' });
  expect(get(bob, 'old').accountId).toBeUndefined();
  expect(get(bob, 'old').memo).toBeUndefined();
  // Not even that there were two accounts, in the bill or in what came from the server.
  expect(JSON.stringify([get(bob, 'old'), bob.app.shared.mirrorOf(get(bob, 'old'))])).not.toMatch(/account|chk|sav/i);
  expect([bal(ann, 'Bob'), bal(bob, 'Ann')]).toEqual([60, -60]);
  expect(ann.data.people[0]).toMatchObject({ name: 'Bob', goesBy: 'Bobby' }); // my own name for him stays
  await put(bob, bill('new', { me: 30 }, { [who(bob, 'Ann')]: 30 }));
  await settle(bob, ann);
  expect([bal(ann, 'Bob'), bal(bob, 'Ann')]).toEqual([30, -30]);
  // Either can edit the other's bill. What is private stays on both sides.
  await bob.app.store.update('transactions', 'old', { tags: ['fun'] });
  await bob.app.store.change(w =>
    w.put('transactions', {
      ...w.get('transactions', 'old')!,
      ...bill('old', { me: 0, [who(bob, 'Ann')]: 200 }, { me: 100, [who(bob, 'Ann')]: 100 }),
      tags: ['fun'],
    }),
  );
  await settle(bob, ann);
  expect(get(ann, 'old')).toMatchObject({ amount: 200, accountId: 'chk', tags: ['food'], memo: 'secret memo' });
  expect(get(ann, 'old').check).toBe('account'); // she paid 200 now, and only she knows from where
  expect(get(bob, 'old').tags).toEqual(['fun']);
  expect(bal(ann, 'Bob')).toBe(-bal(bob, 'Ann'));
  const m = ann.app.shared.mirrorOf(get(ann, 'old'))!;
  expect([ann.app.shared.whoIs(m.by), m.h.map(v => [ann.app.shared.whoIs(v.by), (v.c as BillContent).amount])]).toEqual(
    ['Bob', [['You', 100]]],
  );
});
it('a copy of the server and all traffic tells nothing, and private parts are not even encrypted along', async () => {
  await ann.app.store.change(w => {
    w.put('people', { id: 'b', name: 'Zanzibob', contact: 'Zanzitel' });
    w.put('attachments', { id: 'f', name: 'Zanzifile', mime: 'm' });
    w.putFile(receipt('f'), new TextEncoder().encode('Zanzireceipt'));
    w.put(
      'transactions',
      bill(
        'x',
        { me: 918273 },
        { b: 918273 },
        { description: 'Zanzibar', memo: 'Zanzimemo', url: 'https://zanzi.test', accountId: 'chk', attachmentId: 'f' },
      ),
    );
  });
  await befriend(ann, bob, 'b', 'bob@example.com', 'Zanziann', 'Bob');
  const all =
    server.sent.filter(s => !s.startsWith('/api/invites {')).join('\n') +
    ['users', 'sessions', 'records', 'files', 'invites', 'links', 'spaces', 'members', 'shared']
      .map(t => JSON.stringify(server.sql.prepare(`SELECT * FROM ${t}`).all()))
      .join('\n') +
    JSON.stringify([...server.files]);
  const plain = all + all.replace(/[A-Za-z0-9+/]{16,}={0,2}/g, s => atob(s.slice(0, s.length - (s.length % 4))));
  for (const s of ['anzi', '918273', 'bob@example', 'shares', 'Checking']) expect(plain, s).not.toContain(s);
  // The link's secret never goes to the server, and what it opens is gone once used.
  expect(n('invites')).toBe(0);
  const seen = JSON.stringify([get(bob, 'x'), ...bob.app.store.records('mirror'), ...bob.data.people]);
  expect(seen).toContain('Zanzibar');
  for (const s of ['Zanzimemo', 'zanzi.test', 'chk', 'Zanzibob', 'Zanzitel', '"f"']) expect(seen, s).not.toContain(s);
});
it('only the invited address can accept, once, and only with the link', async () => {
  const eve = await person('eve@example.com');
  ann.use();
  await ann.app.store.put('people', { id: 'b', name: 'Bob' });
  await expect(ann.app.share.invite('b', 'ANN@example.com ', 'Ann')).rejects.toThrow('your own address');
  const link = await ann.app.share.invite('b', 'B.ob+x@GMAIL.com', 'Ann'),
    s = ann.app.share.secretIn(link)!;
  await expect(ann.app.share.readInvite(s)).rejects.toThrow('your own invitation');
  eve.use();
  await expect(eve.app.share.readInvite(s)).rejects.toThrow('another email address');
  await expect(
    eve.app.share.acceptInvite(
      { id: await eve.app.shared.inviteId(s), key: s, name: '', user: 'x', pub: '' },
      undefined,
      'Eve',
    ),
  ).rejects.toThrow('another email');
  const other = await person('bob@gmail.com'); // dots and +x do not matter at Gmail
  const i = await other.app.share.readInvite(s);
  await other.app.share.acceptInvite(i, undefined, 'Bob');
  await expect(other.app.share.readInvite(s)).rejects.toThrow('already used');
  ann.use();
  const l2 = await ann.app.share.invite('b', 'bob@example.com', 'Ann');
  await ann.app.share.cancelInvite(ann.data.links.find(l => l.secret && l.email === 'bob@example.com')!.id);
  bob.use();
  await expect(bob.app.share.readInvite(bob.app.share.secretIn(l2)!)).rejects.toThrow('cancelled');
  ann.use();
  const l3 = await ann.app.share.invite('b', 'bob@example.com', 'Ann');
  server.sql.exec('UPDATE invites SET until = 1');
  bob.use();
  await expect(bob.app.share.readInvite(bob.app.share.secretIn(l3)!)).rejects.toThrow('week old');
  for (const bad of ['', 'abc', 'https://evil.test/#/join/', '../../x']) expect(bob.app.share.secretIn(bad)).toBeNull();
});
it('accepting still works when the answer is lost on the way', async () => {
  await ann.app.store.put('people', { id: 'b', name: 'Bob' });
  await put(ann, bill('x', { me: 10 }, { b: 10 }));
  ann.use();
  const link = await ann.app.share.invite('b', 'bob@example.com', 'Ann');
  bob.use();
  const i = await bob.app.share.readInvite(bob.app.share.secretIn(link)!),
    real = bob.browser.fetch.bind(bob.browser);
  bob.browser.fetch = async (u, o) => {
    await real(u, o);
    throw new TypeError('lost');
  };
  await expect(bob.app.share.acceptInvite(i, undefined, 'Bob')).rejects.toThrow('reach');
  bob.browser.fetch = real;
  await settle(bob, ann, bob);
  expect(bal(bob, 'Ann')).toBe(-10);
});
it('both change a bill: different parts are kept, the same money keeps the first and offers mine', async () => {
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob');
  const a = who(bob, 'Ann');
  await put(ann, bill('x', { me: 100 }, { me: 50, b: 50 }));
  await settle(ann, bob);
  await ann.app.store.update('transactions', 'x', { description: 'Dinner' });
  await bob.app.store.update('transactions', 'x', { date: '2026-02-02' });
  await settle(ann, bob);
  for (const d of [ann, bob]) expect(get(d, 'x')).toMatchObject({ description: 'Dinner', date: '2026-02-02' });
  const money = (p: object, s: object, amount: number) =>
    ({ amount, shared: { payers: p, shares: s, mode: 'exact' } }) as Partial<Tx>;
  await ann.app.store.update('transactions', 'x', money({ me: 80 }, { b: 80 }, 80));
  await bob.app.store.update('transactions', 'x', { ...money({ [a]: 90 }, { me: 90 }, 90), description: 'Lunch' });
  await settle(ann, bob);
  for (const d of [ann, bob]) expect(get(d, 'x')).toMatchObject({ amount: 80, description: 'Lunch' });
  expect(get(ann, 'x').clash).toBeUndefined();
  expect(get(bob, 'x').clash).toMatchObject({ amount: 90 });
  await bob.app.shared.useVersion('x', get(bob, 'x').clash as BillContent);
  await settle(bob, ann);
  for (const d of [ann, bob]) expect(get(d, 'x').amount).toBe(90);
  expect(get(bob, 'x').clash).toBeUndefined();
});
it('a form left open while a friend changes the bill does not undo their change', async () => {
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob');
  await put(ann, bill('x', { me: 100 }, { b: 100 }));
  await settle(ann, bob);
  const opened = structuredClone(get(ann, 'x'));
  await bob.app.store.update('transactions', 'x', { date: '2026-03-03' });
  await settle(bob, ann);
  const was = ann.app.shared.mirrorOf(opened)!.h[0].c;
  await put(ann, { ...opened, description: 'Renamed', share: { ...opened.share!, was } });
  await settle(ann, bob);
  for (const d of [ann, bob]) expect(get(d, 'x')).toMatchObject({ description: 'Renamed', date: '2026-03-03' });
});
it('deleting, undoing, and bringing back', async () => {
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob');
  await put(ann, bill('x', { me: 100 }, { b: 100 }, { tags: ['food'] }), bill('y', { me: 5 }, { b: 5 }));
  await settle(ann, bob);
  const mine = get(ann, 'x');
  await ann.app.store.remove('transactions', 'x');
  await settle(ann, bob);
  expect([get(ann, 'x'), get(bob, 'x')]).toEqual([undefined, undefined]);
  expect(bob.app.shared.deletedBills()).toHaveLength(1);
  await put(ann, mine); // Undo, after everyone was told
  await settle(ann, bob);
  expect(get(bob, 'x').amount).toBe(100);
  expect(get(ann, 'x').tags).toEqual(['food']);
  await bob.app.store.remove('transactions', 'x');
  await settle(bob, ann);
  expect(get(ann, 'x')).toBeUndefined();
  await ann.app.shared.bringBack(ann.app.shared.deletedBills()[0]);
  await settle(ann, bob);
  expect([bal(ann, 'Bob'), bal(bob, 'Ann')]).toEqual([105, -105]);
  // One deletes while the other edits: nothing is lost.
  await ann.app.store.update('transactions', 'y', { description: 'still wanted' });
  await ann.sync();
  await bob.app.store.remove('transactions', 'y');
  await settle(bob, ann);
  for (const d of [ann, bob]) expect(get(d, 'y').description).toBe('still wanted');
});
it('a third person sees only the bills they are in', async () => {
  const cat = await person('cat@example.com');
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob');
  await put(ann, bill('ab', { me: 10 }, { b: 10 }));
  await ann.app.store.put('people', { id: 'c', name: 'Cat' });
  await put(ann, bill('abc', { me: 90 }, { me: 30, b: 30, c: 30 }));
  await settle(ann, bob);
  expect(bal(ann, 'Cat')).toBe(30);
  expect(bob.data.people.map(p => p.name).sort()).toEqual(['Ann', 'Cat']);
  await put(bob, { ...get(bob, 'abc'), description: 'for three' }); // while she is only a name
  await settle(bob, ann);
  await befriend(ann, cat, 'c', 'cat@example.com', 'Ann', 'Cat');
  await settle(ann, bob, cat);
  expect(Object.keys(cat.txs())).toEqual(['abc']);
  expect(Object.keys(bob.txs()).sort()).toEqual(['ab', 'abc']);
  expect(bob.data.people.map(p => p.name).sort()).toEqual(['Ann', 'Cat']); // the same Cat, now with an account
  // Bob and Cat are not connected to each other, yet both can edit what they share through Ann.
  await cat.app.store.update('transactions', 'abc', { description: 'by cat' });
  await settle(cat, ann, bob);
  for (const d of [ann, bob]) expect(get(d, 'abc').description).toBe('by cat');
  // Taking her out of the bill takes it out of her list, and not out of Bob's.
  await ann.app.store.change(w =>
    w.put('transactions', {
      ...w.get('transactions', 'abc')!,
      ...bill('abc', { me: 90 }, { me: 45, b: 45 }),
      tags: ['t'],
    }),
  );
  await settle(ann, bob, cat);
  expect(get(cat, 'abc')).toBeUndefined();
  expect(get(bob, 'abc').amount).toBe(90);
  expect(get(bob, 'ab').amount).toBe(10);
});
it('groups: shared with their bills, renamed, joined and left', async () => {
  const cat = await person('cat@example.com');
  await ann.app.store.change(w => {
    w.put('people', { id: 'b', name: 'Bob' }, { id: 'c', name: 'Cat' }, { id: 'd', name: 'Dan' });
    w.put('groups', { id: 'g', name: 'Trip', memberIds: ['b', 'c', 'd'] });
    w.put('transactions', bill('g1', { me: 300 }, { b: 100, c: 100, d: 100 }, {}, 'g'));
  });
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob');
  expect(bob.data.groups).toMatchObject([{ id: 'g', name: 'Trip' }]);
  expect(get(bob, 'g1').shared!.groupId).toBe('g');
  await put(bob, bill('g2', { me: 60 }, { me: 0, [who(bob, 'Dan')]: 60 }, {}, 'g'));
  await bob.app.store.update('groups', 'g', { name: 'Big trip' });
  await settle(bob, ann);
  expect(ann.data.groups[0].name).toBe('Big trip');
  await befriend(ann, cat, 'c', 'cat@example.com', 'Ann', 'Cat');
  await settle(ann, bob, cat);
  expect(Object.keys(cat.txs()).sort()).toEqual(['g1', 'g2']);
  expect(bob.data.people).toHaveLength(3);
  expect(cat.data.groups[0].memberIds).toHaveLength(3);
  const nets = (d: Device) => personBalances(d.data.transactions);
  expect(nets(ann)[who(ann, 'Cat')]?.USD ?? 0).toBe(-(nets(cat)[who(cat, 'Ann')]?.USD ?? 0));
  // Cat leaves. She keeps what she has, and later changes do not reach her.
  cat.use();
  await cat.app.share.leaveGroup(cat.data.groups[0].share!.s);
  await ann.app.store.update('transactions', 'g1', { description: 'after' });
  await settle(cat, ann, bob);
  expect([get(cat, 'g1').description, get(bob, 'g1').description]).toEqual(['g1', 'after']);
  await cat.app.store.update('transactions', 'g1', { description: 'mine alone' });
  await settle(cat, ann, bob);
  expect(get(ann, 'g1').description).toBe('after');
  // Ann takes Bob out.
  await ann.app.store.update('groups', 'g', { memberIds: ['c', 'd'] });
  await settle(ann, bob);
  await ann.app.store.update('transactions', 'g1', { description: 'last' });
  await settle(ann, bob);
  expect(get(bob, 'g1').description).toBe('after');
});
it('stopping keeps both copies, and connecting again joins them up', async () => {
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob');
  await put(ann, bill('x', { me: 10 }, { b: 10 }));
  await settle(ann, bob);
  bob.use();
  await bob.app.share.stopSharing(bob.data.people[0].link!);
  await settle(bob, ann);
  for (const t of ['links', 'spaces', 'members', 'shared']) expect(n(t), t).toBe(0);
  expect(ann.data.people[0].link).toBeUndefined();
  await ann.app.store.update('transactions', 'x', { description: 'only here' });
  await settle(ann, bob);
  expect([get(ann, 'x').description, get(bob, 'x').description]).toEqual(['only here', 'x']);
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob', who(bob, 'Ann'));
  expect(Object.keys(bob.txs())).toEqual(['x']);
  expect(get(bob, 'x').description).toBe(get(ann, 'x').description);
  expect([bal(ann, 'Bob'), bal(bob, 'Ann')]).toEqual([10, -10]);
  // Deleting the account leaves the other with their copy.
  bob.as('bob@example.com');
  await bob.app.account.rejoin(await bob.signIn());
  await bob.app.account.deleteAccount();
  await settle(ann);
  expect([n('members'), n('spaces'), n('links')]).toEqual([1, 1, 0]);
  expect(get(ann, 'x').amount).toBe(10);
  expect(get(bob, 'x').share).toBeUndefined();
});
it('two devices of one person and a friend end the same; private notes follow', async () => {
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob');
  await put(ann, bill('x', { me: 10 }, { b: 10 }), bill('y', { me: 7 }, { b: 7 }));
  await settle(ann, bob);
  const two = await alsoOf(ann, 'ann@example.com');
  expect(two.txs()).toEqual({ x: 10, y: 7 });
  // One device is away with a private change, while Bob's change comes in on the other.
  await two.app.store.update('transactions', 'x', { memo: 'note' });
  await pause();
  await bob.app.store.update('transactions', 'x', { description: 'by bob' });
  await settle(bob, ann);
  await pause();
  await two.app.store.update('transactions', 'x', { tags: ['late'] });
  await settle(two, ann, bob);
  for (const d of [ann, two])
    expect(get(d, 'x')).toMatchObject({ description: 'by bob', memo: 'note', tags: ['late'] });
  await two.app.store.remove('transactions', 'y');
  await settle(two, ann, bob);
  for (const d of [ann, two, bob]) expect(Object.keys(d.txs())).toEqual(['x']);
  for (const d of [ann, two, bob]) expect(d.app.store.records('gone')).toEqual([]);
});
it('restoring an old backup does not undo what friends did', async () => {
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob');
  await put(ann, bill('x', { me: 10 }, { b: 10 }, { memo: 'mine' }), bill('z', { me: 1 }, { b: 1 }));
  await settle(ann, bob);
  const doc = await ann.app.file.snapshot();
  await bob.app.store.update('transactions', 'x', { description: 'newer' });
  await bob.app.store.remove('transactions', 'z');
  await put(bob, bill('later', { me: 4 }, { [who(bob, 'Ann')]: 4 }));
  await settle(bob, ann);
  await ann.app.file.restore(JSON.parse(JSON.stringify(doc)));
  await settle(ann, bob);
  expect(get(ann, 'x')).toMatchObject({ description: 'newer', memo: 'mine' });
  for (const d of [ann, bob]) expect(Object.keys(d.txs()).sort()).toEqual(['later', 'x']);
  expect(JSON.stringify(doc)).not.toContain(ann.data.spaces[0].key);
});
it('asks which account I paid from, and flags a reconciled bill that changed', async () => {
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob');
  const a = who(bob, 'Ann');
  await put(bob, bill('x', { [a]: 50 }, { me: 50 }), bill('y', { me: 50 }, { [a]: 50 }));
  await settle(bob, ann);
  expect([get(ann, 'x').check, get(ann, 'y').check]).toEqual(['account', undefined]);
  await ann.app.store.change(w => {
    const { check: _, ...t } = w.get('transactions', 'x')!;
    w.put('transactions', { ...t, accountId: 'chk', status: 'reconciled' });
  });
  await settle(ann, bob);
  await bob.app.store.update('transactions', 'x', { description: 'only the name' });
  await settle(bob, ann);
  expect(get(ann, 'x')).toMatchObject({ accountId: 'chk', description: 'only the name' });
  expect(get(ann, 'x').check).toBeUndefined();
  await bob.app.store.update('transactions', 'x', {
    amount: 70,
    shared: { payers: { [a]: 70 }, shares: { me: 70 }, mode: 'exact' },
  });
  await settle(bob, ann);
  expect(get(ann, 'x')).toMatchObject({ accountId: 'chk', check: 'changed' });
});

/* ---------- New keys when someone leaves ---------- */
/** What someone who kept the keys they once had can read in a stolen copy of the server's data. */
async function readable(d: Device, kept: Device['data']['spaces']) {
  const rows = server.sql.prepare('SELECT space AS s, k, r, by, v FROM shared').all() as any[],
    out: string[] = [];
  for (const row of rows)
    for (const s of kept) {
      const m = row.s === s.id && (await d.app.shared.readFar(s, row));
      if (m) out.push((m.c as any).description ?? (m.c as any).name);
    }
  return out.sort();
}
async function trip() {
  const cat = await person('cat@example.com');
  await ann.app.store.change(w => {
    w.put('people', { id: 'b', name: 'Bob' }, { id: 'c', name: 'Cat' });
    w.put('groups', { id: 'g', name: 'Trip', memberIds: ['b', 'c'] });
    w.put('transactions', bill('g1', { me: 300 }, { b: 100, c: 200 }, {}, 'g'));
  });
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob');
  await befriend(ann, cat, 'c', 'cat@example.com', 'Ann', 'Cat');
  await settle(ann, bob, cat);
  return cat;
}
it('the one who connected everybody leaves: the others share on, with a key she does not have', async () => {
  const cat = await trip(),
    kept = structuredClone(ann.data.spaces);
  expect(await readable(ann, kept)).toEqual(['Trip', 'g1']); // the test itself can tell
  ann.use();
  await ann.app.share.leaveGroup(ann.data.groups[0].share!.s);
  // Bob and Cat were never connected to each other.
  await put(bob, bill('later', { me: 50 }, { [who(bob, 'Cat')]: 50 }, {}, 'g'));
  await bob.app.store.update('transactions', 'g1', { description: 'changed' });
  await settle(bob, cat);
  expect(get(cat, 'later').amount).toBe(50);
  expect(get(cat, 'g1').description).toBe('changed');
  await put(cat, bill('back', { me: 7 }, { [who(cat, 'Bob')]: 7 }, {}, 'g'));
  await settle(cat, bob, ann);
  expect(get(bob, 'back').amount).toBe(7);
  // With the server's database in her hands she reads only what she had seen. And the key is in nobody else's box.
  expect(await readable(ann, kept)).toEqual(['Trip']);
  ann.use();
  for (const m of server.sql.prepare('SELECT * FROM members').all() as any[])
    for (const pub of [...ann.app.shared.myPubs(), ...ann.data.links.flatMap(l => l.pubs ?? [])])
      expect(await ann.app.shared.openFrom([pub], `${m.space}/keys/${m.user}`, m.nbox)).toBeNull();
});
it('someone is removed: not even the news of that is locked with the old key', async () => {
  const cat = await trip(),
    kept = structuredClone(bob.data.spaces);
  await ann.app.store.change(w => {
    w.update('groups', 'g', { memberIds: ['c'], name: 'Without Bob' });
    w.update('transactions', 'g1', { description: 'secret' });
  });
  await settle(ann, cat);
  expect(cat.data.groups[0].name).toBe('Without Bob');
  expect(await readable(bob, kept)).toEqual([]);
  // Bob comes back: he gets everything, with the keys of today.
  await ann.app.store.update('groups', 'g', { memberIds: ['b', 'c'] });
  await settle(ann, bob, cat);
  expect(get(bob, 'g1').description).toBe('secret');
  expect(bob.data.spaces.find(s => s.group)!.keys).toHaveLength(1);
});
it('someone leaves in the very moment a bill is sent: it waits for the new key', async () => {
  const cat = await trip(),
    kept = structuredClone(cat.data.spaces),
    s = cat.data.groups[0].share!.s,
    real = ann.browser.fetch.bind(ann.browser);
  let left = false;
  ann.browser.fetch = async (u, i) => {
    if (!left && String(u).endsWith('/spaces/push')) {
      left = true;
      const res = await cat.browser.fetch(`/api/spaces/members?s=${s}&user=${cat.data.device.user}`, {
        method: 'DELETE',
        headers: { 'X-ExFin': '1' },
      });
      expect(res.status).toBe(200);
    }
    return real(u, i);
  };
  await put(ann, bill('justnow', { me: 5 }, { b: 5 }, {}, 'g'));
  await ann.sync();
  expect(left).toBe(true);
  await settle(ann, bob);
  expect(get(bob, 'justnow').amount).toBe(5);
  expect(await readable(cat, kept)).toEqual(['Trip', 'g1']);
});
it('someone away while the key changes loses nothing, and what they wrote goes out with the new key', async () => {
  const cat = await trip(),
    ann2 = await alsoOf(ann, 'ann@example.com');
  cat.browser.online = false;
  await cat.app.store.update('transactions', 'g1', { description: 'from the plane' });
  await put(cat, bill('dutyfree', { me: 9 }, { [who(cat, 'Ann')]: 9 }, {}, 'g'));
  bob.use();
  const kept = structuredClone(bob.data.spaces);
  await bob.app.share.leaveGroup(bob.data.groups[0].share!.s);
  await ann.app.store.update('transactions', 'g1', { tags: ['t1'] });
  await put(ann, bill('new', { me: 8 }, { c: 8 }, {}, 'g'));
  await settle(ann);
  cat.browser.online = true;
  await settle(cat, ann, ann2);
  for (const d of [ann, ann2]) expect(d.txs()).toMatchObject({ g1: 300, dutyfree: 9, new: 8 });
  expect(get(ann2, 'g1')).toMatchObject({ description: 'from the plane', tags: ['t1'] });
  expect(get(cat, 'new').amount).toBe(8);
  expect(await readable(bob, kept)).toEqual(['Trip']);
});
it('the server takes nothing locked with an old key, and no key for the wrong people', async () => {
  const cat = await trip(),
    s = ann.data.spaces.find(x => x.group)!,
    call = async (d: Device, path: string, body: object) => {
      const res = await d.browser.fetch(`/api${path}`, {
        method: 'POST',
        headers: { 'X-ExFin': '1' },
        body: JSON.stringify(body),
      });
      return [res.status, (await res.json()).done];
    };
  const id = (d: Device) => d.data.device.user as string,
    box = (...d: Device[]) => d.map(x => ({ user: id(x), box: 'AAAA' }));
  expect(await call(bob, '/spaces/key', { s: s.id, from: 0, to: 1, boxes: box(bob, cat) })).toEqual([200, false]);
  expect(await call(bob, '/spaces/key', { s: s.id, from: 1, to: 2, boxes: box(ann, bob, cat) })).toEqual([200, false]);
  expect(await call(bob, '/spaces/key', { s: s.id, from: 0, to: 1, boxes: box(bob, bob, cat) })).toEqual([
    400,
    undefined,
  ]);
  expect((await call(bob, '/spaces/key', { s: s.id, from: 0, to: 0, boxes: box(ann, bob, cat) }))[0]).toBe(400);
  const eve = await person('eve@example.com');
  expect((await call(eve, '/spaces/key', { s: s.id, from: 0, to: 1, boxes: box(ann, bob, cat) }))[0]).toBe(404);
  cat.use();
  await cat.app.share.leaveGroup(s.id);
  await settle(ann, bob);
  expect(server.sql.prepare('SELECT epoch, holders FROM spaces WHERE grp = 1').all()).toEqual([
    { epoch: 1, holders: 2 },
  ]);
  const before = n('shared');
  await call(bob, '/spaces/push', { s: s.id, e: 0, push: [{ k: 'AAAA', b: 0, v: 'AAAA' }] });
  expect(n('shared')).toBe(before);
});
it('a server that goes back to before the key changed is brought up to date again', async () => {
  const cat = await trip();
  const old = ['spaces', 'members', 'shared'].map(t => [t, server.sql.prepare(`SELECT * FROM ${t}`).all()] as const);
  cat.use();
  await cat.app.share.leaveGroup(cat.data.groups[0].share!.s);
  await ann.app.store.update('transactions', 'g1', { description: 'newest' });
  await settle(ann, bob);
  server.sql.exec('PRAGMA foreign_keys = OFF');
  for (const [t, rows] of old) {
    server.sql.exec(`DELETE FROM ${t}`);
    for (const x of rows as any[])
      server.sql
        .prepare(
          `INSERT INTO ${t} (${Object.keys(x).join()}) VALUES (${Object.keys(x)
            .map(() => '?')
            .join()})`,
        )
        .run(...(Object.values(x) as any[]));
  }
  await settle(ann, bob);
  await ann.app.store.update('transactions', 'g1', { description: 'newer still' });
  await settle(ann, bob);
  expect(get(bob, 'g1').description).toBe('newer still');
});

/* ---------- A lost device ---------- */
/** As the Account page does it. Returns the new words. */
async function newKey(d: Device, email: string) {
  d.as(email);
  await d.signIn();
  await d.app.account.rejoin(await d.app.api.whoAmI());
  const secret = newSecret();
  await d.app.newkey.changeAccountKey(secret);
  words.set(d, (await toWords(secret)).join(' '));
  await d.reload();
  await d.sync();
}
async function comeBack(d: Device, email: string, typed: string) {
  const me = await d.as(email).signIn();
  expect(await d.app.account.rejoin(me)).toBe(false);
  await d.app.account.joinWithWords(me, typed, false);
  await d.reload();
  await d.sync();
}
it('after a device is lost, what it knew opens nothing that comes later', async () => {
  const cat = await trip(),
    ann2 = await alsoOf(ann, 'ann@example.com'),
    lost = await alsoOf(ann, 'ann@example.com'),
    oldWords = words.get(ann)!;
  // A receipt that only the server and the other device have.
  ann2.use();
  await ann2.app.store.change(w => {
    w.put('attachments', { id: 'r1', name: 'r.png', type: 'image/png' } as any);
    w.putFile('receipt/r1', new Uint8Array([1, 2, 3]) as any);
  });
  await put(ann, tx({ id: 'old', description: 'deleted before' }), tx({ id: 'trip2' }));
  await settle(ann, ann2, lost);
  await ann.app.store.remove('transactions', 'old');
  await ann.sync();
  // The second device is away, with changes of its own, and still has the deleted record.
  await ann2.app.store.update('transactions', 'trip2', { description: 'written while away' });
  const kept = structuredClone(lost.data.spaces),
    before = ann.data.transactions;
  await newKey(ann, 'ann@example.com');
  expect(ann.app.engine.currentSync()).toMatchObject({ is: 'done', waiting: 0 });
  expect(ann.data.transactions).toEqual(before);
  expect(ann.data.unreadable).toBe(0);

  // The thief: no session, no way back in, and no use for the server's database.
  await lost.sync();
  expect(lost.app.engine.currentSync().is).toBe('out');
  expect(await lost.app.account.rejoin(await lost.as('ann@example.com').signIn())).toBe(false);
  await expect(lost.app.account.joinWithWords(await lost.signIn(), oldWords, false)).rejects.toThrow(
    'not the recovery words',
  );
  await put(ann, bill('later', { me: 5 }, { b: 5 }), tx({ id: 'mine', description: 'private' }));
  await put(bob, bill('from bob', { me: 5 }, { [who(bob, 'Ann')]: 5 }, { id: 'frombob' }));
  await ann.app.store.update('transactions', 'g1', { description: 'changed later' });
  await settle(ann, bob, cat);
  expect(get(bob, 'later').amount).toBe(5);
  expect(get(ann, 'frombob').amount).toBe(5);
  expect(get(cat, 'g1').description).toBe('changed later');
  lost.use();
  const keys = lost.app.vault.currentKeys();
  for (const row of server.sql.prepare('SELECT k, v FROM records').all() as any[])
    await expect(lost.app.store.contentOf(keys.data, { k: row.k, v: unb64(row.v) })).rejects.toThrow();
  expect(await readable(lost, kept)).toEqual(['Trip']); // from before
  // Nor do his old private keys open any box with newer keys.
  for (const m of server.sql.prepare('SELECT * FROM members').all() as any[]) {
    const pubs = (server.sql.prepare('SELECT user, pub FROM members WHERE space = ?').all(m.space) as any[]).map(p =>
      lost.app.shared.openPub(kept.find(s => s.id === m.space)?.key ?? kept[0].key, m.space, p.user, p.pub),
    );
    const known = (await Promise.all(pubs)).filter(p => !!p) as string[];
    expect(
      await lost.app.shared.openFrom([...known, ...lost.app.shared.myPubs()], `${m.space}/keys/${m.user}`, m.nbox),
    ).toBeNull();
  }

  // Your other device: signed out, comes back with the new words, and brings what it had.
  await ann2.sync();
  expect(ann2.app.engine.currentSync().is).toBe('out');
  await comeBack(ann2, 'ann@example.com', words.get(ann)!);
  await settle(ann2, ann, bob, cat, ann2);
  for (const d of [ann, ann2]) {
    expect(get(d, 'trip2').description).toBe('written while away');
    expect(get(d, 'g1').description).toBe('changed later');
    expect(get(d, 'old')).toBeUndefined();
    expect(get(d, 'mine').description).toBe('private');
    d.use();
    expect([...(await d.app.store.readFile('receipt/r1'))!]).toEqual([1, 2, 3]);
  }
  expect(ann2.data.transactions).toEqual(ann.data.transactions);
  // Backups from before still open with the words of then.
  expect(ann2.data.spaces).toEqual(ann.data.spaces);
});
it('a key change that is cut off at any point is finished later, and nothing is lost', async () => {
  for (const when of ['before', 'after'] as const) {
    await put(ann, tx({ id: when, description: when }));
    const ann2 = await alsoOf(ann, 'ann@example.com');
    await ann.as('ann@example.com').signIn();
    await ann.app.account.rejoin(await ann.app.api.whoAmI());
    const secret = newSecret(),
      real = ann.browser.fetch.bind(ann.browser);
    let cut = 0;
    ann.browser.fetch = async (u, i) => {
      if (!String(u).endsWith('/account/key')) return real(u, i);
      cut++;
      if (when === 'after') await real(u, i); // it arrived, but the answer did not
      throw new TypeError('Failed to fetch');
    };
    await ann.app.newkey.changeAccountKey(secret);
    expect(cut).toBe(1);
    words.set(ann, (await toWords(secret)).join(' '));
    await ann.reload();
    await ann.app.store.put('transactions', tx({ id: `${when}2`, description: 'written in between' }));
    await ann.sync();
    expect(ann.app.engine.currentSync().is).toBe('offline');
    ann.browser.fetch = real;
    await ann.sync();
    expect(ann.app.engine.currentSync().is).toBe('done');
    await ann2.sync();
    await comeBack(ann2, 'ann@example.com', words.get(ann)!);
    expect(ann2.data.transactions).toEqual(ann.data.transactions);
    expect(get(ann2, `${when}2`).description).toBe('written in between');
  }
});
it('a key change needs a recent sign-in, and two at once leave one winner', async () => {
  const ann2 = await alsoOf(ann, 'ann@example.com');
  await put(ann, tx({ id: 'a1' }));
  await settle(ann, ann2);
  server.sql.exec('UPDATE sessions SET created = 1');
  ann.use();
  const secret = newSecret();
  await ann.app.newkey.changeAccountKey(secret);
  words.set(ann, (await toWords(secret)).join(' '));
  await ann.reload();
  await ann.sync();
  expect(ann.app.engine.currentSync()).toMatchObject({ is: 'failed', signIn: true });
  // Meanwhile the other one does the same, and is first.
  await put(ann2, tx({ id: 'a2' }));
  await newKey(ann2, 'ann@example.com');
  await ann.as('ann@example.com').signIn();
  await ann.sync();
  expect(ann.app.engine.currentSync().is).toBe('out');
  await comeBack(ann, 'ann@example.com', words.get(ann2)!);
  await settle(ann2, ann);
  expect(ann.data.transactions.map(t => t.id).sort()).toEqual(['a1', 'a2']);
  expect(ann2.data.transactions).toEqual(ann.data.transactions);
});

/* ---------- Harmful friends and servers ---------- */
/** Bob's app is altered: it can send any content, properly encrypted. */
async function forge(d: Device, o: object, change: (e: any) => void, raw?: (row: { k: string; v: string }) => void) {
  const s = d.data.spaces[0],
    base = {
      s: s.id,
      t: 'bill',
      x: crypto.randomUUID(),
      b: 0,
      n: 1,
      gone: undefined,
      h: [],
      names: {},
      c: {},
      ...o,
    } as any;
  change(base);
  const row = await d.app.shared.sealOut(s, base, base.by ?? d.data.device.user, Date.now());
  raw?.(row);
  return d.browser.fetch('/api/spaces/push', {
    method: 'POST',
    headers: { 'X-ExFin': '1' },
    body: JSON.stringify({ s: s.id, e: s.keys?.length ?? 0, push: [row] }),
  });
}
it('false bills from a friend are left out', async () => {
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob');
  await put(ann, bill('x', { me: 10 }, { b: 10 }), tx({ id: 'private', description: 'mine' }));
  await settle(ann, bob);
  const m = bob.app.shared.mirrorOf(get(bob, 'x'))!,
    before = JSON.stringify(ann.data.transactions);
  const { date, description, currency, mode } = m.c,
    good = { ...m.c };
  const id = bob.data.device.user as string;
  for (const c of [
    { ...good, amount: 11 },
    { ...good, amount: -10, payers: { [id]: -10 }, shares: { [id]: -10 } },
    { ...good, payers: { me: 10 } },
    { ...good, payers: { constructor: 10 } },
    { ...good, date: '2026-02-31' },
    { ...good, currency: 'usd' },
    { ...good, type: 'expense' },
    { ...good, description: 'x'.repeat(2000) },
    { ...good, items: [{ name: 'x', amount: 1, people: ['__proto__'] }] },
    { date, description, currency, mode },
    null,
  ])
    expect((await forge(bob, { c }, () => {})).status).toBe(200);
  await forge(bob, { c: good, x: 'private', n: 99 }, () => {}); // a record of hers he should not reach
  await forge(bob, { c: good, by: ann.data.device.user }, () => {}); // posing as Ann
  await forge(bob, { c: { ...good, evil: 1 } }, e => (e.names = { [id]: { n: '<img onerror=1>' } }));
  await settle(ann);
  const now = ann.data.transactions;
  expect(JSON.stringify(now.filter(t => ['x', 'private'].includes(t.id)))).toBe(before);
  expect(now).toHaveLength(3); // only the last one is right, and without the extra field
  expect(JSON.stringify(now)).not.toContain('evil');
  expect(ann.data.unreadable).toBe(0);
});
it('a server cannot alter, swap, replay or lose shared bills unnoticed', async () => {
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob');
  await put(ann, bill('x', { me: 10 }, { b: 10 }), bill('y', { me: 20 }, { b: 20 }));
  await settle(ann, bob);
  const old = server.sql.prepare('SELECT * FROM shared').all() as { k: string; v: string; by: string }[];
  await bob.app.store.update('transactions', 'x', { description: 'new' });
  await settle(bob, ann);
  const good = JSON.stringify([ann.txs(), get(ann, 'x').description]);
  const set = (k: string, v: string, by: string) => {
    server.sql.exec('UPDATE spaces SET rev = rev + 1');
    server.sql.prepare('UPDATE shared SET v = ?, by = ?, r = (SELECT rev FROM spaces) WHERE k = ?').run(v, by, k);
  };
  const check = async () => {
    await settle(ann, bob);
    for (const d of [ann, bob]) expect(JSON.stringify([d.txs(), get(d, 'x').description])).toBe(good);
  };
  for (const o of old) set(o.k, o.v, o.by);
  await check();
  set(old[0].k, old[1].v, old[1].by);
  await check();
  for (const o of old) set(o.k, 'AAAA', o.by);
  await check();
  server.sql.exec('DELETE FROM shared; UPDATE spaces SET rev = 0, entries = 0');
  await check();
  expect(n('shared')).toBe(2);
});
it('nobody outside a space can read, write or join it', async () => {
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob');
  await put(ann, bill('x', { me: 10 }, { b: 10 }));
  await settle(ann, bob);
  const eve = await person('eve@example.com'),
    s = ann.data.spaces[0].id,
    link = ann.data.links[0].id,
    call = (method: string, path: string, body?: object) =>
      eve.browser.fetch(`/api${path}`, { method, headers: { 'X-ExFin': '1' }, body: body && JSON.stringify(body) });
  expect((await call('POST', '/spaces/push', { s, e: 0, push: [{ k: 'AAAA', b: 0, v: 'AAAA' }] })).status).toBe(404);
  expect((await call('POST', '/spaces/members', { s, e: 0, link, box: 'AAAA', pub: 'AAAA' })).status).toBe(404);
  expect((await call('DELETE', `/spaces/members?s=${s}&user=${bob.data.device.user}`)).status).toBe(404);
  expect((await call('DELETE', `/links?id=${link}`)).status).toBe(404);
  expect(
    (
      await call('POST', '/spaces', {
        id: crypto.randomUUID(),
        box: 'AAAA',
        pub: 'AAAA',
        others: [{ link, box: 'AAAA', pub: 'AAAA' }],
      })
    ).status,
  ).toBe(404);
  expect((await call('POST', '/spaces', { id: s, box: 'AAAA', others: [] })).status).toBe(400);
  const seen = await (await call('POST', '/shared', { after: [[s, 0, '']] })).json();
  expect(seen).toMatchObject({ links: [], spaces: [], rows: [] });
  for (const bad of [{}, { after: 'x' }, { after: [['a', 0, '']] }, { after: [[s, -1, '']] }])
    expect((await call('POST', '/shared', bad)).status).toBe(400);
  expect([n('members'), n('links')]).toEqual([2, 1]);
});

/* ---------- The rules on their own ---------- */
it('a hostile friend cannot fill up my list by making spaces with me and leaving them', async () => {
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob');
  const link = ann.data.links[0].id,
    me = bob.data.device.user,
    call = (method: string, path: string, body?: object) =>
      bob.browser.fetch(`/api${path}`, { method, headers: { 'X-ExFin': '1' }, body: body && JSON.stringify(body) });
  let refused = 0;
  for (let i = 0; i < 520 && !refused; i++) {
    const s = crypto.randomUUID(),
      made = await call('POST', '/spaces', {
        id: s,
        box: 'AAAA',
        pub: 'AAAA',
        group: true,
        others: [{ link, box: 'AAAA', pub: 'AAAA' }],
      });
    if (made.status !== 200) refused = made.status;
    else expect((await call('DELETE', `/spaces/members?s=${s}&user=${me}`)).status).toBe(200);
  }
  expect(refused).toBe(507);
  // Her app still works.
  await put(ann, bill('after', { me: 10 }, { b: 10 }));
  await settle(ann, bob);
  expect(get(bob, 'after')?.amount).toBe(10);
}, 60_000);
it('a mix of two changes always adds up', () => {
  const c = (amount: number, o = {}): BillContent => ({
    type: 'shared',
    date: '2026-01-01',
    description: 'a',
    amount,
    currency: 'USD',
    payers: { a: amount },
    shares: { b: amount },
    mode: 'exact',
    ...o,
  });
  expect(merge(c(1), c(2), c(1, { description: 'z' }))).toEqual({ c: c(2, { description: 'z' }), clash: false });
  expect(merge(c(1), c(2), c(3))).toEqual({ c: c(3), clash: true });
  expect(merge(c(1), c(2), c(2))).toEqual({ c: c(2), clash: false });
  expect(goodBill(merge(c(1), c(2, { date: '2026-01-02' }), c(3, { description: 'q' })).c, realDate)).toBe(true);
});
it('a bill with nobody connected in it has no home', () => {
  const x = { me: 'M', people: [{ id: 'p', name: 'P' }], groups: [], spaces: [] };
  expect(homeOf(bill('a', { me: 1 }, { p: 1 }), x)).toBeNull();
  expect(homeOf(tx({}), x)).toBeNull();
  expect(
    homeOf(bill('a', { me: 1 }, { p: 1 }), { ...x, people: [{ id: 'p', name: 'P', user: 'U', link: 'l' }] }),
  ).toEqual({ make: ['M', 'U'] });
});
it('a friend who was away while I changed my key twice still opens what I shared in between', async () => {
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob');
  await newKey(ann, 'ann@example.com');
  await put(ann, bill('x', { me: 100 }, { b: 100 })); // makes the space, locked with the second key
  await ann.sync();
  await newKey(ann, 'ann@example.com');
  await settle(ann, bob);
  expect(get(bob, 'x')?.amount).toBe(100);
  expect([bal(ann, 'Bob'), bal(bob, 'Ann')]).toEqual([100, -100]);
  // And back: Bob can write there too.
  await bob.app.store.update('transactions', 'x', { description: 'y' });
  await settle(bob, ann);
  expect(get(ann, 'x').description).toBe('y');
});
it('random work by three friends on four devices, often offline, ends with matching balances', async () => {
  const cat = await person('cat@example.com');
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob');
  await befriend(ann, cat, 'c', 'cat@example.com', 'Ann', 'Cat');
  await befriend(bob, cat, 'cc', 'cat@example.com', 'Bob', 'Cat', undefined);
  await ann.app.store.put('groups', { id: 'g', name: 'All', memberIds: ['b', 'c'] });
  await settle(ann, bob, cat);
  const ann2 = await alsoOf(ann, 'ann@example.com'),
    all = [ann, bob, cat, ann2],
    r = (k: number) => Math.floor(Math.random() * k);
  let away: [Device, Device] | undefined; // signed out by a key change on the other one
  for (let i = 0; i < Number(process.env.ROUNDS ?? 160); i++) {
    const d = all[r(4)],
      list = d.data.transactions,
      people = [ME, ...d.data.people.map(p => p.id)],
      t = list[r(list.length)];
    const random = (id: string): Tx => {
      const group = r(3) === 0 ? 'g' : undefined,
        in_ = group ? people : people.filter(p => p === ME || r(2)),
        amount = 1 + r(10000),
        cut = in_.map(() => 0);
      for (let left = amount; left > 0;) {
        const x = Math.min(left, 1 + r(amount));
        cut[r(in_.length)] += x;
        left -= x;
      }
      return bill(id, { [in_[r(in_.length)]]: amount }, Object.fromEntries(in_.map((p, j) => [p, cut[j]])), {}, group);
    };
    const what = r(6);
    if (!t || what < 2) await put(d, random(crypto.randomUUID()));
    else if (what === 2) await d.app.store.remove('transactions', t.id);
    else if (what === 3) await d.app.store.update('transactions', t.id, { description: `d${r(1000)}` });
    else if (what === 4) await d.app.store.update('transactions', t.id, { tags: [`t${r(9)}`] });
    else await put(d, { ...t, ...random(t.id), tags: t.tags });
    if (r(3) === 0) await d.sync();
    if (r(40) === 0) await d.reload();
    // A lost phone, now and then.
    if (!away && r(60) === 0) {
      away = r(2) ? [ann, ann2] : [ann2, ann];
      await newKey(away[0], 'ann@example.com');
    } else if (away && r(20) === 0) {
      await comeBack(away[1], 'ann@example.com', words.get(away[0])!);
      away = undefined;
    }
  }
  if (away) await comeBack(away[1], 'ann@example.com', words.get(away[0])!);
  for (let i = 0; i < 5; i++) await settle(...all);
  if (process.env.SHOW) {
    const ids = new Set(all.flatMap(d => d.data.transactions.map(t => t.id)));
    for (const id of ids) {
      const ts = all.map(d => get(d, id));
      const sum = (d: Device, t?: Tx) =>
        t &&
        [
          t.amount,
          t.description,
          t.shared!.groupId,
          t.share?.s.slice(0, 4),
          t.share?.r,
          t.share?.was ? 'WAS' : '',
          t.clash ? 'CLASH' : '',
          Object.entries({ ...t.shared!.payers, ...t.shared!.shares })
            .map(([p]) => (p === ME ? 'me' : d.data.people.find(x => x.id === p)?.name))
            .sort()
            .join(),
        ].join(' ');
      const bad =
        ts.some(t => t?.share?.was) ||
        new Set(ts.filter(Boolean).map(t => `${t.amount}/${t.share?.s}/${t.description}`)).size > 1;
      if (!bad) continue;
      console.log('BILL', id.slice(0, 6));
      all.forEach((d, i) => {
        console.log(
          ' ',
          ['ann', 'bob', 'cat', 'ann2'][i],
          sum(d, ts[i]),
          '| gone',
          d.app.store.records('gone').some(g => g.id === id),
        );
        for (const m of d.app.store.records('mirror').filter(m => m.x === id))
          console.log(
            '     mirror',
            m.s.slice(0, 4),
            'users',
            d.data.spaces.find(s => s.id === m.s)?.users.length,
            'r',
            m.r,
            'n',
            m.n,
            m.gone ? 'GONE' : '',
            m.redo ? 'REDO' : '',
            (m.c as BillContent).amount,
            (m.c as BillContent).description,
          );
      });
    }
  }
  const names: [Device, string][] = [
    [ann, 'Ann'],
    [bob, 'Bob'],
    [cat, 'Cat'],
  ];
  for (const [d, dn] of names)
    for (const [e, en] of names)
      if (d !== e) {
        const people = d.data.people.filter(p => p.name === en);
        expect(people, `${dn} knows one ${en}`).toHaveLength(1);
        expect(bal(d, en), `${dn} and ${en}`).toBe(-bal(e, dn) || 0);
      }
  const diff = ann.data.transactions.flatMap(t => {
    const u = ann2.data.transactions.find(x => x.id === t.id);
    return JSON.stringify(u) === JSON.stringify(t) ? [] : [[t, u]];
  });
  expect(diff).toEqual([]);
  expect(ann2.data.transactions.length).toBe(ann.data.transactions.length);
  const changes = server.sent.length;
  await settle(...all);
  expect(server.sent.slice(changes).filter(s => /push/.test(s) && !/"push":\[\]/.test(s))).toEqual([]); // and it is quiet
  for (const d of all) expect(d.data.transactions.filter(t => t.share?.was)).toEqual([]);
}, 120_000);
