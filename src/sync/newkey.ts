/**
 * A new account key, for when a device was lost: what it knows then opens nothing that comes later.
 * @module
 */
import { moveToNewKey, newKeyDone, proofOf, sealedLock, sealText, syncInfo } from '../data/outbox';
import { receipt } from '../data/actions';
import { newSelf } from '../data/shared';
import { local, readFile, records } from '../data/store';
import { lockState, newAccountKey } from '../data/vault';
import { revoke } from '../backup/google';
import type { Bytes } from '../crypto/box';
import { api, ServerError } from './api';
import { alone, currentSync, syncNow } from './engine';
import { deviceName } from './account';

/**
 * Changes this device first, then the server. If it stops in between, the next sync finishes it; until then the
 * server still has the old copy, and this device has everything.
 * The page must start again afterwards, because the key has changed.
 */
export async function changeAccountKey(secret: Bytes) {
  if ((await lockState()).on)
    throw new Error('App lock is on. Turn it off in Security first. You can turn it on again straight afterwards.');
  // The server's copy is replaced by the one here, so this one has to be complete.
  await syncNow();
  const s = currentSync();
  if (s.is !== 'done') throw new Error(s.error ?? 'This device has to be in step with your account first. Try again.');
  for (const a of records('attachments')) await readFile(receipt(a.id));
  const user = (await local.get<string>('user'))!,
    { keys, locks } = await newAccountKey(secret),
    newKey = {
      was: await proofOf(),
      proof: await proofOf(keys),
      lock: await sealedLock(locks.words, keys),
      name: await sealText(deviceName(), keys),
    };
  const drive = records('drive')[0]?.refresh; // the lost device has it too
  await alone(async () => {
    await moveToNewKey(user, keys, locks, { newKey, self: await newSelf() });
    await finishNewKey().catch(() => {}); // tried again after the page has started over
    await revoke(drive);
  });
}
/** Tells the server about a new account key, if it has not heard of it yet. */
export async function finishNewKey() {
  const next = (await syncInfo())?.newKey;
  if (!next) return;
  try {
    await api('POST', '/account/key', next);
  } catch (e) {
    // Another device changed the key first. This one joins again with the words made there.
    if (e instanceof ServerError && e.status === 403) await newKeyDone();
    throw e;
  }
  await newKeyDone();
}
