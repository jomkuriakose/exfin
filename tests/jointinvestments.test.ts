import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { budgets, investments, search, upcoming } from '../mcp/tools';
import { newSecret, toWords } from '../src/crypto/words';
import { realDate } from '../src/data/check';
import { countsFor } from '../src/lib/categories';
import { addDays, today } from '../src/lib/dates';
import { costOf, drift, gainOf, holdingsIn, portfolio, valueOf } from '../src/lib/invest';
import { divide, holderOf, inScope, jointly, type JointGroup } from '../src/lib/joint';
import { friendNotice } from '../src/lib/notices';
import { budgetStatus, forecast, holdingValue, jointBudgets, worthHistory } from '../src/lib/planning';
import {
  billIn,
  billOut,
  goodAccount,
  goodBill,
  goodHolding,
  holdingOut,
  mergeHolding,
  sameHolding,
  tidyHolding,
  type BillContent,
  type HoldingContent,
} from '../src/lib/sharing';
import { taxLines } from '../src/lib/tax';
import type { Account, Data, Holding, JointBudget, Scope, Tx } from '../src/lib/types';
import { balances, data, invested, myExpense, myIncome, netWorth, saved, savingsOf, tx } from './helpers';
import { filesAreRight, makeDevice, makeServer, totalsAreRight, type Device, type Server } from './server';

const G = '7c1f0f6e-1111-4222-8333-444455556666',
  D = 'joint-demat',
  J = 'joint-bank',
  NOW = today(),
  day = (n: number) => addDays(NOW, n),
  WEEK = { from: day(-6), to: NOW },
  family: JointGroup = { id: G, name: 'Our family', memberIds: ['ravi'], joint: {} },
  demat: Account = {
    id: D,
    name: 'Family demat',
    type: 'investment',
    currency: 'USD',
    openingBalance: 0,
    order: 3,
    groupId: G,
  },
  bank: Account = { ...demat, id: J, name: 'Home account', type: 'checking', openingBalance: 100000, order: 2 },
  mine: Account = {
    id: 'inv',
    name: 'My broker',
    type: 'investment',
    currency: 'USD',
    openingBalance: 0,
    order: 4,
  };
const holding = (o: Partial<Holding> = {}): Holding => ({
    id: 'fund',
    accountId: D,
    symbol: 'Nifty fund',
    kind: 'fund',
    quantity: 10,
    price: 6000,
    cost: 40000,
    bought: day(-400),
    priced: day(-3),
    ...o,
  }),
  home = (transactions: Partial<Tx>[] = [], o: Partial<Data> = {}): Data => {
    const d = data({ groups: [family], accounts: [...data().accounts, bank, demat, mine], ...o });
    return { ...d, transactions: transactions.map(t => jointly(tx({ date: NOW, ...t }), d)) };
  },
  as = (d: Data, who: Scope['who'], groups?: string[]): Data => ({ ...d, scope: { who, groups } }),
  each = <T>(d: Data, f: (d: Data) => T) => [f(d), f(as(d, 'own')), f(as(d, 'group'))],
  trade = (action: Tx['action'], amount: number, accountId: string): Partial<Tx> => ({
    type: 'investment',
    action,
    amount,
    accountId,
  }),
  move = (amount: number, accountId: string | undefined, toAccountId: string): Partial<Tx> => ({
    type: 'transfer',
    amount,
    toAmount: amount,
    accountId,
    toAccountId,
  });

