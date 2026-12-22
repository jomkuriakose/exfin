/**
 * Backup files.
 *
 * EXFIN2 (now): "EXFIN2", header length (4 bytes), header, then the data: compressed and encrypted.
 * The header carries the account key locked by the recovery words, so the file and the words are enough.
 * All of the header is checked when opening, so it cannot be altered or swapped.
 *
 * EXFIN1 (read only): a flag byte, 0 plain or 1 encrypted with a passphrase, then the data.
 * @module
 */
import { b64, join, keyFromPassphrase, open, random, seal, text, unb64, type Bytes } from '../crypto/box';
import { fromWords, newSecret } from '../crypto/words';
import { receipt } from '../data/actions';
import { clean } from '../data/check';
import { change, local, readFile, records, TABLES } from '../data/store';
import { currentKeys, openWordsLock, setWords, toWords, wordsLock } from '../data/vault';

const OLD = text('EXFIN1'),
  NEW = text('EXFIN2');
/** Without a type, Android guesses "text" and saves the file as .exfin.txt. */
const FILE = { type: 'application/octet-stream' };
const DAMAGED = 'This backup file is damaged and can’t be read.',
  FOREIGN = 'This is not an ExFin backup file.';
/** What is inside a backup, once opened. */
export interface BackupDoc {
  app: 'exfin';
  version: number;
  createdAt: string;
  tables: Record<string, any[]>;
  /** Damaged records left out while reading. */
  skipped?: number;
}
const is = (u: Uint8Array, magic: Bytes) => magic.every((v, i) => u[i] === v);
const bytesOf = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

const pack = async (doc: BackupDoc): Promise<Bytes> =>
  new Uint8Array(
    await new Response(
      new Blob([JSON.stringify(doc)]).stream().pipeThrough(new CompressionStream('gzip')),
    ).arrayBuffer(),
  );
class TooBig extends Error {
  constructor() {
    super('This backup file is too large to be genuine and was not opened.');
  }
}
/** A tiny false file can unpack to gigabytes. Real backups shrink far less than this allows. */
async function unpack(data: Bytes): Promise<BackupDoc> {
  const limit = Math.min(500e6, Math.max(50e6, data.length * 200)),
    decoder = new TextDecoder();
  let out = '',
    size = 0;
  try {
    const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.length) > limit) {
        void reader.cancel().catch(() => {});
        throw new TooBig();
      }
      out += decoder.decode(value, { stream: true });
    }
    const doc = JSON.parse(out + decoder.decode()) as BackupDoc;
    validate(doc);
    return { ...doc, ...clean(doc.tables) };
  } catch (e) {
    if (e instanceof TooBig || e instanceof NotOurs) throw e;
    throw new Error(DAMAGED);
  }
}
class NotOurs extends Error {}
/** Is it an ExFin backup at all? Single records are checked by `clean`. */
export function validate(doc: BackupDoc) {
  if (doc?.app !== 'exfin' || !doc.tables || typeof doc.tables !== 'object') throw new NotOurs(FOREIGN);
  if (doc.version > 1) throw new NotOurs('This backup comes from a newer version of ExFin. Update the app first.');
  for (const t of TABLES) if (!Array.isArray(doc.tables[t])) throw new NotOurs(`This backup is incomplete (${t}).`);
}

/** Everything on this device in the form of a backup, receipts included. */
export async function snapshot(): Promise<BackupDoc> {
  const tables: Record<string, any[]> = Object.fromEntries(TABLES.map(t => [t, records(t)]));
  tables.attachments = await Promise.all(
    records('attachments').map(async a => ({ ...a, data: b64((await readFile(receipt(a.id))) ?? new Uint8Array()) })),
  );
  return { app: 'exfin', version: 1, createdAt: new Date().toISOString(), tables };
}

/** A backup needs recovery words, and none have been saved. */
export class NeedWords extends Error {
  constructor() {
    super('Save your recovery words first. They are what opens a backup.');
  }
}
/** Makes the backup file: compressed, then encrypted. */
export async function encode(doc: BackupDoc): Promise<Blob> {
  const lock = await wordsLock();
  if (!lock) throw new NeedWords();
  const salt = random(32),
    header = text(JSON.stringify({ salt: b64(salt), words: { salt: b64(lock.salt), box: b64(lock.box) } })),
    length = new Uint8Array(new Uint32Array([header.length]).buffer),
    front = join(NEW, length, header);
  return new Blob([front, await seal(await currentKeys().backup(salt), await pack(doc), front)], FILE);
}
/** A backup of everything as it is now. */
export const encodeNow = async () => encode(await snapshot());
/** For when ExFin has crashed before any words were saved: makes them, and returns them to be written down. */
export async function emergencyWords(): Promise<string[] | null> {
  if (await wordsLock()) return null;
  return toWords(await saveWords(newSecret()));
}
/**
 * Puts recovery words in use.
 * @param proof needed when app lock is on
 */
