/**
 * What has to go to the server, and what to do with what comes back. Works on encrypted rows, without network.
 *
 * When two devices changed the same record, the later change wins. The time is inside the encrypted
 * record, so the server can neither see it nor decide.
 * @module
 */
import { b64, hiddenName, join, open, seal, unb64, type Bytes, type Keys } from '../crypto/box';
import { receipt } from './actions';
import {
  catchUp,
  change,
  contentOf,
  exclusive,
  isLocal,
  local,
  pad,
  readFile,
  records,
  SYNCED,
  tableOf,
  TABLES,
  tellReplaced,
  type Content,
  type DeviceRow,
  type Table,
} from './store';
import { noteOther, type Moved } from './note';
import type { Self } from '../lib/sharing';
import {
  currentKeys,
  forgetKeys,
  useWordsLock,
  vault,
  wordsLock,
  type FileRow,
  type Lock,
  type Locks,
  type Row,
} from './vault';

type Cursor = [number, string];
interface Sync {
  user: string;
  after: Cursor;
  at?: number;
  /** The account key was changed here, and the server does not know yet. Nothing else is sent before that. */
  newKey?: NewKey;
}
/** What the server needs to replace the account's key. */
export interface NewKey {
  was: string;
  proof: string;
  lock: SealedLock;
  name: string;
}
/** One encrypted record on its way. `k` is its hidden name and `b` the version it is based on. */
export interface Sent {
  k: string;
  b: number;
  v: string;
}
/** The server's answer: which records it took, and what is new. */
export interface Reply {
  rev: number;
  accepted: string[];
  rows: { k: string; r: number; v: string }[];
  after: Cursor;
}
const getSync = async (): Promise<Sync | undefined> => (await vault.meta.get('sync'))?.value;
/** The state of syncing on this device. Undefined when it is off. */
export const syncInfo = getSync;

/** A value only the account key can produce. It proves to the server that this device may take part. */
export const proofOf = (keys: Keys = currentKeys()) => hiddenName(keys.index, 'exfin/proof');
/** Encrypts a short text for the server, such as the name of this device. */
export const sealText = async (s: string, keys: Keys = currentKeys()) =>
  b64(await seal(keys.data, pad(s), 'exfin/text'));
/** Reads a text made by {@link sealText}. */
export const openText = async (s: string) =>
  new TextDecoder().decode(await open(currentKeys().data, unb64(s), 'exfin/text')).trimEnd();

/** Starts sending everything on this device to the account. Picks up where it left off if it was on before. */
export async function turnOnSync(user: string, again = false) {
  const files = new Set(
    await Promise.all(records('attachments').map(a => hiddenName(currentKeys().index, `file/${receipt(a.id)}`))),
  );
  await exclusive(async () => {
    if (!again && (await getSync())?.user === user) return;
    await catchUp();
    await vault.transaction('rw', vault.rows, vault.files, vault.meta, async () => {
      await vault.rows.toCollection().modify(r => {
        const t = tableOf(r.k);
        r.b = 0;
        r.d = t && !isLocal(t) ? 1 : 0;
      });
      await vault.files.toCollection().modify(f => {
        f.d = files.has(f.k) ? 1 : 0;
      });
      await vault.meta.put({ key: 'sync', value: { user, after: [0, ''] } satisfies Sync });
    });
  });
}
/** How many changes have not been sent yet. */
export const pendingCount = async () =>
  (await vault.rows.where('d').equals(1).count()) + (await vault.files.where('d').equals(1).count());