/* ---------- How it counts ---------- */
it('what the group holds: my part counts as mine, and all of it as the group’s', () => {
  const d = home([], { holdings: [holding(), holding({ id: 'own', accountId: 'inv', price: 1000, cost: 12000 })] });
  expect([holderOf(d.holdings[0], d)?.id, holderOf(d.holdings[1], d)]).toEqual([G, undefined]);
  expect(each(d, x => holdingsIn(x).map(h => h.id))).toEqual([['fund', 'own'], ['own'], ['fund']]);
  expect(each(d, x => gainOf(x, holdingsIn(x)))).toEqual([
    { total: 40000, paid: 32000, gain: 8000 },
    { total: 10000, paid: 12000, gain: -2000 },
    { total: 60000, paid: 40000, gain: 20000 },
  ]);
  expect([valueOf(d, d.holdings[0]), costOf(d, d.holdings[0])]).toEqual([30000, 20000]);
  expect(each(d, x => portfolio(x, NOW).total)).toEqual([40000, 10000, 60000]);
  expect(portfolio(d, NOW).largest).toEqual({ name: 'Nifty fund', part: 0.75 });
  // The return is the same for all of it and for a part of it.
  const alone = { ...d, holdings: [d.holdings[0]] };
  expect(portfolio(alone, NOW).yearly).toBeCloseTo(portfolio(as(alone, 'group'), NOW).yearly!, 9);
  expect(portfolio(alone, NOW).yearly).toBeGreaterThan(0.4);
  // Parts of 75 and 25, and a group that is not chosen.
  const uneven = { ...d, groups: [{ ...family, joint: { parts: { me: 75, ravi: 25 } } }] };
  expect(gainOf(uneven, holdingsIn(uneven)).total).toBe(55000);
  expect(holdingsIn(as(d, 'own', ['other'])).map(h => h.id)).toEqual(['fund', 'own']);
  expect(drift(d, { fund: 100 }).map(x => x.move)).toEqual([0]);
  // Net worth, retirement, and the account itself.
  expect(balances(d)[D]).toBe(60000);
  expect(netWorth(d).total).toBe(100000 + 50000 + 30000 + 10000);
  expect(netWorth(as(d, 'group')).total).toBe(160000);
  expect(savingsOf(d)).toBe(190000);
});
it('counts as the table in docs/PLAN-JOINT-GROUPS.md says', () => {
  const start = home([], { holdings: [holding()] }),
    worth = netWorth(start).total,
    after = (t: Partial<Tx>) => {
      const d = { ...home([t]), holdings: start.holdings },
        [x] = d.transactions;
      return {
        bank: balances(d)[J] - 100000,
        worth: netWorth(d).total - worth,
        spent: myExpense(x, d),
        income: myIncome(x, d),
        invested: each(d, y => invested(y, WEEK)),
      };
    };
  // The group buys a fund for 5,000 from its bank account. It is worth that much once the holding is updated.
  expect(after(trade('buy', 5000, J))).toEqual({
    bank: -5000,
    worth: -2500,
    spent: 0,
    income: 0,
    invested: [2500, 0, 5000],
  });
  expect(after(trade('sell', 3000, J))).toMatchObject({
    bank: 3000,
    worth: 1500,
    income: 0,
    invested: [-1500, 0, -3000],
  });
  expect(after(trade('dividend', 201, J))).toMatchObject({ bank: 201, worth: 101, income: 101, invested: [0, 0, 0] });
  expect(after(move(4000, J, D))).toMatchObject({ bank: -4000, worth: -2000, invested: [2000, 0, 4000] });
  expect(after(move(4000, 'chk', D))).toMatchObject({ bank: 0, worth: -4000, invested: [2000, 0, 4000] });
  // Someone else put it in. From where, nobody else knows.
  expect(after(move(4000, undefined, D))).toMatchObject({ bank: 0, worth: 0, invested: [2000, 0, 4000] });
});
it('what is bought or sold is no spending, and a dividend is an income of the group', () => {
  const d = home([
      trade('buy', 5000, J),
      trade('sell', 1000, D),
      { ...trade('dividend', 300, D), tags: ['fun'] },
      trade('buy', 700, 'chk'),
    ]),
    [buy, sell, paid, own] = d.transactions;
  for (const t of [buy, sell, paid])
    expect(t.shared).toEqual({ payers: { [G]: t.amount }, shares: { [G]: t.amount }, mode: 'equal', groupId: G });
  expect([buy.accountId, buy.action, own.shared]).toEqual([J, 'buy', undefined]);
  for (const t of d.transactions) expect(jointly(jointly(t, d), d)).toEqual(t);
  expect([buy, sell, paid, own].map(t => each(d, x => inScope(t, x)))).toEqual([
    [true, false, true],
    [true, false, true],
    [true, false, true],
    [true, true, false],
  ]);
  expect(each(d, x => d.transactions.reduce((a, t) => a + myIncome(t, x), 0))).toEqual([150, 0, 300]);
  expect(each(d, x => portfolio(x, NOW).dividends)).toEqual([150, 0, 300]);
  // Only an income can have a category of the group.
  expect([buy, sell, paid].map(t => countsFor(t, d.groups).length)).toEqual([0, 0, 1]);
  // What the group buys as an investment it still has, so it saved nothing less.
  expect(saved(as(d, 'group'), WEEK)).toBe(300);
  // With a tax tag, my part is what I invested.
  const tax = {
    ...d,
    tags: [{ id: 'tax', name: 'Tax' }],
    transactions: [
      { ...buy, tags: ['tax'] },
      { ...own, tags: ['tax'] },
    ],
  };
  expect(
    taxLines(tax, WEEK)
      .map(l => [l.side, l.amount])
      .sort(),
  ).toEqual([
    ['invested', 2500],
    ['invested', 700],
  ]);
});
it('a target for what the group invests counts all of it, in the group’s currency', () => {
  const goal: JointBudget = {
      id: 'b',
      kind: 'invest',
      period: 'month',
      amount: 10000,
      currency: 'USD',
      rollover: false,
      startDate: NOW,
    },
    d = home([move(3000, 'chk', D), trade('buy', 2000, J), trade('buy', 900, 'inv')], {
      groups: [{ ...family, joint: { budgets: [goal, { ...goal, id: 'c', accountId: D }] } }],
      budgets: [{ id: 'm', kind: 'invest', period: 'month', amount: 10000, rollover: false, startDate: NOW }],
    });
  expect(
    jointBudgets(d)
      .map(x => [x.b.id, budgetStatus(x.b, x.d, NOW).used])
      .sort(),
  ).toEqual([
    ['b', 5000],
    ['c', 3000],
  ]);
  expect(budgetStatus(d.budgets[0], d, NOW).used).toBe(2500 + 900);
  expect(budgets(d, NOW).budgets_of_joint_groups).toMatchObject([{ kind: 'invest' }, { kind: 'invest' }]);
});
it('a plan that buys each month repeats for the group', () => {
  const d = home(),
    { id: _, date: __, createdAt: ___, ...template } = jointly(tx({ ...trade('buy', 2000, J), description: 'SIP' }), d),
    r = { id: 'sip', template, freq: 'month' as const, startDate: day(2), autoAdd: true },
    f = forecast({ ...d, recurring: [r] }, 5, NOW);
  expect(f.events).toMatchObject([{ label: 'SIP', amount: -1000 }]);
  expect(upcoming({ ...d, recurring: [r] }, 5, NOW).repeating).toMatchObject([
    { what: 'SIP', joint_group: 'Our family' },
  ]);
});
it('an AI app hears what the group holds, and my part of it', () => {
  const d = home([trade('dividend', 300, D)], { holdings: [holding(), holding({ id: 'own', accountId: 'inv' })] });
  expect(investments(d, NOW)).toMatchObject({
    total: 900,
    dividends_last_12_months: 1.5,
    held_by_joint_groups: [{ group: 'Our family', total: 600, gain: 200 }],
    holdings: [
      { account: 'Family demat', worth: 600, paid: 400, joint_group: 'Our family', my_part: 300 },
      { account: 'My broker', worth: 600 },
    ],
  });
  expect(investments(d, NOW).holdings[1]).not.toHaveProperty('my_part');
  expect(investments({ ...d, holdings: [] }, NOW)).not.toHaveProperty('held_by_joint_groups');
  expect(search(d, { type: 'investment' }).transactions).toMatchObject([
    { amount: 3, my_share: 1.5, account: 'Family demat', group: 'Our family' },
  ]);
});

