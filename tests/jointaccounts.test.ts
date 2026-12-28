import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newSecret, toWords } from '../src/crypto/words';
import { clean } from '../src/data/check';
import { addDays, today } from '../src/lib/dates';
import { alreadyThere, importKeys } from '../src/lib/importers';
import { accountInScope, divide, inScope, jointly, partIn, unsaid, type JointGroup } from '../src/lib/joint';
import { friendNotice, ownNotice } from '../src/lib/notices';
import { forecast } from '../src/lib/planning';
import { applyRules } from '../src/lib/rules';
import {
  billIn,
  billOut,
  goodAccount,
  goodBill,
  mergeAccount,
  same,
  tidyBill,
  withKnown,
  type AccountContent,
  type BillContent,
} from '../src/lib/sharing';
import type { Account, Data, Scope, Tx } from '../src/lib/types';
import { filesAreRight, makeDevice, makeServer, totalsAreRight, type Device, type Server } from './server';
import {
  accountsIn,
  balances,
  data,
  myExpense,
  myIncome,
  netByPerson,
  netWorth,
  personBalances,
  putIn,
  savingsOf,
  tx,
} from './helpers';

const G = '7c1f0f6e-1111-4222-8333-444455556666',
  J = 'joint-bank',
  J2 = 'joint-cash',
  family: JointGroup = { id: G, name: 'Our family', memberIds: ['ravi'], joint: {} },
  bank: Account = {
    id: J,
    name: 'Home account',
    type: 'checking',
    currency: 'USD',
    openingBalance: 10000,
    order: 2,
    groupId: G,
  },
  cash: Account = { ...bank, id: J2, name: 'Kitty', type: 'cash', openingBalance: 0, order: 3 },
  euro: Account = { id: 'eur', name: 'Berlin', type: 'savings', currency: 'EUR', openingBalance: 0, order: 4 };
const home = (transactions: Tx[] = [], o: Partial<Data> = {}): Data => {
    const d = data({ groups: [family], accounts: [...data().accounts, bank, cash, euro], ...o });
    return { ...d, transactions: transactions.map(t => jointly(t, d)) };
  },
  bill = (payers: Record<string, number>, shares: Record<string, number>, o: Partial<Tx> = {}) =>
    tx({
      type: 'shared',
      amount: Object.values(payers).reduce((a, b) => a + b, 0),
      shared: { payers, shares, mode: 'exact', groupId: G },
      ...o,
    });
/** Everything that can happen to a joint account. */
const cases = {
  groceries: tx({ amount: 4000, accountId: J, tags: ['food'] }),
  putIn: tx({ type: 'transfer', amount: 5000, toAmount: 5000, accountId: 'chk', toAccountId: J }),
  takenOut: tx({ type: 'transfer', amount: 1000, toAmount: 1000, accountId: J, toAccountId: 'sav' }),
  within: tx({ type: 'transfer', amount: 600, toAmount: 600, accountId: J, toAccountId: J2 }),
  interest: tx({ type: 'income', amount: 201, accountId: J }),
  returned: tx({ type: 'refund', amount: 501, accountId: J, tags: ['food'] }),
  shoes: bill({ [G]: 1500 }, { me: 1500 }, { accountId: J }),
  payBack: bill({ [G]: 700 }, { me: 700 }, { type: 'settlement', accountId: 'chk' }),
  correction: tx({ type: 'transfer', amount: 50, toAmount: 50, toAccountId: J }),
};
const seen = (who?: Scope['who'], groups?: string[]) => home(Object.values(cases), who && { scope: { who, groups } });

