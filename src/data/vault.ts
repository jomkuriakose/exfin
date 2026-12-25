/**
 * The database on this device, and the locks on its key. Everything here is encrypted except the revision
 * number, the number and size of records, how the key is locked, and which folder backups go to.
 * @module
 */
import Dexie, { type Table as Store } from 'dexie';
import {
  b64,
  deviceKey,
  keyFromPassphrase,
  keyFromSecret,
  open,
  openKeys,
  random,
  seal,
  type Bytes,
  type Keys,
} from '../crypto/box';
import { accountFromWords, fromWords, toWords } from '../crypto/words';

/**
 * r: the change on this device that wrote this row, so other tabs can pick it up.
 * A deleted record keeps its row, holding an encrypted note that it is gone (null in rows from before sync).
 * d: 1 while it still has to be sent to the server. b: the server's version it is based on.
 */
export interface Row {
  k: string;
  r: number;
  v: Bytes | null;
  d?: 0 | 1;
  b?: number;
}
/** v is null once deleted here, until the server has been told. */
export interface FileRow {
  k: string;
  v: Bytes | null;
  d?: 0 | 1;
}
class VaultDB extends Dexie {
  rows!: Store<Row, string>;
  files!: Store<FileRow, string>;
  meta!: Store<{ key: string; value: any }, string>;
  constructor() {
    super('exfin-vault');
    this.version(1).stores({ rows: 'k, r', files: 'k', meta: 'key' });
    this.version(2).stores({ rows: 'k, r, d', files: 'k, d' });
  }
}
/** The database. */
export const vault = new VaultDB();

/** The account key, encrypted with another key. `salt` belongs to that other key. */
export interface Lock {
  salt: Bytes;
  box: Bytes;
}
/** The account key, locked in one or more ways. `device` opens by itself; it goes away when app lock is on. */
export interface Locks {
  device?: { key: CryptoKey; box: Bytes };
  passphrase?: Lock;
  finger?: Lock & { credential: Bytes };
  words?: Lock;
  lockAfter?: number;
}
const getLocks = async (): Promise<Locks | undefined> => (await vault.meta.get('locks'))?.value;
const putLocks = (value: Locks) => vault.meta.put({ key: 'locks', value });

let keys: Keys | null = null;
/**
 * The keys in use.
 * @throws when ExFin is locked
 */
export const currentKeys = (): Keys => {
  if (!keys) throw new Error('ExFin is locked.');
  return keys;
};
/** Whether ExFin is unlocked. */
export const isOpen = () => !!keys;

async function lockWith(kek: CryptoKey, account: Bytes, how: string) {
  return seal(kek, account, `exfin/lock/${how}`);
}
const unlockWith = (kek: CryptoKey, box: Bytes, how: string) => open(kek, box, `exfin/lock/${how}`);

/** Starts the vault. 'locked' means a passphrase, fingerprint or the words are needed first. */
export async function start(): Promise<'open' | 'locked'> {
  let locks = await getLocks();
  if (!locks) {
    if (await vault.rows.count())
      throw new Error('The key to ExFin’s data on this device is missing. Restore a backup.');
    const account = random(32),
      key = await deviceKey();
    locks = { device: { key, box: await lockWith(key, account, 'device') } };
    await putLocks(locks);
  }
  if (!locks.device) return 'locked';
  keys = await openKeys(await unlockWith(locks.device.key, locks.device.box, 'device'));
  return 'open';
}
/** What was given does not open the lock. */
export class WrongLock extends Error {}

/** What a person can unlock with. */
export type Proof = { passphrase: string } | { words: string } | { finger: true };
/** The account key itself. Held only for the moment it takes to open or re-lock. */
async function accountKey(proof?: Proof): Promise<Bytes> {
  const locks = await getLocks();
  if (!locks) throw new Error('There is nothing to unlock on this device.');
  if (!proof) {
    if (!locks.device) throw new WrongLock('Enter your passphrase first.');
    return unlockWith(locks.device.key, locks.device.box, 'device');
  }
  try {
    if ('passphrase' in proof && locks.passphrase)
      return await unlockWith(
        await keyFromPassphrase(proof.passphrase.normalize('NFKC'), locks.passphrase.salt),
        locks.passphrase.box,
        'passphrase',
      );
    if ('words' in proof && locks.words)
      return await unlockWith(
        await keyFromSecret(await fromWords(proof.words), locks.words.salt, 'exfin/words'),
        locks.words.box,
        'words',
      );
    if ('finger' in proof && locks.finger)
      return await unlockWith(await fingerKey(locks.finger.credential, locks.finger.salt), locks.finger.box, 'finger');
  } catch (e) {
    if (!(e instanceof DOMException) || e.name !== 'OperationError') throw e;
  }
  throw new WrongLock(
    'words' in proof
      ? 'These are not the recovery words for this device.'
      : 'finger' in proof
        ? 'That did not unlock ExFin. Use your passphrase.'
        : 'That is not the right passphrase.',
  );
}
/**
 * Opens ExFin.
 * @throws WrongLock when the proof is not right
 */
