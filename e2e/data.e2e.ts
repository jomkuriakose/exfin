import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  addAccount,
  backupFile,
  dlg,
  download,
  expect,
  fakeGoogle,
  getWords,
  open,
  openAnew,
  restore,
  sample,
  start,
  takeWords,
  test,
} from './helpers';

const stmt = (name: string, text: string | Buffer) => ({
  name,
  mimeType: 'text/plain',
  buffer: Buffer.from(text as string),
});
test('imports CSV, OFX and QIF once, and exports', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '0');
  const imp = async (f: ReturnType<typeof stmt>, n: number) => {
    await open(page, 'import');
    await page.getByLabel('Statement file').setInputFiles(f);
    await page.getByRole('button', { name: `Import ${n}`, exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Transactions', exact: true })).toBeVisible();
    await expect(
      page.getByText(`${n} transactions imported.`).or(page.getByText('1 transaction imported.')).first(),
    ).toBeVisible();
  };
  const csv = stmt(
    'a.csv',
    'Buchungsdatum;Beschreibung;Betrag\n31.01.2026;Café Müller;-12,50\n30.01.2026;Lohn;1.234,56\n',
  );
  await imp(csv, 2);
  await expect(page.locator('main')).toContainText('-£12.50');
  await expect(page.locator('main')).toContainText('+£1,234.56');
  await open(page, 'import');
  await page.getByLabel('Statement file').setInputFiles(csv);
  await expect(page.getByText(/0 new, 2 already imported/)).toBeVisible();
  await imp(
    stmt(
      'a.ofx',
      '<OFX><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260202120000<TRNAMT>-7.25<FITID>1<NAME>Bus &amp; Co</STMTTRN><STMTTRN><DTPOSTED>20260203<TRNAMT>3<FITID>2<NAME>X</STMTTRN></OFX>',
    ),
    2,
  );
  await expect(page.locator('main')).toContainText('Bus & Co');
  await imp(stmt('a.qif', '!Type:Bank\nD25/12/2025\nT-9.99\nPGift\n^\nD24/12/2025\nT-1.00\nPCard\n^\n'), 2);
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 12000 });
  await open(page, 'import');
  const text = readFileSync((await download(page, page.getByRole('button', { name: 'Download CSV' }))).path, 'utf8');
  expect(text.split('\r\n').length + text.split('\n').length).toBeGreaterThan(6);
  expect(text).toContain('Café Müller');
  for (const junk of [stmt('j.csv', ''), stmt('j.csv', Buffer.from([0, 255, 1, 2])), stmt('j.csv', 'hello')]) {
    await open(page, 'home');
    await open(page, 'import');
    await page.getByLabel('Statement file').setInputFiles(junk);
    await expect(page.getByText('No transactions found')).toBeVisible();
  }
});
test('an encrypted backup moves to another device with the words', async ({ page, browser }) => {
  await start(page);
  await restore(page, sample(50));
  // The first backup asks for the words, then goes ahead by itself.
  let words = '';
  const { path } = await download(page, {
    click: async () => {
      await page.getByRole('button', { name: 'Download backup' }).click();
      words = await takeWords(page);
    },
  });
  const raw = readFileSync(path);
  expect(raw.subarray(0, 6).toString()).toBe('EXFIN2');
  expect(raw.includes(Buffer.from('Dinner'))).toBe(false);
  const other = await (await browser.newContext({ locale: 'en-GB' })).newPage();
  await other.goto('/');
  await other.getByRole('button', { name: 'Restore a backup' }).click();
  await other.getByLabel('Restore from file').setInputFiles(path);
  await dlg(other)
    .getByLabel('Recovery words')
    .fill('abandon '.repeat(11) + 'about');
  await dlg(other).getByRole('button', { name: 'Open backup' }).click();
  await expect(dlg(other).getByText('don’t open this backup')).toBeVisible();
  await dlg(other).getByLabel('Recovery words').fill(words);
  await dlg(other).getByRole('button', { name: 'Open backup' }).click();
  await dlg(other).getByRole('button', { name: 'Replace and restore' }).click();
  await expect(dlg(other)).toBeHidden();
  await open(other, 'transactions');
  await expect(other.locator('main')).toContainText('51 transactions');
  // The same words go on working there.
  await open(other, 'security');
  await expect(other.getByText(/You have 12 recovery words/)).toBeVisible();
  await other.context().close();
});
test('warns about an old backup that is not encrypted, and about damaged items', async ({ page }) => {
  await start(page);
  await open(page, 'backup');
  const doc = sample(5),
    d = dlg(page);
  (doc.tables.transactions as any).push({ id: 'broken' });
  await page.getByLabel('Restore from file').setInputFiles(backupFile(doc));
  await expect(d.getByText('is not encrypted')).toBeVisible();
  await expect(d.getByText('1 damaged item in this backup')).toBeVisible();
  await d.getByRole('button', { name: 'Replace and restore' }).click();
  await expect(d).toBeHidden();
  await open(page, 'transactions');
  await expect(page.locator('main')).toContainText('6 transactions');
});
test('restore can be undone; foreign files are refused', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Mine', '77');
  await restore(page, sample(5));
  await page.getByRole('button', { name: 'Bring it back' }).click();
  await expect(page.getByText('Earlier data is back.')).toBeVisible();
  await page
    .getByLabel('Restore from file')
    .setInputFiles({ name: 'x.zip', mimeType: 'application/zip', buffer: Buffer.from('PK nope') });
  await expect(dlg(page).getByRole('alert')).toContainText('not an ExFin backup');
  await dlg(page).getByRole('button', { name: 'Close' }).click();
  await open(page, 'accounts');
  await expect(page.locator('main')).toContainText('£77.00');
});

