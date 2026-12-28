import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newSecret } from '../src/crypto/words';
import { clean } from '../src/data/check';
import {
  divide,
  equalParts,
  groupCost,
  groupFor,
  inScope,
  jointOf,
  paidFor,
  partsOf,
  type JointGroup,
} from '../src/lib/joint';
import { friendNotice } from '../src/lib/notices';
import { budgetStatus } from '../src/lib/planning';
import { goodGroup, mergeGroup, tidyGroup, type GroupContent } from '../src/lib/sharing';
import { simplify } from '../src/lib/split';
import { ME, type Data, type Group, type Scope, type Tx } from '../src/lib/types';
import { makeDevice, makeServer, filesAreRight, totalsAreRight, type Device, type Server } from './server';
import {
  data,
  groupNets,
  myExpense,
  myIncome,
  openDebts,
  outsideDebts,
  personBalances,
  personDebts,
  sumLines,
  tx,
} from './helpers';

const G = '7c1f0f6e-1111-4222-8333-444455556666',
  family: JointGroup = { id: G, name: 'Our family', memberIds: ['ravi'], joint: {} };
const bill = (payers: Record<string, number>, shares: Record<string, number>, o: Partial<Tx> = {}, groupId?: string) =>
  tx({
    type: 'shared',
    amount: Object.values(payers).reduce((a, b) => a + b, 0),
    shared: { payers, shares, mode: 'exact', groupId },
    ...o,
  });
/** The cases of the plan, in its order. */
const plan = {
  groceries: bill({ [G]: 4000 }, { [G]: 4000 }, {}, G),
  dinner: bill({ me: 5000 }, { [G]: 5000 }, {}, G),
  withMeera: bill({ me: 3000 }, { [G]: 2000, meera: 1000 }),
  shoes: bill({ [G]: 1500 }, { me: 1500 }, {}, G),
  lunch: tx({ amount: 300 }),
};
const as = (who: Scope['who'], groups?: string[], o: Partial<Data> = {}) =>
  data({ groups: [family], scope: { who, groups }, ...o });

