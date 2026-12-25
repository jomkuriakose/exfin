import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Dexie from 'dexie';
import { readdirSync, readFileSync } from 'node:fs';
import { fromWords, newSecret, toWords } from '../src/crypto/words';
import { random } from '../src/crypto/box';
import { change, getData, put, readFile, refresh, remove, update } from '../src/data/store';
import { cleanReceipts, ensurePerson, ensureTag, receipt } from '../src/data/actions';
import { openData } from '../src/data/migrate';
import { encodeNow, decode } from '../src/backup/file';
import {
  forRefresh,
  lockState,
  reopen as reopenWith,
  setPassphrase,
  setWords,
  start,
  turnOffLock,
  unlock,
  vault,
  WrongLock,
} from '../src/data/vault';
import { load } from '../src/data/store';
import { data, tx } from './helpers';
import { fresh, giveWords, ids, onDisk, reopen } from './vault';

beforeEach(fresh);
afterEach(() => vi.restoreAllMocks());
const hex = (s: string) => Uint8Array.from(s.match(/../g)!, b => parseInt(b, 16));

it('recovery words follow the BIP-39 standard (its published examples)', async () => {
  for (const [h, w] of [
    ['00'.repeat(16), 'abandon '.repeat(11) + 'about'],
    ['7f'.repeat(16), 'legal winner thank year wave sausage worth useful legal winner thank yellow'],
    ['80'.repeat(16), 'letter advice cage absurd amount doctor acoustic avoid letter advice cage above'],
    ['ff'.repeat(16), 'zoo '.repeat(11) + 'wrong'],
    [
      '9e885d952ad362caeb4efe34a8e91bd2',
      'ozone drill grab fiber curtain grace pudding thank cruise elder eight picnic',
    ],
  ]) {
    expect((await toWords(hex(h))).join(' ')).toBe(w);
    expect(await fromWords(w)).toEqual(hex(h));
  }
});
it('recovery words survive messy typing, and catch mistakes', async () => {
  for (let i = 0; i < 300; i++) {
    const s = newSecret(),
      w = await toWords(s);
    expect(await fromWords(` 1. ${w.map(x => x.slice(0, 4).toUpperCase()).join(',  ')}\n`)).toEqual(s);
  }
  await expect(fromWords('zoo '.repeat(12))).rejects.toThrow('go together');
  await expect(fromWords('zoo '.repeat(11) + 'wrogn')).rejects.toThrow('wrogn');
  await expect(fromWords('zoo')).rejects.toThrow('12 words');
});

it('nothing readable is on the disk', async () => {
  await giveWords();
  const secret = 'Zanzibar-dentist';
  await change(w => {
    w.put('accounts', { ...data().accounts[0], name: secret });
    w.put('transactions', tx({ id: 'visible-id', description: secret, amount: 987654321, memo: secret }));
    w.put('people', { id: 'p', name: secret });
    w.put('device', { id: 'driveEmail', value: `${secret}@example.com` });
    w.put('device', { id: 'token', value: { value: secret } });
    w.put('attachments', { id: 'f', name: `${secret}.png`, mime: 'image/png' });
    w.putFile(receipt('f'), new TextEncoder().encode(secret));
  });
  const disk = await onDisk();
  expect(disk.length).toBeGreaterThan(1000);
  for (const s of [secret, 'visible-id', '987654321', 'transactions', 'accounts', 'receipt', 'image/png'])
    expect(disk, s).not.toContain(s);
  await reopen();
  expect(getData().transactions[0].memo).toBe(secret);
  expect(new TextDecoder().decode((await readFile(receipt('f')))!)).toBe(secret);
});
it('the key on this device cannot be read out, and goes away with app lock', async () => {
  const locks = async () => (await vault.meta.get('locks'))!.value;
  await expect(crypto.subtle.exportKey('raw', (await locks()).device.key)).rejects.toThrow();
  await giveWords();
  await setPassphrase('correct horse');
  expect(Object.keys(await locks()).sort()).toEqual(['passphrase', 'words']);
});
it('a record moved to another name, or altered, is reported and not used', async () => {
  await put('transactions', tx({ id: 'a' }), tx({ id: 'b' }));
  const rows = await vault.rows.toArray();
  await vault.rows.put({ ...rows[1], v: rows[2].v });
  const bad = rows[0].v!.slice();
  bad[40] ^= 1;
  await vault.rows.put({ ...rows[0], v: bad });
  await reopen();
  expect(getData().unreadable).toBe(2);
});

