import { destroy, forgetKeys, start, vault } from '../src/data/vault';
import { change, forget, getData, load } from '../src/data/store';
import { saveWords } from '../src/backup/file';
import { newSecret, toWords } from '../src/crypto/words';
import { data } from './helpers';

/** A new, empty ExFin. */
export async function fresh() {
  await destroy();
  forget();
  await start();
  await load();
  await change(w => void w.put('settings', data().settings));
}
/** As if the app was closed and opened again: nothing is left in memory. */
export async function reopen() {
  forgetKeys();
  forget();
  const state = await start();
  if (state === 'open') await load();
  return state;
}
export async function giveWords() {
  const secret = newSecret();
  await saveWords(secret);
  return (await toWords(secret)).join(' ');
}
export const ids = () => getData().transactions.map(t => t.id);
/** Every byte on the disk, as text. */
export async function onDisk() {
  const out: string[] = [];
  const walk = (v: unknown): void => {
    if (v instanceof Uint8Array) out.push(Buffer.from(v).toString('latin1'));
    else if (v && typeof v === 'object' && !(v instanceof CryptoKey)) Object.values(v).forEach(walk);
    else out.push(String(v));
  };
  for (const t of vault.tables) walk(await t.toArray());
  return out.join('\n');
}
