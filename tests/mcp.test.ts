import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { build as bundle } from 'vite';
import { fileSafe } from '../mcp/keep';
import { backupsIn, keyFor, reader } from '../mcp/open';
import { budgets, investments, overview, report, search, shared, upcoming } from '../mcp/tools';
import { encodeNow } from '../src/backup/file';
import { b64 } from '../src/crypto/box';
import { newSecret, toWords } from '../src/crypto/words';
import { change, getData, put } from '../src/data/store';
import { receipt } from '../src/data/actions';
import { fire } from '../src/lib/fire';
import { jointly } from '../src/lib/joint';
import type { Data } from '../src/lib/types';
import { data, tx } from './helpers';
import { fresh, giveWords } from './vault';

const NOW = '2026-12-23',
  SECRET_TEXT = 'only-in-the-receipt',
  root = mkdtempSync(join(tmpdir(), 'exfin-mcp-')),
  folder = join(root, 'backups'),
  home = join(root, 'home'),
  program = join(root, 'exfin-mcp.mjs');
afterAll(() => rmSync(root, { recursive: true, force: true }));

const d: Data = data({
  people: [
    { id: 'ana', name: 'Ana', contact: 'ana@example.com' },
    { id: 'bo', name: 'Bo' },
  ],
  groups: [{ id: 'goa', name: 'Goa', memberIds: ['ana', 'bo'], trip: { from: '2026-12-05', to: '2026-12-09' } }],
  budgets: [
    {
      id: 'b',
      kind: 'expense',
      tagId: 'food',
      period: 'month',
      amount: 5000,
      rollover: false,
      startDate: '2026-12-01',
    },
  ],
  holdings: [
    { id: 'h', accountId: 'sav', symbol: 'INDEX', kind: 'fund', quantity: 10, price: 1234, cost: 10000 },
  ] as Data['holdings'],
  transactions: [
    tx({
      date: '2026-12-20',
      amount: 3000,
      description: 'Dinner',
      tags: ['lunch'],
      accountId: 'chk',
      memo: 'with Ana',
    }),
    tx({
      date: '2026-12-10',
      amount: 5000,
      description: 'Big shop',
      tags: ['food', 'fun'],
      tagSplits: [
        { tagId: 'food', amount: 2000 },
        { tagId: 'fun', amount: 3000 },
      ],
      accountId: 'chk',
      attachmentId: 'f',
      url: 'https://private.example/receipt',
    }),
    tx({
      date: '2026-12-06',
      type: 'shared',
      amount: 9000,
      description: 'Boat',
      accountId: 'chk',
      shared: { payers: { me: 9000 }, shares: { me: 3000, ana: 3000, bo: 3000 }, mode: 'equal', groupId: 'goa' },
    }),
    tx({ date: '2026-11-15', type: 'income', amount: 200000, description: 'Salary', accountId: 'chk' }),
  ],
});

