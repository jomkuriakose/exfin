/**
 * Backups in a folder on this device. If Dropbox, OneDrive or iCloud keeps that folder, they are in that cloud too.
 * Needs no account and no internet. Belongs to this device only, and is not in a backup or sent to the others.
 *
 * Only Chrome, Edge and browsers made from the same parts let a website keep a folder. After ExFin was closed, they may
 * ask again before it is used, and they only ask after a tap or click.
 * @module
 */
import { getData, local } from '../data/store';
import { folderHandle, keepFolderHandle } from '../data/vault';
import { stamp } from '../lib/dates';
import type { BackupFrequency } from '../lib/types';
import { DAYS, haveEverything, surplus } from './drive';
import { encodeNow } from './file';

/** What this device knows about its folder. The folder itself is kept by the browser. */
export interface FolderLink {
  /** The folder's name. Browsers don't say where it is. */
  name: string;
  frequency: BackupFrequency;
  last?: { at: number; size: number };
  /** The backups made here, newest first. Only these are ever deleted. */
  made: { name: string; size: number }[];
}
/** Not yet in the types that come with TypeScript. */
type Handle = FileSystemDirectoryHandle & {
  queryPermission?(o: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission?(o: { mode: 'readwrite' }): Promise<PermissionState>;
};
type Picker = { showDirectoryPicker?(o: { id: string; mode: 'readwrite' }): Promise<Handle> };

/** The browser wants the person to allow the folder again. */
export class FolderNotAllowed extends Error {
  constructor() {
    super('ExFin may not use the backup folder. Press Back up to folder, and allow it when the browser asks.');
  }
}
const GONE = 'The backup folder can’t be found. It may have been moved, renamed or deleted. Choose it again.';
/** Whether this browser can keep backups in a folder. */
export const canUseFolder = () => !!(window as Picker).showDirectoryPicker;
/** The folder in use on this device, if there is one. */
export const folderNow = () => getData().device.folder as FolderLink | undefined;

/**
 * Lets the person choose a folder.
 * @returns false when they changed their mind
 */
export async function chooseFolder(): Promise<boolean> {
  let handle: Handle;
  try {
    handle = await (window as Picker).showDirectoryPicker!({ id: 'exfin', mode: 'readwrite' });
  } catch (e) {
    if ((e as Error).name === 'AbortError') return false;
    throw e;
  }
  const before = folderNow(),
    old = await folderHandle();
  // The same folder again, for example after it was moved: go on with the list of backups.
  const same = !!before && !!old && (await handle.isSameEntry(old).catch(() => false));
  await keepFolderHandle(handle);
  await local.set('folder', {
    name: handle.name,
    frequency: before?.frequency ?? 'daily',
    made: same ? before.made : [],
    ...(same && before.last && { last: before.last }),
  } satisfies FolderLink);
  return true;
}
/** Stops using the folder. The backups in it stay. */
export async function forgetFolder() {
  await local.del('folder');
  await keepFolderHandle(null);
}
/** Changes how often a backup is made. */
export const setFolderFrequency = async (frequency: BackupFrequency) => {
  const f = folderNow();
  if (f) await local.set('folder', { ...f, frequency } satisfies FolderLink);
};
/**
 * The folder, if it may be used now.
 * @param ask whether the browser may ask the person. Works only straight after a tap or click
 */
async function openFolder(ask: boolean): Promise<Handle> {
  const h = (await folderHandle()) as Handle | undefined;
  if (!h) throw new Error(GONE);
  const how = { mode: 'readwrite' } as const;
  let state = (await h.queryPermission?.(how)) ?? 'granted';
  if (state !== 'granted' && ask) state = (await h.requestPermission?.(how)) ?? 'granted';
  if (state !== 'granted') throw new FolderNotAllowed();
  return h;
}
/** Writes a file and checks that all of it arrived. Leaves no half file behind. */
async function write(folder: Handle, name: string, blob: Blob) {
  const file = await folder.getFileHandle(name, { create: true });
  try {
    const to = await file.createWritable();
    try {
      await to.write(blob);
      await to.close();
    } catch (e) {
      await to.abort().catch(() => {});
      throw e;
    }
    if ((await file.getFile()).size !== blob.size) throw new Error('The backup was not saved completely. Try again.');
  } catch (e) {
    await folder.removeEntry(name).catch(() => {});
    throw e;
  }
}
/** Whether something changed since the last backup, and that one is old enough. */
export async function folderBackupDue(): Promise<boolean> {
  const f = folderNow();
  if (!f || f.frequency === 'off') return false;
  const last = f.last?.at ?? 0;
  return ((await local.get<number>('changedAt')) ?? 0) > last && Date.now() - last > DAYS[f.frequency] * 864e5;
}
/** One tab at a time, so that two open tabs don't both make the backup that is due. */
const alone = <T>(f: () => Promise<T>): Promise<T> =>
  navigator.locks ? (navigator.locks.request('exfin-folder', f) as Promise<T>) : f();
/**
 * Makes a backup in the folder.
 * @param asked true when the person pressed a button. Otherwise it is made only if one is due, and nothing is asked
 * @returns whether one was made
 */
export async function backupToFolder(asked: boolean): Promise<boolean> {
  // First, because the browser only asks shortly after the press.
  const folder = await openFolder(asked);
  return alone(async () => {
    if (!asked && !(await folderBackupDue())) return false;
    await haveEverything();
    const at = Date.now(),
      blob = await encodeNow(),
      name = `exfin-backup-${stamp()}.exfin`;
    try {
      await write(folder, name, blob);
    } catch (e) {
      const why = (e as Error).name;
      if (why === 'NotFoundError') throw new Error(GONE);
      if (why === 'NotAllowedError') throw new FolderNotAllowed();
      if (why === 'QuotaExceededError') throw new Error('There is not enough space for the backup.');
      throw e;
    }
    const f = folderNow();
    if (!f) return true; // meanwhile the person stopped using the folder
    const made = [{ name, size: blob.size }, ...f.made.filter(m => m.name !== name)],
      old = new Set(surplus(made, blob.size).map(m => m.name));
    // Older ones go only after the new one is complete. One that can't be deleted, or was already, is no reason to fail.
    for (const n of old) await folder.removeEntry(n).catch(() => {});
    await local.set('folder', {
      ...f,
      last: { at, size: blob.size },
      made: made.filter(m => !old.has(m.name)),
    } satisfies FolderLink);
    return true;
  });
}
