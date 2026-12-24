/**
 * Asking whoever runs the server for an account, and hearing the answer. Until then, and also without it, ExFin works
 * on this device as usual.
 * @module
 */
import { addNotices } from '../data/note';
import { network } from '../data/network';
import { change, getData, local } from '../data/store';
import { api, whoAmI, type Me } from './api';
import { renewNews, stopNews } from './push';

/** Where a request stands, as kept on the device. `yes` stays until the account is turned on. */
export type Asked = 'waiting' | 'refused' | 'yes';
const TEXT: Record<'yes' | 'refused', { text: string; more: string[] }> = {
  yes: {
    text: 'You can now use your ExFin account.',
    more: ['On the Account page, move everything on this device online.'],
  },
  refused: {
    text: 'Your request for an ExFin account was not approved.',
    more: ['You can go on using ExFin on this device, without an account.'],
  },
};
const next = (me: Me, was: Asked | undefined, account: boolean): Asked | undefined =>
  !me.user ? undefined : (me.access ?? (was && !me.account && !account ? 'yes' : undefined));
/** Notes where the request stands, and tells the person once when it was answered. */
export async function noteAccess(me: Me) {
  // The server says the address once, right after signing in. It is needed again when the answer comes.
  if (me.access && me.email) await local.set('askedAs', me.email);
  const { asked, account } = getData().device;
  if (next(me, asked, !!account) === asked) return;
  await change(w => {
    // Looked at again here, where only one change happens at a time: two parts of ExFin may hear the answer together.
    const was = w.get('device', 'asked')?.value as Asked | undefined,
      now = next(me, was, !!w.get('device', 'account'));
    if (now === was) return;
    if (now) w.put('device', { id: 'asked', value: now });
    else w.remove('device', 'asked');
    if (was && (now === 'yes' || now === 'refused')) addNotices(w, [{ kind: 'app', ...TEXT[now], to: 'account' }]);
  });
}
/** Takes the request back. The server forgets the address and everything else about it. */
export async function takeBack() {
  await api('DELETE', '/account');
  await stopNews().catch(() => {});
  await local.del('asked', 'askedAs', 'news');
}
/** How often to look what the server offers, such as a Buy Me a Coffee page. */
const DAY = 864e5;
/**
 * Asks how the request stands, while there is one.
 * @returns a function that stops it
 */
export function watchAccess() {
  let asked = 0;
  const waits = () => getData().device.asked === 'waiting' || getData().device.asked === 'refused',
    look = async (every: number) => {
      const now = Date.now();
      if (network() === 'offline' || document.visibilityState !== 'visible' || now - asked < every) return;
      asked = now;
      const me = await whoAmI();
      await noteAccess(me);
      const d = getData().device;
      if (d.coffee !== me.coffee) await (me.coffee ? local.set('coffee', me.coffee) : local.del('coffee'));
      await local.set('looked', now);
    },
    // Often only while someone waits on the page that shows the answer.
    pace = () =>
      getData().device.asked === 'waiting' ? (/^#\/account/.test(location.hash) ? 30_000 : 5 * 60_000) : Infinity,
    quiet = (every: number) => void look(every).catch(() => {}),
    shown = () => waits() && quiet(10_000),
    told = () => waits() && quiet(0),
    timer = setInterval(() => quiet(pace()), 5000);
  if (waits()) {
    quiet(0);
    if (getData().device.asked === 'waiting') void renewNews().catch(() => {});
  } else if (Date.now() - (getData().device.looked ?? 0) > DAY) quiet(0);
  document.addEventListener('visibilitychange', shown);
  navigator.serviceWorker?.addEventListener('message', told);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', shown);
    navigator.serviceWorker?.removeEventListener('message', told);
  };
}