it('app lock: opens with the passphrase or the words, and nothing else', async () => {
  await expect(setPassphrase('correct horse')).rejects.toThrow('recovery words first');
  const words = await giveWords();
  await put('transactions', tx({ id: 'a' }));
  await setPassphrase('correct horse');
  expect(await lockState()).toMatchObject({ on: true, words: true, lockAfter: 5 });
  expect(await reopen()).toBe('locked');
  await expect(load()).rejects.toThrow('locked');
  await expect(unlock({ passphrase: 'correct hors' })).rejects.toBeInstanceOf(WrongLock);
  await expect(unlock({ words: (await toWords(random(16))).join(' ') })).rejects.toBeInstanceOf(WrongLock);
  await unlock({ passphrase: 'correct horse' });
  await load();
  expect(ids()).toEqual(['a']);
  await reopen();
  await unlock({ words });
  await setPassphrase('battery staple', { words });
  await reopen();
  await expect(unlock({ passphrase: 'correct horse' })).rejects.toBeInstanceOf(WrongLock);
  await unlock({ passphrase: 'battery staple' });
  await expect(turnOffLock({ passphrase: 'no' })).rejects.toBeInstanceOf(WrongLock);
  await expect(setWords(newSecret())).rejects.toBeInstanceOf(WrongLock);
  await turnOffLock({ passphrase: 'battery staple' });
  expect(await reopen()).toBe('open');
  expect(ids()).toEqual(['a']);
});
it('app lock: a refresh opens again with the two halves together, and with neither alone', async () => {
  const half = async () => (await vault.meta.get('refresh'))?.value as CryptoKey | undefined;
  await giveWords();
  await put('transactions', tx({ id: 'a' }));
  expect(forRefresh()).toBeNull(); // without app lock there is nothing to pass on
  await setPassphrase('correct horse');
  const box = forRefresh()!;
  expect((await half())!.extractable).toBe(false);
  expect(await onDisk()).not.toContain(Buffer.from(box).toString('latin1'));

  expect(await reopen()).toBe('locked');
  expect(forRefresh()).toBeNull();
  for (const wrong of [null, undefined, random(box.length), box.slice(1), await half()])
    expect(await reopenWith(wrong)).toBe(false);
  await expect(load()).rejects.toThrow('locked');
  expect(await reopenWith(box)).toBe(true);
  await load();
  expect(ids()).toEqual(['a']);
  expect(forRefresh()).toEqual(box); // ready for the next refresh

  // Another tab that unlocks doesn't spoil what this one has.
  await unlock({ passphrase: 'correct horse' });
  expect(await reopen()).toBe('locked');
  expect(await reopenWith(box)).toBe(true);

  await vault.meta.delete('refresh');
  expect(await reopen()).toBe('locked');
  expect(await reopenWith(box)).toBe(false);
  await unlock({ passphrase: 'correct horse' });
  await turnOffLock({ passphrase: 'correct horse' });
  expect(forRefresh()).toBeNull();
  expect(await half()).toBeUndefined();
});
it('accented passphrases work from any keyboard', async () => {
  await giveWords();
  await setPassphrase('caf\u00e9 noir');
  await unlock({ passphrase: 'cafe\u0301 noir' });
});

