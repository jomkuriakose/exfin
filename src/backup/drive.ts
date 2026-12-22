import { erase, local } from '../data/store';
import { api, ServerError, whoAmI } from '../sync/api';
import { encodeNow, isProtected } from './file';

/** drive.appdata reaches only ExFin's own hidden folder, never the person's other files. */
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const API = 'https://www.googleapis.com/drive/v3',
  UP = 'https://www.googleapis.com/upload/drive/v3';
const PREFIX = 'exfin-backup-',
  KEEP = 7;
export interface Token {
  value: string;
  expires: number;
}
export interface DriveFile {
  id: string;
  name: string;
  size?: string;
  createdTime: string;
}
export type Frequency = 'off' | 'daily' | 'weekly' | 'monthly';
export class SignInNeeded extends Error {
  constructor() {
    super('Google access has expired. Connect again to continue.');
  }
}

/** `device` is the store's values for this device. */
export const clientIdNow = (device: Record<string, any>): string =>
  device.clientId || import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
export const clientId = async () => clientIdNow({ clientId: await local.get<string>('clientId') });
export const redirectUri = () => new URL('./', location.origin + location.pathname).href;
const fresh = (t?: Token) => (t && t.expires > Date.now() + 60_000 ? t.value : null);
/** Whether Drive can be used without sending the person to Google. */
export const connected = (device: Record<string, any>) => !!device.driveRefresh || !!fresh(device.token);
/** Drive was connected, but Google no longer lets ExFin in. Nothing is backed up until the person connects again. */
export const ended = (device: Record<string, any>) => !!device.driveConnected && !connected(device);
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
    refresh = await local.get<string>('driveRefresh');
  if (now || !refresh) return now;
  return (renewing ??= (async () => {
    try {
      const a = await api<Access>('POST', '/auth/drive/renew', { refresh });
      // Disconnected or erased meanwhile: leave nothing behind.
      if ((await local.get('driveRefresh')) !== refresh) return null;
      await keep(a);
      return a.value;
    } catch (e) {
      if (!(e instanceof ServerError && e.status === 410)) throw e;
      await local.del('driveRefresh', 'token');
      return null;
    }
  })().finally(() => {
    renewing = null;
  }));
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
  const email = await local.get<string>('driveEmail');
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
  if (got.refresh) await local.set('driveRefresh', got.refresh);
  await local.set('driveConnected', true);
  // Connecting is for keeping backups, so they start by themselves. The Backup page can turn them off.
  if (!(await local.get('frequency'))) await local.set('frequency', 'daily');
  return { next: saved.next };
}
async function call(url: string, init: RequestInit = {}, again = true): Promise<Response> {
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
    if (again && (await local.get('driveRefresh'))) return call(url, init, false);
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
export async function account(): Promise<string> {
  const j = await (await call(`${API}/about?fields=user(emailAddress)`)).json();
  return j.user?.emailAddress ?? '';
}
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
export const download = async (id: string) => (await call(`${API}/files/${encodeURIComponent(id)}?alt=media`)).blob();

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
export function surplus(files: DriveFile[], newest: number): DriveFile[] {
  const old = files.slice(KEEP),
    size = (f: DriveFile) => Number(f.size ?? 0);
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
export const remove = async (ids: string[]) => {
  for (const id of ids) await call(`${API}/files/${encodeURIComponent(id)}`, { method: 'DELETE' });
};
let running: Promise<void> | null = null;
export function backupNow(): Promise<void> {
  return (running ??= (async () => {
    const startedAt = Date.now(),
      blob = await encodeNow();
    const made = await upload(blob);
    if (Number(made.size) !== blob.size) throw new Error('The backup did not upload completely. Try again.');
    await local.set('lastBackup', { at: startedAt, size: blob.size });
    // Older copies go only after the new one is confirmed. A failed cleanup does not fail the backup.
    for (const f of surplus(await list().catch(() => []), blob.size))
      await call(`${API}/files/${f.id}`, { method: 'DELETE' }).catch(() => {});
  })().finally(() => {
    running = null;
  }));
}
export async function backupDue(): Promise<boolean> {
  const f = (await local.get<Frequency>('frequency')) ?? 'off';
  if (f === 'off' || !(await local.get('driveConnected'))) return false;
  const last = (await local.get<{ at: number }>('lastBackup'))?.at ?? 0;
  if (((await local.get<number>('changedAt')) ?? 0) <= last) return false;
  return Date.now() - last > { daily: 1, weekly: 7, monthly: 30 }[f] * 864e5;
}
const revoke = async (t: string | null) => {
  if (t)
    await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: t }),
    }).catch(() => {});
};
/** Giving up the lasting access gives up the hourly one too. */
const held = async () => (await local.get<string>('driveRefresh')) ?? fresh(await local.get<Token>('token'));
/** Clears this device completely: data, keys, Google connection, automatic backup. Drive is not touched. */
export async function eraseDevice() {
  const t = await held();
  await erase();
  void revoke(t); // the data is already gone, so don't wait for the connection
}
export async function disconnect() {
  await revoke(await held());
  await local.del('token', 'driveRefresh', 'driveConnected', 'driveEmail', 'frequency');
}
