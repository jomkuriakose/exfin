/**
 * Locking ExFin: with the button at the top of the page, or by itself when it has not been used for a while. And
 * staying unlocked when the page is only refreshed.
 * @module
 */
import { exclusive, forget } from './store';
import { b64, random } from '../crypto/box';
import { currentKeys, forgetKeys, isOpen, lockState, reopen } from './vault';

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
  worker()?.postMessage('locked');
  location.reload();
  // A step in the history that was already on its way makes the browser forget the loading.
  setTimeout(() => location.reload(), 2000);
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

/* ---------- By itself ---------- */
const MINUTE = 60_000;
/** Using one tab counts for the others too. */
const usedToo = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('exfin-used');
(usedToo as unknown as { unref?: () => void } | null)?.unref?.();
let used = 0;
/** How long ExFin may go unused. Someone who wants it locked on leaving gets a minute while it is in front of them. */
const allowed = (lockAfter: number) => Math.max(lockAfter, 1) * MINUTE;
/**
 * Locks ExFin by itself after the chosen time without a touch, a key or a scroll, in sight or not. Phones and
 * sleeping computers pause timers, so the time is also checked on return, before anything counts as use.
 * @returns stops it
 */
export function autoLock(): () => void {
  let told = 0,
    leaving = false;
  used = Date.now();
  const check = async (touched = false) => {
    if (Date.now() - used >= MINUTE) {
      const l = await lockState();
      if (l.on && Date.now() - used >= allowed(l.lockAfter)) return lockNow();
    }
    if (touched) used = Date.now();
  };
  const touch = () => {
    const now = Date.now();
    if (now - used >= MINUTE) return void check(true);
    used = now;
    if (now - told < 10_000) return;
    told = now;
    usedToo?.postMessage(now);
  };
  const seen = async () => {
    if (document.visibilityState === 'visible') return check();
    const l = await lockState();
    // A refresh hides the page for a moment too. That is not leaving.
    if (l.on && !l.lockAfter && !leaving && document.visibilityState === 'hidden') lockNow();
  };
  const leave = () => {
    leaving = true;
    handOver();
  };
  // Back to a page that the browser had kept whole.
  const again = async (e: PageTransitionEvent) => {
    if (!e.persisted) return;
    leaving = false;
    drop();
    const l = await lockState();
    if (l.on && !l.lockAfter) lockNow();
    else void check();
  };
  if (usedToo) usedToo.onmessage = e => void (used = Math.max(used, Number(e.data) || 0));
  const timer = setInterval(() => void check(), 5000),
    how = { capture: true, passive: true },
    uses = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchmove', 'scroll', 'input'];
  for (const u of uses) addEventListener(u, touch, how);
  document.addEventListener('visibilitychange', seen);
  addEventListener('pagehide', leave);
  addEventListener('pageshow', again);
  return () => {
    clearInterval(timer);
    if (usedToo) usedToo.onmessage = null;
    for (const u of uses) removeEventListener(u, touch, how);
    document.removeEventListener('visibilitychange', seen);
    removeEventListener('pagehide', leave);
    removeEventListener('pageshow', again);
  };
}

/* ---------- Refreshing the page ---------- */
/*
 * A refresh empties the page's memory, keys included. The service worker (vite.config.ts) lives on beside the page, so
 * it holds them for those few seconds, in memory only: nothing that opens ExFin is written to the device. It gives
 * them once, to whoever has the ticket, which only this tab has. Without a worker, a refresh asks for the passphrase.
 */
const TICKET = 'refresh';
let registered: ServiceWorkerRegistration | undefined;
const worker = () => globalThis.navigator?.serviceWorker?.controller ?? registered?.active;
function handOver() {
  if (!isOpen() || !worker()) return;
  const ticket = b64(random(16));
  try {
    worker()!.postMessage({ keep: ticket, base: currentKeys().base, used });
    sessionStorage.setItem(TICKET, ticket);
  } catch {
    // A browser that can't pass keys on. It asks for the passphrase.
  }
}
function drop() {
  const ticket = sessionStorage.getItem(TICKET);
  sessionStorage.removeItem(TICKET);
  if (ticket) worker()?.postMessage({ drop: ticket });
}
/**
 * After a refresh: opens ExFin again if this tab had it open a moment ago.
 * @param locked whether that is needed. If not, what was kept is only thrown away
 * @returns whether ExFin is open now
 */
export async function stayOpen(locked: boolean): Promise<boolean> {
  const asked = navigator.serviceWorker?.getRegistration().then(
      r => (registered = r),
      () => undefined,
    ),
    ticket = sessionStorage.getItem(TICKET);
  if (!locked || !ticket) {
    if (ticket) void asked?.then(drop);
    return !locked;
  }
  sessionStorage.removeItem(TICKET);
  // After a forced refresh the page has no worker of its own, so the registered one is asked.
  await Promise.race([asked, new Promise(done => setTimeout(done, 1000))]);
  const from = worker();
  if (!from) return false;
  const kept = await new Promise<{ base: CryptoKey; used: number } | null>(done => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = e => done(e.data);
    setTimeout(() => done(null), 2000); // a worker from an older version doesn't answer
    from.postMessage({ take: ticket }, [port2]);
  });
  if (!kept || Date.now() - kept.used >= allowed((await lockState()).lockAfter)) return false;
  await reopen(kept.base);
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