/* ---------- What the others get ---------- */
const out = (id: string) => ({ me: 'U1', ravi: 'U2' })[id] ?? id,
  toRavi = (id: string) => ({ U1: 'ann', U2: 'me' })[id] ?? id;
it('the other member gets the same transaction, and my tags and note stay here', () => {
  const d = home([{ ...trade('sell', 1000, D), tags: ['fun'], memo: 'secret' }]),
    c = billOut(d.transactions[0], out);
  expect(c).toMatchObject({ type: 'investment', action: 'sell', amount: 1000, accounts: { [G]: D } });
  expect(JSON.stringify(c)).not.toMatch(/secret|fun/);
  expect(goodBill(c, realDate, G)).toBe(true);
  const got = billIn(undefined, 'x', c, toRavi, G, 5, d.accounts);
  expect(got).toMatchObject({ type: 'investment', action: 'sell', accountId: D, tags: [] });
  expect(jointly(got, d)).toEqual(got);
  // It turns out to be a payment, and then an income. Nothing of the investment stays in it.
  const paid = billOut(home([{ amount: 1000, accountId: D }]).transactions[0], out),
    now = billIn(got, 'x', paid, toRavi, G, 5, d.accounts);
  expect([now.type, now.action, now.accountId]).toEqual(['shared', undefined, undefined]);
  const income = billOut(home([{ type: 'income', amount: 5, accountId: D }]).transactions[0], out);
  expect(billIn(got, 'x', income, toRavi, G, 5, d.accounts)).toMatchObject({ type: 'income', accountId: D });
  expect(billIn(got, 'x', income, toRavi, G, 5, d.accounts)).not.toHaveProperty('action');
});
it('takes only investments and holdings that make sense', () => {
  const c = billOut(home([trade('buy', 100, D)]).transactions[0], out),
    bill = (o: object, g: string | undefined = G) => goodBill({ ...c, ...o }, realDate, g);
  expect([bill({}), bill({ action: 'dividend' })]).toEqual([true, true]);
  expect(
    [
      { action: undefined },
      { action: 'gift' },
      { type: 'income' }, // that has no action
      { accounts: {} },
      { payers: { U1: 100 } },
      { to: J },
    ].filter(o => bill(o)),
  ).toEqual([]);
  expect(bill({}, 'other')).toBe(false);
  expect(goodAccount({ name: 'x', type: 'investment', currency: 'USD', openingBalance: 0, order: 1 })).toBe(true);
  const h = holdingOut(holding()),
    good = (o: object) => goodHolding({ ...h, ...o }, realDate);
  expect([good({}), good({ bought: undefined, priced: undefined }), good({ quantity: 0.00001 })]).toEqual([
    true,
    true,
    true,
  ]);
  expect(
    [
      { account: 'me' },
      { account: undefined },
      { symbol: ' ' },
      { symbol: 5 },
      { symbol: 'x'.repeat(201) },
      { kind: 'house' },
      { quantity: -1 },
      { quantity: NaN },
      { quantity: '5' },
      { price: -5 },
      { price: Infinity },
      { cost: null },
      { quantity: 1e9, price: 1e9 },
      { bought: 'soon' },
      { priced: '2026-02-30' },
    ].filter(good),
  ).toEqual([]);
  expect(goodHolding(null, realDate)).toBe(false);
  expect(tidyHolding({ ...h, more: 'x', share: { s: 's' } } as HoldingContent)).toEqual(h);
});
it('keeps both changes to a holding', () => {
  const was = holdingOut(holding()),
    both = (a: Partial<HoldingContent>, b: Partial<HoldingContent>) =>
      mergeHolding(was, { ...was, ...a }, { ...was, ...b });
  // One bought more of it, the other entered a new price and wrote the name in full.
  expect(both({ quantity: 15, cost: 70000 }, { price: 7000, priced: NOW, symbol: 'Nifty 50 fund' })).toEqual({
    ...was,
    quantity: 15,
    cost: 70000,
    price: 7000,
    priced: NOW,
    symbol: 'Nifty 50 fund',
  });
  // Both bought more: what was saved first stands, and never the number of one with the cost of the other.
  expect(both({ quantity: 15 }, { quantity: 12, cost: 50000 })).toMatchObject({ quantity: 12, cost: 50000 });
  expect(both({ quantity: 15, cost: 70000 }, { cost: 41000 })).toMatchObject({ quantity: 10, cost: 41000 });
  // Of two new prices, the later one counts.
  const price = (a: string, b: string) => both({ price: 1, priced: a }, { price: 2, priced: b }).price;
  expect([price(NOW, day(-1)), price(day(-1), NOW), price(NOW, NOW)]).toEqual([1, 2, 2]);
  expect(both({}, {})).toEqual(was);
  expect(both({ bought: undefined }, { kind: 'bond' })).toMatchObject({ bought: undefined, kind: 'bond' });
  expect(sameHolding(was, { ...was, price: 1, priced: undefined })).toBe(true);
  expect(sameHolding(was, { ...was, quantity: 1 })).toBe(false);
});
it('says what someone did to a holding, and nothing for a new price', () => {
  const d = home(),
    h = (o: Partial<Holding> = {}, gone?: boolean) => ({
      t: 'holding' as const,
      x: 'fund',
      gone,
      c: holdingOut(holding(o)),
    }),
    say = (a: Parameters<typeof friendNotice>[0], b: Parameters<typeof friendNotice>[1]) =>
      friendNotice(a, b, 'Ravi', 'U1', [family], d.accounts);
  expect(say(undefined, h())).toEqual({
    text: 'Ravi added the holding Nifty fund in Family demat.',
    more: ['10 × $60.00', 'Paid in all: $400.00'],
    to: `accounts/${D}`,
  });
  expect(say(h(), h({ price: 9000, priced: NOW }))).toBeUndefined();
  expect(
    say(h(), h({ quantity: 12.5, cost: 50000, kind: 'stock', symbol: 'Nifty 50', bought: undefined })),
  ).toMatchObject({
    text: 'Ravi changed the holding Nifty 50 in Family demat.',
    more: [
      'Name: Nifty fund → Nifty 50',
      'Kind: Fund or ETF → Stock',
      'Quantity: 10 → 12.5',
      'Paid in all: $400.00 → $500.00',
      expect.stringMatching(/^Bought on: .+ → none$/),
    ],
  });
  expect(say(h(), h({ accountId: J }))!.more).toEqual(['Account: Family demat → Home account']);
  expect(say(h(), h({}, true))!.text).toBe('Ravi deleted the holding Nifty fund in Family demat.');
  expect(say(undefined, h({}, true))).toBeUndefined();
  expect(say(undefined, h({ accountId: 'elsewhere' }))).toBeUndefined();
  const t = (action: Tx['action'], o: Partial<BillContent> = {}) => ({
    t: 'bill' as const,
    x: 'b',
    c: { ...billOut(home([{ ...trade(action, 300, D), description: '' }]).transactions[0], out), ...o },
  });
  const added = (action: Tx['action']) => say(undefined, t(action))!;
  expect([added('buy').text, added('buy').more![1]]).toEqual([
    'Ravi added an investment, $3.00.',
    'Bought from Family demat.',
  ]);
  expect(added('sell').more![1]).toBe('Sold. The money came into Family demat.');
  expect(added('dividend').more![1]).toBe('Into Family demat. Your part is $1.50.');
  expect(say(t('buy'), t('sell'))!.more![0]).toBe('Action: Buy → Sell');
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
    w.put('accounts', ...data().accounts, mine);
  });
  await d.app.account.createAccount(await d.signIn());
  return d;
}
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
const the = (d: Device, id = 'fund') => d.data.holdings.find(h => h.id === id),
  held = (d: Device) => d.data.holdings.map(h => h.id).sort(),
  bal = (d: Device, id = D) => balances(d.data)[id],
  save = async (d: Device, ...h: Holding[]) => (d.use(), d.app.store.put('holdings', ...h)),
  edit = async (d: Device, o: Partial<Holding>, id = 'fund') => (d.use(), d.app.store.update('holdings', id, o)),
  drop = async (d: Device, id = 'fund') => (d.use(), d.app.store.remove('holdings', id)),
  add = async (d: Device, ...t: Tx[]) => (d.use(), d.app.store.put('transactions', ...t)),
  rows = () => server.sql.prepare('SELECT count(*) AS n, max(r) AS r FROM shared').get(),
  /** What the notifications of a device say. */
  told = (d: Device) => d.data.notices.filter(n => n.kind === 'friend').map(n => n.text);