test('Share backup: hands over a file that opens, also where only text may be shared', async ({ page }) => {
  // The device's own share sheet can't be pressed by a test, so this keeps what it would get.
  await page.addInitScript(() => {
    const n = navigator as any,
      w = window as any;
    w.mode = 'any';
    w.refuse = 0;
    n.canShare = ({ files }: { files: File[] }) => w.mode === 'any' || files.every(f => f.name.endsWith('.txt'));
    n.share = async ({ files }: { files: File[] }) => {
      if (w.refuse-- > 0) throw new DOMException('Too late', w.why ?? 'NotAllowedError');
      w.got = { name: files[0].name, bytes: [...new Uint8Array(await files[0].arrayBuffer())] };
    };
  });
  await start(page);
  await addAccount(page, 'Bank', '42');
  await open(page, 'backup');
  await page.getByRole('button', { name: 'Share backup' }).click();
  await takeWords(page);
  await expect(page.getByText('Handed over. Check that the file has arrived.')).toBeVisible();
  await expect(page.locator('main')).toContainText('Last shared');
  expect(await page.evaluate(() => (window as any).got.name)).toMatch(/^exfin-backup-.*\.exfin$/);

  // Chrome shares only kinds it knows, and a slow backup needs a second press.
  await page.evaluate(() => Object.assign(window, { mode: 'text', refuse: 1, got: undefined }));
  await page.getByRole('button', { name: 'Share backup' }).click();
  await page.getByRole('button', { name: 'Ready: share it now' }).click();
  await expect(page.getByRole('button', { name: 'Share backup' })).toBeVisible();
  const got = await page.evaluate(() => (window as any).got);
  expect(got.name).toMatch(/\.exfin\.txt$/);
  expect(Buffer.from(got.bytes).subarray(0, 6).toString()).toBe('EXFIN2');
  await addAccount(page, 'Later', '5');
  await open(page, 'backup');
  await page
    .getByLabel('Restore from file')
    .setInputFiles({ name: got.name, mimeType: 'text/plain', buffer: Buffer.from(got.bytes) });
  await dlg(page).getByRole('button', { name: 'Replace and restore' }).click();
  await expect(dlg(page)).toBeHidden();
  await open(page, 'accounts');
  await expect(page.locator('main')).toContainText('£42.00');
  await expect(page.locator('main')).not.toContainText('Later');

  // Changing one's mind is no failure, and is not counted as shared.
  await open(page, 'backup');
  await page.evaluate(() => Object.assign(window, { refuse: 1, why: 'AbortError', got: undefined }));
  await page.getByRole('button', { name: 'Share backup' }).click();
  await expect(page.getByRole('button', { name: 'Share backup' })).toBeEnabled();
  await expect(page.getByText('could not be shared')).toHaveCount(0);
});
test('Share backup: is not offered where the device can’t', async ({ page }) => {
  await page.addInitScript(() => {
    (navigator as any).canShare = () => false;
  });
  await start(page);
  await open(page, 'backup');
  await expect(page.getByRole('button', { name: 'Download backup' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Share backup' })).toHaveCount(0);
});
test.describe('Backup folder', () => {
  /** A real folder, but in the browser's private storage: a test can't press the system's own window for choosing one. */
  const standIn = (page: Page) =>
    page.addInitScript(() => {
      const w = window as any;
      w.showDirectoryPicker = async () =>
        (await navigator.storage.getDirectory()).getDirectoryHandle('My backups', { create: true });
      // Chrome asks again after it was closed. Asking works only when the test has allowed it.
      const p = (window as any).FileSystemHandle?.prototype;
      if (p) {
        p.queryPermission = async () => localStorage.getItem('test-folder') ?? 'granted';
        p.requestPermission = async () => {
          localStorage.setItem('test-folder', 'granted');
          return 'granted';
        };
      }
    });
  const inFolder = (page: Page): Promise<string[]> =>
    page.evaluate(async () => {
      const root: any = await navigator.storage.getDirectory(),
        names: string[] = [];
      for await (const n of root.keys())
        if (n === 'My backups') for await (const f of (await root.getDirectoryHandle(n)).keys()) names.push(f);
      return names.sort();
    });
  const later = (days: number) => new Date(Date.UTC(2026, 0, 1, 12) + days * 864e5);
  const begin = async (page: Page) => {
    await standIn(page);
    await page.clock.setFixedTime(later(0));
    await start(page);
    await addAccount(page, 'Bank', '42');
    await open(page, 'backup');
    await page.getByRole('button', { name: 'Choose a folder' }).click();
    await takeWords(page);
    await expect(page.getByText('Folder: My backups')).toBeVisible();
    await expect.poll(() => inFolder(page)).toHaveLength(1);
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-folder.png`, fullPage: true });
  };

  test('is offered only where the browser can keep one', async ({ page }) => {
    await page.addInitScript(() => {
      delete (window as any).showDirectoryPicker;
    });
    await start(page);
    await open(page, 'backup');
    await expect(page.getByRole('heading', { name: 'Backup file' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Folder on this device' })).toHaveCount(0);
  });
  test('keeps seven of its own, leaves other files alone, and a backup from it opens', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === 'webkit', 'Safari has no folders for websites');
    await begin(page);
    // One that the person put there, older than all others.
    const own = 'exfin-backup-2020-01-01-000000.exfin';
    await page.evaluate(async own => {
      const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('My backups');
      await d.getFileHandle(own, { create: true });
    }, own);
    for (let day = 1; day <= 8; day++) {
      await page.clock.setFixedTime(later(day));
      await page.getByRole('button', { name: 'Back up to folder' }).click();
      await expect.poll(async () => (await inFolder(page)).some(n => n.includes(`2026-01-0${day + 1}`))).toBe(true);
      await expect(page.getByRole('button', { name: 'Back up to folder' })).toBeEnabled();
    }
    const files = await inFolder(page);
    expect(files).toHaveLength(8);
    expect(files[0]).toBe(own);
    expect(files[1]).toContain('2026-01-03');

    const bytes = await page.evaluate(async name => {
      const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('My backups');
      return [...new Uint8Array(await (await (await d.getFileHandle(name)).getFile()).arrayBuffer())];
    }, files[7]);
    expect(Buffer.from(bytes).subarray(0, 6).toString()).toBe('EXFIN2');
    expect(Buffer.from(bytes).includes('Bank')).toBe(false);
    await addAccount(page, 'Added later', '5');
    await open(page, 'backup');
    await page
      .getByLabel('Restore from file')
      .setInputFiles({ name: files[7], mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) });
    await dlg(page).getByRole('button', { name: 'Replace and restore' }).click();
    await expect(dlg(page)).toBeHidden();
    await open(page, 'accounts');
    await expect(page.locator('main')).toContainText('£42.00');
    await expect(page.locator('main')).not.toContainText('Added later');
    // A restore changes the data, not where this device keeps its backups.
    await open(page, 'backup');
    await expect(page.getByText('Folder: My backups')).toBeVisible();

    await page.getByRole('button', { name: 'Stop using it' }).click();
    await expect(page.getByRole('button', { name: 'Choose a folder' })).toBeVisible();
    expect(await inFolder(page)).toHaveLength(8);
  });
  test('backs up by itself when due, and asks only when the browser does', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'Safari has no folders for websites');
    await begin(page);
    // Nothing changed: nothing to do, however long ago the last one was.
    await page.clock.setFixedTime(later(2));
    await page.reload();
    await page.waitForTimeout(4000);
    expect(await inFolder(page)).toHaveLength(1);

    await addAccount(page, 'Cash', '7');
    await page.context().setOffline(true); // needs no internet
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect.poll(() => inFolder(page)).toHaveLength(2);
    await page.context().setOffline(false);

    // The browser was closed, and wants to be asked again.
    await page.clock.setFixedTime(later(4));
    await addAccount(page, 'Savings', '9');
    await page.evaluate(() => localStorage.setItem('test-folder', 'prompt'));
    await page.reload();
    await open(page, 'home');
    await expect(page.getByText('The browser needs your OK first.')).toBeVisible({ timeout: 10_000 });
    expect(await inFolder(page)).toHaveLength(2);
    await page.getByRole('button', { name: 'Back up', exact: true }).click();
    await expect(page.getByText('Backed up to your folder.')).toBeVisible();
    await expect(page.getByText('The browser needs your OK first.')).toHaveCount(0);
    expect(await inFolder(page)).toHaveLength(3);
  });
  test('says so when the folder is gone, and takes another', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'Safari has no folders for websites');
    await begin(page);
    // First, or the backup that ExFin makes by itself may just come before it, and then none is due. While ExFin still
    // writes the first backup, the browser refuses.
    await expect(() =>
      page.evaluate(async () =>
        (await navigator.storage.getDirectory()).removeEntry('My backups', { recursive: true }),
      ),
    ).toPass({ timeout: 10_000 });
    await expect(page.getByText('Backing up…')).toHaveCount(0);
    await page.clock.setFixedTime(later(3));
    await addAccount(page, 'Cash', '7');
    await page.reload();
    await expect(page.getByText('The backup to your folder did not work.')).toBeVisible({ timeout: 10_000 });
    await page.locator('.banner').getByRole('button', { name: 'Backup', exact: true }).click();
    await page.getByRole('button', { name: 'Back up to folder' }).click();
    await expect(page.getByText('The backup folder can’t be found.')).toBeVisible();
    await page.getByRole('button', { name: 'Change folder' }).click();
    await expect.poll(() => inFolder(page)).toHaveLength(1);
  });
});

const connect = async (page: Page) => {
  await open(page, 'backup');
  await page.getByRole('button', { name: 'Set up Google Drive' }).click();
  await dlg(page).getByLabel('Client ID').fill('123-abc.apps.googleusercontent.com');
  await dlg(page).getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Connect Google Drive' }).click();
};
test.describe('Google Drive', () => {
  // On WebKit the offline worker hides requests from the stand-in, so these run without it.
  test.beforeEach(({ page }) =>
    page.addInitScript(() => {
      delete (Navigator.prototype as any).serviceWorker;
    }),
  );
  test('Google Drive: connect, back up, restore, rotate, disconnect', async ({ page }) => {
    const files = await fakeGoogle(page);
    await start(page);
    await restore(page, sample(20));
    await getWords(page);
    await connect(page);
    await expect(page.getByText('Connected as test@example.com')).toBeVisible();
    expect(page.url()).not.toContain('tok');
    // The first one is made by connecting.
    await expect(page.getByText(/Last backup/)).toBeVisible();
    expect(files).toHaveLength(1);
    for (let i = 1; i < 9; i++) {
      await page.getByRole('button', { name: 'Back up now' }).click();
      await expect.poll(() => files[0]?.id).toBe('f' + (i + 1));
      await expect(page.getByRole('button', { name: 'Back up now' })).toBeEnabled();
    }
    await expect.poll(() => files.length).toBe(7);
    await open(page, 'transactions');
    await page.getByRole('button', { name: /Dinner/ }).click();
    await dlg(page).getByRole('button', { name: 'Delete' }).click();
    await expect(page.locator('main')).toContainText('20 transactions');
    await open(page, 'backup');
    await page.getByRole('button', { name: 'Restore', exact: true }).first().click();
    await dlg(page).getByRole('button', { name: 'Replace and restore' }).click();
    await expect(dlg(page)).toBeHidden();
    await open(page, 'transactions');
    await expect(page.locator('main')).toContainText('21 transactions');
    await page.route('https://oauth2.googleapis.com/**', r =>
      r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' } }),
    );
    await open(page, 'backup');
    await page.getByRole('button', { name: 'Disconnect' }).click();
    await expect(page.getByRole('button', { name: 'Connect Google Drive' })).toBeVisible();
  });
  test('Google Drive: a late answer does not hide the newest backup', async ({ page }) => {
    const files = await fakeGoogle(page);
    await start(page);
    await getWords(page);
    await connect(page);
    await expect.poll(() => files.length).toBe(1);
    const del = page.getByRole('button', { name: /^Delete the backup of/ });
    await expect(del).toHaveCount(1);
    // The next answer to "which backups are there" takes long, and says what was true when it was asked.
    let late = false,
      came = false;
    await page.route(
      u => u.pathname === '/drive/v3/files',
      async r => {
        if (late || r.request().method() !== 'GET') return r.fallback();
        late = true;
        const body = JSON.stringify({ files: files.map(f => ({ ...f, body: undefined })) });
        await expect.poll(() => files.length).toBe(2);
        await page.waitForTimeout(1200);
        await r.fulfill({ headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body });
        came = true;
      },
    );
    await open(page, 'home');
    await open(page, 'backup');
    await expect.poll(() => late).toBe(true);
    await page.getByRole('button', { name: 'Back up now' }).click();
    await expect(del).toHaveCount(2);
    await expect.poll(() => came).toBe(true);
    await page.waitForTimeout(300);
    await expect(del).toHaveCount(2);
  });
  test('Google Drive: one backup can be deleted, also the last one', async ({ page }) => {
    const files = await fakeGoogle(page);
    await start(page);
    await restore(page, sample(20));
    await getWords(page);
    await connect(page);
    await expect.poll(() => files.length).toBe(1);
    await page.getByLabel('Back up automatically').selectOption('off');
    await page.getByRole('button', { name: 'Back up now' }).click();
    await expect.poll(() => files.map(f => f.id)).toEqual(['f2', 'f1']);
    const del = page.getByRole('button', { name: /^Delete the backup of/ });
    await expect(del).toHaveCount(2);
    if (process.env.SHOTS && test.info().project.name !== 'iphone-webkit') {
      await del.first().scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${process.env.SHOTS}/drive-${test.info().project.name}.png` });
    }
    await del.first().click();
    await dlg(page).getByRole('button', { name: 'Cancel' }).click();
    expect(files).toHaveLength(2);
    await del.first().click();
    await expect(dlg(page)).not.toContainText('only backup');
    await dlg(page).getByRole('button', { name: 'Delete backup' }).click();
    await expect.poll(() => files.map(f => f.id)).toEqual(['f1']);
    await expect(del).toHaveCount(1);
    await expect(page.getByText(/Last backup/)).toBeVisible();
    await del.click();
    await expect(dlg(page)).toContainText('It is your only backup in Google Drive.');
    await dlg(page).getByRole('button', { name: 'Delete backup' }).click();
    await expect(page.getByText('No backup yet.')).toBeVisible();
    expect(files).toHaveLength(0);
  });
  test('Google Drive: old unencrypted backups can be deleted; erasing disconnects', async ({ page }) => {
    const files = await fakeGoogle(page);
    for (const id of ['old1', 'old2']) {
      const body = backupFile(sample(3)).buffer;
      files.push({ id, name: id, size: String(body.length), createdTime: '2026-01-01T00:00:00Z', body });
    }
    await start(page);
    await restore(page, sample(20));
    await getWords(page);
    await connect(page);
    await expect(page.getByText(/, not encrypted/)).toHaveCount(2);
    // Connecting makes the first encrypted one. Until there is one, the old ones can't be deleted.
    await expect.poll(() => files.length).toBe(3);
    await page.getByRole('button', { name: 'Delete unencrypted' }).click();
    await dlg(page).getByRole('button', { name: 'Delete 2' }).click();
    await expect.poll(() => files.map(f => f.id)).toEqual(['f1']);
    expect(files[0].body.subarray(0, 6).toString()).toBe('EXFIN2');
    await expect(page.getByText(/, not encrypted/)).toHaveCount(0);
    await page.route('https://oauth2.googleapis.com/**', r =>
      r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' } }),
    );
    await open(page, 'settings');
    await page.getByRole('button', { name: 'Erase this device' }).click();
    // Erasing opens the page again. The one before shows the first page for a moment too, and takes no press with it.
    const again = page.waitForEvent('load');
    await dlg(page).getByRole('button', { name: 'Erase everything' }).click();
    await again;
    await page.getByRole('button', { name: 'Restore a backup' }).click();
    await expect(page.getByRole('button', { name: 'Set up Google Drive' })).toBeVisible();
    await open(page, 'security');
    await expect(page.getByRole('button', { name: 'Get my recovery words' })).toBeVisible();
    expect(files).toHaveLength(1);
  });
  test('Google Drive: signing in while app lock is on waits for the passphrase', async ({ page }) => {
    await fakeGoogle(page);
    await start(page);
    await getWords(page);
    await page.getByRole('button', { name: 'Turn on app lock' }).click();
    await dlg(page).getByLabel('New passphrase').fill('correct horse');
    await dlg(page).getByLabel('Type it again').fill('correct horse');
    await dlg(page).getByRole('button', { name: 'Turn on' }).click();
    await expect(dlg(page)).toBeHidden();
    await openAnew(page); // as when signing in at Google takes a while
    await connect(page);
    await expect(page.getByRole('heading', { name: 'ExFin is locked' })).toBeVisible();
    expect(page.url()).not.toContain('tok');
    await page.getByLabel('Passphrase').fill('correct horse');
    await page.getByRole('button', { name: 'Unlock' }).click();
    await expect(page.getByText('Connected as test@example.com')).toBeVisible();
  });
  test('Google Drive: refusal, full Drive, no connection', async ({ page }) => {
    const o = { deny: true, fail: false };
    await fakeGoogle(page, o);
    await start(page);
    await getWords(page);
    await connect(page);
    await expect(page.getByText('Google access was not granted.')).toBeVisible();
    o.deny = false;
    o.fail = true;
    await page.getByRole('button', { name: 'Connect Google Drive' }).click();
    await expect(page.getByText(/storage quota/)).toBeVisible();
    await expect(page.getByText('No backup yet.')).toBeVisible();
    await page.unroute('https://www.googleapis.com/**');
    await page.route('https://www.googleapis.com/**', r => r.abort());
    await page.getByRole('button', { name: 'Back up now' }).click();
    await expect(page.getByText('Could not reach Google Drive')).toBeVisible();
  });
});
