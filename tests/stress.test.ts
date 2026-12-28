// Random inputs checked against rules that must always hold, with a fixed seed so failures repeat.
import { describe, expect, it } from 'vitest';
import type { SplitItem, SplitMode, Tx } from '../src/lib/types';
import { computeSplit, simplify } from '../src/lib/split';
import { accountDelta, balances, groupNets, myExpense, netByPerson, personBalances, netWorth } from '../src/lib/ledger';
import { CURRENCIES, parseAmount, toInput } from '../src/lib/money';
import { addDays, daysBetween, occurrences, periodRange } from '../src/lib/dates';
import { importKeys, parseCSV, parseOFX, toCSV } from '../src/lib/importers';
import { alerts, budgetStatus, forecast, monthlyTrend, worthHistory } from '../src/lib/planning';
import { data, tx } from './helpers';

let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647,
  int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1)),
  pick = <T>(a: T[]) => a[int(0, a.length - 1)];
const total = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

describe('splits under random input', () => {
  it('valid splits add up exactly and are whole units', () => {
    let ok = 0;
    for (let i = 0; i < 5000; i++) {
      const people = ['me', 'a', 'b', 'c', 'd', 'e'].slice(0, int(1, 6)),
        amount = int(1, 5_000_000),
        mode = pick<SplitMode>(['equal', 'exact', 'percent', 'shares', 'adjust', 'items']);
      const inputs: Record<string, number> = {};
      let left = mode === 'percent' ? 100 : amount;
      people.forEach((p, k) => {
        if (mode === 'shares') inputs[p] = int(0, 5);
        else if (mode === 'adjust') inputs[p] = int(-50, 50);
        else {
          const v = k === people.length - 1 ? left : int(0, left);
          inputs[p] = v;
          left -= v;
        }
      });
      const items: SplitItem[] = Array.from({ length: int(1, 5) }, () => ({
        name: 'x',
        amount: int(1, 100000),
        people: people.filter(() => rnd() > 0.4),
      }));
      const r = computeSplit(amount, mode, people, inputs, items);
      if (r.error) continue;
      ok++;
      expect(total(r.shares), `${mode} ${amount}`).toBe(amount);
      for (const v of Object.values(r.shares)) {
        expect(Number.isInteger(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
      }
    }
    expect(ok).toBeGreaterThan(3000);
  });
});
const bill = (groupId?: string): Tx => {
  const people = ['me', 'a', 'b', 'c', 'd'].filter(() => rnd() > 0.3);
  if (people.length < 2) people.splice(0, 9, 'me', 'a');
  const amount = int(1, 100000),
    payer = pick(people);
  return tx({
    type: 'shared',
    amount,
    currency: pick(['USD', 'EUR']),
    accountId: payer === 'me' ? 'chk' : undefined,
    shared: {
      mode: 'equal',
      groupId,
      payers: { [payer]: amount },
      shares: computeSplit(amount, 'equal', people).shares,
    },
  });
};
describe('who owes what under random bills', () => {
  it('balances agree with the bills, and the suggested payments clear everyone', () => {
    for (let i = 0; i < 300; i++) {
      const txs = Array.from({ length: int(1, 25) }, () => bill(pick([undefined, 'g', 'h'])));
      for (const c of ['USD', 'EUR']) {
        const mine = txs.filter(t => t.currency === c).reduce((a, t) => a + (netByPerson(t).me ?? 0), 0);
        expect(Object.values(personBalances(txs)).reduce((a, b) => a + (b[c] ?? 0), 0)).toBe(mine);
      }
      const paid: Tx[] = [];
      for (const g of ['g', 'h'])
        for (const [c, net] of Object.entries(groupNets(txs, g))) {
          expect(total(net)).toBe(0);
          for (const s of simplify(net)) {
            expect(s.amount).toBeGreaterThan(0);
            paid.push(
              tx({
                type: 'settlement',
                currency: c,
                amount: s.amount,
                shared: { mode: 'exact', groupId: g, payers: { [s.from]: s.amount }, shares: { [s.to]: s.amount } },
              }),
            );
          }
        }
      const grouped = [...txs.filter(t => t.shared!.groupId), ...paid];
      expect(Object.values(personBalances(grouped)).flatMap(Object.values).filter(Boolean)).toEqual([]);
    }
  });
  it('money out of my account = my spending + what I lent', () => {
    for (let i = 0; i < 1000; i++) {
      const t = bill();
      const out = -accountDelta(t, 'chk'),
        lent = netByPerson(t).me ?? 0;
      expect(out + 0).toBe(myExpense(t, { groups: [] }) + lent + 0);
    }
  });
});
describe('money and dates', () => {
  it('every currency survives typing and display', () => {
    for (const c of CURRENCIES)
      for (let i = 0; i < 200; i++) {
        const n = int(0, 1e9);
        expect(parseAmount(toInput(n, c), c), c).toBe(n);
      }
  });
  it('refuses amounts too large to store exactly', () => expect(parseAmount('99999999999999999999', 'USD')).toBeNaN());
  it('periods tile the calendar with no gaps or overlaps', () => {
    for (const period of ['week', 'month', 'year'] as const)
      for (let s = 1; s <= 28; s += 3)
        for (const w of [0, 1, 6]) {
          let d = '2023-12-15';
          for (let i = 0; i < 70; i++) {
            const p = { weekStart: w, monthStart: s },
              r = periodRange(period, d, p);
            expect(r.from <= d && d <= r.to).toBe(true);
            expect(periodRange(period, r.to, p)).toEqual(r);
            expect(periodRange(period, d, p, 1).from).toBe(addDays(r.to, 1));
            d = addDays(r.to, 1);
          }
        }
  });
  it('day arithmetic is right across clock changes', () => {
    for (let i = 0; i < 2000; i++) expect(daysBetween('2020-01-01', addDays('2020-01-01', i))).toBe(i);
  });
  it('repeats found in a window match the full list', () => {
    for (const freq of ['day', 'week', '2week', 'month', '3month', 'year'] as const)
      for (let i = 0; i < 60; i++) {
        const startDate = addDays('2020-01-01', int(0, 800)),
          from = addDays(startDate, int(0, 1500)),
          to = addDays(from, int(0, 400));
        expect(occurrences({ startDate, freq }, from, to)).toEqual(
          occurrences({ startDate, freq }, startDate, to).filter(d => d >= from),
        );
      }
  });
});
describe('files', () => {
  it('CSV survives quotes, commas and new lines', () => {
    for (let i = 0; i < 300; i++) {
      const rows = Array.from({ length: int(1, 6) }, () => [
        'x',
        ...Array.from(
          { length: 3 },
          () =>
            Array.from({ length: int(1, 8) }, () => pick(['a', 'é', '"', ',', '\n', '1', ';']))
              .join('')
              .trim() || 'z',
        ),
      ]);
      expect(parseCSV('h,h,h,h\n' + toCSV(rows)).slice(1)).toEqual(rows);
    }
  });
  it('junk files give nothing rather than crash', () => {
    for (const s of [
      '',
      ' ',
      '\u0000\u0001',
      '<STMTTRN>',
      '"""',
      ',,,\n,,,',
      '{"a":1}',
      '<OFX><STMTTRN><DTPOSTED>bad<TRNAMT>x</STMTTRN>',
    ]) {
      expect(() => parseCSV(s)).not.toThrow();
      expect(parseOFX(s, 'USD')).toEqual([]);
    }
  });
  it('overlapping statements import once', () => {
    const r = (d: number, a: number) => ({
      date: `2026-01-${String(d).padStart(2, '0')}`,
      amount: a,
      description: 'Shop',
    });
    const jan = [r(1, -5), r(2, -5), r(2, -5), r(3, -9)],
      later = [r(2, -5), r(2, -5), r(3, -9), r(4, -1)];
    const have = new Set(importKeys(jan, 'x'));
    expect(importKeys(later, 'x').filter(k => !have.has(k))).toHaveLength(1);
  });
});
it('20,000 transactions stay quick', () => {
  const txs = Array.from({ length: 20000 }, (_, i) =>
    i % 5
      ? tx({ id: 't' + i, amount: int(1, 9999), date: addDays('2022-01-01', int(0, 1800)), tags: ['food'] })
      : { ...bill('g'), id: 't' + i, date: addDays('2022-01-01', int(0, 1800)) },
  );
  const d = data({
    transactions: txs,
    budgets: [{ id: 'b', kind: 'expense', period: 'month', amount: 1, rollover: true, startDate: '2022-01-01' }],
  });
  const timed = (f: () => unknown) => {
    const t = performance.now();
    f();
    return Math.round(performance.now() - t);
  };
  const t = {
    balances: timed(() => balances(d)),
    worth: timed(() => netWorth(d)),
    people: timed(() => personBalances(txs)),
    history: timed(() => worthHistory(d)),
    trend: timed(() => monthlyTrend(d)),
    budget: timed(() => budgetStatus(d.budgets[0], d)),
    forecast: timed(() => forecast(d, 365)),
    alerts: timed(() => alerts(d, String, [])),
  };
  console.log(JSON.stringify(t));
  for (const v of Object.values(t)) expect(v).toBeLessThan(400);
});
