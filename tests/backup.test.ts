import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { change, getData, local, put, records, remove } from '../src/data/store';
import { postOccurrence, receipt } from '../src/data/actions';
import {
  decode,
  dropUndo,
  encode,
  encodeNow,
  isProtected,
  Locked,
  NeedWords,
  restore,
  saveWords,
  snapshot,
  undoRestore,
} from '../src/backup/file';
import {
  backupDue,
  backupNow,
  download,
  finishSignIn,
  list,
  SignInNeeded,
  token,
  moveOldLink,
  setLink,
} from '../src/backup/drive';
import { newSecret, toWords } from '../src/crypto/words';
import { fresh, giveWords } from './vault';
import { data, tx } from './helpers';

const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
let words: string;
beforeEach(async () => {
  await fresh();
  const d = data();
  await change(w => {
    w.put('accounts', ...d.accounts);
    w.put('tags', ...d.tags);
    w.put('transactions', tx({ id: 'one', amount: 4321, description: 'Naïve café ☕' }));
    w.put('attachments', { id: 'f', name: 'r.png', mime: 'image/png' });
    w.putFile(receipt('f'), new Uint8Array([1, 2, 250]));
  });
  words = await giveWords();
});
afterEach(() => vi.unstubAllGlobals());

it('round-trips everything, attachments included', async () => {
  const file = await encodeNow();
  await change(w => {
    for (const t of ['transactions', 'accounts', 'attachments'] as const) w.clear(t);
    w.removeFile(receipt('f'));
  });
  await restore((await decode(file)).doc);
  expect(getData().transactions).toMatchObject([{ id: 'one', amount: 4321, description: 'Naïve café ☕' }]);
  expect(getData().accounts).toHaveLength(2);
  expect((await snapshot()).tables.attachments).toEqual([
    { id: 'f', name: 'r.png', mime: 'image/png', data: btoa('\x01\x02\xfa') },
  ]);
});
it('on another device, only the words it was made with open it', async () => {
  const file = await encodeNow();
  await fresh();
  await expect(decode(file)).rejects.toMatchObject({ what: 'words', message: '' });
  await expect(decode(file, (await toWords(newSecret())).join(' '))).rejects.toBeInstanceOf(Locked);
  await expect(decode(file, 'one two three')).rejects.toThrow('12 words');
  const opened = await decode(file, words.toUpperCase().replace(/ /g, '\n'));
  expect(opened.doc.tables.transactions).toHaveLength(1);
  // The new device can go on with the same words, and both files stay readable.
  await restore(opened.doc);
  await saveWords(opened.words!);
  const second = await encodeNow();
  await fresh();
  expect((await decode(second, words)).doc.tables.transactions).toHaveLength(1);
  expect((await decode(file, words)).doc.tables.transactions).toHaveLength(1);
});
it('after making new words, each backup opens with the words of its time', async () => {
  const before = await encodeNow(),
    now = await giveWords(),
    after = await encodeNow();
  await fresh();
  expect((await decode(before, words)).doc.tables.transactions).toHaveLength(1);
  expect((await decode(after, now)).doc.tables.transactions).toHaveLength(1);
  await expect(decode(before, now)).rejects.toBeInstanceOf(Locked);
  await expect(decode(after, words)).rejects.toBeInstanceOf(Locked);
});
it('never makes a backup that is not encrypted', async () => {
  const file = await encodeNow(),
    raw = Buffer.from(await file.arrayBuffer()).toString('latin1');
  expect(raw.startsWith('EXFIN2')).toBe(true);
  for (const s of ['Checking', 'transactions', '4321', ...words.split(' ').filter(w => w.length > 5)])
    expect(raw).not.toContain(s);
  expect(await isProtected(file)).toBe(true);
  await fresh();
  await expect(encodeNow()).rejects.toBeInstanceOf(NeedWords);
});
it('notices any change to the file, anywhere', async () => {
  const bytes = new Uint8Array(await (await encodeNow()).arrayBuffer());
  for (let i = 0; i < bytes.length; i += Math.ceil(bytes.length / 60)) {
    const bad = bytes.slice();
    bad[i] ^= 1;
    await expect(decode(new Blob([bad])), `byte ${i}`).rejects.toThrow();
    await expect(decode(new Blob([bad]), words), `byte ${i}`).rejects.toThrow();
  }
});
it('still opens backups from version 1, plain or with a passphrase', async () => {
  // Written out here as version 1 did, not with the app's own code.
  const body = new Uint8Array(
      await new Response(
        new Blob([JSON.stringify(await snapshot())]).stream().pipeThrough(new CompressionStream('gzip')),
      ).arrayBuffer(),
    ),
    magic = new TextEncoder().encode('EXFIN1'),
    salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12)),
    raw = await crypto.subtle.importKey('raw', new TextEncoder().encode('correct horse'), 'PBKDF2', false, [
      'deriveKey',
    ]),
    key = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600_000 },
      raw,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt'],
    ),
    plain = new Blob([magic, new Uint8Array([0]), body]),
    locked = new Blob([
      magic,
      new Uint8Array([1]),
      salt,
      iv,
      await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: magic }, key, body),
    ]);
  expect((await decode(plain)).doc.tables.transactions).toHaveLength(1);
  expect(await isProtected(plain)).toBe(false);
  expect(await isProtected(locked)).toBe(true);
  await expect(decode(locked)).rejects.toMatchObject({ what: 'passphrase' });
  await expect(decode(locked, 'wrong')).rejects.toMatchObject({ what: 'passphrase' });
  expect((await decode(locked, 'correct horse')).doc.tables.transactions).toHaveLength(1);
});
it('a restore can be undone, receipts included', async () => {
  const doc = await snapshot();
  doc.tables.transactions = [tx({ id: 'two' })];
  doc.tables.attachments = [];
  await restore(doc, true);
  expect(getData().transactions.map(t => t.id)).toEqual(['two']);
  expect(getData().device.undo).toBeTruthy();
  await undoRestore();
  expect(getData().transactions.map(t => t.id)).toEqual(['one']);
  expect((await snapshot()).tables.attachments[0].data).toBe(btoa('\x01\x02\xfa'));
  expect(getData().device.undo).toBeUndefined();
  await restore(doc, true);
  await dropUndo();
  await expect(undoRestore()).rejects.toThrow('no longer here');
});
it('a damaged or foreign file never touches current data', async () => {
  const file = await encode(await snapshot());
  await expect(decode(file.slice(0, file.size - 40))).rejects.toThrow('damaged');
  await expect(decode(new Blob(['hello there']))).rejects.toThrow('not an ExFin');
  const bad = await snapshot();
  delete (bad.tables as any).budgets;
  await expect(restore(bad)).rejects.toThrow('incomplete');
  expect(getData().transactions).toHaveLength(1);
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
const link = () => records('drive')[0];
const connect = () => local.set('token', { value: 'tok', expires: Date.now() + 36e5 });

it('uploads to the app folder, restores from it, and keeps the newest seven', async () => {
  await connect();
  const { files } = fakeDrive();
  for (let i = 0; i < 9; i++) await backupNow();
  expect(files).toHaveLength(7);
  expect(files[0].id).toBe('f8');
  await remove('transactions', 'one');
  await restore((await decode(await download((await list())[0].id))).doc);
  expect(getData().transactions).toHaveLength(1);
});
it('a failed upload deletes nothing and is not recorded as a backup', async () => {
  await connect();
  const { seen } = fakeDrive({ failUpload: true });
  await expect(backupNow()).rejects.toThrow('quota');
  expect(seen.some(s => s.startsWith('DELETE'))).toBe(false);
  expect(link()?.last).toBeUndefined();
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
it('renews Google access by itself, once for several requests, and stops when Google has ended it', async () => {
  await local.set('token', { value: 'old', expires: Date.now() - 1 });
  await setLink({ refresh: 'lasting' });
  let asked = 0,
    status = 200;
  vi.stubGlobal('fetch', async (u: string, i: any) => {
    expect(u).toBe('/api/auth/drive/renew');
    expect(JSON.parse(i.body)).toEqual({ refresh: 'lasting' });
    asked++;
    return Response.json(status === 200 ? { value: 'new', seconds: 3599 } : { error: 'x' }, { status });
  });
  expect(await Promise.all([token(), token(), token()])).toEqual(['new', 'new', 'new']);
  expect(asked).toBe(1);
  expect(await token()).toBe('new');
  expect(asked).toBe(1);
  // Trouble on the way is not the end of the access.
  await local.set('token', { value: 'old', expires: 1 });
  status = 502;
  await expect(token()).rejects.toThrow();
  expect(link()?.refresh).toBe('lasting');
  status = 410;
  expect(await token()).toBeNull();
  expect(link()).toMatchObject({ on: true });
  expect(link()?.refresh).toBeUndefined();
});
it('connecting through the server turns on daily backups, and keeps a choice already made', async () => {
  vi.stubGlobal('fetch', async (u: string, i: any) => {
    expect([u, i.body]).toEqual(['/api/auth/drive', '{"code":"c1"}']);
    return Response.json({ value: 'tok', seconds: 3599, scope: SCOPE, refresh: 'lasting' });
  });
  // A link made by someone else: this device did not start it.
  expect((await finishSignIn('#drive_code=c1'))?.error).toBeTruthy();
  expect(link()).toBeUndefined();
  await local.set('oauth', { next: 'connect', at: Date.now() });
  expect(await finishSignIn('#drive_code=c1')).toEqual({ next: 'connect' });
  expect(link()).toMatchObject({ on: true, refresh: 'lasting', frequency: 'daily' });
  expect(JSON.stringify(await snapshot())).not.toContain('lasting');
  await setLink({ frequency: 'off' });
  await local.set('oauth', { next: 'connect', at: Date.now() });
  await finishSignIn('#drive_code=c1');
  expect(link()?.frequency).toBe('off');
});
it('knows when a backup is due', async () => {
  await local.set('changedAt', Date.now());
  expect(await backupDue()).toBe(false);
  await setLink({ frequency: 'off' });
  expect(await backupDue()).toBe(false);
  await setLink({ frequency: 'daily' });
  expect(await backupDue()).toBe(true);
  await setLink({ last: { at: Date.now() - 2 * 864e5, size: 1 } });
  expect(await backupDue()).toBe(true);
  await setLink({ last: { at: Date.now() + 1, size: 1 } });
  expect(await backupDue()).toBe(false);
  await setLink({ on: false, last: undefined });
  expect(await backupDue()).toBe(false);
});
it('a connection from before it belonged to the account is taken over once', async () => {
  const last = { at: 5, size: 6 };
  await change(w => {
    for (const [id, value] of Object.entries({
      driveConnected: true,
      driveRefresh: 'old',
      driveEmail: 'me@example.com',
      frequency: 'weekly',
      lastBackup: last,
    }))
      w.put('device', { id, value });
  });
  await moveOldLink();
  const now = { id: 'main', on: true, refresh: 'old', email: 'me@example.com', frequency: 'weekly', last };
  expect(link()).toEqual(now);
  for (const k of ['driveConnected', 'driveRefresh', 'driveEmail', 'frequency', 'lastBackup'])
    expect(await local.get(k)).toBeUndefined();
  await moveOldLink();
  expect(link()).toEqual(now);
});
it('posts a repeating transaction once', async () => {
  await put('recurring', { id: 'r', template: tx({}), freq: 'month', startDate: '2026-01-01', autoAdd: true });
  await Promise.all([postOccurrence('r', '2026-01-01', true), postOccurrence('r', '2026-01-01', true)]);
  expect(records('transactions').filter(t => t.recurringId === 'r' && t.date === '2026-01-01')).toHaveLength(1);
});
