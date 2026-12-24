/**
 * Setting an account up, joining it from another device, and leaving it.
 * @module
 */
import { fromWords } from '../crypto/words';
import {
  lockFrom,
  moveToAccount,
  moveToNewKey,
  openText,
  pendingCount,
  proofOf,
  sealedLock,
  sealText,
  syncInfo,
  turnOnSync,
  type SealedLock,
} from '../data/outbox';
import { forgetSharing } from '../data/shared';
import { change, local } from '../data/store';
import { keysFromWords, lockState } from '../data/vault';
import { api, ServerError, type Me } from './api';
import { syncNow } from './engine';
import { finishNewKey } from './newkey';

/** Shown in the list of devices. Encrypted before it is sent. */
export function deviceName(ua = navigator.userAgent) {
  const os = /iPhone/.test(ua)
      ? 'iPhone'
      : /iPad/.test(ua)
        ? 'iPad'
        : /Android/.test(ua)
          ? 'Android'
          : /Mac/.test(ua)
            ? 'Mac'
            : /Windows/.test(ua)
              ? 'Windows'
              : /Linux/.test(ua)
                ? 'Linux'
                : 'this device',
    app = /Edg/.test(ua)
      ? 'Edge'
      : /Firefox|FxiOS/.test(ua)
        ? 'Firefox'
        : /Chrome|CriOS/.test(ua)
          ? 'Chrome'
          : /Safari/.test(ua)
            ? 'Safari'
            : 'Browser';
  return `${app} on ${os}`;
}
async function signedIn(me: Me, lock?: SealedLock) {
  const before = await local.get('user');
  if (before && before !== me.user) await change(forgetSharing, 'restore');
  await turnOnSync(me.user!);
  await change(w => {
    w.put('device', { id: 'user', value: me.user });
    w.put('device', { id: 'account', value: me.user });
    w.remove('device', 'expired', 'asked', 'askedAs');
    if (me.email) w.put('device', { id: 'email', value: me.email });
    if (lock) w.put('device', { id: 'sentLock', value: lock.box });
  });
  await syncNow();
}
/** The first device. Needs recovery words, which are what lets the next one in. */
export async function createAccount(me: Me) {
  const lock = await sealedLock();
  await api('POST', '/account', { lock, proof: await proofOf(), name: await sealText(deviceName()) });
  await signedIn(me, lock);
}
/** True if this device already has the account's key, so the words are not needed. */
export async function rejoin(me: Me): Promise<boolean> {
  try {
    await finishNewKey();
    await api('POST', '/account/join', { proof: await proofOf(), name: await sealText(deviceName()) });
  } catch (e) {
    if (e instanceof ServerError && e.status === 403) return false;
    throw e;
  }
  await signedIn(me);
  return true;
}
/** This device was in the account before, and its key has been changed since. */
export const wasMine = async (me: Me) => (await local.get('user')) === me.user;
/** The words are valid, but belong to another account. */
export class WrongForAccount extends Error {}
/** Another device. The page must start again afterwards, because the key has changed. */
export async function joinWithWords(me: Me, typed: string, keep: boolean) {
  if ((await lockState()).on)
    throw new Error('App lock is on. Turn it off in Security first. You can turn it on again straight afterwards.');
  const secret = await fromWords(typed),
    { lock } = await api<{ lock: SealedLock }>('GET', '/account');
  const { keys, locks } = await keysFromWords(secret, lockFrom(lock)).catch(() => {
    throw new WrongForAccount('These are not the recovery words for this account.');
  });
  await api('POST', '/account/join', { proof: await proofOf(keys), name: await sealText(deviceName(), keys) });
  if (me.email) await change(w => void w.put('device', { id: 'email', value: me.email }));
  // The same account with a new key: nothing to choose, everything here belongs to it.
  if (await wasMine(me)) await moveToNewKey(me.user!, keys, locks);
  else await moveToAccount(me.user!, keys, locks, keep);
}

/** A signed-in device. Its name was encrypted on that device. */
export interface Device {
  id: string;
  name: string;
  seen: number;
  here: boolean;
}
/** All devices signed in to the account, last used first. */
export async function devices(): Promise<Device[]> {
  const r = await api<{ devices: { id: string; name: string; seen: number }[]; here: string }>('GET', '/devices');
  return Promise.all(
    r.devices.map(async d => ({
      ...d,
      name: await openText(d.name).catch(() => 'Unknown device'),
      here: d.id === r.here,
    })),
  );
}
/** One sign-in to the account, from the last half year. */
export interface Login {
  id: string;
  name: string;
  at: number;
  /** Entered the recovery words, or had the key already. Without it, nothing could be read. */
  joined: boolean;
  /** When it was last used, if it is still signed in. */
  seen?: number;
  ended?: number;
  how?: 'out' | 'removed' | 'key' | 'again';
  here: boolean;
}
/** Every sign-in to the account, newest first. */
export async function logins(): Promise<Login[]> {
  type Row = { [K in keyof Login]: Login[K] | null };
  const r = await api<{ logins: Row[]; here: string }>('GET', '/logins');
  return Promise.all(
    r.logins.map(async l => ({
      id: l.id!,
      name: l.name ? await openText(l.name).catch(() => 'A device') : 'A device',
      at: l.at!,
      joined: !!l.joined,
      seen: l.seen ?? undefined,
      ended: l.ended ?? undefined,
      how: l.how ?? undefined,
      here: l.id === r.here,
    })),
  );
}
/** Signs another device out. It keeps the data it has. */
export const signOutDevice = (id: string) => api('DELETE', `/devices?id=${encodeURIComponent(id)}`);
/** Data stays on this device. It can sign in again later without the words. */
export async function signOut() {
  await api('POST', '/auth/signout').catch(e => {
    if (!(e instanceof ServerError && e.status === 401)) throw e;
  });
  await change(w => void w.remove('device', 'account'));
  await syncNow();
}
/** Deletes the account on the server. The data stays on the devices. */
export async function deleteAccount() {
  await api('DELETE', '/account');
  await change(w => {
    w.remove('device', 'account', 'email', 'sentLock');
    forgetSharing(w);
  }, 'restore');
  await syncNow();
}
/** Changes that exist only on this device. */
export const unsent = async () => ((await syncInfo()) ? pendingCount() : 0);
