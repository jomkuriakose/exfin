/**
 * Changes that involve more than one record.
 * @module
 */
import type { ID, Tx } from '../lib/types';
import { dueDates, recurringTx } from '../lib/planning';
import { change, getData, local, records, uid } from './store';

/** Name of the file that holds a receipt. */
export const receipt = (id: ID) => `receipt/${id}`;

/** Posts an occurrence once. The id comes from the series and date, so a second tab cannot double it. */
export const postOccurrence = (id: string, date: string, add: boolean) =>
  change(w => {
    const r = w.get('recurring', id);
    if (!r || (r.doneThrough && r.doneThrough >= date)) return;
    if (add) w.put('transactions', recurringTx(r, date));
    w.update('recurring', id, { doneThrough: date });
  });
/** Adds all repeating transactions that are due and set to be added by themselves. */
export async function postDue() {
  if (!getData().recurring.some(r => r.autoAdd && dueDates(r).length)) return;
  await change(w => {
    for (const r of w.all('recurring'))
      if (r.autoAdd)
        for (const date of dueDates(r)) {
          w.put('transactions', recurringTx(r, date));
          w.update('recurring', r.id, { doneThrough: date });
        }
  });
}
/** Drops receipts nothing points to any more. Runs at start-up, once an Undo is no longer on offer. */
export async function cleanReceipts() {
  if (!records('attachments').length) return;
  // With other devices about, wait a day: one of them may still undo, or send the transaction it belongs to.
  const wait = (await local.get('account')) ? 864e5 : 0;
  await change(w => {
    const loose = (w.get('device', 'loose')?.value ?? {}) as Record<ID, number>,
      still: Record<ID, number> = {};
    const used = new Set(
      [...w.all('transactions'), ...w.all('recurring').map(r => r.template)].map(t => t.attachmentId),
    );
    for (const a of w.all('attachments'))
      if (!used.has(a.id) && Date.now() - (loose[a.id] ?? Date.now()) < wait) still[a.id] = loose[a.id] ?? Date.now();
      else if (!used.has(a.id)) {
        w.remove('attachments', a.id);
        w.removeFile(receipt(a.id));
      }
    if (JSON.stringify(still) !== JSON.stringify(loose)) w.put('device', { id: 'loose', value: still });
  });
}
/** Takes a deleted account out of a transaction. The parts from other accounts stay as they were. */
export function dropAccount(t: Pick<Tx, 'accountId' | 'toAccountId' | 'accountSplits'>, id: ID) {
  if (t.accountSplits?.some(x => x.accountId === id)) {
    t.accountSplits = t.accountSplits.map(x => (x.accountId === id ? { ...x, accountId: '' } : x));
    t.accountId = t.accountSplits.find(x => x.accountId)?.accountId;
    if (!t.accountId) delete t.accountSplits;
  }
  if (t.accountId === id || !t.accountId) delete t.accountId;
  if (t.toAccountId === id) delete t.toAccountId;
}
/** Deletes a tag. Tags inside it move up; transactions, budgets and rules let go of it. */
export const deleteTag = (id: ID) =>
  change(w => {
    const tag = w.get('tags', id);
    w.edit('tags', t => {
      if (t.parentId === id) t.parentId = tag?.parentId;
    });
    const strip = (t: { tags: ID[]; tagSplits?: { tagId: ID }[] }) => {
      t.tags = t.tags.filter(x => x !== id);
      if (t.tagSplits?.some(x => x.tagId === id)) {
        t.tags = [...new Set(t.tagSplits.map(x => x.tagId).filter(x => x !== id))];
        delete t.tagSplits;
      }
    };
    w.edit('transactions', strip);
    w.edit('recurring', r => strip(r.template));
    w.remove(
      'budgets',
      ...w
        .all('budgets')
        .filter(b => b.tagId === id)
        .map(b => b.id),
    );
    w.edit('rules', r => {
      for (const a of r.actions)
        if (a.kind === 'addTags')
          a.value = a.value
            .split(',')
            .filter(x => x !== id)
            .join(',');
    });
    w.remove('tags', id);
  });

/** Tidies the spaces in a tag path. */
export const normalTag = (s: string) =>
  s
    .split('/')
    .map(x => x.trim())
    .filter(Boolean)
    .join(' / ');
/** Finds or creates a tag from a path such as "Food / Lunch". */
export const ensureTag = (path: string): Promise<ID> =>
  change(w => {
    let parentId: ID | undefined;
    for (const name of normalTag(path).split(' / ')) {
      const hit = w
        .all('tags')
        .find(t => t.name.toLowerCase() === name.toLowerCase() && (t.parentId ?? undefined) === parentId);
      const id = hit?.id ?? uid();
      if (!hit) w.put('tags', { id, name, parentId });
      parentId = id;
    }
    return parentId!;
  });
/**
 * Finds a person by name, or adds them.
 * @returns their ID
 */
export const ensurePerson = (name: string): Promise<ID> =>
  change(w => {
    const n = name.trim(),
      hit = w.all('people').find(p => p.name.toLowerCase() === n.toLowerCase()),
      id = hit?.id ?? uid();
    if (!hit) w.put('people', { id, name: n });
    else if (hit.archived) w.update('people', id, { archived: false });
    return id;
  });