/* ---------- How it counts ---------- */
it('what the group pays comes out of its account', () => {
  const d = home([{ ...cases.payBack, shared: { ...cases.payBack.shared!, accounts: { [G]: J } } }]);
  expect(balances(d)).toMatchObject({ [J]: 9300, chk: 100700 });
  const all = seen(),
    b = balances(all);
  // 10000 − 4000 + 5000 − 1000 − 600 + 201 + 501 − 1500 + 50. The last settlement names no account of the group.
  expect(b).toMatchObject({ [J]: 8652, [J2]: 600, chk: 100000 - 5000 + 700, sav: 1000 });
  expect(all.transactions[0]).toMatchObject({
    type: 'shared',
    shared: { payers: { [G]: 4000 }, shares: { [G]: 4000 }, groupId: G, accounts: { [G]: J } },
  });
  expect(all.transactions[0].accountId).toBeUndefined();
  // Shoes for me, that I had entered with the group's account as mine: the group paid them.
  expect(all.transactions[6]).toMatchObject({ shared: { payers: { [G]: 1500 }, accounts: { [G]: J } } });
});
it('counts as the table in docs/PLAN-JOINT-GROUPS.md says', () => {
  const start = home(),
    row = (t: Tx) => {
      const d = home([t]),
        x = d.transactions[0];
      return {
        account: balances(d)[J] - balances(start)[J],
        worth: netWorth(d).total - netWorth(start).total,
        spent: myExpense(x, d),
        got: myIncome(x, d),
        owes: personBalances(d.transactions, d.groups)[G]?.USD ?? 0,
      };
    },
    none = { spent: 0, got: 0, owes: 0 },
    through = { accounts: { [G]: J } };
  expect(row({ ...cases.groceries, amount: 400000 })).toEqual({ ...none, account: -4e5, worth: -2e5, spent: 2e5 });
  expect(row(bill({ [G]: 150000 }, { me: 150000 }, { accountId: J }))).toEqual({
    account: -150000,
    worth: -75000,
    spent: 150000,
    got: 0,
    owes: -150000,
  });
  const moved = (o: Partial<Tx>) => tx({ type: 'transfer', toAmount: o.amount, ...o });
  expect(row(moved({ amount: 5e5, accountId: 'chk', toAccountId: J }))).toEqual({
    ...none,
    account: 5e5,
    worth: -25e4,
  });
  expect(row(moved({ amount: 1e5, accountId: J, toAccountId: 'sav' }))).toEqual({ ...none, account: -1e5, worth: 5e4 });
  expect(row({ ...cases.interest, amount: 2e4 })).toEqual({ ...none, account: 2e4, worth: 1e4, got: 1e4 });
  const back = bill({ me: 7e4 }, { [G]: 7e4 }, { type: 'settlement', accountId: 'chk' });
  expect(row({ ...back, shared: { ...back.shared!, ...through } })).toEqual({
    ...none,
    account: 7e4,
    worth: -35000,
    owes: 7e4,
  });
});
it('an expense entered as mine, from the account of the group, was paid by the group', () => {
  const d = home([
    bill({ me: 3000 }, { [G]: 2000, meera: 1000 }, { accountId: J }),
    bill({ me: 900 }, { ravi: 900 }, { type: 'loan', accountId: J }),
    bill({ ravi: 400 }, { me: 400 }, { type: 'settlement', accountId: J }),
  ]);
  expect(d.transactions.map(t => t.shared!.payers)).toEqual([{ [G]: 3000 }, { [G]: 900 }, { ravi: 400 }]);
  expect(d.transactions[0].shared!.groupId).toBeUndefined(); // Meera is not in the group
  expect(d.transactions[2].shared!.shares).toEqual({ [G]: 400 });
  expect(balances(d)[J]).toBe(10000 - 3000 - 900 + 400);
  // Nobody pays themselves back.
  const none = jointly(bill({ me: 5 }, { [G]: 5 }, { type: 'settlement', accountId: J }), d);
  expect([none.accountId, none.shared!.payers]).toEqual([undefined, { me: 5 }]);
});
it('spending and income, all mine, without the group, and all of the group', () => {
  const list = (who?: Scope['who'], groups?: string[]) => {
    const d = seen(who, groups);
    return d.transactions.map(t => [myExpense(t, d), myIncome(t, d)]);
  };
  const none = [0, 0];
  expect(list()).toEqual([[2000, 0], none, none, none, [0, 101], [-251, 0], [1500, 0], none, none]);
  expect(list('own')).toEqual([none, none, none, none, none, none, [1500, 0], none, none]);
  expect(list('group')).toEqual([[4000, 0], none, none, none, [0, 201], [-501, 0], none, none, none]);
  // With another group left out, this one still counts.
  expect(list('own', ['flat'])).toEqual(list());
  expect(list('group', ['flat'])).toEqual(Object.values(cases).map(() => none));
  const shown = (who: Scope['who']) => {
    const d = seen(who);
    return Object.keys(cases).filter((_, i) => inScope(d.transactions[i], d));
  };
  expect(shown('mine')).toHaveLength(9);
  expect(shown('own')).toEqual(['putIn', 'takenOut', 'shoes']);
  expect(shown('group')).toHaveLength(9);
});
it('my net worth has my part of what the group owns', () => {
  const total = (who?: Scope['who']) => netWorth(seen(who)).total;
  expect(total('own')).toBe(96700);
  expect(total('group')).toBe(8652 + 600);
  expect(total()).toBe(96700 + 4326 + 300);
  const d = home([], { groups: [{ ...family, joint: { parts: { me: 60, ravi: 40 } } }] });
  expect([partIn(1001, bank, d), partIn(-1001, bank, d), partIn(1001, d.accounts[0], d)]).toEqual([601, -601, 1001]);
  expect(savingsOf(d)).toBe(100000 + 6000);
  // A group that is a simple one has no accounts. What is left of one counts as mine.
  expect(partIn(500, bank, { groups: [{ ...family, joint: undefined }] })).toBe(500);
  const listed = (who: Scope['who'], groups?: string[]) =>
    home([], { scope: { who, groups } })
      .accounts.filter(a => accountInScope(a, home([], { scope: { who, groups } })))
      .map(a => a.id);
  expect(listed('mine')).toEqual(['chk', 'sav', J, J2, 'eur']);
  expect(listed('own')).toEqual(['chk', 'sav', 'eur']);
  expect(listed('own', ['flat'])).toEqual(['chk', 'sav', J, J2, 'eur']);
  expect(listed('group')).toEqual([J, J2]);
});
it('money in an account is no debt, and the group knows who put in how much', () => {
  const d = seen();
  for (const k of [1, 2, 3, 4, 5, 8]) expect(netByPerson(d.transactions[k])).toEqual({});
  // Only the shoes that the group paid for me, less what it gave me.
  expect(personBalances(d.transactions, d.groups)[G]).toEqual({ USD: -2200 });
  expect(putIn(d, family)).toEqual([{ id: 'me', in: 5000, out: 1000 }]);
  const his = home([
    tx({ type: 'transfer', amount: 900, toAccountId: J, shared: bill({ ravi: 900 }, { [G]: 900 }).shared }),
  ]);
  expect(his.transactions[0].shared!.payers).toEqual({ ravi: 900 });
  expect(putIn(his, family)).toEqual([{ id: 'ravi', in: 900, out: 0 }]);
  expect(accountsIn({ ...d, accounts: [{ ...bank, archived: true }, cash] }, G).map(a => a.id)).toEqual([J2, J]);
});
it('looks ahead with my part, and warns about the whole balance', () => {
  const d = home([{ ...cases.groceries, date: '2026-01-12' }], {
      accounts: [{ ...bank, lowAlert: 7000 }],
      settings: { ...data().settings, lowBalance: 0 },
    }),
    f = forecast(d, 5, '2026-01-10');
  expect(f.points.map(p => p.value)).toEqual([5000, 5000, 3000, 3000, 3000, 3000]);
  expect(f.warnings).toEqual([{ accountId: J, date: '2026-01-12', balance: 6000 }]);
});
it('sorts out what a page got wrong, and leaves everything else as it is', () => {
  const d = home();
  for (const t of Object.values(cases)) {
    const once = jointly(t, d);
    expect(jointly(once, d)).toEqual(once);
  }
  const own = [
    tx({ accountId: 'chk' }),
    tx({ type: 'transfer', accountId: 'chk', toAccountId: 'sav' }),
    bill({ me: 10 }, { me: 5, meera: 5 }, { accountId: 'chk' }),
    tx({ type: 'investment', action: 'buy' }),
  ];
  for (const t of own) expect(jointly(t, d)).toBe(t);
  // Not joint any more: nobody else sees it from now on.
  expect(jointly({ ...jointly(cases.putIn, d), toAccountId: 'sav' }, d).shared).toBeUndefined();
  // The account was deleted by someone. It stays what it is.
  const gone = jointly(cases.interest, d);
  expect(jointly(gone, { ...d, accounts: data().accounts })).toBe(gone);
  // An account of someone else's group, or in another currency, can't have paid it.
  const wrong = (accounts: Record<string, string>, o: Partial<Tx> = {}) =>
    jointly(
      bill({ [G]: 10 }, { [G]: 10 }, { shared: { ...bill({ [G]: 10 }, { [G]: 10 }).shared!, accounts }, ...o }),
      d,
    ).shared!.accounts;
  expect(wrong({ [G]: J })).toEqual({ [G]: J });
  expect(wrong({ [G]: 'chk' })).toEqual({});
  expect(wrong({ [G]: J }, { currency: 'EUR' })).toEqual({});
  expect(wrong({ flat: 'their-bank', [G]: J })).toEqual({ [G]: J }); // the flat paid nothing
  expect(
    jointly(
      tx({
        accountId: 'chk',
        accountSplits: [
          { accountId: 'chk', amount: 60 },
          { accountId: J, amount: 40 },
        ],
      }),
      d,
    ).accountSplits,
  ).toEqual([
    { accountId: 'chk', amount: 60 },
    { accountId: '', amount: 40 },
  ]);
  // Two groups can't see each other's accounts, so a rule makes no transfer between them.
  const flat = { ...bank, id: 'flat-bank', name: 'Flat', groupId: 'flat' },
    rule = {
      id: 'r',
      filters: [{ field: 'description', op: 'contains', value: 'x' }],
      actions: [{ kind: 'setTo', value: 'flat-bank' }],
      order: 0,
    } as never;
  expect(applyRules(tx({ accountId: J }), [rule], [...d.accounts, flat], d.settings).type).toBe('expense');
  expect(applyRules(tx({ accountId: 'chk' }), [rule], [...d.accounts, flat], d.settings).type).toBe('transfer');
});

