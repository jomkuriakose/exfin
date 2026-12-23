/**
 * The form of a backup file, without the storage of the device it was made on. Also used outside the browser, by mcp/.
 * file.ts describes the parts.
 * @module
 */
import { text, unb64, type Bytes } from '../crypto/box';
import { clean } from '../data/check';
import { TABLES } from '../data/tables';

/** How a backup from before the recovery words begins. */
export const OLD = text('EXFIN1');
/** How a backup begins now. */
export const NEW = text('EXFIN2');
/** Said of a backup that does not open with the right key. */
export const DAMAGED = 'This backup file is damaged and can’t be read.';
/** Said of any other file. */
export const FOREIGN = 'This is not an ExFin backup file.';
/** What is inside a backup, once opened. */
export interface BackupDoc {
  app: 'exfin';
  version: number;
  createdAt: string;
  tables: Record<string, any[]>;
  /** Damaged records left out while reading. */
  skipped?: number;
}
/** Whether a file begins with this mark. */
export const is = (u: Uint8Array, magic: Bytes) => magic.every((v, i) => u[i] === v);

/** Compresses a backup. */
export const pack = async (doc: BackupDoc): Promise<Bytes> =>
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
export async function unpack(data: Bytes): Promise<BackupDoc> {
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

/** The parts of a backup file. `lock` holds the account key, locked by the recovery words. */
export interface Parts {
  /** Everything before the data. It is checked when the data is opened. */
  front: Bytes;
  salt: Bytes;
  lock: { salt: Bytes; box: Bytes };
  body: Bytes;
}
/** Takes a backup file apart. Opens nothing. */
export function split(u: Bytes): Parts {
  try {
    const end = 10 + new DataView(u.buffer, u.byteOffset + 6, 4).getUint32(0, true),
      h = JSON.parse(new TextDecoder().decode(u.slice(10, end)));
    return {
      front: u.slice(0, end),
      salt: unb64(h.salt),
      lock: { salt: unb64(h.words.salt), box: unb64(h.words.box) },
      body: u.slice(end),
    };
  } catch {
    throw new Error(DAMAGED);
  }
}
