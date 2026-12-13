import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { db, local, postOccurrence } from '../src/lib/db';
import { decode, deriveKey, encode, NeedPassphrase, restore, snapshot } from '../src/lib/backup';
import { backupDue, backupNow, download, finishSignIn, list, SignInNeeded } from '../src/lib/drive';
import { data, tx } from './helpers';

const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
async function seed() {
  const d = data();
  await db.accounts.bulkPut(d.accounts);
  await db.tags.bulkPut(d.tags);
  await db.settings.put(d.settings);
  await db.transactions.put(tx({ id: 'one', amount: 4321, description: 'Naïve café ☕' }));
  await db.attachments.put({
    id: 'f',
    name: 'r.png',
    mime: 'image/png',
    blob: new Blob([new Uint8Array([1, 2, 250])], { type: 'image/png' }),
  });
}
beforeEach(async () => {
  await Promise.all(db.tables.map(t => t.clear()));
  await seed();
});
afterEach(() => vi.unstubAllGlobals());

it('round-trips everything, attachments included', async () => {
  const file = await encode(await snapshot());
  await db.transactions.clear();
  await db.accounts.clear();
  await db.attachments.clear();
  await restore(await decode(file));
  expect(await db.transactions.get('one')).toMatchObject({ amount: 4321, description: 'Naïve café ☕' });
  expect(await db.accounts.count()).toBe(2);
  expect((await snapshot()).tables.attachments[0].data).toBe(btoa('\x01\x02\xfa'));
});
it('encrypts, and refuses a wrong or missing passphrase', async () => {
  const file = await encode(await snapshot(), await deriveKey('correct horse'));
  await expect(decode(file)).rejects.toBeInstanceOf(NeedPassphrase);
  await expect(decode(file, 'wrong')).rejects.toBeInstanceOf(NeedPassphrase);
  expect((await decode(file, 'correct horse')).tables.transactions).toHaveLength(1);
});
it('a damaged or foreign file never touches current data', async () => {
  const file = await encode(await snapshot());
  await expect(decode(file.slice(0, file.size - 40))).rejects.toThrow('damaged');
  await expect(decode(new Blob(['hello there']))).rejects.toThrow('not an ExFin');
  const bad = await snapshot();
  delete (bad.tables as any).budgets;
  await expect(restore(bad)).rejects.toThrow('incomplete');
  expect(await db.transactions.count()).toBe(1);
});
it('device-only values stay out of backups', async () => {
  await local.set('token', { value: 'secret-token', expires: 1 });
  expect(JSON.stringify(await snapshot())).not.toContain('secret-token');
});

/** Minimal stand-in for the Drive REST API. */
function fakeDrive(opts: { failUpload?: boolean } = {}) {
  const files: { id: string; name: string; createdTime: string; body?: Blob; size?: string }[] = [];
  const seen: string[] = [];
  let pending = '',
    made = 0;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    seen.push(`${init.method ?? 'GET'} ${url}`);
    expect((init.headers as any).Authorization).toBe('Bearer tok');
    if (url.includes('uploadType=resumable')) {
      const m = JSON.parse(init.body as string);
      expect(m.parents).toEqual(['appDataFolder']);
      pending = m.name;
      return new Response(null, { headers: { Location: 'https://upload.test/1' } });
    }
    if (url === 'https://upload.test/1') {
      if (opts.failUpload) return new Response('{"error":{"message":"quota"}}', { status: 403 });
      const f = {
        id: `f${made++}`,
        name: pending,
        createdTime: String(made).padStart(3, '0'),
        body: new Blob([init.body as ArrayBuffer]),
        size: String((init.body as ArrayBuffer).byteLength),
      };
      files.unshift(f);
      return Response.json({ id: f.id, size: f.size });
    }
    if (init.method === 'DELETE') {
      files.splice(
        files.findIndex(f => url.endsWith(f.id)),
        1,
      );
      return new Response(null, { status: 204 });
    }
    if (url.includes('alt=media')) return new Response(files.find(f => url.includes(f.id))!.body);
    return Response.json({ files });
  });
  return { files, seen };
}
const connect = () => local.set('token', { value: 'tok', expires: Date.now() + 36e5 });

it('uploads to the app folder, restores from it, and keeps the newest seven', async () => {
  await connect();
  const { files } = fakeDrive();
  for (let i = 0; i < 9; i++) await backupNow();
  expect(files).toHaveLength(7);
  expect(files[0].id).toBe('f8');
  await db.transactions.clear();
  await restore(await decode(await download((await list())[0].id)));
  expect(await db.transactions.count()).toBe(1);
});
it('a failed upload deletes nothing and is not recorded as a backup', async () => {
  await connect();
  const { seen } = fakeDrive({ failUpload: true });
  await expect(backupNow()).rejects.toThrow('quota');
  expect(seen.some(s => s.startsWith('DELETE'))).toBe(false);
  expect(await local.get('lastBackup')).toBeUndefined();
});
it('asks for sign-in when access has expired', async () => {
  await local.set('token', { value: 'tok', expires: Date.now() - 1 });
  await expect(backupNow()).rejects.toBeInstanceOf(SignInNeeded);
});
it('accepts only the sign-in it started', async () => {
  const back = (state: string, scope = SCOPE) =>
    '#' + new URLSearchParams({ state, access_token: 'abc', expires_in: '3599', scope });
  expect(await finishSignIn('#/accounts')).toBeNull();
  expect((await finishSignIn(back('forged')))?.error).toBeTruthy();
  expect(await local.get('token')).toBeUndefined();
  await local.set('oauth', { state: 's1', next: 'backup', at: Date.now() });
  expect(await finishSignIn(back('s1'))).toEqual({ next: 'backup' });
  await local.set('oauth', { state: 's2', next: 'backup', at: Date.now() });
  expect((await finishSignIn(back('s2', 'email')))?.error).toBeTruthy();
});
it('knows when a backup is due', async () => {
  await local.set('driveConnected', true);
  await local.set('changedAt', Date.now());
  expect(await backupDue()).toBe(false);
  await local.set('frequency', 'daily');
  expect(await backupDue()).toBe(true);
  await local.set('lastBackup', { at: Date.now() - 2 * 864e5 });
  expect(await backupDue()).toBe(true);
  await local.set('lastBackup', { at: Date.now() + 1 });
  expect(await backupDue()).toBe(false);
});
it('posts a repeating transaction once', async () => {
  await db.recurring.put({ id: 'r', template: tx({}), freq: 'month', startDate: '2026-01-01', autoAdd: true });
  await Promise.all([postOccurrence('r', '2026-01-01', true), postOccurrence('r', '2026-01-01', true)]);
  expect(
    await db.transactions
      .where('date')
      .equals('2026-01-01')
      .filter(t => t.recurringId === 'r')
      .count(),
  ).toBe(1);
});
