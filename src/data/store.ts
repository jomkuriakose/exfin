/**
 * The only way to read or save ExFin's data.
 *
 * Records are decrypted once, when ExFin opens, and kept in memory. A change runs against that copy, is
 * encrypted, and is then written in one step: all of it, or none of it.
 *
 * Encryption must finish BEFORE the database transaction opens. A transaction ends by itself while it waits
 * for anything else, so encrypting inside one would lose data. That is why `change` takes a plain function.
 * @module
 */
import { useSyncExternalStore } from 'react';
import type { Attachment, Data, DriveLink, Settings, Tx } from '../lib/types';
import type { Link, Mirror, Self, Space } from '../lib/sharing';
import type { Notice } from '../lib/notices';
import { noteOwn, type Moved } from './note';
import { track } from './track';
import { hiddenName, open, seal, text, type Bytes } from '../crypto/box';
import { withCategories } from '../lib/categories';
import { setGrouping } from '../lib/money';
import { DEFAULT_SETTINGS, SORT, TABLES } from './tables';
import { currentKeys, destroy, isOpen, vault, type FileRow, type Row } from './vault';

export { DEFAULT_SETTINGS, TABLES };
/** Also kept in step between your own devices, but not in backups: friends, shared keys, bills being deleted, and the Google Drive connection. */
export const SYNCED: readonly Table[] = [...TABLES, 'links', 'spaces', 'gone', 'self', 'drive'];
/** For this device only: an hour of Google access, what is signed in, the server's copy of shared bills, and notifications. */
const HERE = ['device', 'mirror', 'notices'];
/** Whether a table stays on this device. */
export const isLocal = (t: Table) => HERE.includes(t);
/** Whether a change to this table means there is something new to back up. */
export const backedUp = (t: Table | undefined) => !!t && !isLocal(t) && t !== 'drive';
/**
 * A shared bill, or an account, a holding or a repeating payment of a joint group, deleted here, until everyone has been
 * told.
 */
export interface Gone {
  id: string;
  s: string;
  r: number;
  tx?: Tx;
  account?: Data['accounts'][number];
  holding?: Data['holdings'][number];
  repeat?: Data['recurring'][number];
}
/** A value for this device only. */
export interface DeviceRow {
  id: string;
  value: unknown;
}
/** The kind of record in each table. */
export interface Records {
  accounts: Data['accounts'][number];
  transactions: Data['transactions'][number];
  people: Data['people'][number];
  groups: Data['groups'][number];
  tags: Data['tags'][number];
  budgets: Data['budgets'][number];
  recurring: Data['recurring'][number];
  rules: Data['rules'][number];
  holdings: Data['holdings'][number];
  attachments: Attachment;
  settings: Settings;
  device: DeviceRow;
  links: Link;
  spaces: Space;
  gone: Gone;
  self: Self;
  drive: DriveLink;
  mirror: Mirror;
  notices: Notice;
}
/** The name of a table. */
export type Table = keyof Records;
const ALL: Table[] = [...SYNCED, 'device', 'mirror', 'notices'];
/** A new random ID. */
export const uid = () => crypto.randomUUID();
/* ---------- What is in memory ---------- */
export interface Snapshot extends Data {
  ready: boolean;
  device: Record<string, any>;
  links: Link[];
  spaces: Space[];
  /** Newest first. */
  notices: Notice[];
  /** Missing until Google Drive was connected or refused, on any of the person's devices. */
  drive?: DriveLink;
  /** Records that could not be decrypted. */
  unreadable: number;
}
type Maps = { [T in Table]: Map<string, Records[T]> };
const empty = () => Object.fromEntries(ALL.map(t => [t, new Map()])) as unknown as Maps;
let maps = empty(),
  names = new Map<string, [Table, string]>(), // stored name -> record
  times = new Map<string, number>(), // stored name -> when it was last changed
  seen = 0,
  unreadable = new Set<string>();

