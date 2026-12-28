/**
 * Changes that involve more than one record.
 * @module
 */
import type { Account, Category, Group, ID, Joint, JointBudget, Recurring, Tx } from '../lib/types';
import { today } from '../lib/dates';
import { balances } from '../lib/ledger';
import { addedByAny, isBill } from '../lib/joint';
import { dueDates, recurringTx } from '../lib/planning';
import { MOST_OF_A_GROUP, mirrorId } from '../lib/sharing';
import { change, getData, local, records, uid, type Writer } from './store';

/** Name of the file that holds a receipt. */
export const receipt = (id: ID) => `receipt/${id}`;

/**
 * Adds one of a repeating payment. Not a second time, if someone else's device or another tab was first: its ID is the
 * same everywhere, and what they have changed in it, or that they deleted it, stands.
 */
function post(w: Writer, r: Recurring, date: string) {
  const t = recurringTx(r, date);
  if (!w.get('transactions', t.id) && !(r.share?.s && w.get('mirror', mirrorId(r.share.s, 'bill', t.id))))
    w.put('transactions', t);
}
/** Adds or skips one that is due. */
export const postOccurrence = (id: string, date: string, add: boolean) =>
  change(w => {
    const r = w.get('recurring', id);
    if (!r || (r.doneThrough && r.doneThrough >= date)) return;
    if (add) post(w, r, date);
    w.update('recurring', id, { doneThrough: date });
  });
/**
 * Adds all repeating transactions that are due and set to be added by themselves.
 * @param after right after a sync: those of joint groups that others can add too, and only those. Someone may have
 * added, changed or stopped them since this device was last used.
 * @returns whether there were any
 */
export async function postDue(after = false): Promise<boolean> {
  const now = (r: Recurring, groups: Group[]) => r.autoAdd && addedByAny(r, groups) === after && dueDates(r).length > 0,
    d = getData();
  if (!d.recurring.some(r => now(r, d.groups))) return false;
  return change(w => {
    const groups = w.all('groups'),
      due = w.all('recurring').filter(r => now(r, groups));
    for (const r of due)
      for (const date of dueDates(r)) {
        post(w, r, date);
        w.update('recurring', r.id, { doneThrough: date });
      }
    return due.length > 0;
  });
}
/** Takes the repeating payments of a joint group that I have left off this account. The others keep theirs. */
export const dropRepeats = (groupId: ID) =>
  change(w =>
    w.remove(
      'recurring',
      ...w
        .all('recurring')
        .filter(r => r.template.shared?.groupId === groupId)
        .map(r => r.id),
    ),
  );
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
export function dropAccount(t: Pick<Tx, 'accountId' | 'toAccountId' | 'accountSplits' | 'shared'>, id: ID) {
  for (const [g, a] of Object.entries(t.shared?.accounts ?? {})) if (a === id) delete t.shared!.accounts![g];
  if (t.accountSplits?.some(x => x.accountId === id)) {
    t.accountSplits = t.accountSplits.map(x => (x.accountId === id ? { ...x, accountId: '' } : x));
    t.accountId = t.accountSplits.find(x => x.accountId)?.accountId;
    if (!t.accountId) delete t.accountSplits;
  }
  if (t.accountId === id || !t.accountId) delete t.accountId;
  if (t.toAccountId === id) delete t.toAccountId;
}
/**
 * Takes a deleted account out of what repeats. Money that only went through a joint account, such as an income of the
 * group, has nowhere to go any more, so that stops.
 */
export function dropFromRepeats(w: Writer, a: Pick<Account, 'id' | 'groupId'>) {
  if (a.groupId)
    w.remove(
      'recurring',
      ...w
        .all('recurring')
        .filter(r => !isBill(r.template) && [r.template.accountId, r.template.toAccountId].includes(a.id))
        .map(r => r.id),
    );
  w.edit('recurring', r => dropAccount(r.template, a.id));
}
/**
 * Gives an account of my own to a joint group: a new account there gets all the money that is in this one, and this
 * one is archived with its past. What is still to come goes through the new one: transactions dated after today,
 * repeating ones, and rules. Those divided over several accounts stay as they are, as a joint account can't be in them.
 *
 * What it holds moves too. An account with holdings is worth what they are worth, whatever its transactions add up to.
 * The difference goes into the balance both begin with: so this one keeps its worth in the past, and without holdings
 * the new one is worth what its transactions say, as this one was.
 * @returns the ID of the new account
 */
