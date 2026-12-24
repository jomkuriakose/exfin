/**
 * Locking ExFin at once, by itself after a time or with the button at the top of the page.
 * @module
 */
import { exclusive, forget } from './store';
import { forgetKeys, lockState } from './vault';

const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('exfin-lock');
(channel as unknown as { unref?: () => void } | null)?.unref?.(); // lets the test runner exit
if (channel) channel.onmessage = () => lockNow();

/** Locks this tab. Starting over is the surest way to take everything readable out of memory. */
export function lockNow() {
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
