import { expect, it } from 'vitest';
import { clean } from '../src/data/check';
import { freqLabel, isFreq, occurrences, perYear } from '../src/lib/dates';
import { budgetName, budgetStatus, nextDate, pace, toSetAside } from '../src/lib/planning';
import { cycleRange, repeatingCosts } from '../src/lib/reports';
import type { Budget, Freq, Recurring } from '../src/lib/types';
import { data, invested, saved, tx } from './helpers';

const NOW = '2026-12-23',
  DEC = { from: '2026-12-01', to: '2026-12-31' },
  target = (o: Partial<Budget> = {}): Budget => ({
    id: 'b',
    kind: 'saving',
    period: 'month',
    amount: 500_00,
    rollover: false,
    startDate: '2026-10-01',
    ...o,
  }),
  series = (freq: Freq, amount: number, o: Partial<Recurring> = {}): Recurring => {
    const { id: _i, date: _d, createdAt: _c, ...template } = tx({ amount, description: freq });
    return { id: freq, template, freq, startDate: '2026-01-10', autoAdd: false, doneThrough: '2026-12-10', ...o };
  };

it('any interval: every 45 days, 6 months or 2 years', () => {
  const at = (freq: Freq, startDate: string, to: string) => occurrences({ freq, startDate }, startDate, to);
  expect(at('45day', '2026-01-01', '2026-04-30')).toEqual(['2026-01-01', '2026-02-15', '2026-04-01']);
  expect(at('6month', '2026-08-31', '2027-09-01')).toEqual(['2026-08-31', '2027-02-28', '2027-08-31']);
  expect(at('2year', '2024-02-29', '2028-12-31')).toEqual(['2024-02-29', '2026-02-28', '2028-02-29']);
  for (const f of ['10day', '4week', '6month', '18month', '5year'] as const)
    for (const from of ['2027-03-01', '2031-07-15', '2040-01-01'])
      expect(occurrences({ freq: f, startDate: '2026-01-31' }, from, '2042-12-31')).toEqual(
        at(f, '2026-01-31', '2042-12-31').filter(d => d >= from),
      );
  expect(['6month', '99day', 'year'].every(isFreq)).toBe(true);
  expect(['1day', '0week', '100day', '6 month', 'months', '', 6, '-2day'].some(isFreq)).toBe(false);
  expect([freqLabel('month'), freqLabel('45day')]).toEqual(['Every month', 'Every 45 days']);
  expect([perYear('2week'), perYear('6month'), perYear('2year')]).toEqual([26, 2, 0.5]);
  // Found even when it is years away.
  expect(nextDate(series('9year', 1, { doneThrough: '2026-01-10' }))).toBe('2035-01-10');
  expect(nextDate(series('9year', 1, { doneThrough: '2026-01-10', until: '2030-01-01' }))).toBeUndefined();
});
it('repeating costs: spread over any cycle, and what is paid of the current one', () => {
  const d = data({
    recurring: [
      series('month', 100_00, { doneThrough: '2026-11-10' }), // 10 December is still due
      series('year', 120_00),
      series('week', 12_00, { doneThrough: '2026-12-19' }), // 26 December
      series('6month', 60_00),
      series('3month', 99_00, { until: '2026-12-15' }), // over
    ],
    transactions: [
      tx({ recurringId: 'week', date: '2026-12-05', amount: 12_00 }),
      tx({ recurringId: 'gone', date: '2026-12-06', amount: 5_00 }), // stopped since, but paid
      tx({ recurringId: 'week', date: '2026-11-28', amount: 12_00 }),
      tx({ date: '2026-12-07', amount: 77_00 }),
    ],
  });
  d.recurring.push({ ...series('month', 900_00), id: 'pay', template: { ...d.recurring[0].template, type: 'income' } });
  const m = repeatingCosts(d, 'month', NOW);
  expect(m.items.map(x => [x.r.id, x.amount])).toEqual([
    ['month', 100_00],
    ['week', 52_00],
    ['year', 10_00],
    ['6month', 10_00],
  ]);
  expect(m).toMatchObject({ total: 172_00, paid: 17_00, due: 112_00 });
  expect(repeatingCosts(d, 'year', NOW).total).toBe(1200_00 + 624_00 + 120_00 + 120_00);
  expect(repeatingCosts(d, 'week', NOW).items.find(x => x.r.id === 'week')!.amount).toBe(12_00);
  // Of a shared bill, only my part.
  const rent = series('month', 900_00);
  rent.template = {
    ...rent.template,
    type: 'shared',
    shared: { mode: 'equal', payers: { me: 900_00 }, shares: { me: 300_00, a: 600_00 } },
  };
  expect(repeatingCosts(data({ recurring: [rent] }), 'month', NOW).total).toBe(300_00);
  const s = data().settings;
  expect(cycleRange('3month', '2026-08-31', s)).toEqual({ from: '2026-07-01', to: '2026-09-30' });
  expect(cycleRange('6month', '2026-08-31', s)).toEqual({ from: '2026-07-01', to: '2026-12-31' });
  expect(cycleRange('year', '2026-08-31', s)).toEqual({ from: '2026-01-01', to: '2026-12-31' });
});
it('saving: income less spending, or what goes into one account', () => {
  const d = data({
    transactions: [
      tx({ type: 'income', amount: 2000_00, date: '2026-12-01', accountId: 'chk' }),
      tx({ amount: 1400_00, date: '2026-12-05', accountId: 'chk' }),
      tx({ type: 'refund', amount: 50_00, date: '2026-12-06', accountId: 'chk' }),
      tx({
        type: 'transfer',
        amount: 300_00,
        date: '2026-12-07',
        accountId: 'chk',
        toAccountId: 'sav',
        toAmount: 300_00,
      }),
      tx({
        type: 'transfer',
        amount: 80_00,
        date: '2026-12-08',
        accountId: 'sav',
        toAccountId: 'chk',
        toAmount: 80_00,
      }),
      tx({ type: 'income', amount: 500_00, date: '2026-11-01', accountId: 'chk' }),
      tx({ type: 'income', amount: 100_00, date: '2026-10-01', accountId: 'chk' }),
    ],
  });
  expect(saved(d, DEC)).toBe(650_00); // moving money keeps it
  expect(saved(d, DEC, 'sav')).toBe(220_00);
  expect(saved(d, DEC, 'gone')).toBe(0);
  expect(budgetStatus(target(), d, NOW)).toMatchObject({ used: 650_00, limit: 500_00, left: -150_00 });
  // October missed 400, November was exact.
  expect(budgetStatus(target({ rollover: true }), d, NOW)).toMatchObject({
    carry: 400_00,
    limit: 900_00,
    left: 250_00,
  });
  expect(pace(target(), d, NOW, NOW)).toMatchObject({ left: 0, days: 9, reached: 1, of: 2 });
  // Far ahead already: reached, not zero percent.
  expect(budgetStatus(target({ rollover: true, amount: 1 }), d, NOW).pct).toBe(1);
  const year = pace(target({ period: 'year', amount: 6000_00 }), d, '2026-10-15', '2026-10-15');
  expect(year).toMatchObject({ left: 4750_00, aMonth: Math.ceil(4750_00 / 3), of: 0 });
  expect(pace(target({ period: 'year', amount: 6000_00 }), d, NOW, NOW).aMonth).toBeUndefined(); // the last month
  expect(pace(target({ amount: 900_00 }), d, '2026-11-05', NOW)).toMatchObject({ left: 400_00, days: 0 });
});
it('investing: money going in counts once, however it is recorded', () => {
  const accounts = [
      ...data().accounts,
      { id: 'inv', name: 'Broker', type: 'investment' as const, currency: 'USD', openingBalance: 0, order: 2 },
      { id: 'old', name: 'Pension', type: 'investment' as const, currency: 'USD', openingBalance: 0, order: 3 },
    ],
    move = (a: string, b: string, amount: number) =>
      tx({ type: 'transfer', amount, toAmount: amount, date: '2026-12-02', accountId: a, toAccountId: b }),
    trade = (action: 'buy' | 'sell' | 'dividend', accountId: string | undefined, amount: number) =>
      tx({ type: 'investment', action, amount, date: '2026-12-03', accountId }),
    of = (...transactions: ReturnType<typeof tx>[]) => data({ accounts, transactions });
  expect(invested(of(move('chk', 'inv', 100), trade('buy', 'inv', 90)), DEC)).toBe(100);
  expect(invested(of(trade('buy', 'inv', 90), trade('sell', 'inv', 20)), DEC)).toBe(70);
  expect(invested(of(trade('buy', 'chk', 40), trade('dividend', 'inv', 7)), DEC)).toBe(40);
  expect(invested(of(move('chk', 'inv', 100), move('inv', 'chk', 30), move('inv', 'old', 50)), DEC)).toBe(70);
  // The transfer was last month, the purchase is now: still once.
  const early = of({ ...move('chk', 'inv', 100), date: '2026-11-02' }, trade('buy', 'inv', 90));
  expect(invested(early, DEC)).toBe(0);
  expect(invested(early, { from: '2026-11-01', to: '2026-12-31' })).toBe(100);
  const two = of(move('chk', 'inv', 100), trade('buy', 'old', 25));
  expect([invested(two, DEC), invested(two, DEC, 'inv'), invested(two, DEC, 'old')]).toEqual([125, 100, 25]);
});
it('targets: what to set aside counts once, names, and what a backup may hold', () => {
  const b = (o: Partial<Budget>) => target({ id: JSON.stringify(o), ...o });
  expect(toSetAside(data())).toBe(0);
  expect(toSetAside(data({ budgets: [b({}), b({ kind: 'invest', amount: 200_00 })] }))).toBe(500_00);
  expect(
    toSetAside(data({ budgets: [b({ accountId: 'sav' }), b({ kind: 'invest', period: 'year', amount: 1200_00 })] })),
  ).toBe(600_00);
  expect([budgetName(target(), data()), budgetName(target({ accountId: 'sav' }), data())]).toEqual([
    'All saving',
    'Savings',
  ]);
  const { tables } = clean({
    budgets: [target(), { ...target(), id: 'x', kind: 'gift' }, { ...target(), id: 'y', accountId: 4 }],
    recurring: [series('45day', 5), series('100day' as Freq, 5), series('month', 5)],
  } as never);
  expect(tables.budgets.map(x => x.id)).toEqual(['b']);
  expect(tables.recurring.map(x => x.id)).toEqual(['45day', 'month']);
});