export async function saveWords(secret: Bytes, proof?: Parameters<typeof setWords>[1]): Promise<Bytes> {
  await setWords(secret, proof);
  await local.set('wordsSaved', Date.now());
  return secret;
}

/** Reads only the start of the file. Null when it is not an ExFin backup. */
export async function isProtected(b: Blob): Promise<boolean | null> {
  const u = await bytesOf(b.slice(0, 7));
  return u.length < 7 ? null : is(u, NEW) ? true : is(u, OLD) ? u[6] === 1 : null;
}
/** The backup is locked. `what` says what opens it; `message` is set after a wrong try. */
export class Locked extends Error {
  constructor(
    readonly what: 'words' | 'passphrase',
    message = '',
  ) {
    super(message);
  }
}
/** `words` comes back when they were needed, so a new device can go on using the same ones. */
export async function decode(blob: Blob, typed?: string): Promise<{ doc: BackupDoc; words?: Bytes }> {
  const u = await bytesOf(blob);
  if (is(u, NEW)) return decodeNew(u, typed);
  if (!is(u, OLD)) throw new Error(FOREIGN);
  if (u[6] !== 1) return { doc: await unpack(u.slice(7)) };
  if (!typed) throw new Locked('passphrase');
  let body: Bytes;
  try {
    body = await open(await keyFromPassphrase(typed, u.slice(7, 23)), u.slice(23), OLD);
  } catch {
    throw new Locked('passphrase', 'That passphrase doesn’t open this backup.');
  }
  return { doc: await unpack(body) };
}
async function decodeNew(u: Bytes, typed?: string): Promise<{ doc: BackupDoc; words?: Bytes }> {
  let front: Bytes, salt: Bytes, lock: { salt: Bytes; box: Bytes };
  try {
    const end = 10 + new DataView(u.buffer, 6, 4).getUint32(0, true);
    front = u.slice(0, end);
    const h = JSON.parse(new TextDecoder().decode(u.slice(10, end)));
    salt = unb64(h.salt);
    lock = { salt: unb64(h.words.salt), box: unb64(h.words.box) };
  } catch {
    throw new Error(DAMAGED);
  }
  const body = u.slice(front.length);
  if (!typed) {
    // Made on this device: opens without the words.
    const mine = await currentKeys()
      .backup(salt)
      .then(k => open(k, body, front))
      .catch(() => null);
    if (mine) return { doc: await unpack(mine) };
    const own = await wordsLock();
    if (own && b64(own.box) === b64(lock.box)) throw new Error(DAMAGED); // made here, yet it does not open
    throw new Locked('words');
  }
  let words: Bytes;
  try {
    words = await fromWords(typed);
  } catch (e) {
    throw new Locked('words', (e as Error).message);
  }
  const keys = await openWordsLock(words, lock).catch(() => {
    throw new Locked('words', 'These words don’t open this backup. It may have been made with earlier words.');
  });
  const data = await open(await keys.backup(salt), body, front).catch(() => {
    throw new Error(DAMAGED);
  });
  return { doc: await unpack(data), words };
}

/** Shared bills are brought up to date from friends afterwards: a restore never undoes what they did. */
const settled = (r: any) => {
  if (!r.share) return r;
  const { clash: _, ...rest } = r;
  return { ...rest, share: { s: r.share.s, r: r.share.r } };
};
/** Replaces everything in one step, so a failure leaves the current data untouched. `undo` keeps a copy first. */
export async function restore(doc: BackupDoc, undo = false) {
  validate(doc);
  const before = undo ? await pack(await snapshot()) : null;
  await change(w => {
    for (const a of w.all('attachments')) w.removeFile(receipt(a.id));
    for (const t of TABLES) {
      w.clear(t);
      if (t !== 'attachments') w.put(t, ...doc.tables[t].map(settled));
    }
    for (const { data, ...a } of doc.tables.attachments) {
      w.put('attachments', a);
      w.putFile(receipt(a.id), unb64(data));
    }
    if (before) {
      w.putFile('undo', before);
      w.put('device', { id: 'undo', value: Date.now() });
    }
  }, 'restore');
}
/** Goes back to the data from before the last restore. */
export async function undoRestore() {
  const before = await readFile('undo');
  if (!before) throw new Error('The earlier data is no longer here.');
  await restore(await unpack(before));
  await dropUndo();
}
/** Deletes the copy kept for undoing a restore. */
export const dropUndo = () =>
  change(w => {
    w.removeFile('undo');
    w.remove('device', 'undo');
  });
/** Only for rescuing data that could not be moved into the vault. The result is not encrypted. */
export async function plainBackup(tables: Record<string, any[]>): Promise<Blob> {
  const doc: BackupDoc = {
    app: 'exfin',
    version: 1,
    createdAt: new Date().toISOString(),
    tables: Object.fromEntries(TABLES.map(t => [t, tables[t] ?? []])),
  };
  doc.tables.attachments = doc.tables.attachments.map(({ bytes, blob: _, ...a }) => ({ ...a, data: b64(bytes) }));
  return new Blob([OLD, new Uint8Array([0]), await pack(doc)], FILE);
}
