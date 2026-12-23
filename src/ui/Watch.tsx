/**
 * Looks out for reminders and new versions while ExFin is open, and shows nothing itself.
 * @module
 */
import { useEffect } from 'react';
import { newReleases } from '../lib/releases';
import { reminders, wakes } from '../lib/reminders';
import { addNotices, noteReleases } from '../data/note';
import { change, getData, useStore } from '../data/store';
import { sendWakes } from '../sync/push';
import { unseen } from './common';

/** Writes down what is due and was not told yet, and asks to be woken for what comes later. */
async function look() {
  const d = getData();
  if (!d.ready) return;
  const due = reminders(d);
  if (due.length)
    await change(w =>
      addNotices(
        w,
        due.filter(n => !w.get('notices', n.id)),
      ),
    );
  await sendWakes(wakes(d));
}
/** What came with this version. The first time there is nothing to compare with, so nothing is said. */
const versions = () =>
  change(w => {
    const seen = w.get('device', 'release')?.value as string | undefined,
      latest = __RELEASES__[0]?.id;
    if (!latest || seen === latest) return;
    // Someone who used ExFin before there were notifications also hears of this version.
    if (seen !== undefined || w.all('transactions').length) noteReleases(w, newReleases(__RELEASES__, seen ?? ''));
    w.put('device', { id: 'release', value: latest });
  });

/** Runs while the app is open. */
export function Watch() {
  const d = useStore(),
    fresh = unseen(d).length;
  useEffect(() => void versions().catch(() => {}), []);
  useEffect(() => {
    const now = () => void look().catch(() => {}); // offline: the next look sends it
    const soon = setTimeout(now, 1500),
      every = setInterval(now, 5 * 60_000);
    return () => {
      clearTimeout(soon);
      clearInterval(every);
    };
  }, [d.recurring, d.budgets, d.transactions, d.settings, d.device.news]);
  useEffect(() => {
    // The number on the icon of the installed app, where there is one.
    const n = navigator as { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    void (fresh ? n.setAppBadge?.(fresh) : n.clearAppBadge?.())?.catch(() => {});
  }, [fresh]);
  return null;
}