export async function unlock(proof: Proof) {
  const account = await accountKey(proof);
  keys = await openKeys(account);
  await prepareRefresh(account);
}
/** Takes the keys out of memory. */
export function forgetKeys() {
  keys = refreshBox = null;
}

/* ---------- Staying open when the page is refreshed ---------- */
/*
 * With app lock on, two halves open ExFin again, and neither does alone. One is the account key, encrypted: only ever
 * in memory (src/data/lock.ts). The other is the key to that, in this database, where scripts can use it but not read
 * it out. Safari on iPhone can't pass a key itself from a page to its service worker, so what is passed on is a box.
 */
let refreshBox: Bytes | null = null;
/** The account key, encrypted, for the page that comes after a refresh. Null when there is nothing to pass on. */
export const forRefresh = () => refreshBox;
async function prepareRefresh(account: Bytes) {
  refreshBox = null;
  try {
    const made = await deviceKey(),
      // All tabs use one key, so what one tab passes on isn't spoiled by another.
      key = await vault.transaction('rw', vault.meta, async (): Promise<CryptoKey> => {
        const have = (await vault.meta.get('refresh'))?.value;
        if (!have) await vault.meta.put({ key: 'refresh', value: made });
        return have ?? made;
      });
    refreshBox = await lockWith(key, account, 'refresh');
  } catch {
    // Without it, a refresh asks for the passphrase.
  }
}
/**
 * Opens ExFin again with what it had ready before the page was refreshed ({@link forRefresh}).
 * @returns whether that worked
 */
export async function reopen(box: unknown): Promise<boolean> {
  const key: CryptoKey | undefined = (await vault.meta.get('refresh'))?.value;
  if (!key || !(box instanceof Uint8Array)) return false;
  try {
    keys = await openKeys(await unlockWith(key, box as Bytes, 'refresh'));
  } catch {
    return false;
  }
  refreshBox = box as Bytes;
  return true;
}

/* ---------- The folder for backups ---------- */
/** The folder chosen for backups. Only a browser's own database can keep one, and only as it is. */
export const folderHandle = async (): Promise<FileSystemDirectoryHandle | undefined> =>
  (await vault.meta.get('folder'))?.value;
/** Keeps the folder for backups, or forgets it. */
export const keepFolderHandle = async (value: FileSystemDirectoryHandle | null) =>
  void (await (value ? vault.meta.put({ key: 'folder', value }) : vault.meta.delete('folder')));

/* ---------- App lock ---------- */
/** How ExFin is locked. `lockAfter` is in minutes without use; 0 is as soon as you leave ExFin. */
export interface LockState {
  on: boolean;
  finger: boolean;
  words: boolean;
  lockAfter: number;
}
/** How ExFin is locked on this device. */
export async function lockState(): Promise<LockState> {
  const l = await getLocks();
  return { on: !!l && !l.device, finger: !!l?.finger, words: !!l?.words, lockAfter: l?.lockAfter ?? 5 };
}
/** Turns app lock on, or changes the passphrase. Any fingerprint set up before keeps working. */
export async function setPassphrase(passphrase: string, proof?: Proof) {
  const account = await accountKey(proof),
    salt = random(16),
    box = await lockWith(await keyFromPassphrase(passphrase.normalize('NFKC'), salt), account, 'passphrase');
  const { device: _, ...locks } = (await getLocks())!;
  if (!locks.words) throw new Error('Save your recovery words first. They are the way back in if you forget this.');
  await putLocks({ ...locks, passphrase: { salt, box } });
  if (keys) await prepareRefresh(account);
}
/** Turns app lock off. The key is then kept on the device, still not exportable. */
export async function turnOffLock(proof: Proof) {
  const account = await accountKey(proof),
    key = await deviceKey(),
    { passphrase: _, finger, ...locks } = (await getLocks())!;
  await putLocks({ ...locks, device: { key, box: await lockWith(key, account, 'device') } });
  refreshBox = null;
  await vault.meta.delete('refresh');
  if (finger) await forgetPasskey(finger.credential);
}
/** Sets after how many minutes without use ExFin locks. 0 is as soon as you leave it. */
export const setLockAfter = async (lockAfter: number) => putLocks({ ...(await getLocks())!, lockAfter });

/* ---------- Fingerprint or face ---------- */
/** Needs a browser that can give a secret along with the fingerprint check (WebAuthn PRF). */
export async function fingerAvailable(): Promise<boolean> {
  try {
    return (
      'PublicKeyCredential' in globalThis && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
    );
  } catch {
    return false;
  }
}
/**
 * Android gives the secret only for a passkey, which its password manager keeps. Without asking for one, it makes an
 * older kind of key that can check a fingerprint but has no secret. Elsewhere there is no need to put ExFin in
 * someone's list of passkeys.
 */
