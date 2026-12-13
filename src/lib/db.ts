import Dexie, { type Table } from 'dexie';
import type {
  Account,
  Attachment,
  Budget,
  Data,
  Group,
  Holding,
  Person,
  Recurring,
  Rule,
  Settings,
  Tag,
  Tx,
} from './types';
import { dueDates, recurringTx } from './planning';

/** Things that belong to this device only and never go into a backup. */
export interface LocalRow {
  key: string;
  value: unknown;
}
class ExFinDB extends Dexie {
  accounts!: Table<Account, string>;
  transactions!: Table<Tx, string>;
  people!: Table<Person, string>;
  groups!: Table<Group, string>;
  tags!: Table<Tag, string>;
  budgets!: Table<Budget, string>;
  recurring!: Table<Recurring, string>;
  rules!: Table<Rule, string>;
  holdings!: Table<Holding, string>;
  attachments!: Table<Attachment, string>;
  settings!: Table<Settings, string>;
  local!: Table<LocalRow, string>;
  constructor() {
    super('exfin');
    this.version(1).stores({
      accounts: 'id',
      transactions: 'id, date',
      people: 'id',
      groups: 'id',
      tags: 'id',
      budgets: 'id',
      recurring: 'id',
      rules: 'id',
      holdings: 'id',
      attachments: 'id',
      settings: 'id',
      local: 'key',
    });
  }
}
export const db = new ExFinDB();
export const TABLES = [
  'accounts',
  'transactions',
  'people',
  'groups',
  'tags',
  'budgets',
  'recurring',
  'rules',
  'holdings',
  'attachments',
  'settings',
] as const;
export const receiptBlob = (a: Attachment) => a.blob ?? new Blob([a.bytes!], { type: a.mime });
export const uid = () => crypto.randomUUID();
export const DEFAULT_SETTINGS: Settings = {
  id: 'main',
  baseCurrency: 'USD',
  rates: {},
  weekStart: 0,
  monthStart: 1,
  theme: 'auto',
  bigTx: 0,
  lowBalance: 0,
};

export async function loadData(): Promise<Data & { ready: boolean }> {
  const [accounts, transactions, people, groups, tags, budgets, recurring, rules, holdings, settings] =
    await Promise.all([
      db.accounts.toArray(),
      db.transactions.toArray(),
      db.people.toArray(),
      db.groups.toArray(),
      db.tags.toArray(),
      db.budgets.toArray(),
      db.recurring.toArray(),
      db.rules.toArray(),
      db.holdings.toArray(),
      db.settings.get('main'),
    ]);
  accounts.sort((a, b) => a.order - b.order);
  transactions.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  for (const l of [people, groups, tags]) l.sort((a, b) => a.name.localeCompare(b.name));
  rules.sort((a, b) => a.order - b.order);
  return {
    accounts,
    transactions,
    people,
    groups,
    tags,
    budgets,
    recurring,
    rules,
    holdings,
    settings: { ...DEFAULT_SETTINGS, ...settings },
    ready: !!settings,
  };
}
export const local = {
  get: async <T>(key: string) => (await db.local.get(key))?.value as T | undefined,
  set: (key: string, value: unknown) => db.local.put({ key, value }),
  del: (key: string) => db.local.delete(key),
};
/** Marks that there is something new to back up. */
export const touch = () => local.set('changedAt', Date.now());
for (const t of TABLES) {
  const table = db.table(t);
  const mark = function (this: unknown) {
    queueMicrotask(() => {
      clearTimeout(timer);
      timer = setTimeout(() => void touch().catch(() => {}), 300);
    });
  };
  table.hook('creating', mark);
  table.hook('updating', mark);
  table.hook('deleting', mark);
}
let timer: ReturnType<typeof setTimeout>;

/** Posts an occurrence once. The id comes from the series and date, so a second tab cannot double it. */
export async function postOccurrence(id: string, date: string, add: boolean) {
  await db.transaction('rw', db.recurring, db.transactions, async () => {
    const r = await db.recurring.get(id);
    if (!r || (r.doneThrough && r.doneThrough >= date)) return;
    if (add) await db.transactions.put(recurringTx(r, date));
    await db.recurring.update(id, { doneThrough: date });
  });
}
export async function postDue() {
  for (const r of await db.recurring.toArray())
    if (r.autoAdd) for (const date of dueDates(r)) await postOccurrence(r.id, date, true);
}
/** Drops receipts nothing points to any more. Runs at start-up, once an Undo is no longer on offer. */
export async function cleanReceipts() {
  await db.transaction('rw', db.attachments, db.transactions, db.recurring, async () => {
    const ids = await db.attachments.toCollection().primaryKeys();
    if (!ids.length) return;
    const used = new Set(
      [
        ...(await db.transactions.filter(t => !!t.attachmentId).toArray()),
        ...(await db.recurring.toArray()).map(r => r.template),
      ].map(t => t.attachmentId),
    );
    await db.attachments.bulkDelete(ids.filter(i => !used.has(i)));
  });
}
export async function deleteTag(id: string) {
  await db.transaction('rw', [db.tags, db.transactions, db.budgets, db.recurring, db.rules], async () => {
    const tag = await db.tags.get(id);
    await db.tags.toCollection().modify(t => {
      if (t.parentId === id) t.parentId = tag?.parentId;
    });
    const strip = (t: { tags: string[]; tagSplits?: { tagId: string }[] }) => {
      t.tags = t.tags.filter(x => x !== id);
      if (t.tagSplits?.some(x => x.tagId === id)) {
        t.tags = [...new Set(t.tagSplits.map(x => x.tagId).filter(x => x !== id))];
        delete t.tagSplits;
      }
    };
    await db.transactions.toCollection().modify(t => {
      if (t.tags.includes(id) || t.tagSplits) strip(t);
    });
    await db.recurring.toCollection().modify(r => strip(r.template));
    await db.budgets.filter(b => b.tagId === id).delete();
    await db.rules.toCollection().modify(r => {
      for (const a of r.actions)
        if (a.kind === 'addTags')
          a.value = a.value
            .split(',')
            .filter(x => x !== id)
            .join(',');
    });
    await db.tags.delete(id);
  });
}
