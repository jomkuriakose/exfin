/**
 * Keeps this device in step with the account: after each change, on return to the app, and every minute while it is in
 * use. More often while a friend's bills are on screen or on their way, less often in a window that is only left open.
 * @module
 */
import { useSyncExternalStore } from 'react';
import { b64, unb64 } from '../crypto/box';
import {
  fileDone,
  nextBatch,
  nextFile,
  pendingCount,
  sealedLock,
  settle,
  syncInfo,
  takeLock,
  turnOnSync,
  type Reply,
  type SealedLock,
} from '../data/outbox';
import { postDue } from '../data/actions';
import { backedUp, change, getData, local, lookElsewhere, subscribe, tableOf } from '../data/store';
import { network } from '../data/network';
import { wordsLock } from '../data/vault';
import { api, Offline, ServerError } from './api';
import { finishNewKey } from './newkey';
import { renewNews } from './push';
import { shareBills } from './share';

/** How syncing stands, for the screens. */
export interface SyncState {
  /** off: not signed in on this device. out: signed in before, and has to sign in again. */
  is: 'off' | 'working' | 'done' | 'offline' | 'out' | 'failed';
  at?: number;
  waiting: number;
  error?: string;
  /** The server wants a new Google sign-in before it goes on. */
  signIn?: boolean;
}
let state: SyncState = { is: 'off', waiting: 0 };
const listeners = new Set<() => void>();
const set = (s: Partial<SyncState>) => {
  state = { ...state, ...s };
  listeners.forEach(f => f());
};
/** How syncing stands now. */
export const currentSync = () => state;
/** How syncing stands, for a screen that follows it. */
export const useSync = () =>
  useSyncExternalStore(
    f => {
      listeners.add(f);
      return () => void listeners.delete(f);
    },
    () => state,
  );

const PART = 900_000; // characters of base64: one database row holds two million bytes at most
type Answer = Reply & { more: boolean; lock: SealedLock; asks?: number };

let renewed = false, // the server knows where to send notifications for this device
  running: Promise<void> | null = null,
  again = false;
/** Syncs, and returns when it is done. During a sync, it asks for one more round. */
export function syncNow(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await once();
    } while (again && state.is === 'done');
  })().finally(() => (running = null));
  return running;
}
async function once() {
  if (!(await syncInfo())) return set({ is: 'off' });
  if (!(await local.get('account'))) return set({ is: 'out' });
  set({ is: 'working', error: undefined });
  try {
    await alone(exchange);
    set({ is: 'done', at: (await syncInfo())?.at, waiting: 0 });
    if (!renewed) {
      renewed = true;
      void renewNews().catch(() => {});
    }
  } catch (e) {
    const out = e instanceof ServerError && (e.status === 401 || e.status === 403);
    if (out) renewed = false;
    if (out)
      await change(w => {
        w.remove('device', 'account');
        w.put('device', { id: 'expired', value: true });
      }).catch(() => {});
    set({
      is: out ? 'out' : e instanceof Offline ? 'offline' : 'failed',
      error: (e as Error).message,
      signIn: e instanceof ServerError && e.status === 428,
      waiting: await pendingCount().catch(() => 0),
    });
  }
}
/** Shows what is waiting, without sending it. */
async function stand() {
  const s = await syncInfo();
  if (!s || !(await local.get('account'))) return once();
  if (state.is !== 'failed') set({ is: 'done', at: s.at, waiting: await pendingCount() });
}
/** One tab at a time is enough: the others see its changes. */
export const alone = <T>(work: () => Promise<T>): Promise<T> =>
  navigator.locks ? (navigator.locks.request('exfin-sync', work) as Promise<T>) : work();
async function exchange() {
  await finishNewKey();
  const both = async () => {
    await ownRecords();
    if (await shareBills()) await ownRecords();
  };
  await both();
  // What the others in a joint group have done is known now, so what it pays today can be added, once for all of them.
  if (await postDue(true)) await both();
  // From now on this device has everything, so a backup made here is a complete one.
  if (!(await local.get('complete'))) await local.set('complete', true);
}
async function ownRecords() {
  for (;;) {
    const { after, push, sent } = await nextBatch(),
      r = await api<Answer>('POST', '/sync', { after, push });
    if (r.rev < after[0]) {
      // The server went back to an earlier state. Send everything again; the later version of each record wins.
      await turnOnSync((await syncInfo())!.user, true);
      continue;
    }
    await settle(sent, r);
    // The last backup may have been made by a device that did not have these yet.
    if ([...sent.keys(), ...r.rows.map(x => x.k)].some(k => backedUp(tableOf(k))))
      await local.set('changedAt', Date.now());
    if ((r.asks ?? 0) !== (getData().device.asks ?? 0)) await local.set('asks', r.asks ?? 0);
    await matchLock(r.lock);
    if (!r.more && !(await nextBatch()).push.length) break;
  }
  for (let f = await nextFile(); f; f = await nextFile()) {
    const q = `/file?k=${encodeURIComponent(f.k)}`;
    if (f.v) {
      const v = b64(f.v),
        parts = Math.ceil(v.length / PART);
      for (let i = 0; i < parts; i++)
        await api('PUT', `${q}&part=${i}&parts=${parts}`, v.slice(i * PART, (i + 1) * PART));
    } else await api('DELETE', q);
    await fileDone(f.k, !f.v);
  }
}
/** New recovery words, made here or on another device, are used on all of them. */
async function matchLock(theirs: SealedLock) {
  const ours = await wordsLock();
  if (!ours || b64(ours.box) === theirs.box) return;
  if ((await local.get('sentLock')) === b64(ours.box)) {
    if (await takeLock(theirs)) await local.set('sentLock', theirs.box);
    else await sendLock();
  } else await sendLock();
}
async function sendLock() {
  const lock = await sealedLock();
  await api('PUT', '/account/lock', { lock });
  await local.set('sentLock', lock.box);
}

