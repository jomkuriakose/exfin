/**
 * New versions of ExFin. A version is loaded completely before it is offered, and starts when the person agrees. Safari can
 * also open it by itself, see vite.config.ts.
 * Data is kept apart from the program, so an update never touches it.
 * @module
 */
import { useEffect, useRef, useState } from 'react';
import { network } from '../data/network';
import { notesBetween, type Release } from '../lib/releases';

/** The version in use, and the day of its last change. Filled in when ExFin is built. */
export const VERSION = { name: __VERSION__, date: __DATE__ };

/** The browser refuses script addresses that don't come from here. This is the only one ExFin needs. */
const workerUrl = (): string => {
  const tt = (
      window as { trustedTypes?: { createPolicy(name: string, o: object): { createScriptURL(u: string): unknown } } }
    ).trustedTypes,
    url = './sw.js';
  return tt ? (tt.createPolicy('exfin', { createScriptURL: () => url }).createScriptURL(url) as string) : url;
};
/** What a screen can do about updates. */
export interface Update {
  /** A new version is loaded and waits. */
  ready: boolean;
  /** Starts the new version. */
  apply: () => void;
  /** Looks for a new version. Null when this browser or address can't. Returns whether there is one. */
  check: (() => Promise<boolean>) | null;
}
/** Resolves once a new version has been loaded, or has failed to. */
const loaded = (w: ServiceWorker) =>
  new Promise<boolean>(done => {
    const look = () => {
      if (w.state === 'installed' || w.state === 'activated') done(true);
      else if (w.state === 'redundant') done(false);
    };
    w.addEventListener('statechange', look);
    look();
  });
/**
 * What the version that waits brings. It was loaded together with that version, so this works offline too. The copy
 * is looked up by hand, because an ordinary request would be answered with the notes of the version in use.
 */
export async function updateNotes(): Promise<Release[]> {
  const found: Release[] = [];
  for (const k of await caches.keys()) {
    if (!k.startsWith('exfin-')) continue;
    const kept = await (await caches.open(k)).match('./notes.json', { ignoreVary: true });
    if (kept) found.push(...notesBetween([...__RELEASES__, ...found], await kept.json()));
  }
  return found;
}
/** Follows new versions. Used once, by App. */
export function useUpdate(): Update {
  const [update, setUpdate] = useState<ServiceWorker | 'running' | null>(null),
    [able, setAble] = useState(false),
    reg = useRef<ServiceWorkerRegistration | null>(null);
  useEffect(() => {
    if (!('serviceWorker' in navigator && import.meta.env.PROD)) return;
    navigator.serviceWorker.register(workerUrl()).then(
      r => {
        reg.current = r;
        setAble(true);
        const mine = import.meta.url.split('/').pop()!,
          offer = async (w: ServiceWorker) => {
            // This page can be that version already, see below. Then the version starts by itself, and there is nothing to offer.
            const same = await new Promise<boolean>(done => {
              const c = new MessageChannel();
              c.port1.onmessage = e => done(e.data);
              setTimeout(() => done(false), 1000);
              w.postMessage({ page: mine }, [c.port2]);
            });
            if (!same) setUpdate(w);
          },
          watch = (w: ServiceWorker | null) => {
            const look = () => {
              if (w?.state === 'installed' && r.active && r.active !== w)
                void offer(w); /* not on a first visit, when w itself becomes the active one */
            };
            w?.addEventListener('statechange', look);
            look();
          };
        if (navigator.serviceWorker.controller) watch(r.waiting);
        watch(r.installing);
        // When its files come fast, a version can be there already before the browser says that it is coming.
        r.addEventListener('updatefound', () => watch(r.installing ?? r.waiting));
        // An iPhone starting the installed app can switch to a new version before this page runs, and then no event says so.
        // So compare the file this page came from with the one that opens next time.
        const differs = async () => {
          const a = await fetch('./'),
            next = a.ok ? /assets\/(index-[\w-]+\.js)/.exec(await a.text())?.[1] : undefined;
          return !!next && next !== mine;
        };
        navigator.serviceWorker.addEventListener('controllerchange', () => {
          void differs().then(
            d => d && setUpdate(u => u ?? 'running'),
            () => {},
          );
        });
        // Whether this page is of a version that was in use here before. The mark is set when a version starts.
        const before = async () => {
          for (const k of await caches.keys()) {
            const c = await caches.open(k);
            if ((await c.match(import.meta.url, { ignoreVary: true })) && (await c.match('./since'))) return true;
          }
          return false;
        };
        void (async () => {
          // It can also be the other way round: Safari may open the page from the server, see vite.config.ts, while an older one
          // is kept. Update would only lead back to that. The version of this page is fetched below, and then starts.
          if ((await differs()) && (await before())) setUpdate(u => u ?? 'running');
          // Not every browser looks for a new version by itself when ExFin opens.
          if (r.active && network() !== 'offline') await r.update();
        })().catch(() => {});
        // Phones keep the app open in the background for days, so look again each time it comes back. Offline, this fails quietly.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible' && network() !== 'offline') void r.update().catch(() => {});
        });
      },
      () => {},
    );
  }, []);
  return {
    ready: !!update,
    apply: () => {
      if (!update) return;
      // The one that waits now, as a still newer version may have taken its place. If none waits, it has started already,
      // for example because Update was pressed in another tab. Then the browser has nothing more to say, and this page only has to open again.
      const waiting = reg.current?.waiting;
      if (!waiting) return location.reload();
      navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
      waiting.postMessage('update');
      setTimeout(() => location.reload(), 5000); // in case the browser never says that it switched
    },
    check: able
      ? async () => {
          const r = reg.current!;
          try {
            await r.update();
          } catch {
            throw new Error('Could not look for a new version. Check your connection.');
          }
          if (r.installing && !(await loaded(r.installing)))
            throw new Error('The new version could not be loaded completely. Try again later.');
          return !!r.waiting || !!update;
        }
      : null,
  };
}