async function household(joint: object | undefined = {}) {
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob');
  ann.use();
  await ann.app.store.put('groups', { id: G, name: 'Our family', memberIds: ['b'], joint });
  if (joint) await ann.app.store.put('accounts', bank, demat);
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

it('both see what the group holds, and a friend sees none of it', async () => {
  await household();
  await befriend(ann, cat, 'c', 'cat@example.com', 'Ann', 'Cat');
  await save(ann, holding(), holding({ id: 'own', accountId: 'inv', symbol: 'Mine alone' }));
  await add(ann, tx({ id: 'div', date: NOW, ...trade('dividend', 300, D), memo: 'secret' }));
  await settle(ann, bob, cat);
  expect([held(ann), held(bob), held(cat)]).toEqual([['fund', 'own'], ['fund'], []]);
  expect(holdingOut(the(bob)!)).toEqual(holdingOut(the(ann)!));
  expect([bal(ann), bal(bob)]).toEqual([60000, 60000]);
  expect(netWorth(bob.data).total).toBe(100000 + 50000 + 30000);
  expect(bob.data.transactions).toMatchObject([{ type: 'investment', action: 'dividend', accountId: D }]);
  expect(the(ann, 'own')!.share).toBeUndefined();
  expect(JSON.stringify([bob.data, bob.app.store.records('mirror')])).not.toMatch(/Mine alone|secret/);
  expect(server.sent.join('\n')).not.toMatch(/Nifty|Mine alone|secret/);
  expect(told(bob)).toContain('Ann added the holding Nifty fund in Family demat.');
  // Nothing is sent again.
  const before = rows();
  await settle(ann, bob, cat);
  expect(rows()).toEqual(before);
  // Bob enters a new price. Ann has it, and hears nothing of it.
  const heard = told(ann).length;
  await edit(bob, { price: 6500, priced: NOW });
  await settle(bob, ann);
  expect([the(ann)!.price, bal(ann), told(ann).length]).toEqual([6500, 65000, heard]);
});
it('both change it at the same time, also from a form that was open meanwhile', async () => {
  await household();
  await save(ann, holding());
  await settle(ann, bob);
  await edit(ann, { quantity: 15, cost: 70000 });
  await edit(bob, { price: 7000, priced: NOW });
  await settle(ann, bob);
  for (const d of [ann, bob]) expect(the(d)).toMatchObject({ quantity: 15, cost: 70000, price: 7000, priced: NOW });
  const open = the(ann)!,
    share = { ...open.share!, was: holdingOut(open) };
  await edit(bob, { symbol: 'Nifty 50 fund' });
  await settle(bob, ann);
  await save(ann, { ...open, kind: 'stock', share });
  await settle(ann, bob);
  for (const d of [ann, bob]) expect(the(d)).toMatchObject({ symbol: 'Nifty 50 fund', kind: 'stock', quantity: 15 });
  for (const d of [ann, bob]) expect(d.data.holdings.filter(h => !h.share?.s || h.share.was)).toEqual([]);
});
it('deleted by one, it goes for both, unless the other has just bought more', async () => {
  await household();
  const again = async () => {
    await save(ann, holding());
    await settle(ann, bob);
  };
  for (const [a, b] of [
    [ann, bob],
    [bob, ann],
  ]) {
    await again();
    await drop(a);
    await edit(b, { price: 9000, priced: NOW });
    await settle(ann, bob);
    expect([held(ann), held(bob)]).toEqual([[], []]);
    await again();
    await drop(a);
    await edit(b, { quantity: 20, cost: 90000 });
    await settle(ann, bob);
    for (const d of [ann, bob]) expect(the(d)).toMatchObject({ quantity: 20, cost: 90000 });
    await drop(b);
    await settle(b, a);
    expect([held(ann), held(bob)]).toEqual([[], []]);
    expect([ann, bob].map(d => d.app.store.records('gone'))).toEqual([[], []]);
  }
});
it('Undo brings it back for both, whether the other has heard of it or not', async () => {
  await household();
  await save(ann, holding());
  await settle(ann, bob);
  const kept = the(ann)!;
  await drop(ann);
  await save(ann, kept);
  await settle(ann, bob);
  expect([held(ann), held(bob)]).toEqual([['fund'], ['fund']]);
  await drop(ann);
  await settle(ann, bob);
  expect(held(bob)).toEqual([]);
  await save(ann, kept);
  await settle(ann, bob);
  expect([held(ann), held(bob)]).toEqual([['fund'], ['fund']]);
  // While the deletion is on its way.
  await drop(ann);
  const sending = ann.sync();
  await ann.app.store.put('holdings', kept);
  await sending;
  await settle(ann, bob);
  expect([held(ann), held(bob)]).toEqual([['fund'], ['fund']]);
  const before = rows();
  await settle(ann, bob);
  expect(rows()).toEqual(before);
});
it('one that moves to an account of mine is mine alone, and back again', async () => {
  await household();
  await save(ann, holding());
  await settle(ann, bob);
  await edit(ann, { accountId: 'inv' });
  // Bob changes it before he hears of that. It is Ann's now all the same.
  await edit(bob, { quantity: 99 });
  await settle(ann, bob);
  expect([held(ann), held(bob)]).toEqual([['fund'], []]);
  expect(the(ann)).toMatchObject({ accountId: 'inv', quantity: 10 });
  expect(the(ann)!.share).toBeUndefined();
  await edit(ann, { quantity: 11 });
  await settle(ann, bob);
  expect(held(bob)).toEqual([]);
  await edit(ann, { accountId: D });
  await settle(ann, bob);
  expect(the(bob)).toMatchObject({ accountId: D, quantity: 11 });
  // From one joint group to another.
  ann.use();
  const flat = '7c1f0f6e-1111-4222-8333-444455556777';
  await ann.app.store.put('groups', { id: flat, name: 'Flat', memberIds: ['b'], joint: {} });
  await ann.app.store.put('accounts', { ...demat, id: 'flat-demat', groupId: flat, name: 'Flat demat' });
  await settle(ann, bob);
  await edit(bob, { accountId: 'flat-demat' });
  await settle(bob, ann);
  for (const d of [ann, bob]) expect([the(d)!.accountId, holderOf(the(d)!, d.data)!.id]).toEqual(['flat-demat', flat]);
  const before = rows();
  await settle(ann, bob);
  expect(rows()).toEqual(before);
});
it('nobody can take over a holding of mine, or put one into an account of mine', async () => {
  await household();
  await save(ann, holding({ id: 'gold', accountId: 'inv', symbol: 'Gold' }));
  await save(bob, holding({ id: 'gold', symbol: 'Trick' }));
  await settle(bob, ann);
  expect(the(ann, 'gold')).toMatchObject({ symbol: 'Gold', accountId: 'inv' });
  expect(bal(ann, 'inv')).toBe(60000);
  // A holding that names an account the group does not have.
  bob.use();
  await bob.app.store.change(w => {
    const s = w.all('spaces').find(x => x.group === G)!;
    w.put('holdings', holding({ id: 'fake' }));
    w.put('mirror', {
      id: `${s.id}/holding/fake`,
      s: s.id,
      t: 'holding',
      x: 'fake',
      r: 1,
      n: 1,
      by: bob.data.device.user,
      at: 1,
      names: {},
      h: [],
      c: { ...holdingOut(holding()), account: 'chk' },
      redo: true,
    });
  }, 'sync');
  await settle(ann);
  expect(the(ann, 'fake')).toBeUndefined();
  expect(bal(ann, 'chk')).toBe(100000);
});
it('an account that someone deletes comes back while something is in it, and goes when nothing is', async () => {
  await household();
  bob.use();
  await bob.app.store.remove('accounts', D);
  await save(ann, holding());
  await bob.sync();
  await settle(ann, bob);
  for (const d of [ann, bob]) expect([held(d), bal(d)]).toEqual([['fund'], 60000]);
  await drop(ann);
  ann.use();
  await ann.app.store.remove('accounts', D);
  await settle(ann, bob);
  for (const d of [ann, bob]) expect([held(d), bal(d)]).toEqual([[], undefined]);
});
it('makes an investment account of mine a joint one, with what it holds', async () => {
  await household();
  ann.use();
  // Bought for 40,000 that came from the bank account, now worth 60,000. The money at hand is 5,000.
  await add(
    ann,
    tx({ id: 'in', date: day(-90), ...move(45000, 'chk', 'inv') }),
    tx({ id: 'buy', date: day(-80), ...trade('buy', 40000, 'inv') }),
  );
  await save(
    ann,
    holding({ accountId: 'inv' }),
    holding({ id: 'gold', accountId: 'inv', symbol: 'Gold', quantity: 1 }),
  );
  await settle(ann, bob);
  expect(bal(ann, 'inv')).toBe(66000);
  const worth = netWorth(ann.data).total,
    hers = netWorth(bob.data).total,
    before = worthHistory(ann.data, 12, NOW).map(m => m.value),
    id = await ann.app.actions.makeJoint(
      ann.data.accounts.find(a => a.id === 'inv')!,
      G,
    );
  expect([bal(ann, 'inv'), bal(ann, id)]).toEqual([0, 66000]);
  expect(ann.data.holdings.map(h => h.accountId)).toEqual([id, id]);
  expect(ann.data.accounts.find(a => a.id === id)).toMatchObject({ type: 'investment', groupId: G, name: 'My broker' });
  expect(netWorth(ann.data).total).toBe(worth - 33000);
  // The months before are as they were, but for the last one: half of it is Bob's now.
  const after = worthHistory(ann.data, 12, NOW).map(m => m.value);
  expect(after.at(-1)).toBe(before.at(-1)! - 33000);
  if (after.length > 2) expect(after.at(-2)).toBe(before.at(-2));
  // I gave the group 66,000, and that is no spending and no investing.
  expect(invested(ann.data, { from: NOW, to: NOW })).toBe(0);
  await settle(ann, bob);
  expect([bal(bob, id), netWorth(bob.data).total]).toEqual([66000, hers + 33000]);
  expect(held(bob)).toEqual(['fund', 'gold']);
  expect(bob.data.transactions.map(t => [t.description, t.amount])).toEqual([['Moved to the joint account', 66000]]);
  // All of it is sold: the account has the money that was at hand, and what it was sold for.
  bob.use();
  await bob.app.store.remove('holdings', 'fund', 'gold');
  await add(bob, tx({ id: 'sold', date: NOW, ...trade('sell', 66000, id) }));
  await settle(bob, ann);
  expect([bal(ann, id), bal(bob, id)]).toEqual([71000, 71000]);
});
it('comes along when the others join, stays as a copy for whoever leaves, and an older version catches up', async () => {
  ann.use();
  await ann.app.store.put('people', { id: 'b', name: 'Bob' });
  await ann.app.store.put('groups', { id: G, name: 'Our family', memberIds: ['b'], joint: {} });
  await ann.app.store.put('accounts', bank, demat);
  await save(ann, holding());
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob');
  await settle(ann, bob);
  expect(held(bob)).toEqual(['fund']);
  // As a version leaves it that knows nothing of holdings: it left them out, and reads everything again.
  bob.use();
  await bob.app.store.change(w => {
    for (const m of w.all('mirror')) if (m.t === 'holding') w.remove('mirror', m.id);
    w.remove('holdings', 'fund');
    w.remove('device', 'reads');
  }, 'sync');
  await settle(bob, ann);
  expect([held(ann), held(bob)]).toEqual([['fund'], ['fund']]);
  await bob.app.share.leaveGroup(bob.data.groups[0].share!.s);
  await settle(bob, ann);
  await edit(ann, { price: 1 });
  await edit(bob, { quantity: 1 });
  await settle(ann, bob);
  expect([bal(ann), bal(bob)]).toEqual([10, 6000]);
  expect(the(bob)!.share!.s).toBe('');
  // Without an account, everything is mine.
  bob.use();
  await bob.app.store.change(w => bob.app.shared.forgetSharing(w), 'sync');
  expect(the(bob)!.share).toBeUndefined();
});
it('a backup brings back neither what was deleted nor an old price', async () => {
  await household();
  await save(ann, holding(), holding({ id: 'gold', symbol: 'Gold' }));
  await settle(ann, bob);
  await edit(ann, { symbol: 'Index' });
  const doc = JSON.parse(JSON.stringify(await ann.app.file.snapshot()));
  // Nobody did anything since: the change is sent after the restore.
  await ann.app.file.restore(doc);
  await settle(ann, bob);
  for (const d of [ann, bob]) expect(the(d)!.symbol).toBe('Index');
  await drop(bob, 'gold');
  await edit(bob, { price: 8000, priced: NOW });
  await settle(bob, ann);
  ann.use();
  await ann.app.file.restore(doc);
  await settle(ann, bob);
  for (const d of [ann, bob]) expect([held(d), the(d)!.price, the(d)!.symbol]).toEqual([['fund'], 8000, 'Index']);
});
it('random work on what the group holds by two people on three devices ends the same for all', async () => {
  await household();
  const ann2 = await alsoOf(ann, 'ann@example.com'),
    all = [ann, bob, ann2],
    r = (k: number) => Math.floor(Math.random() * k);
  for (let i = 0; i < 110; i++) {
    const d = all[r(3)],
      h = d.data.holdings[r(d.data.holdings.length)] as Holding | undefined,
      what = r(8);
    if (!h || what === 0)
      await save(d, holding({ id: crypto.randomUUID(), quantity: 1 + r(50), accountId: r(4) ? D : 'inv' }));
    else if (what === 1) await drop(d, h.id);
    else if (what === 2) await edit(d, { quantity: 1 + r(50), cost: r(9000) }, h.id);
    else if (what === 3) await edit(d, { symbol: `s${r(99)}` }, h.id);
    else if (what === 4) await edit(d, { accountId: h.accountId === D ? 'inv' : D }, h.id);
    else if (what === 5) {
      await drop(d, h.id);
      if (r(2)) await d.sync();
      await save(d, h);
    } else await edit(d, { price: 1 + r(9000), priced: day(-r(3)) }, h.id);
    if (r(3) === 0) await d.sync();
  }
  for (let i = 0; i < 3; i++) await settle(...all);
  const view = (d: Device) =>
    d.data.holdings
      .filter(h => h.accountId === D)
      .map(h => [h.id, holdingOut(h)] as const)
      .sort(([a], [b]) => (a < b ? -1 : 1));
  expect(view(ann)).toEqual(view(bob));
  const everything = (d: Device) =>
    d.data.holdings.map(h => [h.id, holdingOut(h)] as const).sort(([a], [b]) => (a < b ? -1 : 1));
  expect(everything(ann2)).toEqual(everything(ann));
  expect(bal(ann)).toBe(bal(bob));
  // All that the group holds is shared, and nothing else is.
  for (const d of all) {
    expect(d.data.holdings.filter(h => h.accountId === D && (!h.share?.s || h.share.was))).toEqual([]);
    expect(d.data.holdings.filter(h => h.accountId !== D && h.share)).toEqual([]);
    expect(d.app.store.records('gone')).toEqual([]);
  }
  const total = view(ann).reduce((a, [, c]) => a + holdingValue({ ...c, id: '', accountId: D }), 0),
    parts = divide(total, ann.data.groups[0]);
  if (view(ann).length) expect(bal(ann)).toBe(total);
  expect(Object.values(parts).reduce((a, b) => a + b, 0)).toBe(total);
  const before = rows();
  await settle(...all);
  expect(rows()).toEqual(before);
}, 60_000);