/** A receipt added on another device is fetched the first time it is needed. */
async function fetchFile(k: string) {
  if (!(await syncInfo())) return null;
  const get = (part: number) =>
    api<{ parts: number; v: string }>('GET', `/file?k=${encodeURIComponent(k)}&part=${part}`);
  try {
    const first = await get(0);
    let v = first.v;
    for (let i = 1; i < first.parts; i++) v += (await get(i)).v;
    return unb64(v);
  } catch (e) {
    if (e instanceof ServerError && e.status === 404) return null;
    throw new Error('This receipt is on another device and could not be fetched. Connect to the internet and sign in.');
  }
}
lookElsewhere(fetchFile);
const USES = ['pointerdown', 'keydown', 'wheel', 'touchmove'];
/** Without a press or a key for this long, nobody is using the window. */
const UNUSED = 3 * 60_000,
  /** How often an unused window still asks for news. */
  SELDOM = 5 * 60_000,
  /** How often one in use asks. shared: something of a friend's is on screen. expected: a friend is about to send. */
  EVERY = { usual: 60_000, shared: 15_000, expected: 10_000 },
  TICK = 5000;
/** How much of a hurry there is. */
export type Pace = keyof typeof EVERY;
/**
 * Whether it is time to ask the server for news. Looked at every few seconds, while the window can be seen.
 * @param used when someone last pressed something
 * @param asked when the server was last asked
 */
export const timeToAsk = (now: number, used: number, asked: number, pace: Pace = 'usual') =>
  now - asked > (pace === 'expected' || now - used < UNUSED ? EVERY[pace] : SELDOM) - TICK / 2; // timers are never exact
/** Asks more often only where someone would notice: each question counts towards the server's free plan. */
function paceNow(): Pace {
  const d = getData(),
    now = Date.now();
  // Not while something is wrong, so that a server in trouble gets no extra work.
  if (state.is !== 'done' || !d.links.length) return 'usual';
  if (d.device.expecting > now) return 'expected';
  return /^#\/(shared|people|notices)/.test(location.hash) || d.links.some(l => l.secret && l.until! > now)
    ? 'shared'
    : 'usual';
}

/**
 * Starts syncing by itself, as far as the person wants that on this device.
 * @returns a function that stops it
 */
export function startSync() {
  let soon: ReturnType<typeof setTimeout>,
    used = Date.now(),
    asked = 0;
  const now = () => {
      asked = Date.now();
      void (network() === 'manual' ? stand().catch(() => {}) : syncNow());
    },
    visible = () => document.visibilityState === 'visible' && now(),
    // Back at a window that was left open: what is new should be there at once.
    use = () => {
      const t = Date.now(),
        away = t - used >= UNUSED;
      used = t;
      if (away && t - asked > 60_000) visible();
    },
    stop = subscribe(() => {
      clearTimeout(soon);
      soon = setTimeout(async () => {
        if ((await syncInfo().catch(() => null)) && (await pendingCount())) now();
      }, 1200);
    }),
    every = setInterval(() => timeToAsk(Date.now(), used, asked, paceNow()) && visible(), TICK);
  for (const e of USES) addEventListener(e, use, { passive: true });
  addEventListener('online', now);
  // A notification that came while ExFin is on screen: show the change instead.
  navigator.serviceWorker?.addEventListener('message', visible);
  document.addEventListener('visibilitychange', visible);
  now();
  return () => {
    stop();
    clearTimeout(soon);
    clearInterval(every);
    for (const e of USES) removeEventListener(e, use);
    removeEventListener('online', now);
    navigator.serviceWorker?.removeEventListener('message', visible);
    document.removeEventListener('visibilitychange', visible);
  };
}