/** Lists of tables that did not change are reused, so screens only redo the work they need. */
function build(changed: Iterable<Table> = ALL, old?: Snapshot): Snapshot {
  const next = { ...old, unreadable: unreadable.size } as Snapshot;
  for (const t of changed) {
    const rows = [...(maps[t] as Map<string, any>).values()];
    if (t === 'settings') {
      next.settings = { ...DEFAULT_SETTINGS, ...rows[0] };
      setGrouping(next.settings.grouping);
      next.ready = rows.length > 0;
    } else if (t === 'device') next.device = Object.fromEntries(rows.map((r: DeviceRow) => [r.id, r.value]));
    else if (t === 'drive') next.drive = rows[0];
    else if (t === 'notices') next.notices = rows.filter((n: Notice) => !n.hidden).sort((a, b) => b.at - a.at);
    else if (!['attachments', 'mirror', 'gone', 'self'].includes(t))
      (next as any)[t] = (SORT as any)[t] ? rows.sort((SORT as any)[t]) : rows;
  }
  // The categories of joint groups are kept in the groups, and stand among the tags.
  const touched = new Set(changed);
  if (
    touched.has('tags') ||
    (touched.has('groups') && [old, next].some(x => x?.groups?.some(g => g.joint?.categories)))
  )
    next.tags = withCategories([...maps.tags.values()].sort(SORT.tags), next.groups);
  return next;
}
let snapshot = build();
const listeners = new Set<() => void>();
const publish = (changed: Iterable<Table>) => {
  snapshot = build(changed, snapshot);
  listeners.forEach(f => f());
};
/** The data as it is now. Screens use {@link useStore} instead. */
export const getData = () => snapshot;
/**
 * Calls `f` after every change.
 * @returns a function that stops it
 */
export const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
/** Everything was replaced: other open tabs start over. */
export const tellReplaced = () => channel?.postMessage('erased');
/** All data, for a screen. The screen is drawn again when it changes. */
export const useStore = () => useSyncExternalStore(subscribe, getData);

/* ---------- One change at a time, across all open tabs ---------- */
let queue: Promise<unknown> = Promise.resolve();
let held = false;
const setHeld = (now: boolean) => {
  if (now === held) return;
  held = now;
  listeners.forEach(f => f());
};
/** Whether another tab has kept this one waiting for some seconds. An iPhone can pause a tab in the middle of its work. */
export const useHeld = () => useSyncExternalStore(subscribe, () => held);
/** Starts to count how long this tab is kept waiting. Call the result when the wait is over; more than once does no harm. */
const waiting = () => {
  const long = setTimeout(setHeld, 4000, true);
  return () => {
    clearTimeout(long);
    setHeld(false);
  };
};
/** Runs work alone: nothing else reads or writes the storage meanwhile, in this tab or another. */
export function exclusive<T>(work: () => Promise<T>): Promise<T> {
  const run = async (): Promise<T> => {
    if (!globalThis.navigator?.locks) return work();
    const go = waiting();
    try {
      return (await navigator.locks.request('exfin-vault', () => {
        go();
        return work();
      })) as T;
    } finally {
      go();
    }
  };
  const result = queue.then(run, run);
  queue = result.catch(() => {});
  return result;
}
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('exfin-vault');
(channel as unknown as { unref?: () => void } | null)?.unref?.(); // lets the test runner exit
if (channel)
  channel.onmessage = e => {
    if (e.data === 'erased') globalThis.location?.reload?.();
    // A tab in the background waits until it is looked at again (App.tsx). An iPhone may pause it at any moment,
    // and paused while it reads, it would keep every other tab waiting.
    else if (isOpen() && globalThis.document?.visibilityState !== 'hidden') void refresh().catch(() => {});
  };

/* ---------- Reading ---------- */
const decoder = new TextDecoder();
/** Padding hides the exact length. JSON allows spaces at the end. */
export const pad = (s: string) => {
  const bytes = text(s),
    out = new Uint8Array(Math.ceil((bytes.length + 1) / 128) * 128).fill(32);
  out.set(bytes);
  return out;
};
/** What is inside a row: a record, or a note that one is gone. `at` decides which of two versions is newer. */
export type Content = { t: Table; at?: number } & (
  { d: any; gone?: undefined } | { gone: 1; id: string; d?: undefined }
);
/**
 * Decrypts one row.
 * @throws if it was altered or belongs under another name
 */
export const contentOf = async (key: CryptoKey, row: { k: string; v: Bytes }) =>
  JSON.parse(decoder.decode(await open(key, row.v, row.k))) as Content;
/** The table a stored row belongs to, if it has been read. */
export const tableOf = (k: string): Table | undefined => names.get(k)?.[0];
async function take(rows: Row[], moved?: Moved[]): Promise<Set<Table>> {
  const { data } = currentKeys(),
    changed = new Set<Table>();
  const opened = await Promise.all(
    rows.map(async row => {
      if (!row.v) return null;
      try {
        return await contentOf(data, row as Row & { v: Bytes });
      } catch {
        return undefined;
      }
    }),
  );
  rows.forEach((row, i) => {
    const rec = opened[i];
    seen = Math.max(seen, row.r);
    unreadable.delete(row.k);
    if (rec === undefined) unreadable.add(row.k);
    else if (rec?.d) {
      names.set(row.k, [rec.t, rec.d.id]);
      times.set(row.k, rec.at ?? 0);
      if (rec.t === 'transactions') moved?.push([maps.transactions.get(rec.d.id), rec.d]);
      (maps[rec.t] as Map<string, any>)?.set(rec.d.id, rec.d);
      changed.add(rec.t);
    } else {
      if (rec) times.set(row.k, rec.at ?? 0);
      const [t, id] = rec?.gone ? [rec.t, rec.id] : (names.get(row.k) ?? []);
      if (t && maps[t]) {
        if (t === 'transactions' && maps[t].has(id!)) moved?.push([maps[t].get(id!), undefined]);
        maps[t].delete(id!);
        changed.add(t);
      }
    }
  });
  return changed;
}
/** Reads everything. Call once the vault is open. */
export async function load() {
  maps = empty();
  names = new Map();
  times = new Map();
  unreadable = new Set();
  seen = 0;
  await exclusive(async () => {
    await take(await vault.rows.toArray());
    publish(ALL);
  });
}
/**
 * Reads what other tabs or the sync have written. Call inside {@link exclusive}.
 * @param moved gets the transactions that this changes, before and after
 */