it('gives the figures the app shows, in normal units', () => {
  const o = overview(d, NOW);
  expect(o.accounts).toMatchObject([
    { name: 'Checking', balance: 2830, currency: 'USD' },
    { name: 'Savings', balance: 123.4 },
  ]);
  expect(o.net_worth.total).toBe(2953.4);
  expect(o.this_month_so_far).toEqual({ from: '2026-12-01', income: 0, spending: 110 });
  expect(o.tags).toContain('Food / Lunch');
  expect(budgets(d, NOW).budgets).toMatchObject([{ for: 'Food', limit: 50, used: 50, left: 0, used_percent: 100 }]);
  expect(shared(d).people).toEqual([
    { name: 'Ana', owes_me: 30, currency: 'USD', group: 'Goa' },
    { name: 'Bo', owes_me: 30, currency: 'USD', group: 'Goa' },
  ]);
  expect(investments(d, NOW)).toMatchObject({ total: 123.4, holdings: [{ name: 'INDEX', paid: 100, worth: 123.4 }] });
  expect(upcoming(d, 30, NOW).currency).toBe('USD');
  const yen = data({
    settings: { ...d.settings, baseCurrency: 'JPY' },
    accounts: [{ ...d.accounts[0], currency: 'JPY' }],
  });
  expect(overview(yen, NOW).net_worth.total).toBe(100000);
});
it('says who takes part in an activity as one', () => {
  const home = {
    ...d,
    groups: [
      { id: 'fam', name: 'Our family', memberIds: ['ana'], joint: {} },
      { id: 'goa', name: 'Goa', memberIds: ['bo', 'fam', 'ana'], trip: {}, sides: { of: { me: 'fam', ana: 'fam' } } },
    ],
  };
  expect(shared(home).groups[1]).toMatchObject({
    members: ['Bo', 'Ana'],
    take_part_as_one: [{ name: 'Our family', people: ['me', 'Ana'] }],
    split_by: 'one share each',
  });
  expect(shared(d).groups[0]).not.toHaveProperty('take_part_as_one');
});
it('says whose a joint account is, and counts my part of it', () => {
  const groups = [{ id: 'fam', name: 'Our family', memberIds: ['ana'], joint: { parts: { me: 60, ana: 40 } } }],
    bank = { ...data().accounts[0], id: 'j', name: 'Home account', openingBalance: 10000, groupId: 'fam' },
    own = { ...data(), people: d.people, groups },
    all = { ...own, accounts: [...own.accounts, bank] },
    at = { date: '2026-12-20', accountId: 'j' },
    home = {
      ...all,
      transactions: [
        tx({ ...at, amount: 4000, description: 'Groceries' }),
        tx({ ...at, type: 'income', amount: 500, description: 'Interest' }),
      ].map(t => jointly(t, all)),
    };
  const o = overview(home, NOW);
  expect(o.accounts.at(-1)).toMatchObject({ balance: 65, joint_account_of: 'Our family', my_part: 39 });
  expect(o.accounts[0]).not.toHaveProperty('my_part');
  expect(o.net_worth.total).toBe(overview(own, NOW).net_worth.total + 39);
  const found = search(home, {}).transactions;
  expect(found.find(t => t.description === 'Groceries')).toMatchObject({ account: 'Home account', my_share: 24 });
  expect(found.find(t => t.description === 'Interest')).toMatchObject({ account: 'Home account', my_share: 3 });
  expect(search(home, { account: 'home account' }).transactions).toHaveLength(2);
});
it('tells what to save each month, as the FIRE page does', () => {
  expect(investments(d, NOW).retirement_plan).toBeUndefined();
  const flat = { shares: 0, bonds: 0, gold: 0, cash: 0 },
    plan = {
      birthYear: 1996,
      stopAge: 50,
      untilAge: 80,
      pay: 5000_00,
      spend: 3000_00,
      later: 2000_00,
      raisePct: 0,
      inflationPct: 0,
      returns: flat,
      costPct: 0,
      taxPct: 0,
      savings: 0,
      fundMonths: 0,
      events: [],
      style: 'balanced' as const,
      sure: 75,
    },
    told = investments({ ...d, settings: { ...d.settings, fire: plan } }, NOW).retirement_plan!,
    page = fire(plan, 0, 2026);
  expect(told).toMatchObject({ stop_working_at: 50, left_each_month_now: 2000, in_this_many_of_100_futures: 75 });
  expect(told.save_each_month).toBe(page.monthly / 100);
  expect(told.enough_to_stop).toBe(page.enough / 100);
});
it('finds backups shared from Android, which end in .exfin.txt', async () => {
  const at = mkdtempSync(join(root, 'names-'));
  for (const n of ['a.exfin', 'b.exfin.txt', 'c.txt', 'd.exfin.txt.part']) writeFileSync(join(at, n), 'x');
  expect((await backupsIn(at)).map(f => f.path.slice(at.length + 1)).sort()).toEqual(['a.exfin', 'b.exfin.txt']);
});
it('searches, and counts only the right part of a divided amount', () => {
  expect(search(d, { text: 'ANA dinner' }).transactions).toMatchObject([{ description: 'Dinner', amount: 30 }]);
  expect(search(d, { tag: 'food' })).toMatchObject({ found: 2, spending: 50 });
  expect(search(d, { tag: 'Food/Lunch' }).found).toBe(1);
  expect(search(d, { person: 'bo' }).transactions).toMatchObject([
    { description: 'Boat', amount: 90, my_share: 30, group: 'Goa', paid_by: [{ who: 'me', amount: 90 }] },
  ]);
  expect(search(d, { min: 40, max: 60 }).transactions.map(t => t.description)).toEqual(['Big shop']);
  expect(search(d, { from: '2026-12-06', to: '2026-12-10' }).found).toBe(2);
  const first = search(d, { limit: 3 });
  expect(first.transactions).toHaveLength(3);
  expect(first.more).toContain('skip 3');
  expect(search(d, { limit: 3, skip: 3 })).not.toHaveProperty('more');
  expect(() => search(d, { tag: 'Travel' })).toThrow('There is no tag called “Travel”');
  expect(() => search(d, { account: 'ing' })).toThrow('fits more than one account: Checking, Savings');
});
it('adds up by tag, month and place, and the parts make the total', () => {
  const byTag = report(d, {}, NOW);
  expect(byTag).toMatchObject({ from: '2026-12-01', to: NOW, total: 110 });
  expect(byTag.rows).toEqual([
    { tag: 'Food', amount: 50 },
    { tag: 'Fun', amount: 30 },
    { tag: 'Untagged', amount: 30 },
  ]);
  const byMonth = report(d, { by: 'month' }, NOW);
  expect(byMonth.rows).toHaveLength(12);
  expect(byMonth.total).toBe(110);
  expect(report(d, { by: 'month', kind: 'income' }, NOW).total).toBe(2000);
  expect(report(d, { by: 'month', tag: 'Fun' }, NOW).total).toBe(30);
  expect(report(d, { by: 'place' }, NOW).rows).toContainEqual({ place: 'Dinner', amount: 30, times: 1 });
  expect(() => report(d, { from: '2026-12-02', to: '2026-12-01' })).toThrow('after');
});

