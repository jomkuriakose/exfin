import { expect, it } from 'vitest';
import { clean } from '../src/data/check';
import { DEFAULT_SETTINGS } from '../src/data/store';
import { addDays } from '../src/lib/dates';
import { showsPage } from '../src/lib/features';
import { fire } from '../src/lib/fire';
import { goodGstin, gstLines, gstPeriod, gstTotals, halves, taxIn } from '../src/lib/gst';
import { drift, portfolio, yearly } from '../src/lib/invest';
import { regularPayments, safety, topPlaces } from '../src/lib/reports';
import type { Account, Data, Holding, Plan, Tx } from '../src/lib/types';

const NOW = '2026-12-23',
  account = (o: Partial<Account> = {}): Account =>
    ({ id: 'a', name: 'Bank', type: 'checking', currency: 'INR', openingBalance: 0, order: 0, ...o }) as Account,
  tx = (o: Partial<Tx>): Tx => ({
    id: Math.random().toString(),
    type: 'expense',
    date: NOW,
    amount: 100,
    currency: 'INR',
    description: 'x',
    tags: [],
    status: 'cleared',
    createdAt: 1,
    accountId: 'a',
    ...o,
  }),
  data = (o: Partial<Data> = {}): Data =>
    ({
      accounts: [account()],
      transactions: [],
      tags: [],
      budgets: [],
      recurring: [],
      rules: [],
      people: [],
      groups: [],
      holdings: [],
      ...o,
      settings: { ...DEFAULT_SETTINGS, baseCurrency: 'INR', rates: { USD: 80 }, ...o.settings },
    }) as Data;

it('regular payments: found by rhythm and amount, not when stopped, uneven, or set up already', () => {
  const every = (days: number, n: number, o: Partial<Tx>, end = '2026-12-10') =>
      Array.from({ length: n }, (_, i) => tx({ ...o, date: addDays(end, -days * i) })),
    r = regularPayments(
      data({
        transactions: [
          ...every(30, 5, { description: 'NETFLIX 8821', amount: 64900 }),
          ...every(30, 2, { description: 'Twice only' }),
          ...every(30, 5, { description: 'Gym' }, '2026-06-01'),
          ...every(30, 5, { description: 'Rent', recurringId: 'r' }),
          ...every(11, 5, { description: 'Uneven' }),
          ...every(7, 6, { description: 'Milk', amount: 50000 }),
          ...every(30, 4, { description: 'Power' }).map((t, i) => ({ ...t, amount: 100 + i * 100 })),
        ],
      }),
      NOW,
    );
  expect(r.map(x => [x.name, x.every, x.yearly])).toEqual([
    ['Milk', 'week', 50000 * 52],
    ['NETFLIX', 'month', 64900 * 12],
  ]);
});
it('safety: only full months count, and there is no figure without data', () => {
  expect(safety(data(), NOW)).toMatchObject({ rate: undefined, lasts: undefined, months: 0 });
  const s = safety(
    data({
      transactions: [
        tx({ type: 'income', amount: 1000, date: '2026-11-01' }),
        tx({ amount: 600, date: '2026-11-05' }),
        tx({ type: 'income', amount: 1000, date: '2026-10-01' }),
        tx({ amount: 200, date: '2026-10-05' }),
        tx({ amount: 400, date: '2026-12-05' }), // this month is not over
      ],
    }),
    NOW,
  );
  expect(s).toMatchObject({ rate: 0.6, atHand: 800, lasts: 2, months: 2 });
});
it('places: a bank’s reference numbers don’t split a shop, but different shops stay apart', () => {
  const at = (...list: string[]) =>
    topPlaces(
      list.map(description => tx({ description })),
      data(),
    ).map(x => [x.name, x.times]);
  expect(at('Shop #12', 'shop 9931', 'Shop', '')).toEqual([['Shop', 3]]);
  expect(at('Shop 1', 'Shop 2')).toEqual([
    ['Shop 1', 1],
    ['Shop 2', 1],
  ]);
  expect(at('UPI/634512345678/Asha Stores/HDFC', 'UPI/634599999999/Asha Stores/HDFC')).toEqual([
    ['Asha Stores/HDFC', 2],
  ]);
  expect(at('Café 24', '7-Eleven', '12345')).toHaveLength(2);
});

const plan: Plan = {
  birthYear: 1996,
  retireAge: 60,
  lifeExpectancy: 90,
  income: 1000,
  expense: 500,
  retireExpense: 400,
  returnPct: 0,
  inflationPct: 0,
  taxPct: 0,
  events: [],
};
it('FIRE: target, age, and what changes them', () => {
  const f = fire(plan, 5000, 2026);
  expect(f).toMatchObject({ target: 10000, age: 40, progress: 0.5, saving: 500, coast: 10000 });
  expect(f.lean).toEqual({ target: 7000, age: 34 });
  expect(f.fat).toEqual({ target: 15000, age: 50 });
  expect(f.faster).toBe(39); // 600 a year: 9 years
  expect(fire({ ...plan, withdrawPct: 2 }, 5000, 2026).target).toBe(20000);
  expect(fire({ ...plan, events: [{ name: 'House', year: 2028, amount: 1000 }] }, 5000, 2026).age).toBe(42);
  expect(fire({ ...plan, expense: 1100 }, 5000, 2026)).toMatchObject({ age: undefined, saving: -100 });
  expect(fire(plan, 20000, 2026).age).toBe(30);
  // The coast figure really grows to the target.
  const g = { ...plan, returnPct: 8, inflationPct: 3 };
  expect(fire(g, 0, 2026).coast * (1.08 / 1.03) ** 30).toBeCloseTo(10000, -2);
});

