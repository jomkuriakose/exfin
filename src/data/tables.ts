/**
 * The tables of a backup, and what a copy of the data looks like in memory. Also used outside the browser, by mcp/.
 * @module
 */
import type { Data, Settings } from '../lib/types';

/** In backups. */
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
/** Settings before the person has chosen any. */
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

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
/** The order of the records in each table. The calculations count on it. */
export const SORT: { [T in keyof Data]?: Data[T] extends (infer R)[] ? (a: R, b: R) => number : never } = {
  accounts: (a, b) => a.order - b.order,
  transactions: (a, b) =>
    a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt - a.createdAt || (a.id < b.id ? -1 : 1),
  people: byName,
  groups: byName,
  tags: byName,
  rules: (a, b) => a.order - b.order,
};
