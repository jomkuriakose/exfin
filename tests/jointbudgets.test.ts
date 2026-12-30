import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newSecret, toWords } from '../src/crypto/words';
import { clean } from '../src/data/check';
import { categoryLike, countsFor, distinct, hasTag, tagsOf, withCategories } from '../src/lib/categories';
import { groupOf, jointly, withCategory, type JointGroup } from '../src/lib/joint';
import { fmt, rebase } from '../src/lib/money';
import { friendNotice, ownNotice } from '../src/lib/notices';
import { alerts, breakdown, budgetName, budgetStatus, jointBudgets, pace } from '../src/lib/planning';
import { reminders, wakes } from '../src/lib/reminders';
import {
  billIn,
  billOut,
  goodBill,
  goodGroup,
  mapJoint,
  merge,
  mergeGroup,
  tidyBill,
  tidyGroup,
  withKnown,
  type BillContent,
  type GroupContent,
} from '../src/lib/sharing';
import type { Account, Budget, Data, Joint, JointBudget, Scope, Tx } from '../src/lib/types';
import { dataOf } from '../mcp/open';
import { budgets as told, overview, report, search } from '../mcp/tools';
import { filesAreRight, makeDevice, makeServer, totalsAreRight, type Device, type Server } from './server';
import { data, lines, missingRates, sumLines, tx } from './helpers';

const G = '7c1f0f6e-1111-4222-8333-444455556666',
  J = 'joint-bank',
  J2 = 'joint-cash',
  budget = (o: Partial<JointBudget> = {}): JointBudget => ({
    id: 'all',
    kind: 'expense',
    period: 'month',
    amount: 80000,
    currency: 'USD',
    rollover: false,
    startDate: '2026-05-01',
    ...o,
  }),
  plans: Joint = {
    categories: [
      { id: 'c-food', name: 'food', icon: 'food' },
      { id: 'c-school', name: 'School' },
    ],
    budgets: [budget(), budget({ id: 'groceries', tagId: 'c-food', amount: 22000 })],
  },
  family: JointGroup = { id: G, name: 'Our family', memberIds: ['ravi'], joint: plans },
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
  NOW = '2026-05-10';
/** What I can do, with the family's plans in it. */
const home = (transactions: Tx[] = [], joint: Joint = plans, o: Partial<Data> = {}): Data => {
    const d = data({ groups: [{ ...family, joint }], accounts: [...data().accounts, bank, cash], ...o });
    return { ...d, tags: withCategories(d.tags, d.groups), transactions: transactions.map(t => jointly(t, d)) };
  },
  bill = (payers: Record<string, number>, shares: Record<string, number>, category?: string, o: Partial<Tx> = {}) =>
    tx({
      type: 'shared',
      date: '2026-05-05',
      amount: Object.values(payers).reduce((a, b) => a + b, 0),
      shared: { payers, shares, mode: 'exact', groupId: G, ...(category && { categories: { [G]: category } }) },
      ...o,
    }),
  used = (d: Data, id: string, day = NOW) => {
    const x = jointBudgets(d).find(y => y.b.id === id)!;
    return budgetStatus(x.b, x.d, day);
  };