/** Backups made by the app itself, in a folder, and the program as it is built. */
let words: string;
const save = async (name: string, at: number) => {
  const path = join(folder, name);
  writeFileSync(path, new Uint8Array(await (await encodeNow()).arrayBuffer()));
  utimesSync(path, at, at);
  return path;
};
beforeAll(async () => {
  execFileSync('mkdir', ['-p', folder, home]);
  await fresh();
  words = await giveWords();
  await change(w => {
    for (const t of ['accounts', 'tags', 'people', 'groups', 'budgets', 'holdings', 'transactions'] as const)
      w.put(t, ...(d[t] as any[]));
    w.put('attachments', { id: 'f', name: 'r.png', mime: 'image/png' });
    w.putFile(receipt('f'), new TextEncoder().encode(SECRET_TEXT) as Uint8Array<ArrayBuffer>);
  });
  await save('exfin-backup-1.exfin', 1000);
  await bundle({
    configFile: 'vite.mcp.config.ts',
    logLevel: 'error',
    build: { outDir: root },
  });
}, 60_000);

it('opens a backup with the words, and takes the newest by the date inside', async () => {
  const { key } = await keyFor(folder, words),
    read = reader(folder, async () => key);
  const one = await read();
  expect(overview(one.data, NOW)).toEqual(overview(getData(), NOW));
  expect(await read()).toBe(one); // not opened again
  await put('transactions', tx({ id: 'new', description: 'Newer', amount: 1, date: NOW }));
  await save('exfin-backup-2.exfin', 2000);
  expect((await read()).data.transactions).toHaveLength(5);
  utimesSync(join(folder, 'exfin-backup-1.exfin'), 3000, 3000); // the old one is downloaded again
  expect((await read()).file).toContain('backup-2');
  // A damaged newest file: the one before is used, and the answer can say so.
  writeFileSync(join(folder, 'half.exfin'), readFileSync(join(folder, 'exfin-backup-2.exfin')).subarray(0, 900));
  const after = await read();
  expect(after.file).toContain('backup-2');
  expect(after.failed.map(f => f.slice(-10))).toEqual(['half.exfin']);
  rmSync(join(folder, 'half.exfin'));
});
it('refuses wrong words, an empty folder and a missing one, and says what to do', async () => {
  const other = (await toWords(newSecret())).join(' ');
  await expect(keyFor(folder, other)).rejects.toThrow('don’t open the newest backup');
  await expect(keyFor(folder, 'one two')).rejects.toThrow('all 12 words');
  await expect(keyFor(home, words)).rejects.toThrow('Download backup');
  await expect(keyFor(join(root, 'nowhere'), words)).rejects.toThrow('can’t be read');
});
it('keeps the key in a file only this user can read, and forgets it', async () => {
  const file = join(root, 'keep', 'mcp.json'),
    s = fileSafe(file),
    key = new Uint8Array([1, 2, 3]);
  writeFileSync(join(root, 'open.json'), '{}', { mode: 0o644 });
  await fileSafe(join(root, 'open.json')).put(key);
  await s.put(key);
  expect(await s.get()).toEqual(key);
  if (process.platform !== 'win32')
    for (const f of [file, join(root, 'open.json')]) expect(statSync(f).mode & 0o777).toBe(0o600);
  await s.drop();
  expect(await s.get()).toBeNull();
});

