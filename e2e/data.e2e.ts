import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  getWords,
  takeWords,
  addAccount,
  backupFile,
  dlg,
  download,
  expect,
  open,
  restore,
  sample,
  start,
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

/** Stands in for Google: sign-in redirect, resumable upload, list, download, delete. */
async function fakeGoogle(page: Page, o: { deny?: boolean; fail?: boolean } = {}) {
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
    for (let i = 0; i < 9; i++) {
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
    await expect(page.getByRole('button', { name: 'Delete unencrypted' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Back up now' }).click();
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
    await dlg(page).getByRole('button', { name: 'Erase everything' }).click();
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
    await page.getByRole('button', { name: 'Back up now' }).click();
    await expect(page.getByText(/storage quota/)).toBeVisible();
    await expect(page.getByText('No backup yet.')).toBeVisible();
    await page.unroute('https://www.googleapis.com/**');
    await page.route('https://www.googleapis.com/**', r => r.abort());
    await page.getByRole('button', { name: 'Back up now' }).click();
    await expect(page.getByText('Could not reach Google Drive')).toBeVisible();
  });
});
