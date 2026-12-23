/**
 * Loads the screens. This starts as soon as ExFin does and takes them all at once, so changing screens never waits,
 * and a new version can't take away a screen that an open page still needs.
 * @module
 */
import { useSyncExternalStore } from 'react';

type Screens = typeof import('../screens');
let screens: Screens | 'failed' | null = null;
const waiting = new Set<() => void>(),
  arrived = (s: Screens | 'failed') => {
    screens = s;
    waiting.forEach(f => f());
  };
import('../screens').then(arrived, () => arrived('failed'));

/** The screens; null while they load, and 'failed' if they could not be loaded. */
export const useScreens = () =>
  useSyncExternalStore(
    f => {
      waiting.add(f);
      return () => waiting.delete(f);
    },
    () => screens,
  );
