/**
 * Opens the newest ExFin backup in a folder. Only reads: no file is changed, and nothing is sent anywhere.
 * @module
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { FOREIGN, is, NEW, split, unpack, type BackupDoc } from '../src/backup/format';
import { open, openKeys, type Bytes } from '../src/crypto/box';
import { accountFromWords, fromWords } from '../src/crypto/words';
import { DEFAULT_SETTINGS, SORT } from '../src/data/tables';
import { withCategories } from '../src/lib/categories';
import type { Data } from '../src/lib/types';

/** Something the person can put right. The text says how. */
export class Problem extends Error {}
/** The data of one backup, and when it was made. */
export interface Opened {
  data: Data;
  made: Date;
  file: string;
  /** Newer files that did not open, so an answer can say that it may be out of date. */
  failed: string[];
}
/** A larger file is not a backup of money and receipts. */
const LARGEST = 1e9;

/** The backups in a folder, the newest file first. */
export async function backupsIn(folder: string): Promise<{ path: string; at: number; size: number }[]> {
  const names = await readdir(folder).catch(() => {
    throw new Problem(`The folder ${folder} can’t be read. Run "setup" again and choose another one.`);
  });
  const found = await Promise.all(
    names
      .filter(n => /\.exfin(\.txt)?$/.test(n)) // Android shares it as text
      .map(async n => {
        const path = join(folder, n),
          s = await stat(path).catch(() => null);
        return s?.isFile() && s.size <= LARGEST ? { path, at: s.mtimeMs, size: s.size } : null;
      }),
  );
  return found.filter(x => !!x).sort((a, b) => b.at - a.at);
}
const bytes = async (path: string): Promise<Bytes> => {
  const u = new Uint8Array(await readFile(path));
  if (!is(u, NEW)) throw new Problem(`${FOREIGN} Or it was made before recovery words existed: make a new one.`);
  return u;
};
/** The account key behind the words, as the newest backup in the folder has it. */
export async function keyFor(folder: string, typed: string): Promise<{ key: Bytes; file: string }> {
  const [newest] = await backupsIn(folder);
  if (!newest)
    throw new Problem(
      `There is no ExFin backup in ${folder}. In ExFin, open Backup and press Choose a folder, or Download backup.`,
    );
  const secret = await fromWords(typed),
    { lock } = split(await bytes(newest.path));
  const key = await accountFromWords(secret, lock).catch(() => {
    throw new Problem('These words don’t open the newest backup. It may have been made with other words.');
  });
  await openFile(newest.path, key);
  return { key, file: newest.path };
}
async function openFile(path: string, key: Bytes): Promise<BackupDoc> {
  const { front, salt, body } = split(await bytes(path)),
    keys = await openKeys(key);
  return unpack(await open(await keys.backup(salt), body, front));
}
/** A backup as the calculations expect it. Receipts are left out: nothing here uses them. */
export function dataOf(doc: BackupDoc): Data {
  const d: any = { settings: { ...DEFAULT_SETTINGS, ...doc.tables.settings[0] } };
  for (const t of [
    'accounts',
    'transactions',
    'people',
    'groups',
    'tags',
    'budgets',
    'recurring',
    'rules',
    'holdings',
  ] as const)
    d[t] = SORT[t] ? [...doc.tables[t]].sort(SORT[t] as any) : doc.tables[t];
  d.tags = withCategories(d.tags, d.groups);
  return d;
}

/**
 * Reads a folder again and again. A backup is opened once, until there is a newer one.
 * @param folder where the backups are
 * @param key the account key
 */
export function reader(folder: string, key: () => Promise<Bytes>) {
  let last: { mark: string; opened: Opened } | undefined;
  return async (): Promise<Opened> => {
    const files = (await backupsIn(folder)).slice(0, 5),
      mark = files.map(f => `${f.path} ${f.at} ${f.size}`).join('\n');
    if (last?.mark === mark) return last.opened;
    if (!files.length)
      throw new Problem(
        `There is no ExFin backup in ${folder}. In ExFin, open Backup and press Choose a folder, or Download backup.`,
      );
    const k = await key(),
      failed: string[] = [];
    let best: Opened | undefined;
    // An old backup that was downloaded again is a new file, so the date inside decides.
    for (const f of files) {
      try {
        const doc = await openFile(f.path, k),
          made = new Date(doc.createdAt);
        if (!best || made > best.made) best = { data: dataOf(doc), made, file: f.path, failed };
      } catch {
        if (!best) failed.push(f.path);
      }
    }
    if (!best)
      throw new Problem(
        `No backup in ${folder} opens with the saved key. If you have new recovery words, run "setup" again.`,
      );
    last = { mark, opened: best };
    return best;
  };
}
