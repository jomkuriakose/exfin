import { expect } from 'vitest';
import type { Data, Tx } from '../src/lib/types';
import { breakdown } from '../src/lib/planning';
export * from '../src/lib/ledger';
let n = 0;
export const tx = (o: Partial<Tx>): Tx => ({
  id: `t${n++}`,
  type: 'expense',
  date: '2026-01-01',
  amount: 100,
  currency: 'USD',
  description: 'x',
  tags: [],
  status: 'cleared',
  createdAt: 0,
  ...o,
});
export const data = (o: Partial<Data> = {}): Data => ({
  accounts: [
    { id: 'chk', name: 'Checking', type: 'checking', currency: 'USD', openingBalance: 100000, order: 0 },
    { id: 'sav', name: 'Savings', type: 'savings', currency: 'USD', openingBalance: 0, order: 1 },
  ],
  transactions: [],
  people: [],
  groups: [],
  tags: [
    { id: 'food', name: 'Food' },
    { id: 'lunch', name: 'Lunch', parentId: 'food' },
    { id: 'fun', name: 'Fun' },
  ],
  budgets: [],
  recurring: [],
  rules: [],
  holdings: [],
  settings: {
    id: 'main',
    baseCurrency: 'USD',
    rates: {},
    weekStart: 0,
    monthStart: 1,
    theme: 'auto',
    bigTx: 0,
    lowBalance: 0,
  },
  ...o,
});
export function breakdownOk() {
  const d = data(),
    t = [tx({ amount: 5, tags: ['lunch'] }), tx({ amount: 7, tags: ['food'] }), tx({ amount: 1 })];
  expect(breakdown(t, d, 'expense')).toEqual([
    { tagId: 'food', amount: 12 },
    { tagId: null, amount: 1 },
  ]);
  expect(breakdown(t, d, 'expense', 'food')).toEqual([
    { tagId: 'food', amount: 7 },
    { tagId: 'lunch', amount: 5 },
  ]);
}
