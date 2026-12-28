/**
 * Notices when a change made on any page touches what is shared with friends, so no page has to think of it.
 * @module
 */
import { jointly } from '../lib/joint';
import {
  accountOut,
  billOut,
  canRepeat,
  canShare,
  groupOut,
  holdingOut,
  idOut,
  mirrorId,
  repeatOut,
  same,
} from '../lib/sharing';
import type { Writer } from './store';

/** Everything that goes through a joint account belongs to its group, whichever page it was added on. */
function sort(w: Writer) {
  const accounts = w.all('accounts');
  if (!accounts.some(a => a.groupId)) return;
  const d = { accounts, groups: w.all('groups') };
  for (const op of [...w.ops.values()]) {
    if (op.t === 'transactions') {
      const t = w.get('transactions', op.id),
        now = t && jointly(t, d);
      if (now && now !== t) w.put('transactions', now);
    } else if (op.t === 'recurring') {
      const r = w.get('recurring', op.id),
        template = r && jointly(r.template, d);
      if (template && template !== r.template) w.put('recurring', { ...r, template });
    }
  }
}
/** Marks shared bills that a change touches, so that friends hear about them. */
export function track(w: Writer) {
  sort(w);
  const me = w.get('device', 'user')?.value as string | undefined;
  if (!me) return;
  // Both versions with the same names for people, or someone new connecting would look like a change to a bill.
  const out = idOut(me, w.all('people'));
  for (const op of [...w.ops.values()]) {
    if (op.t === 'transactions') {
      const old = w.before('transactions', op.id),
        tx = op.rec as typeof old | null;
      if (!tx) {
        if (old?.share?.s) w.put('gone', { id: old.id, s: old.share.s, r: old.share.r, tx: old });
        continue;
      }
      if (!old) {
        // Brought back by Undo.
        if (tx.share?.s && canShare(tx)) tx.share.was ??= billOut(tx, out);
        if (w.get('gone', tx.id)) w.remove('gone', tx.id);
        continue;
      }
      if (!old.share) {
        delete tx.share;
        continue;
      }
      // A form opened before a friend's change arrived: its changes are measured from what it showed.
      if (tx.share?.was && tx.share.s === old.share.s && tx.share.r < old.share.r) continue;
      const was = old.share.was ?? (canShare(old) ? billOut(old, out) : undefined),
        touched = old.share.was || !canShare(tx) || !same(was, billOut(tx, out));
      tx.share = { s: old.share.s, r: old.share.r, ...(touched && { was }) };
    } else if (op.t === 'groups') {
      const old = w.before('groups', op.id),
        g = op.rec as typeof old | null;
      if (!old?.share || !g) continue;
      const was = old.share.was ?? groupOut(old, out);
      g.share = { s: old.share.s, r: old.share.r, ...((old.share.was || !same(was, groupOut(g, out))) && { was }) };
    } else if (op.t === 'accounts') {
      const old = w.before('accounts', op.id),
        a = op.rec as typeof old | null;
      if (!a) {
        if (old?.share?.s) w.put('gone', { id: old.id, s: old.share.s, r: old.share.r, account: old });
        continue;
      }
      if (w.get('gone', a.id)) w.remove('gone', a.id);
      if (!old?.share) continue;
      const was = old.share.was ?? accountOut(old);
      a.share = { s: old.share.s, r: old.share.r, ...((old.share.was || !same(was, accountOut(a))) && { was }) };
    } else if (op.t === 'holdings') {
      const old = w.before('holdings', op.id),
        h = op.rec as typeof old | null;
      if (!h) {
        if (old?.share?.s) w.put('gone', { id: old.id, s: old.share.s, r: old.share.r, holding: old });
        continue;
      }
      if (w.get('gone', h.id)) w.remove('gone', h.id);
      if (!old) {
        // Brought back by Undo. The others may have been told that it is gone, and this is newer.
        const there = h.share?.s ? w.get('mirror', mirrorId(h.share.s, 'holding', h.id)) : undefined;
        if (there) h.share = { s: there.s, r: there.r, was: h.share!.was ?? holdingOut(h) };
        else delete h.share;
        continue;
      }
      if (!old.share) {
        delete h.share;
        continue;
      }
      // Its form was opened before someone's change arrived, as with a bill.
      if (h.share?.was && h.share.s === old.share.s && h.share.r < old.share.r) continue;
      const was = old.share.was ?? holdingOut(old);
      h.share = { s: old.share.s, r: old.share.r, ...((old.share.was || !same(was, holdingOut(h))) && { was }) };
    } else if (op.t === 'recurring') {
      const old = w.before('recurring', op.id),
        r = op.rec as typeof old | null;
      if (!r) {
        if (old?.share?.s) w.put('gone', { id: old.id, s: old.share.s, r: old.share.r, repeat: old });
        continue;
      }
      if (w.get('gone', r.id)) w.remove('gone', r.id);
      if (!old?.share) {
        // Brought back after it was stopped, or new.
        if (r.share?.s && canRepeat(r)) r.share.was ??= repeatOut(r, out);
        else delete r.share;
        continue;
      }
      // Its form was opened before someone's change arrived, as with a bill.
      if (r.share?.was && r.share.s === old.share.s && r.share.r < old.share.r) continue;
      const was = old.share.was ?? (canRepeat(old) ? repeatOut(old, out) : undefined),
        touched = old.share.was || !canRepeat(r) || !same(was, repeatOut(r, out));
      r.share = { s: old.share.s, r: old.share.r, ...(touched && { was }) };
    }
  }
}