export async function catchUp(moved?: Moved[]) {
  const rows = await vault.rows.where('r').above(seen).toArray();
  if (rows.length) publish(await take(rows, moved));
}
/** Picks up changes made in other tabs. */
export const refresh = () => exclusive(() => catchUp());

/* ---------- Changing ---------- */
type Op = { t: Table; id: string; rec: unknown | null };
/** Collects the changes of one step. They are saved together after `work` in {@link change} returns. */
export class Writer {
  readonly ops = new Map<string, Op>();
  readonly files = new Map<string, Bytes | null>();
  /** The record as it was before this change. */
  before<T extends Table>(t: T, id: string): Records[T] | undefined {
    return maps[t].get(id);
  }
  /** The record as it will be after this step. */
  get<T extends Table>(t: T, id: string): Records[T] | undefined {
    const op = this.ops.get(`${t}/${id}`);
    return op ? ((op.rec as Records[T]) ?? undefined) : maps[t].get(id);
  }
  /** All records of a table as they will be after this step. */
  all<T extends Table>(t: T): Records[T][] {
    const out = new Map(maps[t]) as Map<string, Records[T]>;
    for (const op of this.ops.values())
      if (op.t === t) op.rec ? out.set(op.id, op.rec as Records[T]) : out.delete(op.id);
    return [...out.values()];
  }
  /** Adds records or replaces them. */
  put<T extends Table>(t: T, ...recs: Records[T][]) {
    // A copy, in exactly the form it will have when read back.
    for (const r of recs) this.ops.set(`${t}/${r.id}`, { t, id: r.id, rec: JSON.parse(JSON.stringify(r)) });
  }
  /** Changes some fields of a record. Does nothing if it is gone. */
  update<T extends Table>(t: T, id: string, patch: Partial<Records[T]>) {
    const r = this.get(t, id);
    if (r) this.put(t, { ...r, ...patch });
  }
  /** Runs `fn` on a copy of every record and saves those it altered. */
  edit<T extends Table>(t: T, fn: (r: Records[T]) => void) {
    for (const r of this.all(t)) {
      const copy = structuredClone(r);
      fn(copy);
      if (JSON.stringify(copy) !== JSON.stringify(r)) this.put(t, copy);
    }
  }
  /** Deletes records. */
  remove(t: Table, ...ids: string[]) {
    for (const id of ids) this.ops.set(`${t}/${id}`, { t, id, rec: null });
  }
  /** Deletes everything in a table. */
  clear(t: Table) {
    this.remove(t, ...this.all(t).map(r => r.id));
  }
  /** Saves a file, encrypted. */
  putFile(name: string, bytes: Bytes) {
    this.files.set(name, bytes);
  }
  /** Deletes a file. */
  removeFile(name: string) {
    this.files.set(name, null);
  }
}
/**
 * Makes a change. `work` sees the latest data, including other tabs' changes, and nothing can come in between.
 * It must not wait for anything: read files and passwords before calling this.
 *
 * how: 'restore' does not tell friends about it. 'sync' also gives way to anything you change by hand elsewhere.
 */