it('a change is saved whole or not at all', async () => {
  await expect(
    change(w => {
      w.put('transactions', tx({ id: 'a' }));
      throw new Error('stop');
    }),
  ).rejects.toThrow('stop');
  vi.spyOn(vault.files, 'bulkPut').mockImplementation(() => {
    throw new Error('disk full');
  });
  await expect(
    change(w => {
      w.put('transactions', tx({ id: 'b' }));
      w.putFile('x', random(5));
    }),
  ).rejects.toThrow('disk full');
  vi.restoreAllMocks();
  expect(ids()).toEqual([]);
  await reopen();
  expect(ids()).toEqual([]);
  await put('transactions', tx({ id: 'c' }));
  expect(ids()).toEqual(['c']);
});
it('changes made at once are all kept', async () => {
  await put('people', { id: 'p', name: 'P' });
  await Promise.all([
    ...Array.from({ length: 30 }, (_, i) => put('transactions', tx({ id: `n${i}` }))),
    update('people', 'p', { contact: 'c' }),
    update('people', 'p', { archived: true }),
  ]);
  expect(ids()).toHaveLength(30);
  expect(getData().people).toEqual([{ id: 'p', name: 'P', contact: 'c', archived: true }]);
  const [a, b] = await Promise.all([ensureTag('Food / Lunch'), ensureTag('food/lunch')]);
  expect(a).toBe(b);
  expect(await ensurePerson(' p ')).toBe('p');
  expect(getData().people[0].archived).toBe(false);
  await reopen();
  expect(ids()).toHaveLength(30);
});
it('sees what another tab added, changed and deleted', async () => {
  await put('transactions', tx({ id: 'a', amount: 1 }), tx({ id: 'b' }));
  vi.resetModules(); // a second copy of the app, on the same storage
  const other = await import('../src/data/store'),
    otherVault = await import('../src/data/vault');
  await otherVault.start();
  await other.load();
  await other.change(w => {
    w.put('transactions', tx({ id: 'c' }));
    w.update('transactions', 'a', { amount: 2 });
    w.remove('transactions', 'b');
  });
  await refresh();
  expect(ids().sort()).toEqual(['a', 'c']);
  // Edits different fields of one record, without refreshing first.
  await update('transactions', 'a', { memo: 'mine' });
  await other.update('transactions', 'a', { url: 'https://x.test' });
  await refresh();
  expect(getData().transactions.find(t => t.id === 'a')).toMatchObject({
    amount: 2,
    memo: 'mine',
    url: 'https://x.test',
  });
});
it('receipts nobody uses are cleared, the undo copy is not', async () => {
  await change(w => {
    for (const id of ['used', 'loose']) {
      w.put('attachments', { id, name: 'n', mime: 'm' });
      w.putFile(receipt(id), random(9));
    }
    w.putFile('undo', random(9));
    w.put('transactions', tx({ attachmentId: 'used' }));
  });
  await cleanReceipts();
  expect(await readFile(receipt('used'))).toHaveLength(9);
  expect(await readFile(receipt('loose'))).toBeNull();
  expect(await readFile('undo')).toHaveLength(9);
});
it('10,000 transactions open and save quickly', async () => {
  await put('transactions', ...Array.from({ length: 10_000 }, (_, i) => tx({ id: `t${i}`, description: `Shop ${i}` })));
  let t = performance.now();
  await reopen();
  const opened = performance.now() - t;
  expect(ids()).toHaveLength(10_000);
  t = performance.now();
  await put('transactions', tx({ id: 'one more' }));
  console.log(`10,000 records: open ${opened | 0} ms, save one ${(performance.now() - t) | 0} ms`);
  expect(opened).toBeLessThan(5000);
});