const wantsPasskey = () => /Android/.test(navigator.userAgent);
/** Tells the password manager that a passkey is of no more use, where the browser can. It may ignore this. */
async function forgetPasskey(id: Bytes) {
  const api = globalThis.PublicKeyCredential as unknown as {
    signalUnknownCredential?: (o: { rpId: string; credentialId: string }) => Promise<void>;
  };
  const credentialId = b64(id).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  await api?.signalUnknownCredential?.({ rpId: location.hostname, credentialId }).catch(() => {});
}
async function fingerKey(id: Bytes, salt: Bytes): Promise<CryptoKey> {
  const got = (await navigator.credentials.get({
    publicKey: {
      challenge: random(32),
      allowCredentials: [{ type: 'public-key', id }],
      userVerification: 'required',
      extensions: { prf: { eval: { first: salt } } } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  return fromFinger(got, salt);
}
async function fromFinger(got: PublicKeyCredential | null, salt: Bytes) {
  const secret = (got?.getClientExtensionResults() as { prf?: { results?: { first?: BufferSource } } })?.prf?.results
    ?.first;
  if (!secret)
    throw new Error(
      wantsPasskey()
        ? 'Your phone checked you, but gave ExFin no key to unlock with. Try again, and choose Google Password Manager if it asks where to save the passkey. Otherwise use your passphrase.'
        : 'This browser can’t unlock ExFin with a fingerprint or face. Use your passphrase.',
    );
  const bytes = new Uint8Array(secret instanceof ArrayBuffer ? secret : (secret as Uint8Array<ArrayBuffer>));
  return keyFromSecret(bytes, salt, 'exfin/finger');
}
/**
 * Adds unlocking by fingerprint or face.
 * @throws if the browser can't make a key with it
 */
export async function addFinger(proof: Proof) {
  const account = await accountKey(proof),
    salt = random(32);
  const made = (await navigator.credentials.create({
    publicKey: {
      challenge: random(32),
      rp: { name: 'ExFin' },
      user: { id: random(16), name: 'ExFin on this device', displayName: 'ExFin on this device' },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        ...(wantsPasskey() && { residentKey: 'required', requireResidentKey: true }),
      },
      extensions: { prf: { eval: { first: salt } } } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  if (!made) throw new Error('The fingerprint or face was not added.');
  const credential = new Uint8Array(made.rawId);
  try {
    const kek = await fromFinger(made, salt).catch(() => fingerKey(credential, salt)), // some browsers need a second check
      box = await lockWith(kek, account, 'finger');
    await putLocks({ ...(await getLocks())!, finger: { credential, salt, box } });
  } catch (e) {
    await forgetPasskey(credential);
    throw e;
  }
}
/** Removes unlocking by fingerprint or face. */
export async function removeFinger() {
  const { finger, ...locks } = (await getLocks())!;
  await putLocks(locks);
  if (finger) await forgetPasskey(finger.credential);
}

/* ---------- Recovery words ---------- */
/** Puts a lock on the account key that only these words open. Earlier backups still open with the earlier words. */
export async function setWords(secret: Bytes, proof?: Proof) {
  const account = await accountKey(proof),
    salt = random(16),
    box = await lockWith(await keyFromSecret(secret, salt, 'exfin/words'), account, 'words');
  await putLocks({ ...(await getLocks())!, words: { salt, box } });
}
/** The account key as locked by the words. Goes into each backup, so the words alone can open it. */
export const wordsLock = async (): Promise<Lock | undefined> => (await getLocks())?.words;
/** The keys behind a lock made by recovery words. */
export const openWordsLock = async (secret: Bytes, lock: Lock) => openKeys(await accountFromWords(secret, lock));
/** Puts a lock made on another of your devices in use here. The caller checks that it is genuine. */
export const useWordsLock = async (words: Lock) => putLocks({ ...(await getLocks())!, words });
/** For joining an account from another device: its keys, and the locks this device will use for them. */
export async function keysFromWords(secret: Bytes, words: Lock): Promise<{ keys: Keys; locks: Locks }> {
  const account = await accountFromWords(secret, words),
    key = await deviceKey();
  return {
    keys: await openKeys(account),
    locks: { device: { key, box: await lockWith(key, account, 'device') }, words },
  };
}
/** A new account key, for when the old one may be in someone else's hands. Nothing is saved yet. */
export async function newAccountKey(secret: Bytes): Promise<{ keys: Keys; locks: Locks }> {
  const account = random(32),
    salt = random(16),
    key = await deviceKey(),
    { lockAfter } = (await getLocks())!;
  return {
    keys: await openKeys(account),
    locks: {
      device: { key, box: await lockWith(key, account, 'device') },
      words: { salt, box: await lockWith(await keyFromSecret(secret, salt, 'exfin/words'), account, 'words') },
      lockAfter,
    },
  };
}
export { toWords };

/** Removes the data and every lock on it. What is left in storage cannot be read without the key. */
export async function destroy() {
  await vault.transaction('rw', vault.rows, vault.files, vault.meta, () =>
    Promise.all([vault.rows.clear(), vault.files.clear(), vault.meta.clear()]),
  );
  keys = null;
}
