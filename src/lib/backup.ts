import { clean } from './check';
import { db, local, receiptBlob, TABLES } from './db';

const MAGIC = new TextEncoder().encode('EXFIN1');
const ITER = 600_000;
/** Without a type, Android guesses "text" and saves the file as .exfin.txt. */
const FILE = { type: 'application/octet-stream' };
export interface BackupDoc {
  app: 'exfin';
  version: number;
  createdAt: string;
  tables: Record<string, any[]>;
  /** Damaged records left out while reading. */ skipped?: number;
}
export interface EncKey {
  salt: Uint8Array<ArrayBuffer>;
  key: CryptoKey;
}

const b64 = async (b: Blob) => {
  const u = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer;
const pipe = async (data: Uint8Array<ArrayBuffer>, t: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(t)).arrayBuffer());
class TooBig extends Error {
  constructor() {
    super('This backup file is too large to be genuine and was not opened.');
  }
}
/** A tiny false file can unpack to gigabytes. Real backups shrink far less than this allows. */
async function unpack(data: Uint8Array<ArrayBuffer>): Promise<string> {
  const limit = Math.min(500e6, Math.max(50e6, data.length * 200)),
    text = new TextDecoder();
  let out = '',
    size = 0;
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out + text.decode();
    if ((size += value.length) > limit) {
      void reader.cancel().catch(() => {});
      throw new TooBig();
    }
    out += text.decode(value, { stream: true });
  }
}

export async function deriveKey(
  passphrase: string,
  salt = crypto.getRandomValues(new Uint8Array(16)),
): Promise<EncKey> {
  const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, [
    'deriveKey',
  ]);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER },
    raw,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  return { salt, key };
}
export async function snapshot(): Promise<BackupDoc> {
  const tables: Record<string, any[]> = {};
  await db.transaction(
    'r',
    TABLES.map(t => db.table(t)),
    async () => {
      for (const t of TABLES) tables[t] = await db.table(t).toArray();
    },
  );
  tables.attachments = await Promise.all(
    tables.attachments.map(async a => ({ id: a.id, name: a.name, mime: a.mime, data: await b64(receiptBlob(a)) })),
  );
  return { app: 'exfin', version: 1, createdAt: new Date().toISOString(), tables };
}
/** Layout: "EXFIN1", flag byte (0 plain, 1 encrypted), [16 salt, 12 iv], gzipped JSON. */
export async function encode(doc: BackupDoc, enc?: EncKey): Promise<Blob> {
  const body = await pipe(new TextEncoder().encode(JSON.stringify(doc)), new CompressionStream('gzip'));
  if (!enc) return new Blob([MAGIC, new Uint8Array([0]), body], FILE);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: MAGIC }, enc.key, body);
  return new Blob([MAGIC, new Uint8Array([1]), enc.salt, iv, ct], FILE);
}
/** Every backup this device makes goes through here, so a passphrase is never forgotten. */
export const encodeNow = async () => encode(await snapshot(), await local.get<EncKey>('encKey'));
/** Reads only the start of the file. Null when it is not an ExFin backup. */
export async function isProtected(b: Blob): Promise<boolean | null> {
  const u = new Uint8Array(await b.slice(0, 7).arrayBuffer());
  return MAGIC.every((v, i) => u[i] === v) && u.length > 6 ? u[6] === 1 : null;
}
export class NeedPassphrase extends Error {
  constructor(msg = 'This backup is protected. Enter its passphrase.') {
    super(msg);
  }
}

export async function decode(blob: Blob, passphrase?: string): Promise<BackupDoc> {
  const u = new Uint8Array(await blob.arrayBuffer());
  if (!MAGIC.every((v, i) => u[i] === v)) throw new Error('This is not an ExFin backup file.');
  let body = u.slice(7);
  if (u[6] === 1) {
    if (!passphrase) throw new NeedPassphrase();
    const { key } = await deriveKey(passphrase, u.slice(7, 23));
    try {
      body = new Uint8Array(
        await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(23, 35), additionalData: MAGIC }, key, u.slice(35)),
      );
    } catch {
      throw new NeedPassphrase('That passphrase doesn’t open this backup.');
    }
  }
  let doc: BackupDoc;
  try {
    doc = JSON.parse(await unpack(body));
  } catch (e) {
    if (e instanceof TooBig) throw e;
    throw new Error('This backup file is damaged and can’t be read.');
  }
  validate(doc);
  return { ...doc, ...clean(doc.tables) };
}
/** Is it an ExFin backup at all? Single records are checked by `clean`. */
export function validate(doc: BackupDoc) {
  if (doc?.app !== 'exfin' || !doc.tables || typeof doc.tables !== 'object')
    throw new Error('This is not an ExFin backup file.');
  if (doc.version > 1) throw new Error('This backup comes from a newer version of ExFin. Update the app first.');
  for (const t of TABLES) if (!Array.isArray(doc.tables[t])) throw new Error(`This backup is incomplete (${t}).`);
}
/** Replaces everything in one transaction, so a failure leaves the current data untouched. */
export async function restore(doc: BackupDoc) {
  validate(doc);
  const attachments = doc.tables.attachments.map(a => ({ id: a.id, name: a.name, mime: a.mime, bytes: unb64(a.data) }));
  await db.transaction(
    'rw',
    TABLES.map(t => db.table(t)),
    async () => {
      for (const t of TABLES) {
        await db.table(t).clear();
        await db.table(t).bulkPut(t === 'attachments' ? attachments : doc.tables[t]);
      }
    },
  );
}
