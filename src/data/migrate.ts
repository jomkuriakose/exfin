/**
 * Moves data from ExFin 1.0, which stored it unencrypted, into the vault.
 * The old copy is deleted only after the new one has been read back and compared.
 * @module
 */
import Dexie from 'dexie';
import type { Bytes } from '../crypto/box';
import { receipt } from './actions';
import { change, exclusive, forget, getData, load, readFile, records, TABLES, type Table } from './store';
import { vault } from './vault';

const OLD = 'exfin',
  EMPTIED = 1000; // a version no old release can have, so an old tab left open fails loudly instead of saving there

/** All data of version 1.0, by table. */
export type OldTables = Record<string, any[]>;
/** Reads the data of version 1.0. Null when there is none. */
export async function readOld(): Promise<OldTables | null> {
  if (!(await Dexie.exists(OLD))) return null;
  const old = new Dexie(OLD);
  try {
    await old.open();
    if (!old.tables.some(t => t.name === 'transactions')) return null;
    const out: OldTables = {};
    await old.transaction('r', old.tables, async () => {
      for (const t of old.tables) out[t.name] = await t.toArray();
    });
    for (const a of out.attachments ?? [])
      a.bytes = new Uint8Array(a.bytes ?? (a.blob ? await (a.blob as Blob).arrayBuffer() : 0));
    return out;
  } finally {
    old.close();
  }
}
const emptyOld = () =>
  new Promise<void>((done, failed) => {
    const open = indexedDB.open(OLD, EMPTIED);
    open.onupgradeneeded = () => {
      for (const name of [...open.result.objectStoreNames]) open.result.deleteObjectStore(name);
    };
    open.onsuccess = () => {
      open.result.close();
      done();
    };
    open.onerror = () => failed(open.error);
  });
/** The same record always gives the same text, whatever order its fields were saved in. */
const plain = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(plain)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.entries(v)
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([k, x]) => [k, plain(x)]),
        )
      : v;
const print = (rows: any[]) => rows.map(r => JSON.stringify(plain(JSON.parse(JSON.stringify(r))))).sort();
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const noBytes = ({ id, name, mime }: any) => ({ id, name, mime });
const tableOf = (old: OldTables, t: string) => (old[t] ?? []).map(t === 'attachments' ? noBytes : r => r);
const LEFT_BEHIND = ['encKey', 'undo', 'oauth'];

/** The move did not finish. The old data is untouched. */
export class MoveFailed extends Error {}
/** Opens ExFin's data, moving it first if needed. The vault must be unlocked. */
export async function openData() {
  // One tab at a time from start to finish, or a second tab could start over on top of the first one's work.
  await (navigator.locks ? navigator.locks.request('exfin-move', moveOnce) : moveOnce());
  await load();
}
async function moveOnce() {
  if (!(await vault.meta.get('moved'))) await moveNow();
  if (await vault.meta.get('emptied')) return;
  // An old tab can hold this up. Then it is tried again at the next start.
  const done = await Promise.race([
    emptyOld().then(
      () => true,
      () => false,
    ),
    new Promise<false>(r => setTimeout(r, 4000, false)),
  ]);
  if (done) await vault.meta.put({ key: 'emptied', value: Date.now() });
}
async function moveNow() {
  try {
    const old = await readOld();
    if (old) await move(old);
  } catch (e) {
    forget();
    throw new MoveFailed((e as Error).message);
  }
  // Also set when there was nothing to move, so an old database that turns up later never replaces this one.
  await vault.meta.put({ key: 'moved', value: Date.now() });
}
async function move(old: OldTables) {
  // A half-finished earlier attempt starts again from the old copy.
  await exclusive(() =>
    vault.transaction('rw', vault.rows, vault.files, () => Promise.all([vault.rows.clear(), vault.files.clear()])),
  );
  await load();
  await change(w => {
    for (const t of TABLES) w.put(t, ...(tableOf(old, t) as any[]));
    for (const a of old.attachments ?? []) w.putFile(receipt(a.id), a.bytes as Bytes);
    for (const r of old.local ?? []) if (!LEFT_BEHIND.includes(r.key)) w.put('device', { id: r.key, value: r.value });
  });
  await load(); // from storage, not from memory
  const now = (await readOld()) ?? {};
  for (const t of TABLES)
    if (!same(print(records(t as Table)), print(tableOf(now, t)))) throw new Error(`The copy of ${t} did not match.`);
  for (const a of now.attachments ?? []) {
    const copy = await readFile(receipt(a.id));
    if (!copy || copy.length !== a.bytes.length || copy.some((v, i) => v !== a.bytes[i]))
      throw new Error('The copy of a receipt did not match.');
  }
  if (getData().unreadable) throw new Error('Some records could not be read back.');
}
