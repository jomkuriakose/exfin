import { _android, expect, test as base, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
/** Every test fails if the page logs an error or throws. */
const onDevice = (name: string) => name === 'android-device';
export const test = base.extend<{ watch: void }, { deviceContext: BrowserContext | null }>({
  deviceContext: [
    async ({}, use, info) => {
      if (!onDevice(info.project.name)) return use(null);
      const [device] = await _android.devices();
      if (!device) throw new Error('No Android device or emulator is connected.');
      execFileSync(process.env.ADB ?? 'adb', ['-s', device.serial(), 'reverse', 'tcp:5198', 'tcp:5198']);
      const context = await device.launchBrowser({ locale: 'en-GB', baseURL: 'http://localhost:5198' });
      await use(context);
      await context.close();
      await device.close();
    },
    { scope: 'worker', timeout: 120_000 },
  ],
  context: async ({ context, deviceContext }, use) => {
    await use(deviceContext ?? context);
  },
  page: async ({ context, deviceContext }, use, info) => {
    const page = await context.newPage();
    if (!deviceContext) {
      await use(page);
      return;
    }
    info.setTimeout(info.timeout * 3);
    const c = await context.newCDPSession(page),
      origin = 'http://localhost:5198';
    await context.setOffline(false);
    await c.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' });
    await use(page);
    await page.close();
    for (const p of context.pages().slice(1)) await p.close();
  },
  isMobile: async ({ isMobile }, use, info) => use(onDevice(info.project.name) || isMobile),
  watch: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', e => errors.push(String(e)));
      page.on('console', m => {
        if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text());
      });
      await use();
      if (!/crash|browser refuses/.test(test.info().title)) expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };
export const dlg = (p: Page) => p.getByRole('dialog');
export async function start(p: Page, currency = 'GBP') {
  await p.goto('/');
  await p.getByLabel('Main currency').selectOption(currency);
  await p.getByRole('button', { name: 'Start' }).click();
  await expect(p.getByRole('heading', { name: 'Welcome to ExFin' })).toBeVisible();
}
export async function open(p: Page, hash: string) {
  await p.waitForTimeout(60);
  await p.evaluate(h => {
    location.hash = '/' + h;
  }, hash);
  await p.waitForTimeout(80);
}
export async function addAccount(p: Page, name: string, balance: string, o: { type?: string; currency?: string } = {}) {
  await open(p, 'accounts');
  await p.getByRole('button', { name: 'Add account' }).click();
  const d = dlg(p);
  await d.getByLabel('Name').fill(name);
  if (o.type) await d.getByLabel('Type').selectOption({ label: o.type });
  if (o.currency) await d.getByLabel('Currency').selectOption(o.currency);
  await d.getByLabel(/Balance when you start|Amount owed|Current value/).fill(balance);
  await d.getByRole('button', { name: 'Add account' }).click();
  await expect(d).toBeHidden();
}
export async function newTx(p: Page, type?: string) {
  await p.getByRole('button', { name: 'Add transaction' }).filter({ visible: true }).first().click();
  if (type) await dlg(p).getByRole('button', { name: type, exact: true }).click();
  return dlg(p);
}
export async function saveTx(p: Page) {
  await dlg(p)
    .getByRole('button', { name: /^(Add transaction|Save changes)$/ })
    .click();
  await expect(dlg(p)).toBeHidden();
  await p.waitForFunction(() => !history.state?.dialog); /* the form's Back step goes a moment later */
}
export async function person(p: Page, name: string) {
  const b = dlg(p).getByLabel('Add a person');
  await b.fill(name);
  await b.press('Enter');
  await expect(dlg(p).getByRole('button', { name: `Remove ${name}` })).toBeVisible();
}
const pad = (n: number) => String(n).padStart(2, '0'),
  iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return iso(d);
};
export function sample(count = 300, long = false) {
  const L = long ? 'Extraordinarily-long-name-without-any-breaks-in-it-at-all-' : '';
  const transactions = Array.from(
    { length: count },
    (_, i) =>
      ({
        id: 'x' + i,
        type: i % 9 ? 'expense' : 'income',
        date: daysAgo(i % 360),
        amount: long ? 987654321098 : 1000 + i * 7,
        currency: 'GBP',
        accountId: i % 2 ? 'a1' : 'a3',
        description: L + 'Shop ' + (i % 12),
        tags: ['t' + (i % 3)],
        status: 'cleared',
        createdAt: i,
      }) as any,
  );
  transactions.push({
    id: 's1',
    type: 'shared',
    date: daysAgo(1),
    amount: 9000,
    currency: 'GBP',
    accountId: 'a1',
    description: L + 'Dinner',
    tags: [],
    status: 'cleared',
    createdAt: 1,
    shared: { payers: { me: 9000 }, shares: { me: 3000, p1: 3000, p2: 3000 }, mode: 'equal', groupId: 'g1' },
  });
  return {
    app: 'exfin',
    version: 1,
    createdAt: new Date().toISOString(),
    tables: {
      accounts: [
        ['a1', 'Current', 'checking', 'GBP'],
        ['a2', 'Savings', 'savings', 'GBP'],
        ['a3', 'Visa', 'credit', 'GBP'],
        ['a4', 'ISA', 'investment', 'GBP'],
        ['a5', 'Euro', 'cash', 'EUR'],
      ].map(([id, name, type, currency], order) => ({
        id,
        name: L + name,
        type,
        currency,
        order,
        openingBalance: 100000,
        creditLimit: type === 'credit' ? 500000 : undefined,
      })),
      transactions,
      people: [
        { id: 'p1', name: L + 'Sam' },
        { id: 'p2', name: L + 'Priya' },
      ],
      groups: [{ id: 'g1', name: L + 'Trip', memberIds: ['p1', 'p2'] }],
      tags: [
        { id: 't0', name: L + 'Food' },
        { id: 't1', name: 'Lunch', parentId: 't0' },
        { id: 't2', name: 'Travel' },
      ],
      budgets: [
        {
          id: 'b1',
          kind: 'expense',
          tagId: 't0',
          period: 'month',
          amount: 20000,
          rollover: true,
          startDate: daysAgo(80),
        },
      ],
      recurring: [
        {
          id: 'r1',
          freq: 'month',
          startDate: daysAgo(3),
          autoAdd: false,
          template: {
            type: 'expense',
            amount: 1299,
            currency: 'GBP',
            accountId: 'a1',
            description: L + 'Streaming',
            tags: [],
            status: 'cleared',
          },
        },
      ],
      rules: [
        {
          id: 'u1',
          order: 1,
          filters: [{ field: 'description', op: 'contains', value: L + 'shop' }],
          actions: [{ kind: 'addTags', value: 't0' }],
        },
      ],
      holdings: [
        { id: 'h1', accountId: 'a4', symbol: L + 'FUND', kind: 'fund', quantity: 4, price: 10850, cost: 40000 },
      ],
      attachments: [],
      settings: [
        {
          id: 'main',
          baseCurrency: 'GBP',
          rates: { EUR: 0.86 },
          weekStart: 1,
          monthStart: 1,
          theme: 'auto',
          bigTx: 0,
          lowBalance: 0,
        },
      ],
    },
  };
}
export const backupFile = (doc: object) => ({
  name: 'sample.exfin',
  mimeType: 'application/octet-stream',
  buffer: Buffer.concat([Buffer.from('EXFIN1'), Buffer.from([0]), gzipSync(JSON.stringify(doc))]),
});
export async function restore(p: Page, doc: object) {
  await open(p, 'backup');
  await p.getByLabel('Restore from file').setInputFiles(backupFile(doc));
  await dlg(p).getByRole('button', { name: 'Replace and restore' }).click();
  await expect(p.getByText('Backup restored.')).toBeVisible();
  await expect(dlg(p)).toBeHidden();
}
export const PAGES = [
  'home',
  'transactions',
  'accounts',
  'accounts/a1',
  'accounts/a3',
  'shared',
  'shared/g1',
  'shared/p1',
  'budgets',
  'insights',
  'recurring',
  'forecast',
  'investments',
  'retirement',
  'rules',
  'tags',
  'import',
  'backup',
  'settings',
  'more',
];

/** Clicks a download button and returns the saved file. Playwright can't see downloads on a device, so there it copies the new file out of Downloads. */
export async function download(p: Page, button: Locator): Promise<{ name: string; path: string }> {
  if (!onDevice(test.info().project.name)) {
    const e = p.waitForEvent('download');
    await button.click();
    const d = await e;
    return { name: d.suggestedFilename(), path: (await d.path())! };
  }
  const adb = (...a: string[]) => execFileSync(process.env.ADB ?? 'adb', a).toString(),
    list = () =>
      adb('shell', 'ls', '/sdcard/Download')
        .split(/\r?\n/)
        .filter(f => f && !f.endsWith('.crdownload'));
  const before = new Set(list());
  await button.click();
  let name = '';
  await expect.poll(() => (name = list().find(f => !before.has(f)) ?? ''), { timeout: 20_000 }).not.toBe('');
  const path = test.info().outputPath(name);
  adb('pull', `/sdcard/Download/${name}`, path);
  return { name, path };
}