/* ---------- What the others receive ---------- */
const me = (id: string) => (id === 'me' ? 'U1' : id === 'ravi' ? 'U2' : id),
  ravi = (id: string) => (id === 'U2' ? 'me' : id === 'U1' ? 'ann' : id),
  day = () => true;
it('the other member gets the same balance, and never my own account', () => {
  const d = seen();
  for (const [k, t] of Object.entries(Object.fromEntries(Object.keys(cases).map((k, i) => [k, d.transactions[i]])))) {
    const sent = JSON.parse(JSON.stringify(billOut(t, me))) as BillContent;
    expect(goodBill(sent, day, G), k).toBe(true);
    expect(JSON.stringify(sent), k).not.toMatch(/chk|sav/);
    const got = billIn(undefined, t.id, tidyBill(sent), ravi, G, 5, d.accounts);
    expect(
      same(
        billOut(got, id => (id === 'me' ? 'U2' : id === 'ann' ? 'U1' : id)),
        sent,
      ),
      k,
    ).toBe(true);
    const at = (x: Tx, id: string) => balances({ ...d, transactions: [x] })[id];
    expect([at(got, J), at(got, J2)], k).toEqual([at(t, J), at(t, J2)]);
    expect([at(got, 'chk'), at(got, 'sav'), got.check], k).toEqual([
      100000,
      0,
      k === 'payBack' ? undefined : undefined,
    ]);
    // It comes back unchanged, and my side of it is as I left it.
    expect(
      billIn(t, t.id, tidyBill(sent), id => (id === 'U1' ? 'me' : id), G, 5, d.accounts),
      k,
    ).toMatchObject(JSON.parse(JSON.stringify(t)));
  }
});
it('money from an account in another currency: they see only what arrived', () => {
  const d = home([
      tx({ type: 'transfer', amount: 1000, toAmount: 1100, currency: 'EUR', accountId: 'eur', toAccountId: J }),
    ]),
    t = d.transactions[0],
    sent = billOut(t, me);
  expect(sent).toMatchObject({ amount: 1100, currency: 'USD', payers: { U1: 1100 }, shares: { [G]: 1100 }, to: J });
  expect(JSON.stringify(sent)).not.toMatch(/eur|1000/i);
  expect(putIn(d, family)).toEqual([{ id: 'me', in: 1100, out: 0 }]);
  // Ravi corrects it. What left my account changes in proportion, and I am asked to look.
  const next = billIn(t, t.id, { ...sent, amount: 2200, payers: { U1: 2200 }, shares: { [G]: 2200 } }, toAnn, G, 5, []);
  expect(next).toMatchObject({ amount: 2000, currency: 'EUR', toAmount: 2200, accountId: 'eur', check: 'account' });
  expect(same(billOut(next, me), { ...sent, amount: 2200, payers: { U1: 2200 }, shares: { [G]: 2200 } })).toBe(true);
});
const toAnn = (id: string) => (id === 'U1' ? 'me' : id === 'U2' ? 'ravi' : id);
it('asks for my account when someone else enters what I put in or took out', () => {
  const c = (payers: Record<string, number>, shares: Record<string, number>, o: object) =>
      billIn(
        undefined,
        't',
        {
          type: 'transfer',
          date: '2026-01-01',
          description: '',
          amount: 100,
          currency: 'USD',
          payers,
          shares,
          mode: 'equal',
          ...o,
        },
        toAnn,
        G,
        5,
        [bank],
      ),
    mine = c({ U1: 100 }, { [G]: 100 }, { accounts: {}, to: J });
  expect(mine).toMatchObject({ toAccountId: J, check: 'account' });
  expect(c({ [G]: 100 }, { U1: 100 }, { accounts: { [G]: J } })).toMatchObject({ accountId: J, check: 'account' });
  expect(c({ U2: 100 }, { [G]: 100 }, { accounts: {}, to: J }).check).toBeUndefined();
  // Answered. The next small change does not ask again, and it was not me after all: nothing to ask.
  const { check: _, ...said } = { ...mine, accountId: 'chk' },
    again = (o: Partial<BillContent>) => billIn(said, 't', { ...billOut(said, me), ...o }, toAnn, G, 5, [bank]);
  expect(again({ description: 'x' })).toMatchObject({ accountId: 'chk', description: 'x' });
  expect(again({ description: 'x' }).check).toBeUndefined();
  expect(again({ amount: 90, payers: { U1: 90 }, shares: { [G]: 90 } }).check).toBe('account');
  expect(again({ payers: { U2: 100 } })).toMatchObject({ accountId: undefined, shared: { payers: { ravi: 100 } } });
});
it('a change by an older version does not take the account out of a bill', () => {
  const t = home([cases.groceries]).transactions[0],
    { accounts: _, ...old } = billOut(t, me);
  expect(withKnown({ ...old, description: 'y' }, t, [bank]).accounts).toEqual({ [G]: J });
  // Someone else paid it now, or in another currency: then it was not from there.
  expect(withKnown({ ...old, payers: { U2: 4000 } }, t, [bank]).accounts).toBeUndefined();
  expect(withKnown({ ...old, currency: 'EUR' }, t, [bank]).accounts).toBeUndefined();
  expect(withKnown({ ...old, accounts: {} }, t, [bank]).accounts).toEqual({});
  // A bill without a joint account is sent as it always was, so nothing goes out again after an update.
  expect(JSON.stringify(billOut(bill({ me: 5 }, { ravi: 5 }), me))).not.toMatch(/accounts|"to"/);
});
it('takes only transfers and accounts that make sense', () => {
  const ok = {
      type: 'transfer',
      date: '2026-01-01',
      description: '',
      amount: 100,
      currency: 'USD',
      payers: { U1: 100 },
      shares: { [G]: 100 },
      mode: 'equal',
      accounts: {},
      to: J,
    },
    good = (o: object, group: string | undefined = G) => goodBill({ ...ok, ...o }, day, group);
  expect(good({})).toBe(true);
  expect(good({ type: 'income', payers: { [G]: 100 }, accounts: { [G]: J }, to: undefined })).toBe(true);
  const bad: [object, string?][] = [
    [{}, 'other'],
    [{ to: undefined }],
    [{ to: '__proto__' }],
    [{ to: 'me' }],
    [{ accounts: { [G]: J } }], // the money came from a person, so not from the group too
    [{ accounts: { other: 'x' } }],
    [{ payers: { U1: 50, U2: 50 } }],
    [{ payers: { U1: 100 }, shares: { U2: 100 } }],
    [{ payers: { [G]: 100 }, accounts: { [G]: J } }], // from an account to itself
    [{ payers: { [G]: 100 }, shares: { U1: 100 }, accounts: { [G]: J } }],
    [{ toAmount: -1 }],
    [{ toAmount: 1.5 }],
    [{ type: 'income', payers: { U1: 100 }, accounts: { [G]: J }, to: undefined }],
    [{ type: 'income', payers: { [G]: 100 }, accounts: {}, to: undefined }],
    [{ type: 'expense' }],
    [{ type: 'investment', action: 'buy' }], // someone put the money in, which is a transfer
    [{ type: 'shared' }],
  ];
  expect(bad.filter(([o, g]) => good(o, g))).toEqual([]);
  expect(goodBill(ok, day)).toBe(false); // not in a group
  const c: AccountContent = { name: 'Home', type: 'checking', currency: 'USD', openingBalance: 5, order: 1 };
  expect(goodAccount(c)).toBe(true);
  expect(
    [
      { name: ' ' },
      { type: 'x' },
      { currency: 'usd' },
      { openingBalance: 0.5 },
      { openingBalance: 1e15 },
      { apy: 'x' },
      { archived: 1 },
      { order: null },
    ].filter(o => goodAccount({ ...c, ...o })),
  ).toEqual([]);
  const kept = (o: object) => clean({ accounts: [{ ...bank, ...o }] }).tables.accounts.length;
  expect([kept({}), kept({ groupId: 5 })]).toEqual([1, 0]);
  const t = home([cases.groceries]).transactions[0],
    tkept = (o: object) =>
      clean({ transactions: [{ ...t, shared: { ...t.shared, ...o } }] }).tables.transactions.length;
  expect([tkept({}), tkept({ accounts: { [G]: 5 } }), tkept({ accounts: 'x' }), tkept({ arrives: 'x' })]).toEqual([
    1, 0, 0, 0,
  ]);
});
it('keeps both changes to an account', () => {
  const was: AccountContent = { name: 'Home', type: 'checking', currency: 'USD', openingBalance: 5, order: 1 };
  expect(mergeAccount(was, { ...was, name: 'A', lowAlert: 9 }, { ...was, name: 'B', archived: true })).toEqual({
    ...was,
    name: 'B',
    lowAlert: 9,
    archived: true,
  });
  expect(mergeAccount({ ...was, archived: true }, was, { ...was, archived: true }).archived).toBeUndefined();
});
it('says what someone did to the joint account', () => {
  const d = home([cases.groceries, cases.interest]),
    say = (t: Tx, x: Partial<BillContent> = {}, old?: Tx) => {
      const n = (c: BillContent) => ({ t: 'bill' as const, x: 'b', c });
      return friendNotice(
        old && n(billOut(old, me)),
        n({ ...billOut(t, me), ...x }),
        'Ravi',
        'U1',
        [family],
        d.accounts,
      );
    };
  const got = (t: Tx) => say(jointly({ ...t, description: '' }, d))!;
  expect([got(cases.interest).text, got(cases.interest).more![1]]).toEqual([
    'Ravi added an income, $2.01.',
    'Into Home account. Your part is $1.01.',
  ]);
  expect([got(cases.takenOut).text, got(cases.takenOut).more![1]]).toEqual([
    'Ravi added a transfer, $10.00.',
    'Out of Home account.',
  ]);
  expect(got(cases.within).more![1]).toBe('From Home account to Kitty.');
  expect(got(cases.putIn).more![1]).toBe('Into Home account.');
  const g = d.transactions[0];
  expect(say(g, { accounts: { [G]: J2 } }, g)!.more![0]).toBe('The joint account was changed.');
  expect(ownNotice(g, { ...g, shared: { ...g.shared!, accounts: { [G]: J2 } } }, d)!.more).toEqual([
    'Joint account: Home account → Kitty',
  ]);
  const a = (o: object, gone?: boolean) => ({
    t: 'account' as const,
    x: J,
    gone,
    c: { ...bank, ...o } as AccountContent,
  });
  expect(friendNotice(undefined, a({}), 'Ravi', 'U1')!.text).toBe('Ravi added the joint account Home account.');
  expect(friendNotice(a({}), a({ archived: true, name: 'Old' }), 'Ravi', 'U1')!.more).toEqual([
    'Name: Home account → Old',
    'It was archived.',
  ]);
  expect(friendNotice(a({}), a({}, true), 'Ravi', 'U1')!.text).toBe('Ravi deleted the joint account Home account.');
  expect(friendNotice(a({}), a({ lowAlert: 5 }), 'Ravi', 'U1')).toBeUndefined();
});

