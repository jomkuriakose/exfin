import { expect, it } from 'vitest';
import { clean } from '../src/data/check';
import { DEFAULT_SETTINGS } from '../src/data/store';
import { addDays } from '../src/lib/dates';
import { showsPage } from '../src/lib/features';
import { complete, fire, fireInput, mixAt, sharedWith } from '../src/lib/fire';
import { goodGstin, gstLines, gstPeriod, gstTotals, halves, taxIn } from '../src/lib/gst';
import { about } from '../src/lib/money';
import { drift, portfolio, yearly } from '../src/lib/invest';
import { worthHistory } from '../src/lib/planning';
import { regularPayments, safety, topPlaces } from '../src/lib/reports';
import type { Account, Data, Holding, FireInput, Plan, Tx } from '../src/lib/types';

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
const goal: FireInput = {
  birthYear: 1996, // 30 in 2026
  stopAge: 50,
  untilAge: 80,
  pay: 5000_00,
  spend: 3000_00,
  later: 2000_00,
  raisePct: 0,
  inflationPct: 0,
  returns: { shares: 0, bonds: 0, gold: 0, cash: 0 },
  costPct: 0,
  taxPct: 0,
  fundMonths: 0,
  events: [],
  style: 'balanced',
  sure: 75,
};
const flat = (r: number) => ({ shares: r, bonds: r, gold: r, cash: r });
it('estimates are shown without small change', () => {
  expect(about(262_849, 'GBP')).toBe('£2,630');
  expect(about(-75_510_212, 'GBP')).toBe('-£7,55,000');
  expect(about(1234, 'GBP')).toBe('£12');
  expect(about(0, 'GBP')).toBe('£0');
  expect(about(123_456, 'JPY').replace(/\D/g, '')).toBe('123000');
});
it('FIRE: without growth it is plain counting', () => {
  // 30 years of 24,000 from 20 years of saving: 720,000 in 240 months.
  const f = fire(goal, 0, 2026, false);
  expect(f).toMatchObject({ age: 30, years: 20, enough: 720_000_00, monthly: 3000_00, free: 2000_00 });
  expect(f.enoughThen).toBe(f.enough);
  // 2,000 a month is enough when 24,000 saved a year meets 24,000 spent: half of the 50 years.
  expect(f.earliest).toBe(55);
  expect(f.path[20].middle).toBe(720_000_00);
  expect(f.path[50].middle).toBe(0);
  // Savings there already, less six months of spending kept for emergencies.
  const g = fire({ ...goal, fundMonths: 6 }, 258_000_00, 2026, false);
  expect(g).toMatchObject({ start: 240_000_00, fund: 18_000_00, fundMissing: 0, monthly: 2000_00, chance: 100 });
  expect(fire({ ...goal, fundMonths: 6 }, 5000_00, 2026, false)).toMatchObject({ start: 0, fundMissing: 13_000_00 });
  // A pension from 60 on pays for half of 20 of the 30 years.
  expect(fire({ ...goal, pension: 1000_00, pensionAge: 60 }, 0, 2026, false).enough).toBe(480_000_00);
  // One that covers everything adds nothing on top.
  expect(fire({ ...goal, pension: 9000_00, pensionAge: 60 }, 0, 2026, false).enough).toBe(240_000_00);
  // A big expense on the way, and one after stopping.
  const once = (year: number) => ({ ...goal, events: [{ name: 'House', year, amount: 24_000_00 }] });
  expect(fire(once(2040), 0, 2026, false).monthly).toBe(3100_00);
  expect(fire(once(2060), 0, 2026, false)).toMatchObject({ monthly: 3100_00, enough: 744_000_00 });
});
it('FIRE: growth, inflation, raises, costs and tax agree with the formulas', () => {
  // Payments in the middle of each year, at 5% a year: the usual sums for saving up and drawing down.
  const r = 0.05,
    mid = Math.sqrt(1 + r),
    down = (24_000_00 * (1 - (1 + r) ** -30) * mid) / r,
    up = (12 * ((1 + r) ** 20 - 1) * mid) / r,
    f = fire({ ...goal, returns: flat(5) }, 0, 2026, false);
  expect(f.enough / down).toBeCloseTo(1, 6);
  expect(f.monthly / (down / up)).toBeCloseTo(1, 4);
  // 5% after inflation is the same, whatever the inflation, if the salary keeps up with it.
  const h = fire({ ...goal, returns: flat(11.3), inflationPct: 6, raisePct: 6 }, 0, 2026, false);
  expect(h.monthly / f.monthly).toBeCloseTo(1, 4);
  expect(h.enoughThen / (h.enough * 1.06 ** 20)).toBeCloseTo(1, 6);
  // 7% less 1% costs, less a sixth in tax, is 5%.
  const c = fire({ ...goal, returns: flat(7), costPct: 1, taxPct: 100 / 6 }, 0, 2026, false);
  expect(c.monthly / f.monthly).toBeCloseTo(1, 4);
  // A salary that rises faster than prices: start lower.
  expect(fire({ ...goal, raisePct: 3 }, 0, 2026, false).monthly).toBeCloseTo(
    (720_000_00 * 0.03) / (12 * (1.03 ** 20 - 1)),
    -2,
  );
});
it('FIRE: more certainty, a longer life or an earlier end of work never cost less', () => {
  const real = { ...goal, inflationPct: 3, raisePct: 3, returns: { shares: 7.5, bonds: 4, gold: 4, cash: 2.5 } },
    at = (o: Partial<FireInput>, savings = 50_000_00) => fire({ ...real, ...o }, savings, 2026),
    base = at({});
  expect(at({})).toEqual(base); // the same futures every time
  expect(at({ sure: 50 }).monthly).toBeLessThan(base.monthly);
  expect(at({ sure: 90 }).monthly).toBeGreaterThan(base.monthly);
  expect(at({ untilAge: 95 }).monthly).toBeGreaterThan(base.monthly);
  expect(at({ later: 2500_00 }).enough).toBeGreaterThan(base.enough);
  expect(at({}, 200_000_00).monthly).toBeLessThan(base.monthly);
  const ages = base.others.map(o => o.monthly);
  expect(base.others.map(o => o.age)).toEqual([40, 45, 55, 60]);
  expect([ages[0], ages[1], base.monthly, ages[2], ages[3]]).toEqual(
    [ages[0], ages[1], base.monthly, ages[2], ages[3]].sort((a, b) => b - a),
  );
  // Saving exactly the amount gives exactly the certainty asked for.
  expect(at({ pay: real.spend + base.monthly }).chance).toBeGreaterThanOrEqual(75);
  expect(at({ pay: real.spend + base.monthly }).chance).toBeLessThanOrEqual(76);
  expect(at({ pay: real.spend + base.monthly }).earliest).toBeLessThanOrEqual(50);
  // Average years look too good: half of the futures are worse.
  expect(fire(real, 50_000_00, 2026, false).monthly).toBeLessThan(base.monthly);
});
it('FIRE: what cannot work says so, and the edges hold', () => {
  const none = fire({ ...goal, pay: 2000_00 }, 0, 2026);
  expect(none.free).toBe(-1000_00);
  expect(none.earliest).toBeUndefined();
  // Already at the age: nothing can be saved any more.
  const now = fire({ ...goal, stopAge: 30 }, 1000_00, 2026, false);
  expect(now).toMatchObject({ years: 0, monthly: Infinity, enough: 1_200_000_00 });
  expect(fire({ ...goal, stopAge: 30 }, 1_200_000_00, 2026, false).monthly).toBe(0);
  // Debts are paid off on the way.
  expect(fire(goal, -24_000_00, 2026, false).monthly).toBe(3100_00);
  for (const bad of [{ stopAge: 80 }, { birthYear: 2050 }, { untilAge: 130 }, { pay: undefined }, { taxPct: 120 }])
    expect(complete({ ...goal, ...bad }, 2026)).toBeNull();
  expect(complete({ ...goal, later: undefined }, 2026)?.later).toBe(goal.spend);
});
it('FIRE: the example mixes add up, and get calmer', () => {
  for (const style of ['careful', 'balanced', 'growth'] as const) {
    let before = 101;
    for (let left = 40; left >= -30; left--) {
      const m = mixAt(style, left);
      expect(m.shares + m.bonds + m.gold + m.cash).toBe(100);
      expect(Math.min(...Object.values(m))).toBeGreaterThanOrEqual(0);
      expect(m.shares).toBeLessThanOrEqual(before);
      before = m.shares;
    }
  }
  expect(mixAt('balanced', 25).shares).toBe(80);
  expect(mixAt('balanced', 0)).toEqual({ shares: 50, bonds: 40, gold: 5, cash: 5 });
});
it('FIRE: starts from what is known, and the retirement plan stays the same on both pages', () => {
  const s = { ...DEFAULT_SETTINGS, baseCurrency: 'INR' },
    month = { income: 900_00, expense: 400_00 };
  expect(fireInput(s, month)).toMatchObject({ pay: 900_00, spend: 400_00, inflationPct: 6 });
  const p = { ...plan, income: 12_000_00, taxPct: 25, expense: 6000_00 };
  expect(fireInput({ ...s, plan: p }, month)).toMatchObject({
    pay: 750_00,
    spend: 500_00,
    stopAge: 60,
    birthYear: 1996,
  });
  expect(fireInput({ ...s, plan: p, fire: goal }, month)).toMatchObject({ pay: goal.pay, stopAge: 60, untilAge: 90 });
  expect(sharedWith(p, goal)).toMatchObject({ retireAge: 50, lifeExpectancy: 80, income: p.income });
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

it('net worth by month: an account counts from the day it was added, or its first transaction', () => {
  const at = (day: string) => new Date(day + 'T12:00').getTime(),
    bank = account({ openingBalance: 26113368, order: at('2026-12-20') }),
    months = (d: Data) => worthHistory(d, 12, NOW).map(m => [m.date.slice(0, 7), m.value]);
  // Only this month is known, not eleven more with the same amount.
  expect(months(data({ accounts: [bank] }))).toEqual([['2026-12', 26113368]]);
  // Older transactions, for example from a bank statement: the opening balance is what was there before them.
  const old = tx({ date: '2026-10-05', type: 'income', amount: 1000 });
  expect(months(data({ accounts: [bank], transactions: [old] }))).toEqual([
    ['2026-10', 26114368],
    ['2026-11', 26114368],
    ['2026-12', 26114368],
  ]);
  // A second account joins when it is added.
  const first = account({ id: 'b', openingBalance: 500, order: at('2026-11-02') });
  expect(months(data({ accounts: [first, bank] }))).toEqual([
    ['2026-11', 500],
    ['2026-12', 26113868],
  ]);
  // Added by a device whose clock is ahead: today still has it.
  expect(months(data({ accounts: [account({ openingBalance: 7, order: at('2026-12-25') })] }))).toEqual([
    ['2026-12', 7],
  ]);
  // Not known when it was added: counted throughout, as before.
  expect(months(data({ accounts: [account({ openingBalance: 9 })] }))).toHaveLength(12);
});