export const makeJoint = (a: Account, groupId: ID): Promise<ID> =>
  change(w => {
    const id = uid(),
      now = Date.now(),
      { share: _, ...rest } = a,
      d = getData(),
      balance = balances(d)[a.id],
      extra = balance - balances({ ...d, holdings: [] })[a.id];
    const follow = (t: Pick<Tx, 'accountId' | 'toAccountId' | 'accountSplits'>) => {
      if (t.accountSplits) return;
      if (t.accountId === a.id) t.accountId = id;
      if (t.toAccountId === a.id) t.toAccountId = id;
    };
    w.put('accounts', { ...rest, id, groupId, openingBalance: -extra || 0, order: now });
    w.edit('holdings', h => {
      if (h.accountId === a.id) h.accountId = id;
    });
    w.edit('transactions', t => {
      if (t.date > today()) follow(t);
    });
    if (balance)
      w.put('transactions', {
        id: uid(),
        type: 'transfer',
        date: today(),
        amount: Math.abs(balance),
        toAmount: Math.abs(balance),
        currency: a.currency,
        ...(balance > 0 ? { accountId: a.id, toAccountId: id } : { accountId: id, toAccountId: a.id }),
        description: 'Moved to the joint account',
        tags: [],
        status: 'cleared',
        createdAt: now,
      });
    w.edit('recurring', r => follow(r.template));
    w.edit('rules', r => {
      for (const f of r.filters) if (f.field === 'account' && f.value === a.id) f.value = id;
      for (const x of r.actions) if ((x.kind === 'setFrom' || x.kind === 'setTo') && x.value === a.id) x.value = id;
    });
    w.update('accounts', a.id, { archived: true, openingBalance: a.openingBalance + extra });
    return id;
  });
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
/* ---------- Categories and budgets of a joint group ---------- */
/** Changes what is kept in a joint group. Everyone in it gets the change, as with its name. */
const inJoint = (w: Writer, id: ID, f: (j: Joint) => Joint) => {
  const g = w.get('groups', id);
  if (g?.joint) w.put('groups', { ...g, joint: f(g.joint) });
};
/** A list with one record added, or put in the place of the one it replaces. */
function withOne<T extends { id: ID }>(list: T[] = [], one: T): T[] {
  if (list.some(x => x.id === one.id)) return list.map(x => (x.id === one.id ? one : x));
  if (list.length >= MOST_OF_A_GROUP) throw new Error(`A group can have ${MOST_OF_A_GROUP} of these at most.`);
  return [...list, one];
}
/** Tidies the name of a category. They are a simple list, so a slash has no meaning in them. */
export const normalCategory = (s: string) =>
  s
    .replace(/\s*\/\s*/g, '-')
    .trim()
    .slice(0, 100);
/** Finds or creates a category of a joint group by its name. */
export const ensureCategory = (groupId: ID, text: string, icon?: string): Promise<ID> =>
  change(w => {
    const name = normalCategory(text),
      hit = w.get('groups', groupId)?.joint?.categories?.find(c => c.name.trim().toLowerCase() === name.toLowerCase()),
      id = hit?.id ?? uid();
    if (!hit) inJoint(w, groupId, j => ({ ...j, categories: withOne(j.categories, { id, name, icon }) }));
    return id;
  });
/** Adds a category of a joint group, or changes it. */
export const saveCategory = (groupId: ID, c: Category) =>
  change(w => inJoint(w, groupId, j => ({ ...j, categories: withOne(j.categories, c) })));
/** Deletes a category of a joint group, and its budgets. Payments that have it count as having none. */
export const deleteCategory = (groupId: ID, id: ID) =>
  change(w =>
    inJoint(w, groupId, j => ({
      ...j,
      categories: j.categories?.filter(c => c.id !== id),
      budgets: j.budgets?.filter(b => b.tagId !== id),
    })),
  );
/** Adds a budget or a target of a joint group, or changes it. */
export const saveJointBudget = (groupId: ID, b: JointBudget) =>
  change(w => inJoint(w, groupId, j => ({ ...j, budgets: withOne(j.budgets, b) })));
/** Deletes a budget or a target of a joint group. */
export const deleteJointBudget = (groupId: ID, id: ID) =>
  change(w => inJoint(w, groupId, j => ({ ...j, budgets: j.budgets?.filter(b => b.id !== id) })));
/** Deletes the targets for an account that goes: mine, and those of the joint group it belongs to. */
export function dropTargets(w: Writer, a: Pick<Account, 'id' | 'groupId'>) {
  const on = (b: { accountId?: ID }) => b.accountId === a.id;
  w.remove(
    'budgets',
    ...w
      .all('budgets')
      .filter(on)
      .map(b => b.id),
  );
  if (a.groupId && w.get('groups', a.groupId)?.joint?.budgets?.some(on))
    inJoint(w, a.groupId, j => ({ ...j, budgets: j.budgets!.filter(b => !on(b)) }));
}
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