it('asks which account of the group it was, until someone has said it', () => {
  const at = { createdAt: 5 }, // the account is from 2
    paid = bill({ [G]: 900 }, { [G]: 900 }, at),
    d = home();
  expect(unsaid(paid, d)?.id).toBe(G);
  const but = (o: Partial<Tx>) => unsaid({ ...paid, ...o }, d);
  expect(but({ createdAt: 1 })).toBeUndefined(); // from before there was an account
  expect(but({ currency: 'EUR' })).toBeUndefined();
  expect(but({ shared: { ...paid.shared!, accounts: {} } })).toBeUndefined(); // somebody said: none
  expect(but({ shared: { ...paid.shared!, accounts: { [G]: J } } })).toBeUndefined();
  expect(unsaid(bill({ me: 900 }, { [G]: 900 }, at), d)).toBeUndefined(); // the group only owes it
  expect(unsaid(paid, home([], { accounts: [{ ...bank, archived: true }] }))).toBeUndefined();
  expect(unsaid(home([cases.interest]).transactions[0], d)).toBeUndefined();
});
it('an import into a joint account leaves out what someone else brought in', () => {
  const row = (date: string, amount: number, description = 'x') => ({ date, amount, description }),
    rows = [row('2026-01-05', -4000), row('2026-01-05', -4000), row('2026-01-06', 201), row('2026-01-07', -5)],
    keys = importKeys(rows, J),
    on = (date: string, t: Tx, importKey?: string) => ({ ...t, date, importKey }),
    there = (...t: Tx[]) => alreadyThere(rows, keys, home(t).transactions, J);
  expect(there()).toEqual([]);
  // One payment stands for one row. The other of the same day and amount is another payment.
  expect(there(on('2026-01-05', cases.groceries))).toEqual([0]);
  expect(there(on('2026-01-05', cases.groceries), on('2026-01-06', cases.interest))).toEqual([0, 2]);
  expect(there(on('2026-01-05', { ...cases.groceries, accountId: 'chk' }))).toEqual([]);
  // What I imported myself is known by its key: here the first row, so the typed one is the second.
  expect(there(on('2026-01-05', cases.groceries, keys[0]))).toEqual([]);
  expect(there(on('2026-01-05', cases.groceries, keys[0]), on('2026-01-05', cases.groceries))).toEqual([1]);
});

