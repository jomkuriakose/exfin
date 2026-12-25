/**
 * Remembers the last look of ExFin: the only thing kept outside the encrypted storage, because the lock screen needs
 * it before anything can be decrypted. It holds the name of the design, light or dark, and colour values.
 * `public/look.js` reads it too, before anything is drawn.
 * @module
 */
const KEY = 'look';
/** The look of the last time, or null. */
export function lastLook(): unknown {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    return null;
  }
}
/** Keeps a look for the next start. Without room for it, only the lock screen looks plain. */
export function keepLook(look: object) {
  try {
    localStorage.setItem(KEY, JSON.stringify(look));
  } catch {
    // See above.
  }
}
