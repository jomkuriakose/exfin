/**
 * Keeps what the Notifications page shows. It stays on this device: every device makes its own from what it sees
 * arrive, so nothing about it goes to the server.
 * @module
 */
import { repeatsIn } from '../lib/joint';
import { friendNotice, ownNotice, type Notice } from '../lib/notices';
import { occurrenceOf } from '../lib/planning';
import type { Release } from '../lib/releases';
import { same } from '../lib/sharing';
import type { ID, Tx } from '../lib/types';
import type { Writer } from './store';

/** More changes than this at once become one line. */
const MANY = 10;
const KEEP = 300,
  LONG_AGO = 400 * 864e5;
const names = (w: Writer) => ({
  accounts: w.all('accounts'),
  tags: w.all('tags'),
  people: w.all('people'),
  groups: w.all('groups'),
});
/** Adds lines, and lets go of the oldest: first my own changes, and reminders only when they can't come back. */
export function addNotices(w: Writer, list: (Omit<Notice, 'at' | 'id'> & { id?: ID })[]) {
  if (!list.length) return;
  const at = Date.now();
  for (const n of list) w.put('notices', { ...n, id: n.id ?? crypto.randomUUID(), at });
  const all = w.all('notices').sort((a, b) => a.at - b.at),
    lasting = (n: Notice) => n.kind === 'pay' || n.kind === 'budget',
    extra = all.filter(n => !lasting(n)).length - KEEP;
  if (extra > 0)
    w.remove(
      'notices',
      ...[...all.filter(n => n.kind === 'mine'), ...all.filter(n => n.kind !== 'mine' && !lasting(n))]
        .slice(0, extra)
        .map(n => n.id),
    );
  w.remove('notices', ...all.filter(n => lasting(n) && n.at < at - LONG_AGO).map(n => n.id));
}
/** A line that can't be written, because a record is damaged, is left out. It must never stop a change from being saved. */
function line<T>(write: () => T): T | undefined {
  try {
    return write();
  } catch {
    return undefined;
  }
}
const things = (n: number) => `${n} transactions`;

/** Notes what I changed by hand, and repeating transactions that ExFin added. */
export function noteOwn(w: Writer) {
  const d = names(w),
    list: Parameters<typeof addNotices>[1] = [];
  let added = 0,
    gone = 0;
  for (const op of w.ops.values()) {
    if (op.t !== 'transactions') continue;
    const a = w.before('transactions', op.id),
      b = (op.rec as Tx | null) ?? undefined,
      n = line(() => ownNotice(a, b, d));
    if (!n) continue;
    if (!a) added++;
    if (!b) gone++;
    const r = !a && b?.recurringId && b.id.startsWith('rec-') && w.get('recurring', b.recurringId);
    list.push(
      r && r.autoAdd && w.before('recurring', r.id) // the first one I have just typed myself
        ? { ...n, kind: 'repeat', text: n.text.replace('You added', 'ExFin added') }
        : { ...n, kind: 'mine' },
    );
  }
  if (list.length > MANY) {
    const verb = added === list.length ? 'added' : gone === list.length ? 'deleted' : 'changed';
    return addNotices(w, [{ kind: 'mine', text: `You ${verb} ${things(list.length)}.`, to: 'transactions' }]);
  }
  addNotices(w, list);
}
/** A transaction before and after the exchange with my other devices. */
export type Moved = [before: Tx | undefined, after: Tx | undefined];
/** The line about one version of a shared bill, whichever way it arrives first. */
const billLine = (id: ID, r: number) => `bill/${id}/${r}`;
/**
 * Notes what arrived from my other devices. Some of it may be a friend's change that the other device got first. The
 * bill itself arrives a moment later, and {@link noteFriends} then puts the right name on the line.
 */
export function noteOther(w: Writer, moved: Moved[]) {
  const d = names(w),
    list = moved.flatMap(([a, b]) => {
      const n = line(() => ownNotice(a, b, d, true)),
        r = b?.share?.r;
      return n ? [{ ...n, kind: 'mine' as const, ...(r && r !== a?.share?.r && { id: billLine(b.id, r) }) }] : [];
    });
  if (list.length > MANY)
    return addNotices(w, [
      { kind: 'mine', text: `${things(list.length)} arrived from another device of yours.`, to: 'transactions' },
    ]);
  addNotices(
    w,
    list.filter(n => !('id' in n) || !w.get('notices', n.id as ID)),
  );
}
/** Notes what friends did, from the shared bills and groups that this step replaces. */
export function noteFriends(w: Writer) {
  // The first time, everything there is arrives. None of it is news.
  if (!w.get('device', 'complete')) return;
  const me = w.get('device', 'user')?.value as ID,
    people = w.all('people'),
    groups = w.all('groups'),
    by = new Map<ID, Parameters<typeof addNotices>[1]>();
  for (const op of w.ops.values()) {
    if (op.t !== 'mirror') continue;
    const b = w.get('mirror', op.id);
    if (!b || b.by === me || b.redo) continue;
    const a = w.before('mirror', op.id);
    // It moved to other people's bills, which is no change to the bill.
    if (w.all('mirror').some(m => m.x === b.x && m.id !== b.id && !m.gone && (b.gone || same(m.c, b.c)))) continue;
    const who = people.find(p => p.user === b.by)?.name ?? 'Someone',
      n = line(() => friendNotice(a, b, who, me, groups, w.all('accounts')));
    if (!n) continue;
    // It was nobody's doing: the ExFin that was opened first added what was due.
    const from = b.t === 'bill' && !a && !b.gone ? occurrenceOf(b.x) : undefined,
      r = from && w.get('recurring', from.id),
      auto = r?.autoAdd && repeatsIn(r, groups);
    by.set(who, [
      ...(by.get(who) ?? []),
      {
        ...n,
        ...(auto ? { kind: 'repeat', text: n.text.replace(who, 'ExFin') } : { kind: 'friend' }),
        id: billLine(b.x, b.r),
      },
    ]);
  }
  for (const [who, list] of by)
    addNotices(
      w,
      list.length > MANY
        ? [{ kind: 'friend', text: `${who} added or changed ${list.length} shared bills.`, to: 'shared' }]
        : list,
    );
}
/** One line for each new version of ExFin. */
export const noteReleases = (w: Writer, list: Release[]) =>
  addNotices(
    w,
    list.map(r => ({
      id: `app/${r.id}`,
      kind: 'app',
      text: 'ExFin was updated.',
      more: r.points,
      to: 'notices?show=app',
    })),
  );