for (const mode of ['legacy', 'auto'] as const)
  it(`answers an AI app that speaks the ${mode === 'auto' ? 'new' : 'old'} version of MCP, and never changes a file`, async () => {
    const { key } = await keyFor(folder, words);
    writeFileSync(join(home, 'mcp.json'), JSON.stringify({ folder, key: b64(key) }));
    const before = readdirSync(folder).map(f => [f, statSync(join(folder, f)).mtimeMs]);
    const client = new Client({ name: 'test', version: '1' }, { versionNegotiation: { mode } });
    await client.connect(
      new StdioClientTransport({ command: process.execPath, args: [program], env: { EXFIN_MCP_HOME: home } }),
    );
    try {
      expect(client.getProtocolEra()).toBe(mode === 'auto' ? 'modern' : 'legacy');
      const { tools } = await client.listTools();
      expect(tools.map(t => t.name)).toEqual([
        'overview',
        'search_transactions',
        'spending_report',
        'budgets',
        'shared_bills',
        'upcoming',
        'investments',
      ]);
      expect(tools.every(t => t.annotations?.readOnlyHint)).toBe(true);
      let all = '';
      const call = async (name: string, args = {}) => {
        const r = (await client.callTool({ name, arguments: args })) as {
          isError?: boolean;
          content: { text: string }[];
        };
        all += r.content[0].text;
        return { error: r.isError, text: r.content[0].text };
      };
      for (const t of tools) {
        const r = await call(t.name);
        expect(r.error, r.text).toBeFalsy();
        expect(JSON.parse(r.text).backup_made).toMatch(/^20/);
      }
      expect(JSON.parse((await call('search_transactions', { text: 'boat' })).text)).toMatchObject({ found: 1 });
      expect(await call('search_transactions', { tag: 'Nope' })).toMatchObject({ error: true });
      expect((await call('search_transactions', { from: '2026-02-31' })).error).toBe(true);
      // Never given out.
      for (const s of [
        SECRET_TEXT,
        btoa(SECRET_TEXT),
        'ana@example.com',
        'private.example',
        b64(key),
        words.split(' ', 2).join(' '),
      ])
        expect(all).not.toContain(s);
    } finally {
      await client.close();
    }
    expect(readdirSync(folder).map(f => [f, statSync(join(folder, f)).mtimeMs])).toEqual(before);
  });
it('says what to do before it is set up, and takes no words from another program', async () => {
  const env = { EXFIN_MCP_HOME: join(root, 'unset') },
    client = new Client({ name: 'test', version: '1' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [program], env }));
  expect(await client.callTool({ name: 'overview' })).toMatchObject({
    isError: true,
    content: [{ text: expect.stringContaining('"setup" in a terminal') }],
  });
  await client.close();
  expect(() => execFileSync(process.execPath, [program, 'setup'], { env, input: words, stdio: 'pipe' })).toThrow(
    'in a terminal',
  );
});
