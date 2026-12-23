/**
 * Notifications on this device when a friend changes a shared bill, also while ExFin is closed.
 *
 * The browser gives this device an address at its own maker, and ExFin's server sends an empty message to it. The
 * words are in the service worker (vite.config.ts), so nobody in between can read or change them.
 * @module
 */
import { getData, local } from '../data/store';
import { network } from '../data/network';
import { api } from './api';

/** Whether this device can have them, and if not, why. */
export type Able = 'yes' | 'install' | 'no' | 'blocked';
/** Whether this device can have notifications. On an iPhone or iPad only the installed app can. */
export function able(): Able {
  const ios =
    /iPhone|iPad/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent));
  if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window))
    return ios && !matchMedia('(display-mode: standalone)').matches ? 'install' : 'no';
  return Notification.permission === 'denied' ? 'blocked' : 'yes';
}
/** The part of ExFin that stays awake. It is missing in private windows and during development. */
async function worker() {
  const r = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>(done => setTimeout(done, 8000, null)),
  ]);
  if (!r) throw new Error('This window can’t show notifications. Try a normal window, or load ExFin again.');
  return r;
}
async function register() {
  const { key } = await api<{ key: string }>('GET', '/push'),
    { pushManager } = await worker(),
    want = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)),
    old = await pushManager.getSubscription(),
    had = old?.options?.applicationServerKey;
  // Made for another server, or before it was set up anew.
  if (old && had && new Uint8Array(had).join() !== want.join()) await old.unsubscribe();
  const s = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: want });
  await api('PUT', '/push', { to: s.endpoint });
}
/** Asks for permission and turns them on. Call it straight from a press: browsers refuse the question otherwise. */
export async function turnOnNews() {
  if ((await Notification.requestPermission()) !== 'granted')
    throw new Error('Your browser did not allow notifications, so they stay off.');
  await register().catch(e => {
    // The browser's own words for this are of no use to anyone.
    if (e instanceof DOMException) throw new Error('This browser could not turn on notifications. Try again later.');
    throw e;
  });
  await local.set('news', true);
}
/** The browser stops at once. The server finds out by itself the next time it sends one. */
export async function stopNews() {
  await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription().then(s => s?.unsubscribe());
}
/** Turns them off. */
export async function turnOffNews() {
  await local.del('news');
  await stopNews();
  await api('DELETE', '/push').catch(() => {});
}
/** Shows what one looks like. */
export async function tryNews() {
  await (
    await worker()
  ).showNotification('ExFin', { body: 'Notifications work on this device.', icon: './icon-192.png' });
}
/** Browsers change the address now and then, and signing in again starts without one. So it is sent at each start. */
export async function renewNews() {
  if (!getData().device.news || network() === 'offline') return;
  if (able() !== 'yes' || Notification.permission !== 'granted') return local.del('news');
  await register();
}
