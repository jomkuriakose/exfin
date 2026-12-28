import AxeBuilder from '@axe-core/playwright';
import { _android, expect, test as base, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
/** Every test fails if the page logs an error or throws. */
const onDevice = (name: string) => name === 'android-device';
/** The browser of a connected phone, the same for all tests. `renew` starts it again. */
type Phone = { context: BrowserContext; renew: () => Promise<void> };
export const test = base.extend<{ watch: void }, { phone: Phone | null }>({
  phone: [
    async ({}, use, info) => {
      if (!onDevice(info.project.name)) return use(null);
      const [device] = await _android.devices();
      if (!device) throw new Error('No Android device or emulator is connected.');
      for (const port of ['5196', '5197', '5198'])
        execFileSync(process.env.ADB ?? 'adb', ['-s', device.serial(), 'reverse', `tcp:${port}`, `tcp:${port}`]);
      const launch = () => device.launchBrowser({ locale: 'en-GB', baseURL: 'http://localhost:5198' }),
        phone: Phone = {
          context: await launch(),
          renew: async () => {
            await phone.context.close();
            phone.context = await launch();
          },
        };
      await use(phone);
      await phone.context.close();
      await device.close();
    },
    { scope: 'worker', timeout: 120_000 },
  ],
  context: async ({ context, phone }, use) => {
    await use(phone?.context ?? context);
  },
  page: async ({ context, phone }, use, info) => {
    // Before the page is made: on a busy computer that alone can take long.
    if (phone) info.setTimeout(info.timeout * 3);
    const page = await context.newPage();
    if (!phone) {
      await use(page);
      return;
    }
    const c = await context.newCDPSession(page);
    await context.setOffline(false);
    for (const port of ['5197', '5198'])
      await c.send('Storage.clearDataForOrigin', { origin: `http://localhost:${port}`, storageTypes: 'all' });
    await context.clearCookies();
    await use(page);
    // Playwright takes no picture of this shared browser. This tells what was on the screen when a test failed.
    if (info.status !== info.expectedStatus)
      console.log(
        await page
          .evaluate(() => JSON.stringify([location.href, history.state, document.body.innerText.slice(0, 1500)]))
          .catch(String),
      );
    // A clock that a test has set or stopped stays so for this browser, and would stop the tests after it.
    const clock = await page.evaluate(() => '__pwClock' in globalThis).catch(() => true);
    await page.close();
    for (const p of context.pages().slice(1)) await p.close();
    if (clock) await phone.renew();
  },
  isMobile: async ({ isMobile }, use, info) => use(onDevice(info.project.name) || isMobile),
  watch: [
    async ({ page }, use) => {
      const errors: string[] = [],
        loads: string[] = [],
        began = Date.now(),
        note = (what: string) => loads.push(`${Date.now() - began} ms ${what}`);
      page.on('load', () => note('loaded ' + page.url()));
      page.on('crash', () => note('crashed'));
      page.on('request', r => r.resourceType() === 'document' && note('asked for ' + r.url()));
      page.on(
        'response',
        r =>
          r.request().isNavigationRequest() &&
          note(`answer ${r.status()} from the ${r.fromServiceWorker() ? 'offline worker' : 'server'}`),
      );
      page.on('requestfailed', r => note(`failed ${r.url()} ${r.failure()?.errorText}`));
      page.on('pageerror', e => errors.push(String(e)));
      page.on('console', m => {
        // The second is a setting for Chrome. WebKit on Linux calls it an error, and ignores it as it should.
        // The third: Chrome says so when a page is left while it fetches the icon. "installable" asks for every icon.
        const fine =
          /Failed to load resource|^Viewport argument key "interactive-widget" not recognized and ignored\.$|^Error while trying to use the following icon from the Manifest/;
        if (m.type() === 'error' && !fine.test(m.text())) errors.push(m.text());
      });
      await use();
      // A page that loads twice loses what was chosen on it. That is hard to see from the outside.
      if (test.info().status !== test.info().expectedStatus) {
        console.log('Loads of the page:', loads.join(', '));
        if (!onDevice(test.info().project.name)) console.log('Behind the page:', await behind(page.context()));
      }
      if (!/crash|browser refuses/.test(test.info().title)) expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});
/**
 * What is left of the offline worker and its files after a test failed, seen from another page. A WebKit short of memory
 * has emptied them, and from the outside that looks like a page that never comes.
 */
async function behind(context: BrowserContext) {
  const look = async () => {
    const other = await context.newPage();
    await other.goto('/api/me'); // The offline worker leaves this address alone.
    return other.evaluate(async () => {
      const soon = (what: Promise<unknown>) =>
        Promise.race([what.then(String, String), new Promise(done => setTimeout(() => done('no answer'), 2000))]);
      const count = async (name: string) => name + ' has ' + (await (await caches.open(name)).keys()).length;
      return [
        'worker: ' + (await soon(navigator.serviceWorker.getRegistration().then(r => r?.active?.state))),
        'files: ' + (await soon(caches.keys().then(all => Promise.all(all.map(count))))),
      ].join(', ');
    });
  };
  return Promise.race([look().catch(String), new Promise<string>(done => setTimeout(() => done('no answer'), 10_000))]);
}
export { expect };
export const dlg = (p: Page) => p.getByRole('dialog');
/** Presses Sync now on the Account page, and makes sure that it started a sync. "Up to date" may be there from the last one. */
export async function pressSync(p: Page) {
  const asked = p.waitForRequest(/\/api\/sync$/);
  await p.getByRole('button', { name: 'Sync now' }).click();
  await asked;
}
export async function start(p: Page, currency = 'GBP', at = '/') {
  await p.goto(at);
  await p.getByLabel('Main currency').selectOption(currency);
  await p.getByLabel('Show everything').check();
  await p.getByRole('button', { name: 'Start' }).click();
  await expect(p.getByRole('heading', { name: 'Welcome to ExFin' })).toBeVisible();
}
/** From here on, each load of the page is like opening ExFin anew, not like a refresh: with app lock on, it is locked. */
export const openAnew = (p: Page) => p.addInitScript(() => sessionStorage.removeItem('refresh'));
export async function open(p: Page, hash: string) {
  await p.waitForTimeout(60);
  // A form that was just saved takes its step back in the history a moment later, which would undo this. On a slow phone
  // that moment is longer. A test that leaves a form open on purpose goes on after the wait.
  await p.waitForFunction(() => !history.state?.dialog, null, { timeout: 3000 }).catch(() => {});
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
  await p.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
}
export async function newTx(p: Page, type?: string) {
  await p.getByRole('button', { name: 'Add transaction' }).filter({ visible: true }).first().click();
  if (type) await dlg(p).getByRole('button', { name: type, exact: true }).click();
  return dlg(p);
}
/** Saves the form. Someone who adds a transaction without choosing an account gets the first one here, unless `none`. */
export async function saveTx(p: Page, none = false) {
  const from = dlg(p).getByLabel(/^(From|Into) account/);
  if (
    !none &&
    (await dlg(p).getByRole('button', { name: 'Add transaction' }).count()) &&
    (await from.count()) &&
    !(await from.inputValue()) &&
    (await from.locator('option').count()) > 1
  )
    await from.selectOption({ index: 1 });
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
    tags: ['t4'],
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
        { id: 't3', name: 'Tax', icon: '🏛️' },
        { id: 't4', name: L + 'Insurance', parentId: 't3' },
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
        {
          id: 'h1',
          accountId: 'a4',
          symbol: L + 'FUND',
          kind: 'fund',
          quantity: 4,
          price: 10850,
          cost: 40000,
          bought: '2024-12-01',
          priced: '2026-12-01',
        },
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
          gst: true,
          mix: { fund: 60, bond: 40 },
          plan: {
            birthYear: 1990,
            retireAge: 60,
            lifeExpectancy: 90,
            income: 6000000,
            expense: 3000000,
            retireExpense: 3000000,
            returnPct: 6,
            inflationPct: 3,
            taxPct: 20,
            events: [],
          },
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
  // Encrypting 10,000 records takes a while on a small computer.
  await expect(p.getByText('Backup restored.')).toBeVisible({ timeout: 20_000 });
  await expect(dlg(p)).toBeHidden();
  await p.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
}
/** Reads the twelve words on screen, then answers the check. */
export async function takeWords(p: Page): Promise<string> {
  const d = dlg(p);
  await expect(d.locator('.words li')).toHaveCount(12);
  const words = await d.locator('.words li').allTextContents();
  await d.getByRole('button', { name: 'I’ve written them down' }).click();
  for (const box of await d.getByLabel(/^Word \d+$/).all()) {
    const n = /\d+/.exec((await box.evaluate(e => e.closest('label,.field')!.textContent)) ?? '')![0];
    await box.fill(words[Number(n) - 1]);
  }
  await d.getByRole('button', { name: 'Save', exact: true }).click();
  return words.join(' ');
}
export async function getWords(p: Page) {
  await open(p, 'security');
  await p.getByRole('button', { name: 'Get my recovery words' }).click();
  const words = await takeWords(p);
  await expect(dlg(p)).toBeHidden();
  await p.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
  return words;
}
/** Leaves data the way version 1.0 stored it, before ExFin is opened. */
export async function oldVersion(p: Page, tables: Record<string, any[]>) {
  await p.goto('/icon.svg');
  await p.evaluate(
    tables =>
      new Promise<void>((done, failed) => {
        const o = indexedDB.open('exfin', 10);
        o.onupgradeneeded = () => {
          for (const t of Object.keys(tables))
            o.result.createObjectStore(t, { keyPath: 'id' }).createIndex('date', 'date');
          o.result.createObjectStore('local', { keyPath: 'key' }).put({ key: 'frequency', value: 'daily' });
        };
        o.onerror = () => failed(o.error);
        o.onsuccess = () => {
          const t = o.result.transaction(Object.keys(tables), 'readwrite');
          for (const [k, rows] of Object.entries(tables)) for (const r of rows) t.objectStore(k).put(r);
          t.oncomplete = () => {
            o.result.close();
            done();
          };
        };
      }),
    tables,
  );
}
/** Everything the browser has stored for ExFin, as text. */
export const onDisk = (p: Page) =>
  p.evaluate(async () => {
    const out: string[] = [JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage })];
    const walk = (v: unknown): void => {
      if (v instanceof ArrayBuffer) v = new Uint8Array(v);
      if (v instanceof Uint8Array) {
        let s = '';
        for (let i = 0; i < v.length; i += 8192) s += String.fromCharCode(...v.subarray(i, i + 8192));
        out.push(s);
      } else if (v && typeof v === 'object' && !(v instanceof CryptoKey)) Object.entries(v).flat().forEach(walk);
      else out.push(String(v));
    };
    for (const name of ['exfin', 'exfin-vault'])
      await new Promise<void>(done => {
        const o = indexedDB.open(name);
        o.onsuccess = () => {
          const stores = [...o.result.objectStoreNames];
          if (!stores.length) return (o.result.close(), done());
          const t = o.result.transaction(stores);
          for (const s of stores) {
            const q = t.objectStore(s).getAll();
            q.onsuccess = () => walk(q.result);
          }
          t.oncomplete = () => {
            o.result.close();
            done();
          };
        };
      });
    return out.join('\n');
  });
export const PAGES = [
  'home',
  'look',
  'transactions',
  'transactions?view=calendar',
  'notices',
  'accounts',
  'accounts/a1',
  'accounts/a3',
  'shared',
  'shared/g1',
  'people',
  'people/p1',
  'budgets',
  'insights',
  'recurring',
  'forecast',
  'investments',
  'retirement',
  'retirement/fire',
  'gst',
  'tax',
  'rules',
  'tags',
  'import',
  'backup',
  'security',
  'account',
  'join',
  'settings',
  'privacy',
  'help',
  'about',
  'more',
];

/** Clicks a download button and returns the saved file. Playwright can't see downloads on a device, so there it copies the new file out of Downloads. */
export async function download(p: Page, button: Pick<Locator, 'click'>): Promise<{ name: string; path: string }> {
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
  // Chrome asks before it saves a second file with the same name, so the next run would wait for nothing.
  adb('shell', `rm '/sdcard/Download/${name}'`);
  // Android opens a PDF in a viewer that covers the browser, and a covered page draws nothing.
  if (name.endsWith('.pdf')) {
    const covered = () =>
      !/topResumedActivity=.*com\.android\.chrome/.test(adb('shell', 'dumpsys', 'activity', 'activities'));
    await expect
      .poll(covered, { timeout: 5000 })
      .toBe(true)
      .catch(() => {});
    if (covered()) adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
    await expect.poll(covered).toBe(false);
  }
  return { name, path };
}

/** Stands in for Google: sign-in redirect, resumable upload, list, download, delete. */
export async function fakeGoogle(page: Page, o: { deny?: boolean; fail?: boolean } = {}) {
  const files: { id: string; name: string; size: string; createdTime: string; body: Buffer }[] = [];
  let n = 0;
  await page.route('https://accounts.google.com/**', r => {
    const q = new URL(r.request().url()).searchParams;
    expect(q.get('scope')).toBe('https://www.googleapis.com/auth/drive.appdata');
    const h = new URLSearchParams(
      o.deny
        ? { error: 'access_denied', state: q.get('state')! }
        : { access_token: 'tok', expires_in: '3599', scope: q.get('scope')!, state: q.get('state')! },
    );
    return r.fulfill({
      contentType: 'text/html',
      body: `<script>location.replace(${JSON.stringify(q.get('redirect_uri') + '#' + h)})</script>`,
    });
  });
  await page.route('https://www.googleapis.com/**', async r => {
    const q = r.request(),
      u = new URL(q.url()),
      cors = {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
        'access-control-allow-methods': '*',
        'access-control-expose-headers': 'Location',
      };
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const json = (j: unknown, status = 200, h = {}) =>
      r.fulfill({ status, headers: { ...cors, ...h }, contentType: 'application/json', body: JSON.stringify(j) });
    expect(q.headers().authorization).toBe('Bearer tok');
    if (u.pathname.endsWith('/about')) return json({ user: { emailAddress: 'test@example.com' } });
    if (o.fail && u.pathname.startsWith('/upload'))
      return json({ error: { message: 'The user has exceeded their Drive storage quota' } }, 403);
    if (u.pathname === '/upload/drive/v3/files' && q.method() === 'POST')
      return json({}, 200, { Location: 'https://www.googleapis.com/upload/drive/v3/files?upload_id=1' });
    if (u.pathname === '/upload/drive/v3/files') {
      const body = q.postDataBuffer()!;
      const f = {
        id: 'f' + ++n,
        name: 'exfin-backup-' + n,
        size: String(body.length),
        createdTime: new Date(Date.now() + n * 1000).toISOString(),
        body,
      };
      files.unshift(f);
      return json({ ...f, body: undefined });
    }
    const id = u.pathname.split('/files/')[1];
    if (id) {
      const i = files.findIndex(f => f.id === id);
      if (q.method() === 'DELETE') {
        files.splice(i, 1);
        return r.fulfill({ status: 204, headers: cors });
      }
      if (i < 0) return json({ error: { message: 'File not found' } }, 404);
      return r.fulfill({ headers: cors, contentType: 'application/octet-stream', body: files[i].body });
    }
    return json({ files: files.map(({ body, ...f }) => f) });
  });
  return files;
}
/** After signing up, ExFin asks Google for Drive too. This refuses, and goes back to the Account page. */
export async function noDrive(p: Page) {
  await p.getByRole('link', { name: 'Cancel' }).click();
  await expect(p.getByText('Google access was not granted.')).toBeVisible();
  await open(p, 'account');
}
/** Enters a day: typed where that works, otherwise chosen in ExFin's calendar, as on a phone. */
export async function setDate(page: Page, box: Locator, day: string) {
  if (await box.isEditable()) return box.fill(day);
  await box.click();
  const cal = page.getByRole('dialog', { name: 'Choose a day' }),
    [y, m, d] = day.split('-').map(Number),
    now = new Date((await box.inputValue()) || Date.now());
  let months = (y - now.getUTCFullYear()) * 12 + m - 1 - now.getUTCMonth();
  for (; months < 0; months++) await cal.getByRole('button', { name: 'Previous month' }).click();
  for (; months > 0; months--) await cal.getByRole('button', { name: 'Next month' }).click();
  await cal.getByText(String(d), { exact: true }).click();
  await expect(box).toHaveValue(day);
}

/** Waits until everything that moves has arrived. Colours that are still fading would be measured halfway. */
export const still = (page: Page) =>
  page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter(a => a.effect?.getComputedTiming().iterations !== Infinity)
        .map(a => a.finished.catch(() => {})),
    ),
  );
/**
 * What is hard to read on the page, or to use with a screen reader. A message at the bottom that begins to fade while
 * this looks is left out: it was readable for as long as it stood there.
 */
export const hardToRead = async (page: Page) =>
  (await new AxeBuilder({ page }).analyze()).violations.flatMap(v =>
    v.nodes.filter(n => !/^<div class="toast [^"]*leaving"/.test(n.html)).map(n => `${v.id} ${n.html}`),
  );