/* ---------- Moving from version 1.0 ---------- */
async function oldData(change?: (db: Dexie) => Promise<unknown>) {
  await vault.delete();
  await vault.open();
  await Dexie.delete('exfin');
  const old = new Dexie('exfin');
  old.version(2).stores({
    accounts: 'id',
    transactions: 'id, date',
    people: 'id',
    groups: 'id',
    tags: 'id',
    budgets: 'id',
    recurring: 'id',
    rules: 'id',
    holdings: 'id',
    attachments: 'id',
    settings: 'id',
    local: 'key',
  });
  const d = data();
  await old.table('accounts').bulkPut(d.accounts);
  await old.table('tags').bulkPut(d.tags);
  await old.table('settings').put(d.settings);
  await old
    .table('transactions')
    .bulkPut([tx({ id: 'a', description: 'Old café', attachmentId: 'f' }), tx({ id: 'b', memo: undefined })]);
  await old
    .table('attachments')
    .put({ id: 'f', name: 'r.png', mime: 'image/png', bytes: new Uint8Array([1, 2, 250]).buffer });
  await old.table('local').bulkPut([
    { key: 'clientId', value: 'cid' },
    { key: 'frequency', value: 'daily' },
    { key: 'encKey', value: 'gone' },
  ]);
  await change?.(old);
  old.close();
  await start();
}
const oldStores = async () => {
  const db = await new Dexie('exfin').open(),
    out = db.tables.map(t => t.name);
  db.close();
  return out;
};
it('moves data from version 1.0, then deletes the readable copy', async () => {
  await oldData();
  await openData();
  expect(ids().sort()).toEqual(['a', 'b']);
  expect(getData().accounts).toHaveLength(2);
  expect(getData().device).toMatchObject({ clientId: 'cid', frequency: 'daily' });
  expect(getData().device.encKey).toBeUndefined();
  expect([...(await readFile(receipt('f')))!]).toEqual([1, 2, 250]);
  expect(await oldStores()).toEqual([]);
  expect(await onDisk()).not.toContain('Old caf');
  await remove('transactions', 'a');
  await reopen();
  await openData();
  expect(ids()).toEqual(['b']);
});
it('keeps the old data if the copy differs, and finishes at the next try', async () => {
  await oldData();
  const spy = vi.spyOn(vault.files, 'get').mockResolvedValue(undefined);
  await expect(openData()).rejects.toThrow('did not match');
  expect(await oldStores()).toContain('transactions');
  spy.mockRestore();
  await openData();
  expect(ids().sort()).toEqual(['a', 'b']);
  expect(await oldStores()).toEqual([]);
});
it('an old database that turns up later never replaces current data', async () => {
  await fresh();
  await openData();
  await put('transactions', tx({ id: 'now' }));
  await Dexie.delete('exfin');
  const old = new Dexie('exfin');
  old.version(2).stores({ transactions: 'id' });
  await old.table('transactions').put(tx({ id: 'stale' }));
  old.close();
  await openData();
  expect(ids()).toEqual(['now']);
});
it('a backup made after the move opens with the words', async () => {
  await oldData();
  await openData();
  const words = await giveWords(),
    file = await encodeNow();
  await fresh();
  expect((await decode(file, words)).doc.tables.transactions).toHaveLength(2);
});

/* ---------- How the code is organised ---------- */
it('only src/data touches the database, and calculations import no screens', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter(f => /\.tsx?$/.test(f));
  expect(files.length).toBeGreaterThan(40);
  for (const f of files) {
    const s = readFileSync(`src/${f}`, 'utf8');
    if (!f.startsWith('data/')) {
      expect(s, f).not.toMatch(/from 'dexie|indexedDB|localStorage|sessionStorage/);
      expect(s, f).not.toMatch(/import \{[^}]*\bvault\b[^}]*\} from/);
    }
    if (/^(lib|crypto|data|backup)\//.test(f)) expect(s, f).not.toMatch(/from '\.\.\/(ui|pages)\//);
    if (/^(lib|crypto)\//.test(f)) expect(s, f).not.toMatch(/from '\.\.\/(data|backup)\//);
    if (!f.startsWith('crypto/')) expect(s, f).not.toContain('crypto.subtle');
  }
});