it('counts all mine, what is mine alone, and all of the group', () => {
  const seen = (who: Scope['who']) => Object.values(plan).map(t => myExpense(t, as(who)));
  expect(seen('mine')).toEqual([2000, 2500, 1000, 1500, 300]);
  expect(seen('own')).toEqual([0, 0, 0, 1500, 300]);
  expect(seen('group')).toEqual([4000, 5000, 2000, 0, 0]);
  // Without a choice, all that is mine counts.
  expect(Object.values(plan).map(t => myExpense(t, { groups: [family] }))).toEqual(seen('mine'));
  // An income of my own is none of the group's.
  expect([myIncome(tx({ type: 'income' }), as('group')), myIncome(tx({ type: 'income' }), as('own'))]).toEqual([
    0, 100,
  ]);
  expect(myExpense(tx({ type: 'refund' }), as('own'))).toBe(-100);
  expect(myExpense(tx({ type: 'refund' }), as('group'))).toBe(0);
});
it('shows only what belongs in the chosen list', () => {
  const list = (who: Scope['who'], groups?: string[]) =>
    Object.keys(plan).filter(k => inScope(plan[k as keyof typeof plan], as(who, groups)));
  expect(list('mine')).toEqual(Object.keys(plan));
  expect(list('own')).toEqual(['shoes', 'lunch']);
  expect(list('group')).toEqual(['groceries', 'dinner', 'withMeera', 'shoes']);
  expect(list('group', [])).toEqual([]);
  expect(list('own', [])).toEqual(Object.keys(plan));
});
it('leaves out only the groups that were chosen', () => {
  const flat: JointGroup = { id: 'flat', name: 'Flat', memberIds: ['a', 'b', 'c'], joint: {} },
    rent = bill({ flat: 8000 }, { flat: 8000 }, {}, 'flat'),
    see = (who: Scope['who'], groups?: string[]) =>
      [plan.groceries, rent].map(t => myExpense(t, as(who, groups, { groups: [family, flat] })));
  expect(see('mine')).toEqual([2000, 2000]);
  expect(see('own')).toEqual([0, 0]);
  expect(see('own', [G])).toEqual([0, 2000]);
  expect(see('group', [G])).toEqual([4000, 0]);
  expect(see('group')).toEqual([4000, 8000]);
});
it('counts the bills a group had before it became a joint one', () => {
  const old = bill({ me: 1000 }, { me: 500, ravi: 500 }, {}, G),
    alone = bill({ ravi: 700 }, { me: 700 }, {}, G);
  const see = (t: Tx) => (['mine', 'own', 'group'] as const).map(w => myExpense(t, as(w)));
  expect(see(old)).toEqual([500, 0, 1000]);
  // For me alone, whoever paid: mine, and none of the group's.
  expect(see(alone)).toEqual([700, 700, 0]);
  // Still a simple group: nothing changes, and there is nothing to leave out.
  const simple = { ...family, joint: undefined };
  expect(myExpense(old, { groups: [simple], scope: { who: 'own' } })).toBe(500);
  expect(jointOf([simple]).size).toBe(0);
});
it('divides by the parts, to the last paisa, and the same way for everyone', () => {
  const g: Group = { ...family, memberIds: ['ravi', 'asha'], joint: { parts: { ravi: 40, me: 60 } } };
  // Asha was added by an older version, which knows nothing of parts.
  expect(partsOf(g)).toEqual([
    ['ravi', 40],
    ['me', 60],
    ['asha', 0],
  ]);
  expect(divide(1001, g)).toEqual({ ravi: 400, me: 601, asha: 0 });
  expect(equalParts(g)).toBe(false);
  const even: Group = { ...g, joint: { parts: { ravi: 1, me: 1 } } };
  expect(divide(100, even)).toEqual({ ravi: 34, me: 33, asha: 33 });
  expect(equalParts(even)).toBe(true);
  expect(divide(100, { ...g, joint: {} })).toEqual({ me: 34, ravi: 33, asha: 33 });
  // Someone who left has no part any more, and nobody having any counts as equal.
  expect(partsOf({ ...g, memberIds: [], joint: { parts: { ravi: 1, me: 0 } } })).toEqual([['me', 1]]);
  for (let n = 0; n < 200; n++) expect(Object.values(divide(n, g)).reduce((a, b) => a + b, 0)).toBe(n);
});
it('keeps what the group and each person owe each other', () => {
  const all = Object.values(plan);
  expect(personBalances(all, [family])).toEqual({ [G]: { USD: 5000 + 2000 - 1500 }, meera: { USD: 1000 } });
  expect(personDebts(all, [family])[G]).toEqual([{ groupId: G, currency: 'USD', amount: 5500 }]);
  // The group pays me back. That moves money, and is no spending.
  const back = tx({
    type: 'settlement',
    amount: 5500,
    shared: { payers: { [G]: 5500 }, shares: { me: 5500 }, mode: 'exact', groupId: G },
  });
  expect(personBalances([...all, back], [family])[G]?.USD ?? 0).toBe(0);
  expect(myExpense(back, as('mine'))).toBe(0);
  // Meera paid for the group: she and the group owe each other, and it never becomes my debt.
  const hers = bill({ meera: 900 }, { [G]: 900 });
  expect(personBalances([hers], [family])).toEqual({});
  expect(outsideDebts([hers, plan.withMeera], family)).toEqual({ USD: { meera: -900 } });
  // Ravi paid for the group and a friend. The group's page counts what the group owes him.
  const his = bill({ ravi: 3000 }, { [G]: 2000, meera: 1000 });
  expect(groupNets([his], G, family.memberIds)).toEqual({ USD: { [G]: -2000, ravi: 2000 } });
  // I owe the group and it owes Ravi: one payment is enough.
  expect(simplify(groupNets([plan.shoes, bill({ ravi: 1500 }, { [G]: 1500 }, {}, G)], G, ['ravi']).USD)).toEqual([
    { from: ME, to: 'ravi', amount: 1500 },
  ]);
});
it('leaves debts out for a group that does not settle up', () => {
  const g: JointGroup = { ...family, joint: { noDebts: true } };
  expect(personBalances(Object.values(plan), [g])).toEqual({ meera: { USD: 1000 } });
  expect([plan.dinner, plan.withMeera].map(t => openDebts(t, [g]))).toEqual([{}, { meera: 1000 }]);
  expect([plan.dinner, plan.withMeera].map(t => openDebts(t, [family]))).toEqual([
    { [G]: 5000 },
    { [G]: 2000, meera: 1000 },
  ]);
  // Spending stays the same.
  expect(myExpense(plan.dinner, { groups: [g] })).toBe(2500);
});
it('decides whom a bill belongs to from who is in it', () => {
  const two: Group[] = [
    family,
    { id: 'flat', name: 'Flat', memberIds: ['a'], joint: {} },
    { id: 'x', name: 'X', memberIds: ['a'] },
  ];
  expect(groupFor([ME, G], undefined, two)).toBe(G);
  expect(groupFor(['ravi', G], 'x', two)).toBe(G);
  expect(groupFor([ME, G, 'meera'], G, two)).toBeUndefined();
  expect(groupFor([G, 'flat'], G, two)).toBeUndefined();
  expect(groupFor([ME, 'a'], 'x', two)).toBe('x');
});
it('counts in budgets, by tag, and by who paid', () => {
  const t = { ...plan.dinner, tags: ['food'], date: '2026-05-05' },
    d = (scope?: Scope) =>
      data({
        groups: [family],
        transactions: [t, { ...plan.lunch, date: '2026-05-06', tags: ['lunch'] }],
        scope,
        budgets: [],
      }),
    b = {
      id: 'b',
      kind: 'expense' as const,
      tagId: 'food',
      period: 'month' as const,
      amount: 9000,
      rollover: false,
      startDate: '2026-05-01',
    };
  // My own tags say nothing about the whole group, which has categories of its own.
  expect((['mine', 'own', 'group'] as const).map(who => budgetStatus(b, d({ who }), '2026-05-10').used)).toEqual([
    2800, 300, 0,
  ]);
  expect(budgetStatus({ ...b, tagId: undefined }, d({ who: 'group' }), '2026-05-10').used).toBe(5000);
  expect(sumLines(d().transactions, 'expense', d())).toBe(2800);
  expect(paidFor(plan.withMeera, family)).toEqual({ me: 2000 });
  expect(paidFor(bill({ me: 1000, [G]: 3000 }, { [G]: 2000, meera: 2000 }), family)).toEqual({ me: 500, [G]: 1500 });
  expect(paidFor(plan.shoes, family)).toEqual({});
  expect(groupCost(plan.lunch, family)).toEqual({ all: 0, mine: 0 });
});
it('takes only what makes sense from a file or a friend', () => {
  const g = { id: G, name: 'F', memberIds: ['ravi'] },
    kept = (joint: unknown) => clean({ groups: [{ ...g, joint }] }).tables.groups.length;
  expect([{}, { parts: { me: 1, ravi: 2 } }, { noDebts: true }, undefined].map(kept)).toEqual([1, 1, 1, 1]);
  expect(
    [1, { parts: 3 }, { parts: { me: -1 } }, { parts: { me: '1' } }, { parts: { me: 1e300 } }, { noDebts: 1 }].map(
      kept,
    ),
  ).toEqual([0, 0, 0, 0, 0, 0]);
  const c = (joint: unknown) => goodGroup({ name: 'F', members: ['a'], joint }, () => true);
  expect([c({}), c({ parts: { a: 1 } }), c({ parts: { a: -1 } }), c({ parts: { me: 1 } }), c('x')]).toEqual([
    true,
    true,
    false,
    false,
    false,
  ]);
  expect(
    tidyGroup({ name: 'F', members: ['a'], joint: { parts: { a: 1 }, extra: 'no' } } as unknown as GroupContent),
  ).toEqual({ name: 'F', members: ['a'], joint: { parts: { a: 1 } } });
});
it('a friend with an older version does not turn it into a simple group', () => {
  const was: GroupContent = { name: 'F', members: ['a', 'b'], joint: { parts: { a: 1, b: 1 } } },
    old: GroupContent = { name: 'F 2', members: ['a', 'b'] },
    other: GroupContent = { ...was, joint: { parts: { a: 3, b: 1 } } };
  expect(mergeGroup(was, was, old)).toMatchObject({ name: 'F 2', joint: was.joint });
  expect(mergeGroup(was, was, other).joint).toEqual(other.joint);
  expect(mergeGroup(was, other, was).joint).toEqual(other.joint);
});
it('says what a bill for the group means for me', () => {
  const c = {
    type: 'shared' as const,
    date: '2026-05-05',
    description: 'Dinner',
    amount: 5000,
    currency: 'USD',
    payers: { R: 5000 },
    shares: { [G]: 5000 },
    mode: 'exact' as const,
  };
  const n = (x: typeof c) => friendNotice(undefined, { t: 'bill', x: 'b', c: x }, 'Ravi', 'M', [family])!.more![1];
  expect(n(c)).toBe('$50.00 of it is for Our family. Your part is $25.00.');
  expect(n({ ...c, payers: { [G]: 5000 } as never, shares: { M: 5000 } as never })).toBe('You owe $50.00.');
  const g = (joint?: object): never => ({ t: 'group', x: G, c: { name: 'F', members: ['a'], joint } }) as never;
  expect(friendNotice(g(), g({}), 'Ravi', 'M')!.more).toEqual([
    'It is a joint group now, and can pay and share like a person.',
  ]);
  expect(friendNotice(g({}), g({ noDebts: true }), 'Ravi', 'M')!.more).toEqual([
    'Everyone’s part, or who owes whom, was changed.',
  ]);
});