export function change<R>(
  work: (w: Writer) => R extends Promise<unknown> ? never : R,
  how?: 'restore' | 'sync',
): Promise<R> {
  return exclusive(async () => {
    await catchUp();
    const w = new Writer(),
      result = work(w);
    if ((result as unknown) instanceof Promise) throw new Error('A change must not wait for anything.');
    if (!how) {
      track(w);
      noteOwn(w);
    }
    await commit(w, how === 'sync');
    return result;
  });
}
async function commit(w: Writer, quiet: boolean) {
  if (!w.ops.size && !w.files.size) return;
  // Something new to back up.
  if ([...w.ops.values()].some(o => backedUp(o.t))) w.put('device', { id: 'changedAt', value: Date.now() });
  const { data, index } = currentKeys(),
    ops = [...w.ops.values()].filter(o => o.rec || maps[o.t].has(o.id));
  const rows = await Promise.all(
    ops.map(async o => {
      const k = await hiddenName(index, `${o.t}/${o.id}`),
        at = Math.max(quiet ? 1 : Date.now(), (times.get(k) ?? 0) + 1), // later than what it replaces, even if a clock is wrong
        content: Content = o.rec ? { t: o.t, at, d: o.rec } : { t: o.t, at, gone: 1, id: o.id };
      return {
        k,
        r: 0,
        at,
        d: (isLocal(o.t) ? 0 : 1) as 0 | 1,
        v: await seal(data, pad(JSON.stringify(content)), k),
      };
    }),
  );
  const files = await Promise.all(
    [...w.files].map(async ([name, bytes]) => {
      const k = await hiddenName(index, `file/${name}`);
      const d = (name.startsWith('receipt/') ? 1 : 0) as 0 | 1;
      return { k, d, v: bytes && (await seal(data, bytes, k)) };
    }),
  );
  // A tab that was paused while it only read has no lock, but the browser lets nobody write until it is done.
  const go = waiting();
  const rev = await vault
    .transaction('rw', vault.rows, vault.files, vault.meta, async () => {
      const r = ((await vault.meta.get('rev'))?.value ?? 0) + 1;
      go();
      await vault.meta.put({ key: 'rev', value: r });
      const old = await vault.rows.bulkGet(rows.map(x => x.k));
      await vault.rows.bulkPut(rows.map(({ k, v, d }, i) => ({ k, v, d, r, b: old[i]?.b ?? 0 })));
      // A deleted receipt leaves a note for the server, if there is an account.
      const tell = !!(await vault.meta.get('sync')),
        keep = (f: FileRow) => !!f.v || (tell && !!f.d);
      await vault.files.bulkPut(files.filter(keep));
      await vault.files.bulkDelete(files.filter(f => !keep(f)).map(f => f.k));
      return r;
    })
    .finally(go);
  seen = rev;
  const changed = new Set<Table>();
  ops.forEach((o, i) => {
    names.set(rows[i].k, [o.t, o.id]);
    times.set(rows[i].k, rows[i].at);
    if (o.rec) (maps[o.t] as Map<string, any>).set(o.id, o.rec);
    else maps[o.t].delete(o.id);
    changed.add(o.t);
  });
  publish(changed);
  channel?.postMessage(rev);
}
/** Shorthand for the commonest changes. */
export const put = <T extends Table>(t: T, ...recs: Records[T][]) => change(w => void w.put(t, ...recs));
/** Changes some fields of one record. */
export const update = <T extends Table>(t: T, id: string, patch: Partial<Records[T]>) =>
  change(w => void w.update(t, id, patch));
/** Deletes records. */
export const remove = (t: Table, ...ids: string[]) => change(w => void w.remove(t, ...ids));
/** All records of a table, unsorted. For code outside screens. */
export const records = <T extends Table>(t: T): Records[T][] => [...maps[t].values()] as Records[T][];

/** Files are read when needed, not kept in memory. */
export async function readFile(name: string): Promise<Bytes | null> {
  const { data, index } = currentKeys(),
    k = await hiddenName(index, `file/${name}`),
    f = await vault.files.get(k);
  if (f) return f.v && open(data, f.v, k);
  const far = await elsewhere?.(k);
  if (!far) return null;
  const bytes = await open(data, far, k);
  await keepFile({ k, v: far, d: 0 });
  return bytes;
}
const keepFile = (f: FileRow) => exclusive(() => vault.files.add(f).catch(() => {})); // another tab may have been first
/** Where to look for a receipt added on another device. Null: there is none. Throws when it cannot be reached. */
let elsewhere: ((k: string) => Promise<Bytes | null>) | undefined;
/** Sets where to fetch a receipt that is not on this device. */
export const lookElsewhere = (f: typeof elsewhere) => void (elsewhere = f);
/** Values for this device only. Never in a backup. */
export const local = {
  /** The value, or undefined. */
  get: async <T>(key: string) => maps.device.get(key)?.value as T | undefined,
  /** Saves a value. */
  set: (key: string, value: unknown) => put('device', { id: key, value }),
  /** Deletes values. */
  del: (...keys: string[]) => remove('device', ...keys),
};
/** Deletes everything, keys included. Other open tabs start over. */
export async function erase() {
  await exclusive(destroy);
  maps = empty();
  publish(ALL);
  channel?.postMessage('erased');
}
/** Takes the readable copy out of memory. */
export function forget() {
  maps = empty();
  names = new Map();
  times = new Map();
  seen = 0;
  publish(ALL);
}