/** The next changes to send: a batch small enough for one request. */
export async function nextBatch(): Promise<{ after: Cursor; push: Sent[]; sent: Map<string, number> }> {
  const s = await getSync();
  if (!s) throw new Error('Sync is off.');
  const push: Sent[] = [],
    sent = new Map<string, number>();
  let size = 0;
  for (const row of await vault.rows.where('d').equals(1).limit(400).toArray()) {
    if (!row.v) continue;
    if (size && size + row.v.length > 400_000) break;
    size += row.v.length;
    push.push({ k: row.k, b: row.b ?? 0, v: b64(row.v) });
    sent.set(row.k, row.r);
  }
  return { after: s.after, push, sent };
}
/** Applies the server's answer in one step. */
export async function settle(sent: Map<string, number>, reply: Reply) {
  const { data } = currentKeys(),
    moved: Moved[] = [];
  await exclusive(async () => {
    const s = await getSync();
    if (!s) return;
    const put = new Map<string, Row>(),
      news = new Set<string>();
    for (const row of await vault.rows.bulkGet(reply.accepted))
      // Changed again while it was on its way: it stays marked, now based on what the server has.
      if (row) put.set(row.k, { ...row, b: reply.rev, d: sent.get(row.k) === row.r ? 0 : 1 });

    const mine = await vault.rows.bulkGet(reply.rows.map(r => r.k));
    const read = (k: string, v: Bytes | null) =>
      v ? contentOf(data, { k, v }).catch((): Content | undefined => undefined) : Promise.resolve(undefined);
    await Promise.all(
      reply.rows.map(async (far, i) => {
        const here = put.get(far.k) ?? mine[i];
        if (here && (here.b ?? 0) >= far.r) return; // already have it
        const v = unb64(far.v),
          theirs = await read(far.k, v);
        const valid = theirs && SYNCED.includes(theirs.t);
        if (here) {
          const ours = await read(far.k, here.v);
          // Ours goes back up if theirs is older, or unreadable and so not from one of your devices.
          if (ours && (!valid || (ours.at ?? 0) > (theirs.at ?? 0)))
            return void put.set(far.k, { ...here, b: far.r, d: 1 });
        }
        news.add(far.k);
        put.set(far.k, { k: far.k, v, b: far.r, d: 0, r: 0 });
      }),
    );
    await catchUp(); // what another tab wrote is no news
    await vault.transaction('rw', vault.rows, vault.meta, async () => {
      const r = ((await vault.meta.get('rev'))?.value ?? 0) + 1;
      if (news.size) await vault.meta.put({ key: 'rev', value: r });
      await vault.rows.bulkPut([...put.values()].map(x => (news.has(x.k) ? { ...x, r } : x)));
      await vault.meta.put({ key: 'sync', value: { ...s, after: reply.after, at: Date.now() } satisfies Sync });
    });
    await catchUp(moved);
  });
  if (moved.length && (await local.get('complete'))) await change(w => noteOther(w, moved), 'sync');
}

/* ---------- Receipts ---------- */
/** The next receipt to send or delete on the server. */
export const nextFile = (): Promise<FileRow | undefined> => vault.files.where('d').equals(1).first();
/** Notes that the server has a receipt, or has deleted it. */
export const fileDone = (k: string, deleted: boolean) =>
  deleted
    ? vault.files
        .where({ k })
        .filter(f => !f.v)
        .delete()
    : vault.files.update(k, { d: 0 });

/* ---------- The lock made by the recovery words ---------- */
/** The account key, locked by the recovery words, as the server keeps it. */
export interface SealedLock {
  salt: string;
  box: string;
  /** Shows that a device with the account key made this lock, so the server cannot slip in another. */
  seal: string;
}
/**
 * The words' lock in the form the server keeps.
 * @param l the lock. Without it, the one in use here.
 */
export async function sealedLock(l?: Lock, keys: Keys = currentKeys()): Promise<SealedLock> {
  l ??= await wordsLock();
  if (!l) throw new Error('Save your recovery words first.');
  return {
    salt: b64(l.salt),
    box: b64(l.box),
    seal: b64(await seal(keys.data, join(l.salt, l.box), 'exfin/words-lock')),
  };
}
/** The lock from the server's form. */
export const lockFrom = (l: SealedLock): Lock => ({ salt: unb64(l.salt), box: unb64(l.box) });
/** Starts using the words set on another device. Says whether it was genuine. */
export async function takeLock(l: SealedLock): Promise<boolean> {
  const lock = lockFrom(l),
    inside = await open(currentKeys().data, unb64(l.seal), 'exfin/words-lock').catch(() => null);
  if (!inside || b64(inside) !== b64(join(lock.salt, lock.box))) return false;
  await useWordsLock(lock);
  return true;
}

/* ---------- Joining an account from another device ---------- */
/**
 * Moves this device to the account's key. With `keep`, what is here is encrypted again with that key and
 * added to the account; without it, it is dropped. Everything is prepared first and written in one step.
 */