it('investments: yearly return, spread and the way to the mix', () => {
  expect(yearly([{ paid: 100, days: 730 }], 121)).toBeCloseTo(0.1, 6);
  expect(yearly([{ paid: 100, days: 730 }], 25)).toBeCloseTo(-0.5, 6);
  expect(yearly([{ paid: 100, days: 100 }], 200)).toBeUndefined();
  expect(yearly([{ paid: 0, days: 900 }], 200)).toBeUndefined();
  expect(
    yearly(
      [
        { paid: 100, days: 730 },
        { paid: 100, days: 365 },
      ],
      121 + 110,
    ),
  ).toBeCloseTo(0.1, 6);
  const h = (o: Partial<Holding>): Holding => ({
      id: Math.random().toString(),
      accountId: 'i',
      symbol: 'X',
      kind: 'stock',
      quantity: 1,
      price: 100,
      cost: 100,
      ...o,
    }),
    d = data({
      accounts: [account({ id: 'i', type: 'investment' }), account({ id: 'u', type: 'investment', currency: 'USD' })],
      holdings: [h({ price: 2000 }), h({ accountId: 'u', price: 100, kind: 'bond', symbol: 'B' })],
      transactions: [
        tx({ type: 'investment', action: 'dividend', amount: 70, date: '2026-01-05', accountId: 'i' }),
        tx({ type: 'investment', action: 'dividend', amount: 70, date: '2025-01-05', accountId: 'i' }),
        tx({ type: 'investment', action: 'buy', amount: 9000, date: '2026-01-05', accountId: 'i' }),
      ],
    });
  expect(portfolio(d, NOW)).toMatchObject({ total: 10000, dividends: 70, undated: 2, yearly: undefined });
  expect(portfolio(d, NOW).largest).toEqual({ name: 'B', part: 0.8 });
  const m = drift(d, { stock: 50, bond: 40, cash: 10 });
  expect(m.map(x => [x.kind, x.move])).toEqual([
    ['stock', 3000],
    ['bond', -4000],
    ['cash', 1000],
  ]);
  expect(m.reduce((a, x) => a + x.move, 0)).toBe(0);
});

it('GST: the tax inside an amount, in halves that add up', () => {
  expect(taxIn(11800, 18)).toBe(1800);
  expect(taxIn(10000, 0)).toBe(0);
  for (let a = 1; a < 3000; a += 7) {
    const t = taxIn(a, 18),
      [c, s] = halves(t);
    expect(c + s).toBe(t);
  }
  expect(halves(-3).reduce((a, b) => a + b)).toBe(-3);
});
it('GST numbers: samples published by others pass, a wrong letter does not', () => {
  expect(goodGstin('27AAPFU0939F1ZV')).toBe(true);
  expect(goodGstin('29AAGCB7383J1Z4')).toBe(true);
  expect(goodGstin('27AAPFU0939F1ZW')).toBe(false);
  expect(goodGstin('27AAPFU0938F1ZV')).toBe(false);
  expect(goodGstin('27aapfu0939f1zv')).toBe(false);
});
it('GST totals: sales less claims, with refunds taken off and other periods left out', () => {
  const d = data({
      transactions: [
        tx({ type: 'income', amount: 11800, gst: { rate: 18, inter: true } }),
        tx({ amount: 1180, gst: { rate: 18, claim: true } }),
        tx({ type: 'refund', amount: 590, gst: { rate: 18, claim: true } }),
        tx({ amount: 1050, gst: { rate: 5 } }),
        tx({ amount: 9999 }),
        tx({ type: 'income', amount: 11800, date: '2026-11-30', gst: { rate: 18 } }),
      ],
    }),
    t = gstTotals(gstLines(d, gstPeriod('month', NOW)));
  expect(t.sales).toMatchObject({ taxable: 10000, tax: 1800, igst: 1800, cgst: 0 });
  expect(t.claimed).toMatchObject({ taxable: 500, tax: 90, cgst: 45, sgst: 45 });
  expect(t.other.tax).toBe(50);
  expect(t.due).toBe(1710);
});
it('GST periods follow the Indian financial year', () => {
  expect(gstPeriod('month', '2028-02-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  expect(gstPeriod('quarter', NOW)).toEqual({ from: '2026-10-01', to: '2026-12-31' });
  expect(gstPeriod('quarter', NOW, 1)).toEqual({ from: '2027-01-01', to: '2027-03-31' });
  expect(gstPeriod('year', '2027-03-31')).toEqual({ from: '2026-04-01', to: '2027-03-31' });
  expect(gstPeriod('year', '2026-04-01', -1)).toEqual({ from: '2025-04-01', to: '2026-03-31' });
});
it('a backup can’t bring in wrong GST, mix or dates', () => {
  const t = (gst: unknown) => clean({ transactions: [{ ...tx({}), gst }] }).skipped;
  expect(t({ rate: 18, claim: true, gstin: 'x', invoice: '1' })).toBe(0);
  for (const bad of [{ rate: -1 }, { rate: '18' }, { rate: 5, claim: 'yes' }, { rate: 5, gstin: {} }, 7])
    expect(t(bad)).toBe(1);
  const s = clean({ settings: [{ ...DEFAULT_SETTINGS, gst: 'on', mix: { stock: 400 } }] }).tables.settings[0];
  expect(s.gst).toBeUndefined();
  expect(s.mix).toBeUndefined();
  expect(showsPage({ ...DEFAULT_SETTINGS, view: 'basic', gst: true }, 'gst')).toBe(true);
  expect(showsPage(DEFAULT_SETTINGS, 'gst')).toBe(false);
});
