/** The colours of the transaction calendar. */
import { expect, it } from 'vitest';
import { byDay, heatOf, HEATS, isHeat, scaleOf, type Heat } from '../src/lib/heat';
import { ME } from '../src/lib/types';
import { data, tx } from './helpers';

it('a day has the right value for each choice', () => {
  const d = data({
    accounts: [
      ...data().accounts,
      { id: 'inv', name: 'Shares', type: 'investment', currency: 'USD', openingBalance: 0, order: 2 },
    ],
    settings: { ...data().settings, rates: { EUR: 2 } },
    transactions: [
      tx({ amount: 10_00 }),
      tx({ amount: 20_00, currency: 'EUR' }), // 40.00
      tx({ amount: 5_00, type: 'refund' }),
      tx({ amount: 100_00, type: 'income' }),
      tx({ amount: 7_00, recurringId: 'r' }),
      tx({ amount: 30_00, type: 'transfer', accountId: 'chk', toAccountId: 'inv' }),
      tx({ amount: 9_00, type: 'transfer', accountId: 'chk', toAccountId: 'sav' }),
      tx({
        amount: 60_00,
        type: 'shared',
        shared: { payers: { [ME]: 60_00 }, shares: { [ME]: 20_00, b: 40_00 }, mode: 'exact' },
      }),
      tx({ amount: 8_00, type: 'shared', shared: { payers: { b: 8_00 }, shares: { [ME]: 8_00 }, mode: 'exact' } }),
      tx({ amount: 1_00, date: '2026-01-02' }),
    ],
  });
  const day = byDay(d.transactions).get('2026-01-01')!,
    all = Object.fromEntries(Object.keys(HEATS).map(k => [k, heatOf(k as Heat, day, d)]));
  expect(day).toHaveLength(9);
  expect(all).toEqual({
    spent: 80_00, // 10 + 40 - 5 + 7 + 20 + 8
    income: 100_00,
    kept: 20_00,
    count: 9,
    biggest: 40_00,
    shared: 28_00,
    lent: 40_00,
    repeat: 7_00,
    invested: 30_00,
  });
  for (const k of Object.keys(HEATS)) expect(heatOf(k as Heat, [], d), k).toBe(0);
  // Only the transactions that the filters leave count, also here.
  expect(heatOf('invested', day.slice(0, 2), d)).toBe(0);
  expect([isHeat('spent'), isHeat('toString'), isHeat(undefined)]).toEqual([true, false, false]);
});
it('the strengths follow the rank, so one large payment does not hide the rest', () => {
  const s = scaleOf([0, 1, 2, 3, 4, 5, 6, 7, 22000]);
  expect([0, 1, 2, 3, 4, 5, 6, 7, 22000].map(s.level)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4]);
  expect(s.tops).toEqual([2, 4, 6, 22000]);
  expect([-22000, -1].map(s.level)).toEqual([-4, -1]);
  // Equal days look equal, and a single one is as strong as it gets.
  expect(scaleOf([5, 5, 5]).level(5)).toBe(4);
  expect(scaleOf([5]).tops).toEqual([undefined, undefined, undefined, 5]);
  expect(scaleOf([0, 0]).tops).toEqual([undefined, undefined, undefined, undefined]);
  expect(scaleOf([]).level(3)).toBe(0);
  expect(scaleOf([-10, 5]).level(-10)).toBe(-4);
});
