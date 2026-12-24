/**
 * Locking ExFin at once, by itself after a time or with the button at the top of the page.
 * @module
 */
import { exclusive, forget } from './store';
import { forgetKeys, lockState } from './vault';

const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('exfin-lock');
(channel as unknown as { unref?: () => void } | null)?.unref?.(); // lets the test runner exit
if (channel) channel.onmessage = () => lockNow();

let hide = () => {};
/** What takes the app off the screen before its data goes. Without it, the app would show itself as if it were new. */
export const onLock = (f: () => void) => void (hide = f);
/** Locks this tab. Starting over is the surest way to take everything readable out of memory. */
export function lockNow() {
  hide();
  forgetKeys();
  forget();
  location.reload();
}
/**
 * Locks ExFin in all its open tabs. The page stays in the address, so unlocking comes back to it.
 * @returns false if app lock is off: then there is nothing to lock with
 */
export async function lockAll(): Promise<boolean> {
  if (!(await lockState()).on) return false;
  // What was just entered is saved first. A tab that the phone has paused must not keep this one open.
  await Promise.race([exclusive(async () => {}), new Promise(done => setTimeout(done, 1500))]);
  channel?.postMessage('lock');
  lockNow();
  return true;
}
/**
 * The Back button of a phone would go through the pages seen before, all behind the lock, and seem to do nothing. So
 * this goes to the first of them and puts the present address there. Back then leaves ExFin, which closes the app.
 */
export function backLeaves() {
  const nav = (window as { navigation?: { currentEntry?: { index: number } | null } }).navigation,
    index = nav?.currentEntry?.index ?? 0,
    kept = sessionStorage.getItem('locked-at'),
    put = (hash: string) => {
      sessionStorage.removeItem('locked-at');
      history.replaceState(null, '', hash || '#/home');
    };
  if (index < 1) return kept !== null && put(kept);
  // Kept apart too: the first page may be from before a visit to Google, and then loads anew.
  const hash = kept ?? location.hash;
  sessionStorage.setItem('locked-at', hash);
  addEventListener('popstate', () => put(hash), { once: true });
  history.go(-index);
}