/* ---------- Several people, through the server ---------- */
let server: Server, ann: Device, bob: Device, cat: Device;
async function person(email: string) {
  const d = (await makeDevice(server)).as(email);
  await d.app.file.saveWords(newSecret());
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
const get = (d: Device, id: string) => d.data.transactions.find(t => t.id === id);
const who = (d: Device, name: string) => d.data.people.find(p => p.name === name)!.id;

beforeEach(async () => {
  server = makeServer();
  [ann, bob, cat] = [await person('ann@example.com'), await person('bob@example.com'), await person('cat@example.com')];
});
afterEach(() => {
  vi.unstubAllGlobals();
  totalsAreRight(server);
  filesAreRight(server);
});

it('the family sees every payment of the group, a friend only the one they are in', async () => {
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob');
  await befriend(ann, cat, 'c', 'cat@example.com', 'Ann', 'Cat');
  ann.use();
  await ann.app.store.put('groups', {
    id: G,
    name: 'Our family',
    memberIds: ['b'],
    joint: { parts: { me: 60, b: 40 } },
  });
  await ann.app.store.put(
    'transactions',
    { ...bill({ [G]: 4000 }, { [G]: 4000 }, { id: 'food', tags: ['food'] }, G), createdAt: 1 },
    { ...bill({ me: 3000 }, { [G]: 2000, c: 1000 }, { id: 'dinner', accountId: 'chk' }), createdAt: 2 },
  );
  await settle(ann, bob, cat);
  // Bob has the group with his own part, and both bills. The group is no person in his list.
  expect(bob.data.groups).toMatchObject([{ id: G, name: 'Our family', memberIds: [who(bob, 'Ann')] }]);
  expect(divide(1000, bob.data.groups[0])).toEqual({ [who(bob, 'Ann')]: 600, me: 400 });
  expect(bob.data.people.map(p => p.name).sort()).toEqual(['Ann', 'Cat']);
  expect(bob.data.transactions.map(t => [t.id, myExpense(t, bob.data)]).sort()).toEqual([
    ['dinner', 800],
    ['food', 1600],
  ]);
  expect(get(bob, 'food')).toMatchObject({ tags: [], shared: { groupId: G } });
  expect(get(bob, 'dinner')!.shared!.groupId).toBeUndefined();
  // Cat sees one bill, with the family under one name, and nothing of what is inside it.
  expect(cat.data.groups).toEqual([]);
  expect(cat.data.transactions.map(t => t.id)).toEqual(['dinner']);
  expect(cat.data.people.find(p => p.id === G)).toEqual({ id: G, name: 'Our family', joint: true });
  expect(JSON.stringify(cat.data)).not.toMatch(/parts|"food","amount"/);
  expect([
    personBalances(cat.data.transactions)[who(cat, 'Ann')].USD,
    myExpense(get(cat, 'dinner')!, cat.data),
  ]).toEqual([-1000, 1000]);
  // What the family owes is the same from both sides.
  const owed = (d: Device) => personBalances(d.data.transactions, d.data.groups)[G]?.USD ?? 0;
  expect([owed(ann), owed(bob)]).toEqual([2000, 0]);
  expect(groupNets(bob.data.transactions, G, bob.data.groups[0].memberIds).USD[who(bob, 'Ann')]).toBe(2000);

  // Bob changes the dinner; Ann and Cat get it. He then takes Cat out of it, and it becomes the family's own.
  bob.use();
  await bob.app.store.put('transactions', { ...get(bob, 'dinner')!, description: 'Dinner out' });
  await settle(bob, ann, cat);
  expect([ann, cat].map(d => get(d, 'dinner')!.description)).toEqual(['Dinner out', 'Dinner out']);
  expect(get(ann, 'dinner')!.accountId).toBe('chk');
  bob.use();
  const t = get(bob, 'dinner')!;
  await bob.app.store.put('transactions', {
    ...t,
    shared: { ...t.shared!, shares: { [G]: 3000 }, groupId: G },
  });
  await settle(bob, ann, cat);
  expect(get(cat, 'dinner')).toBeUndefined();
  expect(get(ann, 'dinner')!.shared).toMatchObject({ shares: { [G]: 3000 }, groupId: G });
  expect(ann.data.transactions).toHaveLength(2);
});
it('a bill that arrives before the group is joint, and one read by an older version', async () => {
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob');
  ann.use();
  await ann.app.store.put('groups', { id: G, name: 'Home', memberIds: ['b'] });
  await settle(ann, bob);
  expect(bob.data.groups[0].joint).toBeUndefined();
  ann.use();
  await ann.app.store.update('groups', G, { joint: { parts: { me: 1, b: 1 } } });
  await ann.app.store.put('transactions', bill({ [G]: 500 }, { [G]: 500 }, { id: 'x' }, G));
  await settle(ann, bob);
  expect(myExpense(get(bob, 'x')!, bob.data)).toBe(250);

  // As an older version leaves it: the group is a simple one in the copy too, and a person has its place.
  bob.use();
  await bob.app.store.change(w => {
    const { joint: _, ...g } = w.get('groups', G)!;
    w.put('groups', g);
    const m = w.all('mirror').find(x => x.t === 'group')!,
      { joint: __, ...c } = m.c as GroupContent;
    w.put('mirror', { ...m, c });
    w.put('people', { id: G, name: 'Home' });
    w.remove('device', 'reads');
  }, 'sync');
  expect(myExpense(get(bob, 'x')!, bob.data)).toBe(0);
  await settle(bob);
  expect(bob.data.people.map(p => p.name)).toEqual(['Ann']);
  expect(myExpense(get(bob, 'x')!, bob.data)).toBe(250);
  expect(bob.data.device.reads).toBe(2);

  // Bob's older version changes the name, and leaves out that the group is a joint one. Ann's tells everyone again.
  bob.use();
  const sent = vi.spyOn(bob.app.shared, 'myPub');
  await bob.app.store.change(w => {
    const { joint: _, ...g } = w.get('groups', G)!,
      was = (w.all('mirror').find(x => x.t === 'group')!.c ?? {}) as GroupContent,
      { joint: __, ...before } = was;
    w.put('groups', { ...g, name: 'Home 2', share: { ...g.share!, was: before } });
  });
  await bob.sync();
  sent.mockRestore();
  await settle(ann, bob);
  expect(ann.data.groups[0]).toMatchObject({ name: 'Home 2', joint: { parts: { me: 1, b: 1 } } });
  expect(bob.data.groups[0]).toMatchObject({ name: 'Home 2', joint: { parts: { me: 1 } } });
});
it('a member who starts with ExFin later gets the bills with friends too, and nobody loses one', async () => {
  await befriend(ann, cat, 'c', 'cat@example.com', 'Ann', 'Cat');
  ann.use();
  await ann.app.store.put('people', { id: 'b', name: 'Bob' });
  await ann.app.store.put('groups', { id: G, name: 'Home', memberIds: ['b'], joint: { parts: { me: 1, b: 1 } } });
  await ann.app.store.put('transactions', bill({ me: 300 }, { [G]: 200, c: 100 }, { id: 'x' }));
  await settle(ann, cat);
  expect(get(cat, 'x')).toBeTruthy();
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob');
  await settle(ann, bob, cat);
  expect([ann, bob, cat].map(d => d.data.transactions.map(t => t.id))).toEqual([['x'], ['x'], ['x']]);
  expect(myExpense(get(bob, 'x')!, bob.data)).toBe(100);
  // It is at rest now: another look sends nothing.
  const rows = () => server.sql.prepare('SELECT count(*) AS n, max(r) AS r FROM shared').get();
  const before = rows();
  await settle(ann, bob, cat);
  expect(rows()).toEqual(before);
});
it('a friend cannot turn a person of mine into a group', async () => {
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob');
  ann.use();
  await ann.app.store.put('people', { id: 'shop', name: 'Shop' });
  await ann.app.store.put('transactions', bill({ me: 500 }, { shop: 500 }, { id: 'mine' }));
  bob.use();
  await bob.app.store.put('groups', { id: 'shop', name: 'Trick', memberIds: [who(bob, 'Ann')], joint: {} });
  await settle(bob, ann);
  expect(ann.data.groups).toMatchObject([{ id: 'shop', name: 'Trick' }]);
  expect(ann.data.groups[0].joint).toBeUndefined();
  expect(ann.data.people.find(p => p.id === 'shop')?.name).toBe('Shop');
  expect(myExpense(get(ann, 'mine')!, ann.data)).toBe(0);
  // It is not sent back and forth because of that.
  const rows = () => server.sql.prepare('SELECT count(*) AS n, max(r) AS r FROM shared').get(),
    before = rows();
  await settle(ann, bob);
  expect(rows()).toEqual(before);
});
