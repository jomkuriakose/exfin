/** One test for each flaw fixed after the security review (docs/SECURITY-AND-STRUCTURE-REVIEW.md). */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { change, getData, local, put, records } from '../src/data/store';
import { vault } from '../src/data/vault';
import { decode, encode, encodeNow, isProtected, plainBackup, restore, snapshot } from '../src/backup/file';
import { disconnect, eraseDevice, signIn, surplus, unprotected } from '../src/backup/drive';
import { clean, realDate } from '../src/data/check';
import { fresh, giveWords, ids } from './vault';
import { wildcard } from '../src/lib/rules';
import { distribute, simplify } from '../src/lib/split';
import { data, groupNets, netByPerson, owedToMe, tx } from './helpers';

beforeEach(fresh);
afterEach(() => vi.unstubAllGlobals());
const file = (id: string, size: number) => ({ id, name: id, createdTime: id, size: String(size) });
const shared = (o: object, amount = 100) =>
  tx({
    type: 'shared',
    amount,
    shared: { payers: { me: 100 }, shares: { me: 50, a: 50 }, mode: 'equal', ...o } as any,
  });

it('A3: a sudden drop in size never costs the last full backup', () => {
  const ids = (f: any[]) => f.map(x => x.id),
    small = Array.from({ length: 7 }, (_, i) => file(`s${i}`, 10));
  expect(ids(surplus([...small, file('full', 5000), file('older', 4000)], 10))).toEqual(['older']);
  expect(
    ids(
      surplus(
        Array.from({ length: 9 }, (_, i) => file(`n${i}`, 5000 + i)),
        5000,
      ),
    ),
  ).toEqual(['n7', 'n8']);
  expect(ids(surplus([file('big', 4900), ...small.slice(1), file('full', 5000)], 10))).toEqual(['full']);
});
it('disconnecting and erasing give up the lasting Google access, also when the hourly one has run out', async () => {
  for (const leave of [disconnect, eraseDevice]) {
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (u: string, i: any) => {
      calls.push(`${u} ${i.body}`);
      return new Response();
    });
    await local.set('token', { value: 'old', expires: 1 });
    await put('drive', { id: 'main', on: true, frequency: 'daily', refresh: 'lasting' });
    await leave();
    await vi.waitFor(() => expect(calls).toEqual(['https://oauth2.googleapis.com/revoke token=lasting']));
    expect(records('drive')[0]?.refresh).toBeUndefined();
  }
});
it('A3, A4: erasing leaves nothing behind, and cuts off Google', async () => {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (u: string, i: any) => {
    calls.push(`${u} ${i.body}`);
    return new Response();
  });
  for (const [k, v] of Object.entries({
    token: { value: 'tok', expires: Date.now() + 36e5 },
    undo: 'u',
    clientId: 'c',
  }))
    await local.set(k, v);
  await giveWords();
  await put('transactions', tx({}));
  await change(w => w.putFile('undo', new Uint8Array(9)));
  await eraseDevice();
  for (const t of vault.tables) expect(await t.count(), t.name).toBe(0);
  expect(calls).toEqual(['https://oauth2.googleapis.com/revoke token=tok']);
});
it('A5: every backup is encrypted', async () => {
  await giveWords();
  expect(await isProtected(await encodeNow())).toBe(true);
  expect(await isProtected(new Blob(['PK nope, not ours']))).toBeNull();
  expect(await isProtected(new Blob([]))).toBeNull();
});
it('A6: finds the backups in Drive that anyone could open', async () => {
  await local.set('token', { value: 'tok', expires: Date.now() + 36e5 });
  await giveWords();
  const plain = await plainBackup({}),
    locked = await encodeNow(),
    ranges: string[] = [];
  vi.stubGlobal('fetch', async (u: string, i: any) => {
    ranges.push(i.headers.Range);
    return new Response(u.includes('/p?') ? plain : locked);
  });
  expect(await unprotected([file('p', 1), file('l', 1)])).toEqual(['p']);
  expect(ranges).toEqual(['bytes=0-6', 'bytes=0-6']);
});
it('A8: wildcards match as before, and instantly on hostile text', () => {
  const re = (s: string, p: string) => new RegExp(`^${p.replace(/\*/g, '.*')}$`, 's').test(s),
    pick = (n: number, c: string) =>
      Array.from({ length: Math.floor(Math.random() * n) }, () => c[Math.floor(Math.random() * c.length)]).join('');
  for (let i = 0; i < 20000; i++) {
    const s = pick(9, 'ab'),
      p = pick(7, 'ab*');
    expect(wildcard(s, p), `${s} ~ ${p}`).toBe(re(s, p));
  }
  const t = performance.now();
  expect(wildcard('a'.repeat(100_000), '*a'.repeat(200) + '*b')).toBe(false);
  expect(wildcard('a'.repeat(100_000), '*a'.repeat(200) + '*b*')).toBe(false);
  expect(performance.now() - t).toBeLessThan(200);
});
it('A9: leaves out damaged records and keeps the rest', () => {
  const bad = [
    shared({ shares: { me: 1, a: 1 } }),
    shared({ shares: { me: 50, a: '50' } }),
    shared({ payers: { me: 200, a: -100 } }),
    tx({ type: 'shared' }),
    tx({ amount: 1.5 }),
    tx({ amount: NaN }),
    tx({ currency: 'nope' }),
    tx({ date: '2026-02-31' }),
    tx({ type: 'other' as any }),
    tx({ url: 'javascript:alert(1)' }),
    tx({ tags: [5] as any }),
    null,
    'x',
    { id: 'x' },
  ];
  for (const b of bad) expect(clean({ transactions: [b] }).skipped, JSON.stringify(b)).toBe(1);
  const good = [
    tx({}),
    shared({}),
    tx({ type: 'loan', amount: 5, shared: { payers: { a: 5 }, shares: { me: 5 }, mode: 'exact' } }),
    tx({ url: 'https://x.test' }),
    tx({ date: '0026-02-28' }),
  ];
  expect(clean({ transactions: good })).toEqual({ tables: { transactions: good }, skipped: 0 });
  expect(clean({ settings: [{ ...data().settings, monthStart: 99, baseCurrency: 'x', theme: 'dark' }] })).toMatchObject(
    { skipped: 2, tables: { settings: [{ id: 'main', theme: 'dark' }] } },
  );
  expect(['2024-02-29', '2026-12-31'].every(realDate)).toBe(true);
  expect(['2026-02-29', '2026-13-01', '2026-1-1', 5].some(realDate)).toBe(false);
});
it('A9: a backup with one damaged record can still be restored', async () => {
  await giveWords();
  await put('transactions', tx({ id: 'ok' }), { id: 'bad', date: 5 } as any);
  const { doc } = await decode(await encode(await snapshot()));
  expect(doc.skipped).toBe(1);
  await restore(doc);
  expect(ids()).toEqual(['ok']);
  expect(getData().unreadable).toBe(0);
});
it('A10: refuses a small file that unpacks to something huge', async () => {
  const zip = await new Response(
    new Blob([new Uint8Array(80e6)]).stream().pipeThrough(new CompressionStream('gzip')),
  ).blob();
  expect(zip.size).toBeLessThan(200_000);
  await expect(decode(new Blob(['EXFIN1', new Uint8Array([0]), zip]))).rejects.toThrow('too large');
});
it('A11: asks Google for Drive access only', async () => {
  let to = '';
  vi.stubGlobal('location', {
    origin: 'https://x.test',
    pathname: '/',
    assign: (u: string) => {
      to = u;
    },
  });
  await local.set('clientId', 'c');
  await signIn('connect');
  expect(to).toContain('drive.appdata');
  expect(to).not.toContain('include_granted_scopes');
});
it('C5: both sides of a bill see the same debt, and everyone gets the same payment plan', () => {
  const r = (n: number) => 1 + Math.floor(Math.random() * n),
    mix = <T>(a: T[]) =>
      a
        .map(x => [Math.random(), x] as const)
        .sort((x, y) => x[0] - y[0])
        .map(x => x[1]);
  for (let i = 0; i < 10000; i++) {
    const people = ['A', 'B', 'C', 'D', 'E', 'F'],
      paid = [r(9999), r(9999), r(9999)],
      total = paid[0] + paid[1] + paid[2],
      owe = distribute(
        total,
        people.map(() => r(9) - 1 || 1),
      );
    const t = (order: string[]) =>
      tx({
        type: 'shared',
        amount: total,
        shared: {
          mode: 'exact',
          payers: Object.fromEntries(
            mix([
              ['A', paid[0]],
              ['B', paid[1]],
              ['F', paid[2]],
            ]),
          ),
          shares: Object.fromEntries(order.map(p => [p, owe[people.indexOf(p)]])),
        },
      });
    const net = netByPerson(t(people));
    for (const p of people) {
      const mine = owedToMe(t(mix(people)), p);
      expect(Object.values(mine).reduce((a, b) => a + b, 0)).toBe(net[p]);
      for (const [q, v] of Object.entries(mine)) expect(owedToMe(t(mix(people)), q)[p]).toBe(-v);
    }
  }
  for (let i = 0; i < 2000; i++) {
    const ids = ['A', 'B', 'C', 'D'],
      bills = Array.from({ length: 4 }, () => {
        const w = mix(ids).slice(0, 1 + r(3)),
          a = 100 * w.length;
        return tx({
          type: 'shared',
          amount: a,
          shared: {
            groupId: 'g',
            mode: 'equal',
            payers: { [w[0]]: a },
            shares: Object.fromEntries(w.map(x => [x, 100])),
          },
        });
      });
    const plan = (b: typeof bills) => simplify(groupNets(b, 'g').USD);
    expect(plan([...bills].reverse())).toEqual(plan(bills));
  }
}, 120_000);
it('a colour set this version does not know is left out, and green is used', () => {
  expect(clean({ settings: [{ id: 'main', colours: 'plum' }] }).tables.settings).toEqual([
    { id: 'main', colours: 'plum' },
  ]);
  for (const colours of ['pink', 'constructor', 3])
    expect(clean({ settings: [{ id: 'main', colours }] }).tables.settings).toEqual([{ id: 'main' }]);
});
