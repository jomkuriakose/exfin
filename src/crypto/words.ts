/**
 * Twelve recovery words, in the standard BIP-39 form: 128 random bits and a 4-bit check for typing mistakes.
 * @module
 */
import { keyFromSecret, open, random, type Bytes } from './box';
import { WORDS } from './wordlist';

const check = async (secret: Bytes) => new Uint8Array(await crypto.subtle.digest('SHA-256', secret))[0] >> 4;
const bits = (n: number, width: number) => n.toString(2).padStart(width, '0');

/** A new secret for recovery words. */
export const newSecret = () => random(16);
/** The 12 words for a secret. */
export async function toWords(secret: Bytes): Promise<string[]> {
  const all = [...secret].map(b => bits(b, 8)).join('') + bits(await check(secret), 4);
  return all.match(/.{11}/g)!.map(b => WORDS[parseInt(b, 2)]);
}
/** What was typed is not a set of recovery words. */
export class WrongWords extends Error {}
/** Accepts any spacing and capitals. The first four letters of a word are enough to tell it apart. */
export async function fromWords(typed: string): Promise<Bytes> {
  const list = typed
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
  if (list.length !== 12) throw new WrongWords(`Enter all 12 words. There are ${list.length} here.`);
  const found = list.map(w => {
    const i = WORDS.findIndex(x => x === w || (w.length >= 4 && x.startsWith(w)));
    if (i < 0) throw new WrongWords(`“${w}” is not one of the recovery words. Check the spelling.`);
    return bits(i, 11);
  });
  const all = found.join('');
  const secret = Uint8Array.from(all.slice(0, 128).match(/.{8}/g)!, b => parseInt(b, 2));
  if ((await check(secret)) !== parseInt(all.slice(128), 2))
    throw new WrongWords('These words don’t go together. Check the order and spelling.');
  return secret;
}
/** The account key, from the recovery words and what they lock. */
export const accountFromWords = async (secret: Bytes, lock: { salt: Bytes; box: Bytes }) =>
  open(await keyFromSecret(secret, lock.salt, 'exfin/words'), lock.box, 'exfin/lock/words');
