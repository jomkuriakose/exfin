/**
 * Backups in the person's own Google Drive: permission, upload, list and clearing out. The files are made in file.ts.
 * @module
 */
import type { BackupFrequency, DriveLink } from '../lib/types';
import { change, erase, getData, local, records, type Snapshot } from '../data/store';
import { Offline, api, ServerError, whoAmI } from '../sync/api';
import { CHOSE_OFFLINE, network } from '../data/network';
import { currentSync, syncNow } from '../sync/engine';
import { stopNews } from '../sync/push';
import { encodeNow, isProtected } from './file';
import { revoke } from './google';

/** drive.appdata reaches only ExFin's own hidden folder, never the person's other files. */
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const API = 'https://www.googleapis.com/drive/v3',
  UP = 'https://www.googleapis.com/upload/drive/v3';
const PREFIX = 'exfin-backup-',
  KEEP = 7;
/** An hour of access to Drive. */
export interface Token {
  value: string;
  expires: number;
}
/** A backup in Drive. */
export interface DriveFile {
  id: string;
  name: string;
  size?: string;
  createdTime: string;
}
/** Google access has ended. Only the person can give it again. */
export class SignInNeeded extends Error {
  constructor() {
    super('Google access has expired. Connect again to continue.');
  }
}

/** `device` is the store's values for this device. */
export const clientIdNow = (device: Record<string, any>): string =>
  device.clientId || import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
/** The Google ID in use on this device, as {@link clientIdNow}. */
export const clientId = async () => clientIdNow({ clientId: await local.get<string>('clientId') });
/** Where Google sends the person back to, when they use their own Google ID. */
export const redirectUri = () => new URL('./', location.origin + location.pathname).href;
const fresh = (t?: Token) => (t && t.expires > Date.now() + 60_000 ? t.value : null);
/** The connection, shared by all of the person's devices. */
const link = (): DriveLink | undefined => records('drive')[0];
/** Changes part of the connection, on every device. */
export const setLink = (patch: Partial<DriveLink>) =>
  change(w =>
    w.put('drive', { id: 'main', on: true, frequency: 'daily', ...w.get('drive', 'main'), ...patch } as DriveLink),
  );
/** Whether Drive can be used without sending the person to Google. */
export const connected = (d: Snapshot) => !!d.drive?.on && (!!d.drive.refresh || !!fresh(d.device.token));
/** Drive was connected, but Google no longer lets ExFin in. Nothing is backed up until the person connects again. */
export const ended = (d: Snapshot) => !!d.drive?.on && !connected(d);

const OLD = ['driveConnected', 'driveRefresh', 'driveEmail', 'driveAsked', 'frequency', 'lastBackup'];
/**
 * Until 22 December 2026 each device had its own connection. This one becomes the account's, unless another device
 * was first. One that Google has ended is not worth passing on: it could replace a working one.
 */
export const moveOldLink = () =>
  change(w => {
    const old = Object.fromEntries(OLD.map(k => [k, w.get('device', k)?.value as any]));
    if (OLD.every(k => old[k] === undefined)) return;
    if (!w.get('drive', 'main') && old.driveConnected && (old.driveRefresh || !w.get('device', 'account')))
      w.put('drive', {
        id: 'main',
        on: true,
        refresh: old.driveRefresh,
        email: old.driveEmail,
        frequency: old.frequency ?? 'off',
        last: old.lastBackup,
      });
    w.remove('device', ...OLD);
  }, 'sync');
interface Access {
  value: string;
  seconds: number;
}
const keep = (a: Access) =>
  local.set('token', { value: a.value, expires: Date.now() + a.seconds * 1000 } satisfies Token);
let renewing: Promise<string | null> | null = null;
/** Access to Drive. It lasts an hour, so it is renewed when needed. Null: the person has to connect again. */
export async function token(): Promise<string | null> {
  const now = fresh(await local.get<Token>('token')),
    refresh = link()?.refresh;
  if (now || !refresh) return now;
  return (renewing ??= renew(refresh).finally(() => {
    renewing = null;
  }));
}
/** @param refresh the lasting key to use. @param again whether to look for a newer one if Google refuses it. */
async function renew(refresh: string, again = true): Promise<string | null> {
  try {
    const a = await api<Access>('POST', '/auth/drive/renew', { refresh });
    // Disconnected or erased meanwhile: leave nothing behind.
    if (link()?.refresh !== refresh) return null;
    await keep(a);
    return a.value;
  } catch (e) {
    if (!(e instanceof ServerError && e.status === 410)) throw e;
    // Another device may have connected again since.
    if (again) await syncNow();
    const newer = link()?.refresh;
    if (again && newer && newer !== refresh) return renew(newer, false);
    await change(w => {
      const d = w.get('drive', 'main');
      if (d?.refresh === refresh) w.put('drive', { ...d, refresh: undefined });
      w.remove('device', 'token');
    });
    return null;
  }
}
/**
 * Full-page redirect rather than a popup: popups fail inside installed iPhone web apps.
 * With ExFin's server there is nothing to set up. Without it, the person's own client ID is used.
 */