/* ---------- What it was for ---------- */
it('the group’s category counts as my own tag of the same name, unless I gave one', () => {
  const d = home(),
    of = (t: Partial<Tx>, who?: Scope['who']) =>
      tagsOf({ ...bill({ [G]: 100 }, { [G]: 100 }, 'c-food'), ...t }, { ...d, scope: who && { who } });
  expect(d.tags.filter(t => t.groupId).map(t => t.id)).toEqual(['c-food', 'c-school']);
  expect(of({})).toEqual(['food']);
  expect(of({ tags: ['fun'] })).toEqual(['fun']);
  expect(of({ tags: ['fun'], tagSplits: [{ tagId: 'lunch', amount: 100 }] })).toEqual(['lunch']);
  // The whole group knows nothing of my tags.
  expect(of({ tags: ['fun'] }, 'group')).toEqual(['c-food']);
  expect(of(bill({ [G]: 100 }, { [G]: 100 }), 'group')).toEqual([]);
  // One that I have no tag for stands for itself, and one that was deleted for nothing.
  expect(of(bill({ [G]: 1 }, { [G]: 1 }, 'c-school'))).toEqual(['c-school']);
  expect(of(bill({ [G]: 1 }, { [G]: 1 }, 'gone'))).toEqual([]);
  // Someone's tags are only in the way if they are unclear: two of mine have the name, inside others.
  const twice = home([], plans, {
    tags: [
      { id: 'a', name: 'Ann' },
      { id: 'x', name: 'Food', parentId: 'a' },
      { id: 'b', name: 'Ben' },
      { id: 'y', name: 'Food', parentId: 'b' },
    ],
  });
  expect(tagsOf(bill({ [G]: 1 }, { [G]: 1 }, 'c-food'), twice)).toEqual(['c-food']);
  // Without joint groups nothing changes, not even the list itself.
  const mine = data().tags;
  expect(withCategories(mine, [{ ...family, joint: undefined }])).toBe(mine);
  expect(withCategories(mine, [{ ...family, joint: {} }])).toBe(mine);
});
it('counts in my reports and my own budgets, with my part of it', () => {
  const list = [
      bill({ [G]: 4000 }, { [G]: 4000 }, 'c-food'),
      bill({ me: 1000 }, { [G]: 1000 }, 'c-school'),
      tx({ amount: 300, tags: ['lunch'], date: '2026-05-06' }),
    ],
    d = home(list),
    mine: Budget = { ...budget({ tagId: 'food', amount: 5000 }) };
  expect(lines(list[0], 'expense', d)).toEqual([{ tags: ['food'], amount: 2000 }]);
  expect(breakdown(d.transactions, d, 'expense')).toEqual([
    { tagId: 'food', amount: 2300 },
    { tagId: 'c-school', amount: 500 },
  ]);
  expect(budgetStatus(mine, d, NOW).used).toBe(2300);
  expect(budgetStatus(mine, { ...d, scope: { who: 'own' } }, NOW).used).toBe(300);
  const whole = { ...d, scope: { who: 'group' as const } };
  expect(breakdown(d.transactions, whole, 'expense')).toEqual([
    { tagId: 'c-food', amount: 4000 },
    { tagId: 'c-school', amount: 1000 },
  ]);
  // A tag I split it into says nothing about the group.
  const parts = {
    ...list[0],
    tags: ['food', 'fun'],
    tagSplits: ['food', 'fun'].map(tagId => ({ tagId, amount: 2000 })),
  };
  expect(lines(parts, 'expense', whole)).toEqual([{ tags: ['c-food'], amount: 4000 }]);
  expect(lines(parts, 'expense', d).map(l => l.amount)).toEqual([1000, 1000]);
  // Found by either of them.
  expect([['c-food'], ['food'], ['c-school']].map(x => hasTag(d.transactions[0], new Set(x), d))).toEqual([
    true,
    true,
    false,
  ]);
  expect(distinct(d.tags).map(t => t.id)).toEqual(['food', 'lunch', 'fun', 'c-school']);
});
it('two categories of one name count as one, and those of two groups stay apart', () => {
  const twice: Joint = { ...plans, categories: [...plans.categories!, { id: 'c-food2', name: 'Food ' }] },
    list = [bill({ [G]: 10 }, { [G]: 10 }, 'c-food'), bill({ [G]: 5 }, { [G]: 5 }, 'c-food2')],
    d = home(list, twice);
  expect(used(d, 'groceries').used).toBe(15);
  expect(breakdown(d.transactions, { ...d, scope: { who: 'group' } }, 'expense')).toEqual([
    { tagId: 'c-food', amount: 15 },
  ]);
  expect(hasTag(d.transactions[1], new Set(['c-food']), d)).toBe(true);
  // Dinner of the family with the flat: each has a category of its own for it.
  const F = 'flat',
    flat: JointGroup = {
      id: F,
      name: 'Flat',
      memberIds: ['meera'],
      joint: { categories: [{ id: 'f-party', name: 'Party' }], budgets: [budget({ id: 'fb', tagId: 'f-party' })] },
    },
    both = bill({ me: 90 }, { [G]: 60, [F]: 30 }, undefined, {
      shared: {
        payers: { me: 90 },
        shares: { [G]: 60, [F]: 30 },
        mode: 'exact',
        categories: { [G]: 'c-food', [F]: 'f-party' },
      },
    }),
    e = home([both], plans, { groups: [family, flat] });
  expect([used(e, 'groceries').used, used(e, 'all').used, used(e, 'fb').used]).toEqual([60, 60, 30]);
  expect(countsFor(both, e.groups).map(g => g.id)).toEqual([G, F]);
});
it('knows which payments can have a category', () => {
  const of = (t: Tx) => countsFor(home([t]).transactions[0], [family]).length;
  expect(of(bill({ me: 5 }, { [G]: 5 }))).toBe(1);
  expect(of(bill({ [G]: 5 }, { me: 5 }))).toBe(0); // shoes for me
  expect(of(bill({ me: 6 }, { me: 3, ravi: 3 }))).toBe(1); // both of us, by name
  expect(of(tx({ type: 'income', amount: 5, accountId: J }))).toBe(1);
  expect(of(tx({ type: 'refund', amount: 5, accountId: J }))).toBe(1);
  expect(of(tx({ type: 'transfer', amount: 5, accountId: 'chk', toAccountId: J }))).toBe(0);
  expect(of(bill({ me: 5 }, { [G]: 5 }, undefined, { type: 'settlement' }))).toBe(0);
  expect(of(tx({ amount: 5 }))).toBe(0);
  // What I tag as food is food for the family, where it has a category of that name.
  const d = home();
  expect([['food'], ['fun'], ['fun', 'food'], []].map(x => categoryLike(x, family, d.tags))).toEqual([
    'c-food',
    undefined,
    'c-food',
    undefined,
  ]);
});
it('a payment from the group’s account keeps its category', () => {
  const d = home(),
    row = withCategory(tx({ amount: 700, accountId: J }), G, 'c-food'),
    of = (t: Tx) => jointly(t, d).shared?.categories;
  expect(of(row)).toEqual({ [G]: 'c-food' });
  expect(jointly(row, d)).toMatchObject({ type: 'shared', shared: { payers: { [G]: 700 }, accounts: { [G]: J } } });
  expect(of(withCategory(tx({ type: 'income', amount: 7, accountId: J }), G, 'c-food'))).toEqual({ [G]: 'c-food' });
  expect(of(withCategory(tx({ type: 'refund', amount: 7, accountId: J }), G, 'c-food'))).toEqual({ [G]: 'c-food' });
  const plain = tx({ amount: 700, accountId: J });
  expect(withCategory(plain, G, undefined)).toBe(plain);
  expect(jointly(plain, d).shared).not.toHaveProperty('categories');
  const move = tx({ type: 'transfer', amount: 5, accountId: 'chk', toAccountId: J });
  expect(withCategory(move, G, 'c-food')).toBe(move);
});