/* ---------- Several people, through the server ---------- */
let server: Server, ann: Device, bob: Device, cat: Device;
const words = new Map<Device, string>();
async function person(email: string) {
  const d = (await makeDevice(server)).as(email),
    secret = newSecret();
  words.set(d, (await toWords(secret)).join(' '));
  await d.app.file.saveWords(secret);
  await d.app.store.change(w => {
    w.put('settings', { ...data().settings, baseCurrency: 'USD' });
    w.put('accounts', ...data().accounts);
  });
  await d.app.account.createAccount(await d.signIn());
  return d;
}
/** A second device of the same person. */
async function alsoOf(d: Device, email: string) {
  const e = (await makeDevice(server)).as(email);
  await e.app.account.joinWithWords(await e.signIn(), words.get(d)!, false);
  await e.reload();
  await e.sync();
  return e;
}
const settle = async (...d: Device[]) => {
  for (let i = 0; i < 4; i++) for (const x of d) await x.sync();
};
async function befriend(a: Device, b: Device, pid: string, email: string, aName: string, bName: string) {
  a.use();
  if (!a.data.people.some(p => p.id === pid)) await a.app.store.put('people', { id: pid, name: bName });
  const link = await a.app.share.invite(pid, email, aName);
  b.use();
  await b.app.share.acceptInvite(await b.app.share.readInvite(b.app.share.secretIn(link)!), undefined, bName);
  await settle(a, b);
}
const get = (d: Device, id: string) => d.data.transactions.find(t => t.id === id),
  bal = (d: Device, id = J) => balances(d.data)[id],
  add = async (d: Device, ...t: Tx[]) => (d.use(), d.app.store.put('transactions', ...t)),
  rows = () => server.sql.prepare('SELECT count(*) AS n, max(r) AS r FROM shared').get();
