/** Money through several accounts, symbols of tags, and the Tax page. */
import { expect, it } from 'vitest';
import { dropAccount } from '../src/data/actions';
import { clean } from '../src/data/check';
import { accountDelta, accountsOf, balances } from '../src/lib/ledger';
import { applyRules } from '../src/lib/rules';
import { billIn, billOut } from '../src/lib/sharing';
import { firstSymbol, iconFor, tagIcon, TAG_ICONS } from '../src/lib/tagicons';
import { taxLines, taxTags, taxTotals, taxYear, usualTaxStart } from '../src/lib/tax';
import type { Tx } from '../src/lib/types';
import { data, tx } from './helpers';

const two = [
    { accountId: 'chk', amount: 6000 },
    { accountId: 'sav', amount: 4000 },
  ],
  hotel = tx({
    id: 'hotel',
    type: 'shared',
    amount: 30000,
    accountId: 'chk',
    accountSplits: two,
    shared: { payers: { me: 10000, a: 20000 }, shares: { me: 5000, a: 15000, b: 10000 }, mode: 'exact' },
  });

it('each account moves by its own part', () => {
  const spend = tx({ amount: 10000, accountId: 'chk', accountSplits: two });
  expect([accountDelta(spend, 'chk'), accountDelta(spend, 'sav')]).toEqual([-6000, -4000]);
  const income = { ...spend, type: 'income' as const };
  expect(balances(data({ transactions: [income] }))).toEqual({ chk: 106000, sav: 4000 });
  // Of a shared bill, only what I paid.
  expect(balances(data({ transactions: [hotel] }))).toEqual({ chk: 94000, sav: -4000 });
  expect(accountsOf(hotel)).toEqual(['chk', 'sav']);
  // One part from outside ExFin, and one account twice.
  const odd = tx({ amount: 100, accountId: 'chk', accountSplits: [{ accountId: '', amount: 40 }, two[0]] });
  expect(
    accountDelta({ ...odd, accountSplits: [odd.accountSplits![0], { accountId: 'chk', amount: 60 }] }, 'chk'),
  ).toBe(-60);
});
it('friends see what I paid, and nothing about from where', () => {
  const out = billOut(hotel, id => (id === 'me' ? 'u1' : id));
  expect(out.payers).toEqual({ u1: 10000, a: 20000 });
  expect(JSON.stringify(out)).not.toMatch(/account|chk|sav/i);
});
it('a friend changes a bill: my accounts follow in proportion, and I am asked to look', () => {
  const toMe = (id: string) => (id === 'u1' ? 'me' : id),
    c = billOut(hotel, id => (id === 'me' ? 'u1' : id)),
    get = (payers: Record<string, number>, currency = 'USD') =>
      billIn(hotel, 'hotel', { ...c, currency, payers }, toMe, undefined, 0, data().accounts);
  expect(get(c.payers)).toMatchObject({ accountSplits: two });
  expect(get(c.payers).check).toBeUndefined();
  const more = get({ u1: 20000, a: 10000 });
  expect(more.accountSplits).toEqual([
    { accountId: 'chk', amount: 12000 },
    { accountId: 'sav', amount: 8000 },
  ]);
  expect(more.check).toBe('account');
  const none = get({ a: 30000 });
  expect([none.accountId, none.accountSplits, none.check]).toEqual([undefined, undefined, undefined]);
  const other = get(c.payers, 'EUR');
  expect([other.accountId, other.accountSplits, other.check]).toEqual([undefined, undefined, 'account']);
});
it('deleting an account leaves the part from the other one as it was', () => {
  const t: Tx = structuredClone(hotel);
  dropAccount(t, 'chk');
  expect(t).toMatchObject({ accountId: 'sav', accountSplits: [{ accountId: '', amount: 6000 }, two[1]] });
  expect(accountDelta(t, 'sav')).toBe(-4000);
  dropAccount(t, 'sav');
  expect([t.accountId, t.accountSplits]).toEqual([undefined, undefined]);
  const move = tx({ type: 'transfer', accountId: 'chk', toAccountId: 'sav' });
  dropAccount(move, 'sav');
  expect([move.accountId, move.toAccountId]).toEqual(['chk', undefined]);
});
it('a rule that makes it a transfer leaves one account; a backup keeps the parts', () => {
  const t = tx({ amount: 10000, accountId: 'chk', accountSplits: two }),
    rule = (field: 'account', value: string) => ({
      id: 'r',
      order: 0,
      filters: [{ field, op: 'is', value }],
      actions: [{ kind: 'setTo' as const, value: 'sav' }],
    }),
    d = data();
  expect(applyRules(t, [rule('account', 'sav')], d.accounts, d.settings)).toMatchObject({
    type: 'transfer',
    accountSplits: undefined,
  });
  expect(clean({ transactions: [t] }).tables.transactions).toEqual([t]);
  expect(clean({ transactions: [{ ...t, accountSplits: [{ accountId: 'chk', amount: -1 }] }] }).skipped).toBe(1);
});
it('symbols: by name, from the parent, chosen, or none', () => {
  expect(['Groceries', 'Car insurance', 'Dentist', 'Xyz'].map(iconFor)).toEqual(['🛒', '🛡️', '🩺', '']);
  const tags = [
    { id: 'f', name: 'Food' },
    { id: 'x', name: 'Xyz', parentId: 'f' },
    { id: 'n', name: 'Coffee', parentId: 'f', icon: '' },
    { id: 'c', name: 'Coffee', icon: '🍣' },
  ];
  expect(tags.map(t => tagIcon(tags, t.id))).toEqual(['🍲', '🍲', '', '🍣']);
  expect(tagIcon(tags, 'gone')).toBe('');
  expect(['👨‍👩‍👧 family', '🇮🇳', ' 🍣🍕', 'abc', '7', '', '<b>', '❤️'].map(firstSymbol)).toEqual([
    '👨‍👩‍👧',
    '🇮🇳',
    '🍣',
    '',
    '',
    '',
    '',
    '❤️',
  ]);
  expect(TAG_ICONS.map(firstSymbol)).toEqual(TAG_ICONS);
});
it('tax years: their first and last day, also in a leap year', () => {
  expect(taxYear('04-01', '2026-12-24')).toEqual({ from: '2026-04-01', to: '2027-03-31' });
  expect(taxYear('04-01', '2026-03-31')).toEqual({ from: '2025-04-01', to: '2026-03-31' });
  expect(taxYear('04-06', '2026-04-06', -1)).toEqual({ from: '2025-04-06', to: '2026-04-05' });
  expect(taxYear('03-01', '2028-02-29')).toEqual({ from: '2027-03-01', to: '2028-02-29' });
  expect(taxYear('01-01', '2026-01-01')).toEqual({ from: '2026-01-01', to: '2026-12-31' });
  expect(['INR', 'GBP', 'USD'].map(usualTaxStart)).toEqual(['04-01', '04-06', '01-01']);
});
it('tax: counts the tagged part once, my part of a shared bill, and investments', () => {
  const tags = [
      { id: 'tax', name: 'TAX' },
      { id: 'ins', name: 'Insurance', parentId: 'tax' },
      { id: 'food', name: 'Food' },
      { id: 'free', name: 'Tax-free shop' },
    ],
    d = data({
      tags,
      transactions: [
        tx({ type: 'income', amount: 900, tags: ['tax'] }),
        tx({ amount: 500, tags: ['food', 'tax', 'ins'] }),
        tx({ amount: 100, type: 'refund', tags: ['ins'] }),
        tx({
          amount: 1000,
          tags: ['food', 'tax'],
          tagSplits: [
            { tagId: 'food', amount: 700 },
            { tagId: 'tax', amount: 300 },
          ],
        }),
        { ...hotel, date: '2026-01-02', tags: ['tax'] },
        tx({ type: 'investment', action: 'buy', amount: 2000, tags: ['tax'] }),
        tx({ amount: 7, tags: ['free'] }),
        tx({ amount: 8, tags: ['tax'], date: '2027-01-01' }),
      ],
    });
  expect([...taxTags(tags)].sort()).toEqual(['ins', 'tax']);
  const lines = taxLines(d, taxYear('01-01', '2026-05-05'));
  expect(lines).toHaveLength(6);
  expect(taxTotals(lines)).toEqual({
    income: { total: 900, tags: [{ tagId: 'tax', amount: 900 }] },
    paid: {
      total: 5700,
      tags: [
        { tagId: 'tax', amount: 5300 },
        { tagId: 'ins', amount: 400 },
      ],
    },
    invested: { total: 2000, tags: [{ tagId: 'tax', amount: 2000 }] },
  });
});