/* ---------- Limits and targets ---------- */
it('a limit counts all that the group spends, whoever paid', () => {
  const d = home([
    bill({ [G]: 4000 }, { [G]: 4000 }, 'c-food'),
    bill({ ravi: 5000 }, { [G]: 5000 }, 'c-food'),
    bill({ me: 3000 }, { [G]: 2000, meera: 1000 }, 'c-school'),
    bill({ [G]: 1500 }, { me: 1500 }),
    bill({ me: 800 }, { me: 400, ravi: 400 }, 'c-food'),
    tx({ amount: 300, date: '2026-05-06', tags: ['food'] }),
    bill({ [G]: 9999 }, { [G]: 9999 }, 'c-food', { date: '2026-04-30' }),
  ]);
  expect(used(d, 'all').used).toBe(4000 + 5000 + 2000 + 800);
  expect(used(d, 'groceries')).toMatchObject({ used: 9800, limit: 22000, left: 12200 });
  expect(jointBudgets(d).map(x => budgetName(x.b, x.d))).toEqual(['All spending', 'food']);
  // The same whatever I look at, and whoever looks.
  for (const who of ['mine', 'own', 'group'] as const)
    expect(used({ ...d, scope: { who, groups: [] } }, 'all').used).toBe(11800);
});
it('is the same for members with other settings', () => {
  const list = [bill({ [G]: 4000 }, { [G]: 4000 }, 'c-food', { date: '2026-05-02' })],
    joint: Joint = {
      ...plans,
      budgets: [
        budget({ starts: 5 }),
        budget({ id: 'w', period: 'week', starts: 6 }),
        budget({ id: 'y', period: 'year' }),
      ],
    },
    ann = home(list, joint),
    bob = home(list, joint, {
      settings: { ...ann.settings, baseCurrency: 'EUR', rates: { USD: 0.5, INR: 0.01 }, monthStart: 20, weekStart: 1 },
    });
  for (const id of ['all', 'w', 'y']) expect(used(bob, id)).toEqual(used(ann, id));
  // Its month begins on the 5th for both: the 2nd of May is in the one before.
  expect(used(bob, 'all').range).toEqual({ from: '2026-05-05', to: '2026-06-04' });
  expect([used(bob, 'all').used, used(bob, 'all', '2026-05-03').used]).toEqual([0, 4000]);
  expect(used(bob, 'w', '2026-05-02').range).toEqual({ from: '2026-05-02', to: '2026-05-08' }); // a Saturday
});
it('has a currency of its own', () => {
  const s = { baseCurrency: 'USD', rates: { EUR: 1.25, INR: 0.0125, XYZ: 0 } };
  expect(rebase(s, 'USD')).toBe(s);
  expect(rebase(s, 'EUR')).toEqual({ baseCurrency: 'EUR', rates: { USD: 0.8, INR: 0.01 } });
  expect(rebase(s, 'GBP')).toEqual({ baseCurrency: 'GBP', rates: {} });
  const joint = { ...plans, budgets: [budget({ currency: 'EUR', amount: 10000 })] },
    of = (rates: Record<string, number>) =>
      home(
        [bill({ [G]: 5000 }, { [G]: 5000 }), bill({ [G]: 1000 }, { [G]: 1000 }, undefined, { currency: 'EUR' })],
        joint,
        { settings: { ...data().settings, rates } },
      );
  expect(used(of({ EUR: 1.25 }), 'all')).toMatchObject({ used: 5000, limit: 10000, left: 5000 });
  expect(missingRates(of({ EUR: 1.25 }))).toEqual([]);
  // Without a rate, what is in the budget's own currency counts, and I am asked for the rate.
  expect(used(of({}), 'all').used).toBe(1000);
  expect(missingRates(home([], joint))).toEqual(['EUR']);
});
it('saves what its accounts gain', () => {
  const joint: Joint = {
      budgets: [
        budget({ id: 'keep', kind: 'saving', amount: 9000 }),
        budget({ id: 'kitty', kind: 'saving', accountId: J2, amount: 1000 }),
        budget({ id: 'in', kind: 'income', amount: 500 }),
      ],
    },
    on = { date: '2026-05-05' },
    d = home(
      [
        tx({ ...on, type: 'transfer', amount: 5000, toAmount: 5000, accountId: 'chk', toAccountId: J }),
        tx({ ...on, type: 'transfer', amount: 700, toAmount: 700, accountId: J, toAccountId: J2 }),
        tx({ ...on, type: 'income', amount: 200, accountId: J }),
        tx({ ...on, amount: 1500, accountId: J }),
        bill({ me: 800 }, { [G]: 800 }), // from my own pocket: its accounts keep theirs
        tx({ ...on, type: 'income', amount: 4000, accountId: 'chk' }),
      ],
      joint,
    );
  expect(used(d, 'keep').used).toBe(5000 + 200 - 1500);
  expect(used(d, 'kitty').used).toBe(700);
  expect(used(d, 'in').used).toBe(200);
  const x = jointBudgets(d)[0];
  expect([x.b.id, pace(x.b, x.d, NOW, NOW)?.left]).toEqual(['keep', 9000 - 3700]);
  // Targets first, then income, then limits by name.
  expect(jointBudgets(d).map(y => y.b.id)).toEqual(['keep', 'kitty', 'in']);
});
it('leaves out what is about something that is gone, and groups that are archived', () => {
  const joint: Joint = {
    ...plans,
    budgets: [budget({ id: 'a', tagId: 'gone' }), budget({ id: 'b', kind: 'saving', accountId: 'gone' }), budget()],
  };
  expect(jointBudgets(home([], joint)).map(x => x.b.id)).toEqual(['all']);
  const old = home([], joint, { groups: [{ ...family, joint, archived: true }] });
  expect([jointBudgets(old).length, jointBudgets(old, G).length]).toEqual([0, 1]);
  expect(jointBudgets(home([], {}))).toEqual([]);
});
it('warns and reminds with the name of the group', () => {
  vi.useFakeTimers({ now: new Date(`${NOW}T12:00:00`) });
  try {
    const d = home(
        [bill({ [G]: 21000 }, { [G]: 21000 }, 'c-food'), bill({ [G]: 60000 }, { [G]: 60000 })],
        { ...plans, budgets: [...plans.budgets!, budget({ id: 'k', kind: 'saving', amount: 100 })] },
        { settings: { ...data().settings, remind: { pay: 3, budgets: true, hour: 9 } } },
      ),
      said = alerts(d, (n, c = 'USD') => fmt(n, c), []).filter(a => a.to === `shared/${G}`);
    expect(said.map(a => [a.level, a.text])).toEqual([
      ['bad', 'Our family: All spending is $10.00 over budget.'],
      ['warn', 'Our family: food has $10.00 left in its budget.'],
    ]);
    const texts = JSON.stringify(reminders(d, Date.now()));
    expect(texts).toContain('Our family: All spending');
    expect(texts).toContain(`shared/${G}`);
    expect(Array.isArray(wakes(d, Date.now()))).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

/* ---------- What the others receive ---------- */
const me = (id: string) => (id === 'me' ? 'U1' : id === 'ravi' ? 'U2' : id),
  ravi = (id: string) => (id === 'U2' ? 'me' : id === 'U1' ? 'ann' : id),
  real = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v));
it('a category goes along with a bill, and its name does not', () => {
  const d = home([
    bill({ me: 90 }, { [G]: 60, meera: 30 }, 'c-food', { tags: ['fun'] }),
    withCategory(tx({ type: 'income', amount: 7, accountId: J }), G, 'c-food'),
  ]);
  for (const t of d.transactions) {
    const sent = JSON.parse(JSON.stringify(billOut(t, me))) as BillContent;
    expect(goodBill(sent, real, G)).toBe(true);
    expect(sent.categories).toEqual({ [G]: 'c-food' });
    expect(JSON.stringify(sent)).not.toMatch(/fun|"food/);
    const got = billIn(undefined, t.id, tidyBill(sent), ravi, G, 5, d.accounts)!;
    expect(got.shared!.categories).toEqual({ [G]: 'c-food' });
    expect(got.tags).toEqual([]);
    // Said and taken back is not the same as never said.
    const none = { ...t, shared: { ...t.shared!, categories: {} } },
      old = { ...sent, categories: undefined };
    expect(withKnown(billOut(none, me), t, d.accounts).categories).toEqual({});
    // An older version leaves it out.
    expect(withKnown(old, t, d.accounts).categories).toEqual({ [G]: 'c-food' });
    expect(withKnown(old, undefined, d.accounts).categories).toBeUndefined();
  }
  // A bill without one looks exactly as it did, so nothing is sent again after an update.
  const plain = billOut(home([bill({ me: 5 }, { [G]: 5 })]).transactions[0], me);
  expect(JSON.stringify(plain)).not.toContain('categories');
  const sent = JSON.parse(JSON.stringify(billOut(d.transactions[0], me)));
  for (const bad of [[], 'x', { [G]: 5 }, { [G]: '' }, { 'a b\n': 'c' }, { [G]: { name: 'x' } }])
    expect(goodBill({ ...sent, categories: bad }, real, G), JSON.stringify(bad)).toBe(false);
});
it('one changes the category while the other changes the amount', () => {
  const was = billOut(home([bill({ me: 90 }, { [G]: 90 })]).transactions[0], me),
    mine = { ...was, categories: { [G]: 'c-food' } },
    theirs = { ...was, amount: 100, payers: { U1: 100 }, shares: { [G]: 100 } };
  for (const [a, b] of [
    [mine, theirs],
    [theirs, mine],
  ]) {
    const m = merge(was, a, b);
    expect(m.c).toMatchObject({ amount: 100, categories: { [G]: 'c-food' } });
  }
  // Both chose one: the one that was saved first stands.
  expect(merge(was, mine, { ...was, categories: { [G]: 'c-school' } }).c.categories).toEqual({ [G]: 'c-school' });
});
const content = (joint: Joint | undefined, o: Partial<GroupContent> = {}): GroupContent =>
  ({ name: 'Our family', members: ['U1', 'U2'], joint, ...o }) as GroupContent;
it('keeps both changes to the plans of a group', () => {
  const was = content(plans),
    [all, groceries] = plans.budgets!,
    change = (f: Partial<Joint>) => content({ ...plans, ...f }),
    after = (a: GroupContent, b: GroupContent) => mergeGroup(was, a, b).joint!;
  const more = change({ budgets: [{ ...all, amount: 90000 }, groceries] }),
    fresh = change({
      categories: [...plans.categories!, { id: 'c-car', name: 'Car' }],
      budgets: [all, groceries, budget({ id: 'car', tagId: 'c-car' })],
    });
  for (const [a, b] of [
    [more, fresh],
    [fresh, more],
  ]) {
    const j = after(a, b);
    expect(j.budgets!.map(b => [b.id, b.amount]).sort()).toEqual([
      ['all', 90000],
      ['car', 80000],
      ['groceries', 22000],
    ]);
    expect(j.categories!.map(c => c.id).sort()).toEqual(['c-car', 'c-food', 'c-school']);
  }
  // One deletes a category, the other adds a budget for it: a budget without its category makes no sense.
  const without = change({ categories: [plans.categories![1]], budgets: [all] }),
    j = after(
      change({ budgets: [...plans.budgets!, budget({ id: 'new', tagId: 'c-food', kind: 'income' })] }),
      without,
    );
  expect([j.categories!.map(c => c.id), j.budgets!.map(b => b.id)]).toEqual([['c-school'], ['all']]);
  // Deleted by one and changed by the other: it stays. Untouched by the other: it goes.
  expect(after(more, change({ budgets: [groceries] })).budgets!.map(b => b.id)).toContain('all');
  expect(after(was, change({ budgets: [groceries] })).budgets!.map(b => b.id)).toEqual(['groceries']);
  // Everyone's part is another matter.
  expect(after(change({ parts: { U1: 60, U2: 40 } }), more)).toMatchObject({
    parts: { U1: 60, U2: 40 },
    budgets: [{ amount: 90000 }, {}],
  });
  // An older version sends the group without anything of this.
  expect(mergeGroup(was, was, content(undefined)).joint).toEqual(plans);
  // Together they are too many: the group must stay readable for everyone.
  const many = (p: string) =>
    change({ categories: Array.from({ length: 80 }, (_, i) => ({ id: `${p}${i}`, name: `${p}${i}` })), budgets: [] });
  const full = mergeGroup(content({}), many('a'), many('b'));
  expect(full.joint!.categories).toHaveLength(100);
  expect(goodGroup(full, real)).toBe(true);
});
it('takes only plans that make sense, from a friend and from a file', () => {
  const good = (joint: unknown) => {
    const a = goodGroup(content(joint as Joint), real),
      b = clean({ groups: [{ id: G, name: 'F', memberIds: ['ravi'], joint }] }).tables.groups.length === 1;
    expect(a, JSON.stringify(joint)).toBe(b);
    return a;
  };
  expect([{}, plans, { categories: [] }, { budgets: [budget({ starts: 28, rollover: true })] }].every(good)).toBe(true);
  const c = { id: 'c', name: 'C' },
    wrong: unknown[] = [
      { categories: {} },
      { categories: [null] },
      { categories: [{ id: 'c' }] },
      { categories: [{ id: 'c', name: ' ' }] },
      { categories: [{ id: 'c', name: 'x'.repeat(101) }] },
      { categories: [{ ...c, icon: 5 }] },
      { categories: [{ ...c, icon: 'x'.repeat(33) }] },
      { categories: [c, c] },
      { categories: Array.from({ length: 101 }, (_, i) => ({ ...c, id: `c${i}` })) },
      ...[
        { kind: 'gift' },
        { period: 'day' },
        { amount: 0 },
        { amount: -5 },
        { amount: 1.5 },
        { amount: '5' },
        { currency: 'usd' },
        { currency: undefined },
        { rollover: 'yes' },
        { startDate: 'soon' },
        { tagId: 5 },
        { accountId: {} },
        { starts: 29 },
        { starts: -1 },
        { starts: 1.5 },
        { id: '' },
      ].map(o => ({ budgets: [{ ...budget(), ...o }] })),
    ];
  expect(wrong.filter(good)).toEqual([]);
  // Whatever else is in there does not come along.
  const odd = { ...plans, more: 1, categories: [{ ...c, evil: '<b>' }], budgets: [{ ...budget(), evil: 1 }] },
    tidy = tidyGroup(content(odd as Joint));
  expect(JSON.stringify(tidy)).not.toMatch(/evil|more/);
  expect(mapJoint({ parts: { me: 1 }, ...plans }, me)).toEqual({ parts: { U1: 1 }, ...plans });
  expect(mapJoint({}, me)).toEqual({});
});
it('says what someone did to the plans of the group', () => {
  const n = (joint: Joint | undefined) => ({ t: 'group' as const, x: G, c: content(joint) }),
    said = (a: Joint | undefined, b: Joint) => friendNotice(n(a), n(b), 'Ravi', 'U1')?.more,
    [all, groceries] = plans.budgets!;
  expect(said(plans, plans)).toBeUndefined();
  expect(said(undefined, {})).toEqual(['It is a joint group now, and can pay and share like a person.']);
  expect(said(plans, { ...plans, noDebts: true })).toEqual(['Everyone’s part, or who owes whom, was changed.']);
  expect(
    said(plans, {
      categories: [
        { id: 'c-food', name: 'Groceries' },
        { id: 'c-car', name: 'Car' },
      ],
      budgets: [{ ...groceries, amount: 25000 }, budget({ id: 'k', kind: 'saving', amount: 900, period: 'year' })],
    }),
  ).toEqual([
    'Budget Groceries: $220.00 per month → $250.00 per month',
    'Target for saving is new: $9.00 per year.',
    'Budget for all spending was deleted.',
    'Category: food → Groceries',
    'Car is a new category.',
    'The category School was deleted.',
  ]);
  expect(said({ budgets: [all] }, { budgets: [{ ...all, rollover: true }] })).toBeUndefined();
  // Of a payment, by the group's names.
  const t = home([bill({ [G]: 5 }, { [G]: 5 }, 'c-food')]).transactions[0],
    other = { ...t, shared: { ...t.shared!, categories: { [G]: 'c-school' } } },
    m = (c: BillContent) => ({ t: 'bill' as const, x: 'b', c }),
    [x, y] = [billOut(t, me), billOut(other, me)];
  expect(friendNotice(m(x), m(y), 'Ravi', 'U1', [family])!.more![0]).toBe('Category: food → School');
  expect(friendNotice(m(x), m({ ...x, categories: undefined }), 'Ravi', 'U1', [family])).toBeUndefined();
  expect(ownNotice(t, other, home())!.more).toEqual(['Category: food → School']);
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
  add = async (d: Device, ...t: Tx[]) => (d.use(), d.app.store.put('transactions', ...t)),
  rows = () => server.sql.prepare('SELECT count(*) AS n, max(r) AS r FROM shared').get(),
  sent = () => JSON.stringify(server.sql.prepare('SELECT * FROM shared').all()),
  stand = (d: Device, day = '2026-05-20') =>
    jointBudgets(d.data)
      .map(x => [budgetName(x.b, x.d), budgetStatus(x.b, x.d, day).used, x.b.amount])
      .sort(),
  names = (d: Device) =>
    d.data.tags
      .filter(t => t.groupId)
      .map(t => t.name)
      .sort();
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

it('both see the same categories and budgets, and a friend sees none of it', async () => {
  await household();
  await befriend(ann, cat, 'c', 'cat@example.com', 'Ann', 'Cat');
  ann.use();
  const food = await ann.app.actions.ensureCategory(G, ' Groceries / home ', 'food');
  expect(await ann.app.actions.ensureCategory(G, 'groceries-HOME')).toBe(food);
  await ann.app.actions.saveJointBudget(G, budget());
  await ann.app.actions.saveJointBudget(G, budget({ id: 'g', tagId: food, amount: 22000 }));
  await add(ann, {
    ...bill({ me: 90 }, { [G]: 60, c: 30 }, food),
    id: 'dinner',
    shared: { payers: { me: 90 }, shares: { [G]: 60, c: 30 }, mode: 'exact', categories: { [G]: food } },
  });
  await settle(ann, bob, cat);
  bob.use();
  await bob.app.store.put('settings', { ...bob.data.settings, monthStart: 15 });
  await add(bob, withCategory(tx({ id: 'milk', amount: 40, date: '2026-05-05', accountId: J }), G, food));
  await settle(bob, ann, cat);
  const want = [
    ['All spending', 100, 80000],
    ['Groceries-home', 100, 22000],
  ];
  expect([stand(ann), stand(bob)]).toEqual([want, want]);
  expect([names(ann), names(bob), names(cat)]).toEqual([['Groceries-home'], ['Groceries-home'], []]);
  expect(get(ann, 'milk')!.shared!.categories).toEqual({ [G]: food });
  // Cat sees the dinner, and nothing that says what the family calls it or how much it wants to spend.
  expect(get(cat, 'dinner')).toBeTruthy();
  expect(JSON.stringify([cat.data, cat.app.store.records('mirror')])).not.toMatch(/Groceries|22000|80000/);
  expect(tagsOf(get(cat, 'dinner')!, cat.data)).toEqual([]);
  // The server can read none of it.
  expect(sent()).not.toMatch(/Groceries|22000/);
  // Cat changes it, and the family still knows what it was for.
  cat.use();
  await cat.app.store.update('transactions', 'dinner', { description: 'Pizza' });
  await settle(cat, ann, bob);
  for (const d of [ann, bob]) expect(get(d, 'dinner')).toMatchObject({ description: 'Pizza' });
  expect(stand(bob)).toEqual(want);
  const before = rows();
  await settle(ann, bob, cat);
  expect(rows()).toEqual(before);
});
it('both change the plans at the same time, and nothing is lost', async () => {
  await household();
  ann.use();
  const food = await ann.app.actions.ensureCategory(G, 'Groceries');
  await ann.app.actions.saveJointBudget(G, budget());
  await settle(ann, bob);
  await add(ann, { ...bill({ [G]: 50 }, { [G]: 50 }, food), id: 'x' });
  ann.use();
  await ann.app.actions.saveJointBudget(G, budget({ amount: 70000 }));
  bob.use();
  const school = await bob.app.actions.ensureCategory(G, 'School');
  await bob.app.actions.saveJointBudget(G, budget({ id: 's', tagId: school, amount: 12000 }));
  await settle(ann, bob);
  const want = [
    ['All spending', 50, 70000],
    ['School', 0, 12000],
  ];
  expect([stand(ann), stand(bob)]).toEqual([want, want]);
  // Bob deletes a category: its budget goes too, and the payment stays without one.
  ann.use();
  await ann.app.actions.saveJointBudget(G, budget({ id: 'f', tagId: food, amount: 5 }));
  await settle(ann, bob);
  const before = rows();
  bob.use();
  await bob.app.actions.deleteCategory(G, food);
  await settle(bob, ann);
  expect([stand(ann), stand(bob), names(ann)]).toEqual([want, want, ['School']]);
  expect(tagsOf(get(ann, 'x')!, ann.data)).toEqual([]);
  // Only the group was sent again, not each payment.
  expect((rows() as { r: number }).r).toBe((before as { r: number }).r + 1);
  // The account goes, and what was saved for in it.
  ann.use();
  await ann.app.store.put('accounts', cash);
  await ann.app.actions.saveJointBudget(G, budget({ id: 'k', kind: 'saving', accountId: J2 }));
  await settle(ann, bob);
  expect(stand(bob)).toHaveLength(3);
  bob.use();
  await bob.app.store.change(w => {
    bob.app.actions.dropTargets(w, { id: J2, groupId: G });
    w.remove('accounts', J2);
  });
  await settle(bob, ann);
  expect([stand(ann), stand(bob)]).toEqual([want, want]);
  await expect(
    (async () => {
      for (let i = 0; i < 101; i++) await bob.app.actions.ensureCategory(G, `c${i}`);
    })(),
  ).rejects.toThrow('100');
});
it('a backup has the plans, and an AI app can read them', async () => {
  await household();
  ann.use();
  const food = await ann.app.actions.ensureCategory(G, 'Food');
  await ann.app.actions.saveJointBudget(G, budget({ tagId: food }));
  await add(ann, { ...bill({ [G]: 5000 }, { [G]: 5000 }, food), id: 'x' });
  const doc = JSON.parse(JSON.stringify(await ann.app.file.snapshot()));
  // My own table of tags has none of the group's.
  expect(doc.tables.tags).toEqual([]);
  const d = dataOf(doc);
  expect(told(d, '2026-05-20')).toMatchObject({
    budgets: [],
    budgets_of_joint_groups: [
      { group: 'Our family', for: 'Food', currency: 'USD', limit: 800, used: 50, left: 750, used_percent: 6.3 },
    ],
  });
  await ann.app.actions.deleteJointBudget(G, 'all');
  await ann.app.file.restore(doc);
  await settle(ann, bob);
  expect(stand(ann)).toEqual(stand(bob));
  expect(ann.app.store.records('tags')).toEqual([]);
  // The rows of my own tags still come and go as they should.
  await ann.app.actions.ensureTag('Fun');
  expect(ann.data.tags.map(t => t.name).sort()).toEqual(['Food', 'Fun']);
  expect(
    groupOf(
      ann.data.accounts.find(a => a.id === J)!,
      ann.data.groups,
    )?.id,
  ).toBe(G);
});
it('a backup made before a change was sent leaves both with the same', async () => {
  await household();
  await add(ann, { ...bill({ [G]: 500 }, { [G]: 500 }), id: 'x', description: 'Old' });
  await settle(ann, bob);
  ann.use();
  await ann.app.store.update('transactions', 'x', { description: 'New' });
  await ann.app.store.update('accounts', J, { name: 'Bank' });
  await ann.app.actions.saveJointBudget(G, budget());
  const doc = JSON.parse(JSON.stringify(await ann.app.file.snapshot())),
    seen = (d: Device) => [get(d, 'x')!.description, d.data.accounts.find(a => a.id === J)!.name, stand(d)];
  // Nobody did anything since: the changes are sent after the restore.
  await ann.app.file.restore(doc);
  await settle(ann, bob);
  const want = ['New', 'Bank', [['All spending', 500, 80000]]];
  expect([seen(ann), seen(bob)]).toEqual([want, want]);
  // Bob changed it all in the meantime: his stands.
  bob.use();
  await bob.app.store.update('transactions', 'x', { description: 'Bob' });
  await bob.app.store.update('accounts', J, { name: 'Ours' });
  await bob.app.actions.saveJointBudget(G, budget({ amount: 5 }));
  await settle(bob, ann);
  ann.use();
  await ann.app.file.restore(doc);
  await settle(ann, bob);
  const his = ['Bob', 'Ours', [['All spending', 500, 5]]];
  expect([seen(ann), seen(bob)]).toEqual([his, his]);
});
it('an AI app finds a payment by the group’s category, and my part of it', () => {
  const d = home([
    bill({ [G]: 4000 }, { [G]: 4000 }, 'c-food', { description: 'Market' }),
    bill({ me: 1000 }, { [G]: 1000 }, 'c-school', { description: 'Pens' }),
  ]);
  // My tag Food and the group's category food are one: the name fits only one of them.
  expect(search(d, { tag: 'food' })).toMatchObject({
    found: 1,
    spending: 20,
    transactions: [{ description: 'Market', tags: ['Food'], category: 'food' }],
  });
  expect(search(d, { text: 'school' }).found).toBe(1);
  expect(report(d, { from: '2026-05-01', to: '2026-05-31' }, NOW)).toMatchObject({
    rows: [
      { tag: 'Food', amount: 20 },
      { tag: 'School', amount: 5 },
    ],
  });
  expect(overview(d, NOW).tags).toEqual(['Food', 'Food / Lunch', 'Fun', 'School']);
});
it('random work on the plans by two people ends the same for both', async () => {
  await household();
  const all = [ann, bob],
    r = (k: number) => Math.floor(Math.random() * k);
  for (let i = 0; i < 90; i++) {
    const d = all[r(2)],
      j = d.data.groups[0].joint!,
      c = j.categories?.[r(j.categories.length)],
      b = j.budgets?.[r(j.budgets.length)],
      t = d.data.transactions[r(d.data.transactions.length)],
      a = d.app.actions;
    d.use();
    await [
      () => a.ensureCategory(G, `c${r(12)}`),
      () => c && a.saveCategory(G, { ...c, name: `n${r(99)}` }),
      () => c && a.deleteCategory(G, c.id),
      () => a.saveJointBudget(G, budget({ id: crypto.randomUUID(), tagId: r(3) ? c?.id : undefined })),
      () => b && a.saveJointBudget(G, { ...b, amount: 1 + r(9999) }),
      () => b && a.deleteJointBudget(G, b.id),
      () => {
        const n = 1 + r(500);
        return add(d, { ...bill({ [G]: n }, { [G]: n }, c?.id), id: crypto.randomUUID(), createdAt: i });
      },
      () =>
        t &&
        d.app.store.update('transactions', t.id, {
          shared: { ...t.shared!, categories: c ? { [G]: c.id } : {} },
        }),
    ][r(8)]();
    if (r(3) === 0) await d.sync();
  }
  await settle(ann, bob);
  const plansOf = (d: Device) => {
    const j = d.data.groups[0].joint!;
    // After the last one is deleted, one device can have an empty list and the other none. That is the same.
    return [
      (j.categories ?? []).map(c => [c.id, c.name]).sort(),
      (j.budgets ?? []).map(b => [b.id, b.amount, b.tagId]).sort(),
    ];
  };
  expect(plansOf(ann)).toEqual(plansOf(bob));
  expect(stand(ann)).toEqual(stand(bob));
  const cats = (d: Device) => d.data.transactions.map(t => [t.id, t.shared!.categories]).sort();
  expect(cats(ann)).toEqual(cats(bob));
  // No budget is left without its category.
  const j = ann.data.groups[0].joint!;
  expect((j.budgets ?? []).filter(b => b.tagId && !j.categories?.some(c => c.id === b.tagId))).toEqual([]);
  expect(sumLines(ann.data.transactions, 'expense', { ...ann.data, scope: { who: 'group' } })).toBeGreaterThanOrEqual(
    0,
  );
  const before = rows();
  await settle(ann, bob);
  expect(rows()).toEqual(before);
}, 60_000);
