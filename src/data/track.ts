/**
 * Notices when a change made on any page touches what is shared with friends, so no page has to think of it.
 * @module
 */
import { billOut, canShare, groupOut, idOut, same } from '../lib/sharing';
import type { Writer } from './store';

/** Marks shared bills that a change touches, so that friends hear about them. */
export function track(w: Writer) {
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
    }
  }
}
