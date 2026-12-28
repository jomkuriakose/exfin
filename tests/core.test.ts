import { describe, expect, it, vi } from 'vitest';
import { computeSplit, distribute, fillRest, simplify } from '../src/lib/split';
import { accountDelta, balances, breakdownOk, groupNets, lines, myExpense, owedToMe, personBalances } from './helpers';
import { convert, fmt, parseAmount, setGrouping, tidyAmount, toInput } from '../src/lib/money';
import { addMonths, occurrences, periodRange } from '../src/lib/dates';
import { budgetStatus, dueDates, forecast, project, topBudgets } from '../src/lib/planning';
import { applyRules, matches } from '../src/lib/rules';
import {
  detectOrder,
  guessMapping,
  importKeys,
  mapRows,
  parseCSV,
  parseDate,
  parseOFX,
  parseQIF,
  toCSV,
} from '../src/lib/importers';
import { data, tx } from './helpers';

const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
describe('splits', () => {
  it('always adds up to the total', () => {
    for (let i = 0; i < 500; i++) {
      const total = Math.floor(Math.random() * 1e6) + 1,
        n = 1 + (i % 9),
        w = Array.from({ length: n }, () => Math.random() * 10);
      expect(distribute(total, w).reduce((a, b) => a + b, 0)).toBe(total);
      expect(distribute(-total, w).reduce((a, b) => a + b, 0)).toBe(-total);
    }
  });
  it('equal', () => expect(computeSplit(1000, 'equal', ['me', 'a', 'b']).shares).toEqual({ me: 334, a: 333, b: 333 }));
  it('exact reports what is left', () => {
    const r = computeSplit(1000, 'exact', ['me', 'a'], { me: 400, a: 500 });
    expect(r.left).toBe(100);
    expect(r.error).toBeTruthy();
  });
  it('percent', () => {
    expect(computeSplit(999, 'percent', ['me', 'a', 'b'], { me: 33.3, a: 33.3, b: 33.4 }).error).toBeUndefined();
    expect(sum(computeSplit(999, 'percent', ['me', 'a', 'b'], { me: 33.3, a: 33.3, b: 33.4 }).shares)).toBe(999);
    expect(computeSplit(999, 'percent', ['me'], { me: 90 }).error).toBeTruthy();
  });
  it('shares', () =>
    expect(computeSplit(900, 'shares', ['me', 'a'], { me: 2, a: 1 }).shares).toEqual({ me: 600, a: 300 }));
  it('adjust', () => {
    expect(computeSplit(1000, 'adjust', ['me', 'a'], { a: 200 }).shares).toEqual({ me: 400, a: 600 });
    expect(computeSplit(100, 'adjust', ['me', 'a'], { a: 500 }).error).toBeTruthy();
  });
  it('items spread tax and tip in proportion', () => {
    const r = computeSplit(3600, 'items', ['me', 'a'], {}, [
      { name: 'Steak', amount: 2000, people: ['a'] },
      { name: 'Salad', amount: 1000, people: ['me'] },
    ]);
    expect(r.shares).toEqual({ me: 1200, a: 2400 });
    expect(r.left).toBe(600);
  });
  it('simplify settles everyone', () => {
    const net = { me: 700, a: -300, b: -500, c: 100 },
      after = { ...net } as Record<string, number>;
    for (const s of simplify(net)) {
      after[s.from] += s.amount;
      after[s.to] -= s.amount;
    }
    expect(Object.values(after).every(v => v === 0)).toBe(true);
  });
});
describe('ledger', () => {
  const dinner = tx({
    type: 'shared',
    amount: 9000,
    accountId: 'chk',
    shared: { payers: { me: 9000 }, shares: { me: 3000, a: 3000, b: 3000 }, mode: 'equal' },
  });
  it('counts only my share as spending, but the whole payment leaves the account', () => {
    expect(myExpense(dinner, data())).toBe(3000);
    expect(accountDelta(dinner, 'chk')).toBe(-9000);
    expect(owedToMe(dinner)).toEqual({ a: 3000, b: 3000 });
  });
  it('friend pays', () => {
    const t = tx({
      type: 'shared',
      amount: 1000,
      shared: { payers: { a: 1000 }, shares: { me: 500, a: 500 }, mode: 'equal' },
    });
    expect(owedToMe(t)).toEqual({ a: -500 });
    expect(myExpense(t, data())).toBe(500);
    expect(accountDelta(t, 'chk')).toBe(0);
  });
  it('several payers', () => {
    const t = tx({
      type: 'shared',
      amount: 9000,
      shared: { payers: { me: 6000, a: 3000 }, shares: { me: 3000, a: 3000, b: 3000 }, mode: 'equal' },
    });
    expect(owedToMe(t)).toEqual({ b: 3000 });
  });
  it('settling clears the balance and is not income', () => {
    const s = tx({
      type: 'settlement',
      amount: 3000,
      accountId: 'chk',
      shared: { payers: { a: 3000 }, shares: { me: 3000 }, mode: 'exact' },
    });
    expect(personBalances([dinner, s]).a.USD).toBe(0);
    expect(accountDelta(s, 'chk')).toBe(3000);
    expect(myExpense(s, data())).toBe(0);
    expect(lines(s, 'income', data())).toEqual([]);
  });
  it('making the suggested group payments settles every person', () => {
    const g = (o: object) =>
      tx({ type: 'shared', amount: 0, shared: { mode: 'exact', groupId: 'g', payers: {}, shares: {}, ...o } } as any);
    const bills = [
      g({ payers: { me: 12000 }, shares: { me: 4000, a: 4000, b: 4000 } }),
      g({ payers: { a: 6000 }, shares: { me: 2000, a: 1500, b: 2500 } }),
    ];
    const pays = simplify(groupNets(bills, 'g').USD);
    expect(sum(Object.fromEntries(Object.entries(personBalances(bills)).map(([p, c]) => [p, c.USD])))).toBe(6000);
    const after = [
      ...bills,
      ...pays.map(s => ({
        ...g({ payers: { [s.from]: s.amount }, shares: { [s.to]: s.amount } }),
        type: 'settlement' as const,
      })),
    ];
    expect(
      Object.values(personBalances(after))
        .flatMap(c => Object.values(c))
        .filter(Boolean),
    ).toEqual([]);
  });
  it('group nets sum to zero', () => {
    const t = { ...dinner, shared: { ...dinner.shared!, groupId: 'g' } };
    expect(sum(groupNets([t], 'g').USD)).toBe(0);
  });
  it('transfers move both sides; future dates do not count yet', () => {
    const d = data({
      transactions: [
        tx({ type: 'transfer', amount: 500, accountId: 'chk', toAccountId: 'sav' }),
        tx({ amount: 99, accountId: 'chk', date: '2999-01-01' }),
      ],
    });
    expect(balances(d)).toMatchObject({ chk: 99500, sav: 500 });
  });
  it('holdings set the account value', () =>
    expect(
      balances(
        data({
          holdings: [{ id: 'h', accountId: 'sav', symbol: 'X', kind: 'stock', quantity: 2.5, price: 1000, cost: 2000 }],
        }),
      ).sav,
    ).toBe(2500));
  it('tag splits scale to my share', () => {
    const t = {
      ...dinner,
      tagSplits: [
        { tagId: 'food', amount: 6000 },
        { tagId: 'fun', amount: 3000 },
      ],
    };
    expect(lines(t, 'expense', data()).map(l => l.amount)).toEqual([2000, 1000]);
  });
  it('drills into nested tags', () => breakdownOk());
});
describe('sharing out the rest', () => {
  const abc = ['a', 'b', 'c'];
  it('fills in only what was not typed', () => {
    expect(fillRest(10000, abc, {})).toEqual({ a: 3334, b: 3333, c: 3333 });
    expect(fillRest(10000, abc, { a: 4000 })).toEqual({ a: 4000, b: 3000, c: 3000 });
    expect(fillRest(10000, abc, { a: 4000, b: 5000 })).toEqual({ a: 4000, b: 5000, c: 1000 });
    // Typed amounts stay, also when they don't add up.
    expect(fillRest(10000, abc, { a: 4000, b: 5000, c: 2000 })).toEqual({ a: 4000, b: 5000, c: 2000 });
    expect(fillRest(10000, abc, { a: 9000, b: 5000 })).toEqual({ a: 9000, b: 5000, c: 0 });
    expect(fillRest(10000, abc, { a: 0 })).toEqual({ a: 0, b: 5000, c: 5000 });
    expect(fillRest(10000, abc, { a: undefined })).toEqual({ a: 0, b: 5000, c: 5000 });
  });
  it('keeps the proportions there were', () =>
    expect(fillRest(10000, abc, { a: 4000 }, { a: 1, b: 2, c: 1 })).toEqual({ a: 4000, b: 4000, c: 2000 }));
});
describe('money', () => {
  it('parses common formats', () => {
    for (const [s, v] of [
      ['1,234.56', 123456],
      ['1.234,56', 123456],
      ['12,5', 1250],
      ['1,234', 123400],
      ['(45.00)', -4500],
      ['-$3', -300],
      ['1.005', 101],
      ['₹2,50,000.00', 25000000],
    ] as const)
      expect(parseAmount(s, 'USD'), s).toBe(v);
    expect(parseAmount('abc', 'USD')).toBeNaN();
    expect(parseAmount('500', 'JPY')).toBe(500);
  });
  it('writes the commas as chosen in Settings, and as someone types', () => {
    const type = (keys: string) => [...keys].reduce((s, k) => tidyAmount(s + k), '');
    expect([fmt(1e9, 'INR'), fmt(-123456789, 'USD'), toInput(1e9, 'INR')]).toEqual([
      '₹1,00,00,000.00',
      '-$12,34,567.89',
      '1,00,00,000.00',
    ]);
    expect(['1', '100', '1000', '100000', '1234567.5', '1.2.3', '12a3', '1,000'].map(type)).toEqual([
      '1',
      '100',
      '1,000',
      '1,00,000',
      '12,34,567.5',
      '1.23',
      '123',
      '1,000',
    ]);
    setGrouping('thousands');
    expect([fmt(1e12, 'INR'), toInput(-1e9, 'USD'), type('1234567.5')]).toEqual([
      '₹10,000,000,000.00',
      '-10,000,000.00',
      '1,234,567.5',
    ]);
    // Pasted from elsewhere, also from a country that writes a comma for the decimals.
    for (const [from, to] of [
      ['₹2,50,000.00', '250,000.00'],
      ['1.234,56', '1,234.56'],
      ['12,5', '12.5'],
      ['1.234.567', '1,234,567'],
      ['(4500.00)', '-4,500.00'],
      ['\u2212300', '-300'],
    ])
      expect(tidyAmount(from, { pasted: true, signed: true }), from).toBe(to);
    expect(tidyAmount('-5')).toBe('5');
    // What the box shows is always read back as the same amount.
    for (const g of ['indian', 'thousands'] as const) {
      setGrouping(g);
      for (const c of ['INR', 'JPY', 'KWD'])
        for (const n of [0, 5, -99, 100000, 12345678, -98765432101]) expect(parseAmount(toInput(n, c), c)).toBe(n);
    }
    setGrouping();
  });
  it('short amounts say K for thousand, also in a browser that writes T', () => {
    expect(fmt(400000, 'INR', { compact: true })).toBe('₹4K');
    const old = vi.spyOn(Intl.NumberFormat.prototype, 'formatToParts').mockReturnValue([
      { type: 'currency', value: '₹' },
      { type: 'integer', value: '4' },
      { type: 'compact', value: 'T' },
    ] as Intl.NumberFormatPart[]);
    expect(fmt(400000, 'INR', { compact: true })).toBe('₹4K');
    old.mockRestore();
    expect(fmt(40000000, 'INR', { compact: true })).toBe('₹4L');
  });
  it('the shortest amounts have no currency, and decimals only below ten', () => {
    setGrouping('indian');
    const inr = (n: number) => fmt(n * 100, 'INR', { bare: true });
    expect([12345, 1234, 45.4, 987654, -987654, 12345678].map(inr)).toEqual([
      '12K',
      '1.2K',
      '45',
      '9.9L',
      '-9.9L',
      '1.2Cr',
    ]);
    const old = vi.spyOn(Intl.NumberFormat.prototype, 'formatToParts').mockReturnValue([
      { type: 'integer', value: '12' },
      { type: 'compact', value: 'T' },
    ] as Intl.NumberFormatPart[]);
    expect(inr(12345)).toBe('12K');
    old.mockRestore();
    setGrouping('thousands');
    expect(fmt(98765400, 'GBP', { bare: true })).toBe('988K');
    setGrouping();
  });
  it('converts between currencies with different decimals', () => {
    expect(convert(1000, 'JPY', 'USD', 'USD', { JPY: 0.0065 })).toBe(650);
    expect(convert(1, 'EUR', 'USD', 'USD', {})).toBeNull();
  });
});
describe('dates', () => {
  it('month ends do not drift', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(occurrences({ startDate: '2026-01-31', freq: 'month' }, '2026-01-01', '2026-04-30')).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
    ]);
  });
  it('finds far-away occurrences', () =>
    expect(occurrences({ startDate: '2000-01-01', freq: 'week' }, '2026-12-10', '2026-12-20')).toEqual([
      '2026-12-12',
      '2026-12-19',
    ]));
  it('custom month start', () =>
    expect(periodRange('month', '2026-03-10', { weekStart: 0, monthStart: 25 })).toEqual({
      from: '2026-02-25',
      to: '2026-03-24',
    }));
});
describe('budgets and forecast', () => {
  const b = {
    id: 'b',
    kind: 'expense' as const,
    tagId: 'food',
    period: 'month' as const,
    amount: 10000,
    rollover: true,
    startDate: '2026-01-05',
  };
  it('rolls over and includes sub-tags', () => {
    const d = data({
      budgets: [b],
      transactions: [
        tx({ amount: 7500, tags: ['lunch'], date: '2026-01-10' }),
        tx({ amount: 1000, tags: ['food'], date: '2026-02-10' }),
      ],
    });
    expect(budgetStatus(b, d, '2026-02-15')).toMatchObject({ carry: 2500, limit: 12500, used: 1000, left: 11500 });
  });
  it('ignores a budget nested in another for totals', () =>
    expect(topBudgets(data({ budgets: [b, { ...b, id: 'c', tagId: 'lunch' }] }), 'expense').map(x => x.id)).toEqual([
      'b',
    ]));
  it('does not count reminders twice against a budget', () => {
    const r = {
      id: 'r',
      template: tx({ amount: 4000, tags: ['food'], accountId: 'chk' }),
      freq: 'month' as const,
      startDate: '2026-03-10',
      autoAdd: false,
    };
    const d = data({ budgets: [b], recurring: [r] });
    expect(forecast(d, 31, '2026-02-28').points.at(-1)!.value).toBe(100000 - 10000);
  });
  it('warns when an account is going to run low', () => {
    const d = data({ transactions: [tx({ amount: 150000, accountId: 'chk', date: '2026-03-05' })] });
    expect(forecast(d, 30, '2026-03-01').warnings).toEqual([{ accountId: 'chk', date: '2026-03-05', balance: -50000 }]);
  });
  it('tracks due dates', () =>
    expect(
      dueDates(
        { id: 'r', template: tx({}), freq: 'month', startDate: '2026-01-15', autoAdd: true, doneThrough: '2026-01-15' },
        '2026-03-20',
      ),
    ).toEqual(['2026-02-15', '2026-03-15']));
  it('plans retirement', () => {
    const p = {
      birthYear: 1986,
      retireAge: 60,
      lifeExpectancy: 90,
      income: 6000000,
      expense: 3000000,
      retireExpense: 3000000,
      returnPct: 6,
      inflationPct: 3,
      taxPct: 25,
      events: [],
    };
    expect(project(p, 0, 2026).points).toHaveLength(51);
    expect(project({ ...p, income: 3000000 }, 0, 2026).runsOut).toBeLessThan(61);
  });
});
describe('rules', () => {
  const m = (description: string, op: string, value: string) =>
    matches(tx({ description }), { field: 'description', op, value });
  it('matches words, phrases, starts and wildcards', () => {
    expect(m('COSTCO WHOLESALE98728', 'contains', 'costco wholesale')).toBe(true);
    expect(m('COSTCO WHOLE', 'contains', 'costco wholesale')).toBe(false);
    expect(m('COSTCO WHOLESALE 98728', 'phrase', 'costco wholesale')).toBe(true);
    expect(m('COSTCO WHOLESALE98728', 'phrase', 'costco wholesale')).toBe(false);
    expect(m('PAYMENT TO COSTCO', 'starts', 'costco')).toBe(false);
    expect(m('COSTCO WHOLE98728SALE', 'wildcard', 'costco whole*sale')).toBe(true);
  });
  it('tags and turns into transfers', () => {
    const d = data(),
      t = tx({ description: 'CARD PAYMENT', accountId: 'chk' });
    const out = applyRules(
      t,
      [
        {
          id: '1',
          order: 0,
          filters: [{ field: 'description', op: 'contains', value: 'card payment' }],
          actions: [
            { kind: 'setTo', value: 'sav' },
            { kind: 'addTags', value: 'food' },
          ],
        },
      ],
      d.accounts,
      d.settings,
    );
    expect(out).toMatchObject({ type: 'transfer', accountId: 'chk', toAccountId: 'sav', tags: ['food'] });
    expect(t.type).toBe('expense');
  });
});
describe('imports', () => {
  it('reads messy CSV', () => {
    const rows = parseCSV(
      '﻿Date,Description,Debit,Credit\r\n13/02/2026,"Shop, ""A""",12.50,\r\n14/02/2026,Pay,,1000\r\nbad,row,1,\r\n',
    );
    const m = guessMapping(rows[0]),
      order = detectOrder(rows.slice(1).map(r => r[0]))!;
    const r = mapRows(rows.slice(1), m, order, 'USD', false);
    expect(r).toEqual({
      skipped: 1,
      rows: [
        { date: '2026-02-13', amount: -1250, description: 'Shop, "A"' },
        { date: '2026-02-14', amount: 100000, description: 'Pay' },
      ],
    });
  });
  it('parses dates', () => {
    for (const s of ['2026-12-05', '20261205', '5 Dec 2026', '05-Dec-26', 'Dec 5, 2026'])
      expect(parseDate(s, 'mdy'), s).toBe('2026-12-05');
    expect(parseDate('05/12/2026', 'dmy')).toBe('2026-12-05');
    expect(parseDate('31/02/2026', 'dmy')).toBe('');
  });
  it('OFX and QIF', () => {
    expect(
      parseOFX(
        '<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260105120000[-5:EST]<TRNAMT>-9.99<FITID>77<NAME>A &amp; B</STMTTRN>',
        'USD',
      ),
    ).toEqual([{ date: '2026-01-05', amount: -999, description: 'A & B', memo: undefined, ref: '77' }]);
    expect(parseQIF("!Type:Bank\nD1/ 5'26\nT-20.00\nPStore\nLFood\n^\n", 'USD', 'mdy')).toMatchObject([
      { date: '2026-01-05', amount: -2000, description: 'Store', category: 'Food' },
    ]);
  });
  it('keys are stable and keep true duplicates', () => {
    const r = { date: '2026-01-01', amount: -1, description: 'Coffee' };
    const k = importKeys([r, r], 'a');
    expect(k[0]).not.toBe(k[1]);
    expect(importKeys([r, r], 'a')).toEqual(k);
  });
  it('CSV export defuses formulas but leaves numbers', () =>
    expect(toCSV([['=1+1', -5, 'a"b']])).toBe(`'=1+1,-5,"a""b"`));
});