export async function signIn(next: 'connect' | 'backup') {
  if (!(await clientId())) {
    if (!(await whoAmI()).ready) throw new Error('Google Drive is not set up at this address.');
    await local.set('oauth', { next, at: Date.now() });
    return location.assign('/api/auth/drive');
  }
  const state = crypto.randomUUID();
  await local.set('oauth', { state, next, at: Date.now() });
  const email = link()?.email;
  location.assign(
    'https://accounts.google.com/o/oauth2/v2/auth?' +
      new URLSearchParams({
        client_id: await clientId(),
        redirect_uri: redirectUri(),
        response_type: 'token',
        scope: SCOPE,
        state,
        ...(email && { login_hint: email }),
      }),
  );
}
/** Call at startup. Handles the return trip from Google, if that is what this page load is. */
export async function finishSignIn(hash: string): Promise<{ next?: string; error?: string } | null> {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  if (!p.has('drive_code') && !p.has('access_token') && !p.has('error')) return null;
  const saved = await local.get<{ state?: string; next: string; at: number }>('oauth');
  await local.del('oauth');
  if (!saved || saved.state !== (p.get('state') ?? undefined) || Date.now() - saved.at > 15 * 60_000)
    return { error: 'That Google sign-in could not be verified. Try again.' };
  if (p.has('error'))
    return {
      error:
        p.get('error') === 'access_denied'
          ? 'Google access was not granted.'
          : `Google sign-in failed (${p.get('error')}).`,
    };
  let got: Access & { scope: string; refresh?: string };
  if (p.has('drive_code'))
    try {
      got = await api('POST', '/auth/drive', { code: p.get('drive_code') });
    } catch (e) {
      return { error: (e as Error).message };
    }
  else
    got = {
      value: p.get('access_token')!,
      seconds: Number(p.get('expires_in') || 0),
      scope: p.get('scope') ?? '',
    };
  if (!got.scope.split(' ').includes(SCOPE))
    return { error: 'ExFin needs the Drive app-data permission to save backups.' };
  await keep(got);
  // Connecting is for keeping backups, so they start by themselves. The Backup page can turn them off.
  await setLink({
    on: true,
    ...(got.refresh && { refresh: got.refresh }),
    ...(!link()?.on && { frequency: 'daily', email: undefined }),
  });
  return { next: saved.next };
}
async function call(url: string, init: RequestInit = {}, again = true): Promise<Response> {
  if (network() === 'offline') throw new Offline(CHOSE_OFFLINE);
  const t = await token();
  if (!t) throw new SignInNeeded();
  let r: Response;
  try {
    r = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${t}` } });
  } catch {
    throw new Error('Could not reach Google Drive. Check your connection.');
  }
  if (r.status === 401) {
    await local.del('token');
    if (again && link()?.refresh) return call(url, init, false);
    throw new SignInNeeded();
  }
  if (!r.ok) {
    const reason = await r.json().then(
      j => j?.error?.message as string,
      () => '',
    );
    throw new Error(`Google Drive refused the request: ${reason || r.status}`);
  }
  return r;
}
/** The email address of the Drive that is connected. */
export async function account(): Promise<string> {
  const j = await (await call(`${API}/about?fields=user(emailAddress)`)).json();
  return j.user?.emailAddress ?? '';
}
/** The backups in Drive, newest first. */
export async function list(): Promise<DriveFile[]> {
  const q = new URLSearchParams({
    spaces: 'appDataFolder',
    orderBy: 'createdTime desc',
    pageSize: '100',
    fields: 'files(id,name,size,createdTime)',
    q: `name contains '${PREFIX}' and trashed = false`,
  });
  return (await (await call(`${API}/files?${q}`)).json()).files ?? [];
}
/** Fetches a backup. */
export const download = async (id: string) => (await call(`${API}/files/${encodeURIComponent(id)}?alt=media`)).blob();

/** Sends a backup to ExFin's hidden folder. */
export async function upload(blob: Blob): Promise<DriveFile> {
  const name = `${PREFIX}${new Date().toISOString().replace(/[:.]/g, '-')}.exfin`;
  const start = await call(`${UP}/files?uploadType=resumable&fields=id,name,size,createdTime`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': 'application/octet-stream' },
    body: JSON.stringify({ name, parents: ['appDataFolder'] }),
  });
  const to = start.headers.get('Location');
  if (!to) throw new Error('Google Drive did not start the upload. Try again.');
  return (await call(to, { method: 'PUT', body: await blob.arrayBuffer() })).json();
}
/**
 * Copies beyond the newest seven. If the data suddenly shrank (a fresh start, a wiped phone), the largest
 * older copy is probably the good one, so it stays too.
 */
export function surplus<T extends { size?: string | number }>(files: T[], newest: number): T[] {
  const old = files.slice(KEEP),
    size = (f: T) => Number(f.size ?? 0);
  const biggest = [...old].sort((a, b) => size(b) - size(a))[0];
  return old.filter(
    f => f !== biggest || size(f) <= newest * 2 || files.slice(0, KEEP).some(k => size(k) >= size(f) / 2),
  );
}
/** Which of these backups anyone could open. Reads only the first bytes of each. */
export async function unprotected(files: DriveFile[]): Promise<string[]> {
  const open = await Promise.all(
    files.map(async f => {
      try {
        return (
          (await isProtected(
            await (
              await call(`${API}/files/${encodeURIComponent(f.id)}?alt=media`, { headers: { Range: 'bytes=0-6' } })
            ).blob(),
          )) === false
        );
      } catch {
        return false;
      } // just rotated out, or no connection: say nothing about this one
    }),
  );
  return files.filter((_, i) => open[i]).map(f => f.id);
}
/** Deletes backups. */
export const remove = async (ids: string[]) => {
  for (const id of ids) await call(`${API}/files/${encodeURIComponent(id)}`, { method: 'DELETE' });
};
/**
 * Deletes one backup the person chose. If it was the latest, the one before it counts as the latest from now on, so
 * that ExFin never speaks of a backup that is gone, and makes a new one when it is due.
 */
export async function removeOne(id: string) {
  const before = await list();
  await remove([id]);
  if (before[0]?.id !== id) return;
  const next = before[1];
  await setLink({ last: next && { at: Date.parse(next.createdTime), size: Number(next.size ?? 0) } });
}
/** Brings this device in step with the account first, so that a backup never leaves out what is on the others. */
export async function haveEverything() {
  if (!(await local.get('account'))) return;
  await syncNow();
  if (currentSync().is !== 'done' && !(await local.get('complete')))
    throw new Error('This device does not have all of your data yet. The backup can be made once it does.');
}
let running: Promise<void> | null = null;
/** Makes a backup now. Asked for twice at once, it still makes one. */
export function backupNow(): Promise<void> {
  return (running ??= (async () => {
    await haveEverything();
    const startedAt = Date.now(),
      blob = await encodeNow();
    const made = await upload(blob);
    if (Number(made.size) !== blob.size) throw new Error('The backup did not upload completely. Try again.');
    await setLink({ last: { at: startedAt, size: blob.size } });
    // Older copies go only after the new one is confirmed. A failed cleanup does not fail the backup.
    for (const f of surplus(await list().catch(() => []), blob.size))
      await call(`${API}/files/${f.id}`, { method: 'DELETE' }).catch(() => {});
  })().finally(() => {
    running = null;
  }));
}
/** How many days lie between two backups. */
export const DAYS: Record<BackupFrequency, number> = { off: Infinity, daily: 1, weekly: 7, monthly: 30 };
/** Whether something changed since the last backup, and that one is old enough. */
export async function backupDue(): Promise<boolean> {
  const l = link();
  if (!l?.on || l.frequency === 'off') return false;
  const last = l.last?.at ?? 0;
  if (((await local.get<number>('changedAt')) ?? 0) <= last) return false;
  return Date.now() - last > DAYS[l.frequency] * 864e5;
}
/** For the check that runs by itself. Another device may just have made the backup, so it asks the account first. */
export async function backupDueNow(): Promise<boolean> {
  if (!(await backupDue())) return false;
  if (await local.get('account')) await syncNow();
  return backupDue();
}
const held = async () => link()?.refresh ?? fresh(await local.get<Token>('token'));
/** Clears this device completely: data, keys, and its part in the account. Drive is not touched. */
export async function eraseDevice() {
  // The other devices of the account go on using the same access.
  const key = (await local.get('user')) ? null : await held();
  if (getData().device.news) await stopNews().catch(() => {});
  await erase();
  void revoke(key); // the data is already gone, so don't wait for the connection
}
/** Ends backups to Drive for the whole account. */
export async function disconnect() {
  await revoke(await held());
  await change(w => {
    w.put('drive', { id: 'main', on: false, frequency: 'daily' });
    w.remove('device', 'token');
  });
}
