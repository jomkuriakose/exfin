/**
 * Loads the screens. This starts as soon as ExFin does and takes them all at once, so changing screens never waits,
 * and a new version can't take away a screen that an open page still needs.
 * @module
 */
import { useSyncExternalStore } from 'react';

type Screens = typeof import('../screens');
let screens: Screens | 'failed' | null = null;
const waiting = new Set<() => void>(),
  arrived = (s: typeof screens) => {
    screens = s;
    waiting.forEach(f => f());
  };
// In a function of its own: written as import().then(), the build puts the second step inside its own loading of the
// styles, and it never runs when those fail.
const load = () => import('../screens');
load().then(arrived, () => arrived('failed'));
/**
 * Starts ExFin again after the screens could not be loaded. Safari on iPhone remembers for a while that a file failed,
 * also over a refresh, so it is first told to ask for those files afresh.
 */
export async function loadAgain() {
  arrived(null); // shows at once that the press counted
  const files = [...document.querySelectorAll<HTMLLinkElement>('link[href*="/assets/screens-"]')].map(l => l.href);
  await Promise.race([
    Promise.allSettled(files.map(f => fetch(f, { cache: 'reload' }))),
    new Promise(done => setTimeout(done, 5000)),
  ]);
  location.reload();
}

/** The screens; null while they load, and 'failed' if they could not be loaded. */
export const useScreens = () =>
  useSyncExternalStore(
    f => {
      waiting.add(f);
      return () => waiting.delete(f);
    },
    () => screens,
  );