/** Ann and Bob are a family with an account. */
async function household() {
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob');
  ann.use();
  await ann.app.store.put('groups', { id: G, name: 'Our family', memberIds: ['b'], joint: {} });
  await ann.app.store.put('accounts', bank);
  await settle(ann, bob);
}

beforeEach(async () => {
  server = makeServer();
  [ann, bob, cat] = [await person('ann@example.com'), await person('bob@example.com'), await person('cat@example.com')];
});
afterEach(() => {
  vi.unstubAllGlobals();
  totalsAreRight(server);
  filesAreRight(server);
});

it('both see the account with all that goes through it, and a friend sees none of it', async () => {
  await household();
  await befriend(ann, cat, 'c', 'cat@example.com', 'Ann', 'Cat');
  expect(bob.data.accounts.find(a => a.id === J)).toMatchObject({ name: 'Home account', groupId: G });
  await add(
    ann,
    { ...cases.putIn, id: 'in' },
    { ...cases.groceries, id: 'food' },
    bill(
      { me: 3000 },
      { [G]: 2000, c: 1000 },
      { id: 'out', accountId: J, shared: { payers: { me: 3000 }, shares: { [G]: 2000, c: 1000 }, mode: 'exact' } },
    ),
  );
  await add(bob, { ...cases.interest, id: 'interest', description: 'Interest' });
  await settle(ann, bob, cat);
  expect([bal(ann), bal(bob)]).toEqual([10000 + 5000 - 4000 - 3000 + 201, 8201]);
  expect(netWorth(ann.data).total - netWorth(bob.data).total).toBe(-5000); // what Ann put in was hers
  // Bob sees who put the money in, and nothing of where it came from.
  const inBob = bob.data.people.find(p => p.name === 'Ann')!.id;
  expect(get(bob, 'in')).toMatchObject({ type: 'transfer', toAccountId: J, shared: { payers: { [inBob]: 5000 } } });
  expect(get(bob, 'in')!.accountId).toBeUndefined();
  expect(putIn(bob.data, bob.data.groups[0] as JointGroup)).toEqual([{ id: inBob, in: 5000, out: 0 }]);
  // Cat has one bill. The account in it is only a number.
  expect(cat.data.transactions.map(t => t.id)).toEqual(['out']);
  expect(JSON.stringify([cat.data.accounts, cat.app.store.records('mirror')])).not.toMatch(
    /Home account|"t":"account"/,
  );
  expect(bal(cat, 'chk')).toBe(100000);
  // Cat's change keeps the account of the family in it.
  cat.use();
  await cat.app.store.update('transactions', 'out', { description: 'Dinner' });
  await settle(cat, ann, bob);
  expect([bal(ann), bal(bob)]).toEqual([8201, 8201]);
  const before = rows();
  await settle(ann, bob, cat);
  expect(rows()).toEqual(before);
});
it('a payment that turns out to be something else changes for both', async () => {
  await household();
  await add(ann, { ...cases.putIn, id: 'in' }, { ...cases.groceries, id: 'food' });
  await settle(ann, bob);
  expect([bal(ann), bal(bob)]).toEqual([11000, 11000]);
  // The money went to an account of Ann's after all, and Bob has nothing to do with it.
  ann.use();
  await ann.app.store.update('transactions', 'in', { toAccountId: 'sav' });
  await settle(ann, bob);
  expect([bal(ann), bal(bob), !!get(ann, 'in'), !!get(bob, 'in')]).toEqual([6000, 6000, true, false]);
  expect(get(ann, 'in')!.shared).toBeUndefined();
  // And back again.
  ann.use();
  await ann.app.store.update('transactions', 'in', { toAccountId: J });
  await settle(ann, bob);
  expect([bal(ann), bal(bob)]).toEqual([11000, 11000]);
  // Bob says that the groceries were his own, from his own account.
  bob.use();
  await bob.app.store.put('transactions', { ...tx({ amount: 4000, accountId: 'chk' }), id: 'food' });
  await settle(bob, ann);
  expect([bal(ann), bal(bob), !!get(ann, 'food'), bal(bob, 'chk')]).toEqual([15000, 15000, false, 96000]);
  const before = rows();
  await settle(ann, bob);
  expect(rows()).toEqual(before);
});
it('makes an account of mine a joint one: its past stays mine, and what is to come goes along', async () => {
  await household();
  const day = addDays(today(), 3),
    from = (o: Partial<Tx>) => tx({ accountId: 'chk', date: day, ...o }),
    parts = {
      accountSplits: [
        { accountId: 'chk', amount: 500 },
        { accountId: 'sav', amount: 500 },
      ],
    },
    { id: _, date: __, createdAt: ___, ...template } = from({ amount: 700, description: 'Power' });
  await add(
    ann,
    from({ id: 'past', date: '2026-01-05', amount: 2500, description: 'Secret' }),
    from({ id: 'soon', amount: 1000 }),
    from({ id: 'split', amount: 1000, ...parts }),
    from({ id: 'home', type: 'transfer', toAmount: 300, amount: 300, accountId: 'sav', toAccountId: 'chk' }),
  );
  ann.use();
  await ann.app.store.put('recurring', { id: 'r', freq: 'month', startDate: day, autoAdd: true, template });
  await ann.app.store.put('rules', {
    id: 'u',
    order: 1,
    filters: [{ field: 'account', op: 'is', value: 'chk' }],
    actions: [
      { kind: 'setTo', value: 'chk' },
      { kind: 'addTags', value: 'food' },
    ],
  });
  await settle(ann, bob);
  const worth = netWorth(ann.data).total,
    hers = netWorth(bob.data).total,
    id = await ann.app.actions.makeJoint(
      ann.data.accounts.find(a => a.id === 'chk')!,
      G,
    );
  expect(ann.data.accounts.find(a => a.id === 'chk')).toMatchObject({ archived: true });
  expect(ann.data.accounts.find(a => a.id === id)).toMatchObject({ groupId: G, openingBalance: 0, name: 'Checking' });
  expect([bal(ann, 'chk'), bal(ann, id)]).toEqual([0, 97500]);
  expect(netWorth(ann.data).total).toBe(worth - 48750); // half of it is Bob's now
  expect(get(ann, 'soon')!.shared).toMatchObject({ payers: { [G]: 1000 }, accounts: { [G]: id } });
  expect(get(ann, 'home')).toMatchObject({ accountId: 'sav', toAccountId: id });
  expect(get(ann, 'past')!.accountId).toBe('chk');
  expect(get(ann, 'split')!.accountSplits).toEqual(parts.accountSplits);
  expect(ann.data.recurring[0].template.shared).toMatchObject({ accounts: { [G]: id } });
  expect(ann.data.rules[0]).toMatchObject({
    filters: [{ value: id }],
    actions: [{ value: id }, { value: 'food' }],
  });
  // Bob sees the account, what is in it, and what is to come. Nothing of the time before.
  await settle(ann, bob);
  expect(bal(bob, id)).toBe(97500);
  expect(netWorth(bob.data).total).toBe(hers + 48750);
  expect(['past', 'split', 'soon', 'home'].map(x => !!get(bob, x))).toEqual([false, false, true, true]);
  expect(JSON.stringify([bob.data, bob.app.store.records('mirror')])).not.toContain('Secret');
  // One that is overdrawn: the group owes it now, and an empty one moves nothing.
  ann.use();
  await ann.app.store.update('accounts', 'sav', { openingBalance: -200 });
  const n = ann.data.transactions.length,
    red = await ann.app.actions.makeJoint(
      ann.data.accounts.find(a => a.id === 'sav')!,
      G,
    );
  expect([bal(ann, 'sav'), bal(ann, red), ann.data.transactions.length]).toEqual([0, -200, n + 1]);
  await settle(ann, bob);
  expect(bal(bob, red)).toBe(-200);
});
it('both change the account, one deletes it while the other uses it, and one leaves', async () => {
  await household();
  ann.use();
  await ann.app.store.update('accounts', J, { name: 'Bank' });
  bob.use();
  await bob.app.store.update('accounts', J, { lowAlert: 500 });
  await settle(ann, bob);
  for (const d of [ann, bob])
    expect(d.data.accounts.find(a => a.id === J)).toMatchObject({ name: 'Bank', lowAlert: 500 });
  // Deleted and nobody needs it: it is gone for both.
  ann.use();
  await ann.app.store.put('accounts', cash);
  await settle(ann, bob);
  expect(bob.data.accounts.some(a => a.id === J2)).toBe(true);
  bob.use();
  await bob.app.store.remove('accounts', J2);
  await settle(bob, ann);
  expect([ann, bob].map(d => d.data.accounts.some(a => a.id === J2))).toEqual([false, false]);
  expect(bob.app.store.records('gone')).toEqual([]);
  // Deleted by one while the other pays from it: it comes back, with the payment.
  bob.use();
  await bob.app.store.remove('accounts', J);
  await add(ann, { ...cases.groceries, id: 'food' });
  await bob.sync();
  await settle(ann, bob);
  expect([bal(ann), bal(bob)]).toEqual([6000, 6000]);
  // Undo of a deletion, before anyone heard of it.
  const kept = bob.data.accounts.find(a => a.id === J)!;
  bob.use();
  await bob.app.store.remove('accounts', J);
  await bob.app.store.put('accounts', kept);
  await settle(bob, ann);
  expect([bal(ann), bal(bob)]).toEqual([6000, 6000]);
  const before = rows();
  await settle(ann, bob);
  expect(rows()).toEqual(before);
  // Bob leaves. Each keeps a copy, and they no longer follow each other.
  bob.use();
  await bob.app.share.leaveGroup(bob.data.groups[0].share!.s);
  await settle(bob, ann);
  await add(ann, { ...cases.groceries, id: 'later' });
  await settle(ann, bob);
  expect([bal(ann), bal(bob)]).toEqual([2000, 6000]);
  expect(bob.data.accounts.find(a => a.id === J)!.share).toEqual({ s: '', r: 0 });
});
it('a group that was used alone brings its account along, and an older version catches up', async () => {
  ann.use();
  await ann.app.store.put('people', { id: 'b', name: 'Bob' });
  await ann.app.store.put('groups', { id: G, name: 'Home', memberIds: ['b'], joint: { parts: { me: 1, b: 1 } } });
  await ann.app.store.put('accounts', bank);
  await add(ann, { ...cases.putIn, id: 'in' }, { ...cases.returned, id: 'back' });
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob');
  await settle(ann, bob);
  expect([bal(ann), bal(bob)]).toEqual([15501, 15501]);
  // To the last cent: what one gets more, the other gets less.
  expect([ann, bob].map(d => myExpense(get(d, 'back')!, d.data)).sort()).toEqual([-250, -251]);
  // As an older version leaves it, which ignored what it did not know. The next look reads everything again.
  bob.use();
  await bob.app.store.change(w => {
    for (const m of w.all('mirror')) if (m.t === 'account' || m.x === 'in') w.remove('mirror', m.id);
    w.remove('accounts', J);
    w.remove('transactions', 'in');
    w.remove('device', 'reads');
  }, 'sync');
  await settle(bob, ann);
  expect(bal(bob)).toBe(15501);
});
it('an old backup brings back neither a deleted account nor what went through it', async () => {
  await household();
  await add(ann, { ...cases.groceries, id: 'food', memo: 'mine' }, { ...cases.putIn, id: 'in' });
  await settle(ann, bob);
  ann.use();
  const doc = await ann.app.file.snapshot();
  bob.use();
  await bob.app.store.put('accounts', cash);
  await bob.app.store.put('transactions', { ...cases.interest, id: 'later' });
  await bob.app.store.update('accounts', J, { name: 'New name' });
  await bob.app.store.remove('transactions', 'food');
  await settle(bob, ann);
  ann.use();
  await ann.app.file.restore(JSON.parse(JSON.stringify(doc)));
  await settle(ann, bob);
  for (const d of [ann, bob]) {
    expect(d.data.transactions.map(t => t.id).sort()).toEqual(['in', 'later']);
    expect(d.data.accounts.filter(a => a.groupId).map(a => a.name)).toEqual(['New name', 'Kitty']);
    expect(bal(d)).toBe(15201);
  }
  expect(get(ann, 'in')!.accountId).toBe('chk');
  // Everything of the account is deleted, and then the account.
  bob.use();
  await bob.app.store.remove('transactions', 'in', 'later');
  await bob.app.store.remove('accounts', J);
  await settle(bob, ann);
  await ann.app.file.restore(JSON.parse(JSON.stringify(doc)));
  await settle(ann, bob);
  for (const d of [ann, bob]) expect(d.data.accounts.filter(a => a.groupId).map(a => a.name)).toEqual(['Kitty']);
});
it('a friend can neither take an account of mine nor put a transfer outside a group', async () => {
  await household();
  bob.use();
  await bob.app.store.put('accounts', { ...cash, id: 'chk', name: 'Trick' });
  await settle(bob, ann);
  expect(ann.data.accounts.find(a => a.id === 'chk')).toMatchObject({ name: 'Checking' });
  expect(ann.data.accounts.find(a => a.id === 'chk')!.groupId).toBeUndefined();
  await add(ann, tx({ id: 'mine', accountId: 'chk' }));
  expect(get(ann, 'mine')).toMatchObject({ type: 'expense', accountId: 'chk' });
});
it('random work on joint accounts by two people on three devices ends with the same balances', async () => {
  await household();
  ann.use();
  await ann.app.store.put('accounts', cash);
  await settle(ann, bob);
  const ann2 = await alsoOf(ann, 'ann@example.com'),
    all = [ann, bob, ann2],
    r = (k: number) => Math.floor(Math.random() * k);
  for (let i = 0; i < 110; i++) {
    const d = all[r(3)],
      list = d.data.transactions,
      t = list[r(list.length)],
      other = d.data.people[0].id,
      j = r(2) ? J : J2,
      own = r(2) ? 'chk' : 'sav',
      amount = 1 + r(5000);
    const random = (id: string): Tx =>
      [
        () => tx({ id, amount, accountId: j }),
        () => tx({ id, type: 'income', amount, accountId: j }),
        () => tx({ id, type: 'refund', amount, accountId: j }),
        () => tx({ id, type: 'transfer', amount, toAmount: amount, accountId: own, toAccountId: j }),
        () => tx({ id, type: 'transfer', amount, toAmount: amount, accountId: j, toAccountId: own }),
        () => tx({ id, type: 'transfer', amount, toAmount: amount, accountId: J, toAccountId: J2 }),
        () => tx({ id, type: 'transfer', amount, toAmount: amount, toAccountId: j }),
        () => bill({ [other]: amount }, { [G]: amount }, { id }),
        () => bill({ me: amount }, { [other]: amount }, { id, accountId: j }),
        () => bill({ [G]: amount }, { me: amount }, { id, type: 'settlement', accountId: own }),
      ][r(10)]();
    const what = r(5);
    if (!t || what < 2) await add(d, { ...random(crypto.randomUUID()), createdAt: i });
    else if (what === 2) await (d.use(), d.app.store.remove('transactions', t.id));
    else if (what === 3) await (d.use(), d.app.store.update('transactions', t.id, { description: `d${r(99)}` }));
    else await add(d, { ...random(t.id), createdAt: t.createdAt });
    if (r(3) === 0) await d.sync();
  }
  for (let i = 0; i < 3; i++) await settle(...all);
  expect([bal(ann), bal(ann, J2)]).toEqual([bal(bob), bal(bob, J2)]);
  const view = (d: Device) => d.data.transactions.map(t => [t.id, t.type, t.date, t.description]).sort();
  expect(view(ann)).toEqual(view(bob));
  expect(balances(ann2.data)).toEqual(balances(ann.data));
  // Every one of them is shared, and nobody sees the other's own accounts.
  for (const d of all) expect(d.data.transactions.filter(t => !t.share?.s || t.share.was)).toEqual([]);
  const spent = (d: Device, w: Scope['who']) =>
    d.data.transactions.reduce((a, t) => a + myExpense(t, { ...d.data, scope: { who: w } }), 0);
  expect(spent(ann, 'group')).toBe(spent(bob, 'group'));
  for (const id of [J, J2]) {
    const g = ann.data.groups[0];
    expect(Object.values(divide(bal(ann, id), g)).reduce((a, b) => a + b, 0)).toBe(bal(ann, id));
  }
  const before = rows();
  await settle(...all);
  expect(rows()).toEqual(before);
}, 60_000);