export async function moveToAccount(user: string, keys: Keys, locks: Locks, keep: boolean) {
  const rows: Row[] = [],
    files: FileRow[] = [];
  const add = async (t: Table, d: { id: string }, at: number) => {
    const k = await hiddenName(keys.index, `${t}/${d.id}`),
      content: Content = { t, at, d };
    rows.push({ k, r: 1, b: 0, d: t === 'device' ? 0 : 1, v: await seal(keys.data, pad(JSON.stringify(content)), k) });
  };
  // Time 0: if the account already has the same record, for example from the same backup, the account's one stays.
  for (const t of TABLES) if (keep && t !== 'settings') await Promise.all(records(t).map(r => add(t, unshared(r), 0)));
  // Used only if the account has no Drive connection of its own.
  await Promise.all(
    records('drive')
      .filter(r => r.on)
      .map(r => add('drive', r, 0)),
  );
  await Promise.all(
    records('device')
      .filter(r => !DROP.includes(r.id))
      .map(r => add('device', r, Date.now())),
  );
  for (const [id, value] of [
    ['wordsSaved', Date.now()],
    ['account', user],
    ['user', user],
    ['sentLock', b64(locks.words!.box)],
  ] as const)
    await add('device', { id, value } as DeviceRow, Date.now());
  if (keep)
    for (const a of records('attachments')) {
      const bytes = await readFile(receipt(a.id)),
        k = await hiddenName(keys.index, `file/${receipt(a.id)}`);
      if (bytes) files.push({ k, d: 1, v: await seal(keys.data, bytes, k) });
    }
  await exclusive(() =>
    vault.transaction('rw', vault.rows, vault.files, vault.meta, async () => {
      await vault.rows.clear();
      await vault.files.clear();
      await vault.rows.bulkPut(rows);
      await vault.files.bulkPut(files);
      await vault.meta.bulkPut([
        { key: 'locks', value: locks },
        { key: 'rev', value: 1 },
        { key: 'sync', value: { user, after: [0, ''] } satisfies Sync },
      ]);
    }),
  );
  tellReplaced();
}
/**
 * Encrypts everything here again with another key for the same account, and marks it to be sent. Every record
 * keeps the time it was last changed and deleted ones stay deleted, so the usual rules settle any difference.
 * All of it is written in one step. The page must start again afterwards.
 */
export async function moveToNewKey(user: string, keys: Keys, locks: Locks, how: { newKey?: NewKey; self?: Self } = {}) {
  const old = currentKeys();
  await exclusive(async () => {
    await catchUp();
    const rows: Row[] = [],
      files: FileRow[] = [];
    const add = async (content: Content) => {
      const k = await hiddenName(keys.index, `${content.t}/${content.gone ? content.id : content.d.id}`);
      rows.push({
        k,
        r: 1,
        b: 0,
        d: isLocal(content.t) ? 0 : 1,
        v: await seal(keys.data, pad(JSON.stringify(content)), k),
      });
    };
    for (const row of await vault.rows.toArray()) {
      const c = row.v && (await contentOf(old.data, row as Row & { v: Bytes }).catch(() => null));
      if (!c || (c.t === 'device' && (c.gone || [...AFRESH, ...STAMPS].includes(c.d.id)))) continue;
      // The lost device knows the keys of everything shared.
      if (how.self && c.t === 'spaces' && !c.gone) {
        c.d.renew = true;
        c.at = Date.now();
      }
      // So that it can't reach the backups either. The page asks to connect again.
      if (how.newKey && c.t === 'drive' && !c.gone) {
        delete c.d.refresh;
        c.at = Date.now();
      }
      await add(c);
    }
    if (how.self) await add({ t: 'self', at: Date.now(), d: how.self });
    for (const [id, value] of [
      ['account', user],
      ['user', user],
      ['wordsSaved', Date.now()],
      ['sentLock', b64(locks.words!.box)],
    ] as const)
      await add({ t: 'device', at: Date.now(), d: { id, value } });
    for (const a of records('attachments')) {
      const name = `file/${receipt(a.id)}`,
        from = await hiddenName(old.index, name),
        f = await vault.files.get(from);
      if (!f?.v) continue;
      const k = await hiddenName(keys.index, name);
      files.push({ k, d: how.newKey ? 1 : f.d, v: await seal(keys.data, await open(old.data, f.v, from), k) });
    }
    await vault.transaction('rw', vault.rows, vault.files, vault.meta, async () => {
      await vault.rows.clear();
      await vault.files.clear();
      await vault.rows.bulkPut(rows);
      await vault.files.bulkPut(files);
      await vault.meta.bulkPut([
        { key: 'locks', value: locks },
        { key: 'rev', value: 1 },
        { key: 'sync', value: { user, after: [0, ''], newKey: how.newKey } satisfies Sync },
      ]);
    });
    forgetKeys(); // nothing may be saved with the old one any more
  });
  tellReplaced();
}
/** Notes that the server has the new account key. */
export const newKeyDone = () =>
  exclusive(async () => {
    const s = await getSync();
    if (s) await vault.meta.put({ key: 'sync', value: { ...s, newKey: undefined } satisfies Sync });
  });

/** Connections belong to the account they were made in. */
const unshared = <T extends object>(r: T): T => {
  const { share: _, user: __, link: ___, clash: ____, ...rest } = r as Record<string, unknown>;
  return rest as T;
};
/** About the old key. */
const AFRESH = ['undo', 'expired', 'complete'],
  STAMPS = ['wordsSaved', 'account', 'user', 'sentLock'];
/** And about the data that was here. */
const DROP = [...AFRESH, ...STAMPS, 'cursors', 'loose', 'token'];
