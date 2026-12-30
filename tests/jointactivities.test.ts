import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newSecret } from '../src/crypto/words';
import { clean } from '../src/data/check';
import {
  activitiesOf,
  everyoneIn,
  followed,
  groupFor,
  headsOf,
  joinAs,
  leaveAs,
  peopleWith,
  sideOf,
  sidesOf,
  type JointGroup,
} from '../src/lib/joint';
import { friendNotice } from '../src/lib/notices';
import { goodGroup, mergeGroup, tidyGroup, type GroupContent } from '../src/lib/sharing';
import { simplify } from '../src/lib/split';
import { tripPage, tripReport, tripSpent } from '../src/lib/trip';
import { ME, type Group, type Tx } from '../src/lib/types';
import { makeDevice, makeServer, filesAreRight, totalsAreRight, type Device, type Server } from './server';
import { data, groupNets, myExpense, openDebts, personBalances, personDebts, tx } from './helpers';

/** My family, a friend's, and an activity with both of them and Meera. */
const F = '7c1f0f6e-1111-4222-8333-444455556666',
  K = '7c1f0f6e-2222-4222-8333-444455556666',
  A = '7c1f0f6e-3333-4222-8333-444455556666';
const family: JointGroup = { id: F, name: 'Our family', memberIds: ['ravi'], joint: {} },
  goa: Group = {
    id: A,
    name: 'Goa',
    memberIds: [F, 'ravi', 'meera', K, 'bob', 'carla', 'dev'],
    trip: { from: '2026-01-01', to: '2026-01-05', currency: 'USD' },
    sides: { of: { me: F, ravi: F, bob: K, carla: K, dev: K } },
  },
  groups = [family, goa];
const bill = (payers: Record<string, number>, shares: Record<string, number>, o: Partial<Tx> = {}, groupId = A) =>
  tx({
    type: 'shared',
    amount: Object.values(payers).reduce((a, b) => a + b, 0),
    shared: { payers, shares, mode: 'exact', groupId },
    ...o,
  });
const pays = (from: string, to: string, amount: number, groupId = A) =>
  bill({ [from]: amount }, { [to]: amount }, { type: 'settlement' }, groupId);
/** A dinner for all, that I paid. */
const dinner = bill({ me: 6000 }, { [F]: 2000, [K]: 2000, meera: 2000 }),
  usd = (n: Record<string, Record<string, number>>) =>
    Object.fromEntries(Object.entries(n.USD ?? {}).filter(([, v]) => v));

it('knows who takes part, with whom, and as how many', () => {
  expect(sidesOf(goa)).toEqual([F, 'meera', K]);
  expect(sidesOf(family)).toEqual([ME, 'ravi']);
  expect(everyoneIn(goa)).toEqual([ME, 'ravi', 'meera', 'bob', 'carla', 'dev']);
  expect([F, K, 'meera'].map(s => headsOf(goa, s))).toEqual([2, 3, 1]);
  expect([ME, 'carla', 'meera'].map(p => sideOf(goa, p))).toEqual([F, K, 'meera']);
  expect(activitiesOf(groups, F)).toEqual([goa]);
  expect(activitiesOf(groups, 'x')).toEqual([]);
});
it('a joint group joins, follows its people, and leaves', () => {
  const start: Group = { id: A, name: 'Goa', memberIds: ['meera', 'ravi'], trip: {} },
    joined = joinAs(start, family);
  expect(joined).toMatchObject({ memberIds: ['meera', 'ravi', F], sides: { of: { me: F, ravi: F } } });
  expect(joinAs(joined, family)).toEqual(joined);
  expect(sidesOf(joined)).toEqual([F, 'meera']);
  // Someone new in the family is in the activity too, and someone who left the family is in neither.
  const anu = { ...family, memberIds: ['anu'] };
  expect(followed([anu, joined], anu, [])).toMatchObject([
    { id: A, memberIds: ['meera', F, 'anu'], sides: { of: { me: F, anu: F } } },
  ]);
  expect(followed([family, joined], family, [])).toEqual([]);
  // Ravi paid something there. He stays, and counts for the family as before.
  const hut = bill({ ravi: 900 }, { [F]: 450, meera: 450 }),
    after = followed([anu, joined], anu, [hut])[0];
  expect(after).toMatchObject({ memberIds: ['meera', 'ravi', F, 'anu'], sides: { of: { me: F, ravi: F, anu: F } } });
  expect(usd(groupNets([hut], A, [anu, after]))).toEqual(usd(groupNets([hut], A, [family, joined])));
  // Whoever is there with another family stays with it.
  const both = joinAs(joined, { id: K, memberIds: ['ravi', 'bob'] });
  expect(both.sides!.of).toEqual({ me: F, ravi: F, bob: K });
  // I stay in it myself when my family leaves.
  const left = leaveAs(both, F);
  expect(left).toMatchObject({ memberIds: ['meera', K, 'bob'], sides: { of: { bob: K } } });
  expect(sidesOf(left)).toEqual([ME, 'meera', K]);
  expect(leaveAs(start, 'meera').memberIds).toEqual(['ravi']);
  // In the form, those who were in the activity already stay, by themselves.
  expect(leaveAs(joined, F, joined.memberIds)).toMatchObject({ memberIds: ['meera', 'ravi'], sides: { of: {} } });
});
it('a bill of the activity stays in it, and one of the family alone does not go there', () => {
  expect(groupFor([F, K], A, groups)).toBe(A);
  expect(groupFor([ME, F, 'meera'], A, groups)).toBe(A);
  expect(groupFor([F], A, groups)).toBe(A);
  expect(groupFor([F, ME], undefined, groups)).toBe(F);
  expect(groupFor([F, K], undefined, groups)).toBeUndefined();
  // In a simple group a joint one still has no place.
  expect(groupFor([F, 'meera'], A, [family, { ...goa, sides: undefined }])).toBeUndefined();
});
it('each family owes and is owed as one, and the rest is between its own people', () => {
  expect(usd(groupNets([dinner], A, groups))).toEqual({ [F]: 4000, [K]: -2000, meera: -2000 });
  expect(usd(groupNets([dinner], F, groups))).toEqual({ me: 6000, [F]: -6000 });
  // I deal with my family alone.
  expect(openDebts(dinner, groups)).toEqual({ [F]: 6000 });
  expect(personDebts([dinner], groups)).toEqual({ [F]: [{ groupId: F, currency: 'USD', amount: 6000 }] });
  expect(myExpense(dinner, { groups })).toBe(1000);
  expect(myExpense(dinner, { groups, scope: { who: 'group' } })).toBe(2000);
  expect(myExpense(dinner, { groups, scope: { who: 'own' } })).toBe(0);

  // Bob paid by himself. For the others, his family did, and it is nothing between me and anyone.
  const taxi = bill({ bob: 900 }, { [F]: 300, [K]: 300, meera: 300 });
  expect(usd(groupNets([dinner, taxi], A, groups))).toEqual({ [F]: 3700, [K]: -1400, meera: -2300 });
  expect(openDebts(taxi, groups)).toEqual({});
  expect(usd(groupNets([dinner, taxi], F, groups))).toEqual({ me: 6000, [F]: -6000 });

  // Everyone pays the family, and the family pays me. Then all are even, in both places.
  const back = [pays(K, F, 1400), pays('meera', F, 2300), pays(F, ME, 6000, F)],
    all = [dinner, taxi, ...back];
  expect([usd(groupNets(all, A, groups)), usd(groupNets(all, F, groups))]).toEqual([{}, {}]);
  expect(Object.values(personBalances(all, groups)).flatMap(Object.values).filter(Boolean)).toEqual([]);
  // Bob can also give it to me in cash. The family then owes me less.
  const cash = pays('bob', ME, 1400);
  expect(usd(groupNets([dinner, taxi, cash], A, groups))).toEqual({ [F]: 2300, meera: -2300 });
  expect(usd(groupNets([dinner, taxi, cash], F, groups))).toEqual({ me: 4600, [F]: -4600 });
});
it('the table in docs/PLAN-JOINT-GROUPS.md, line by line', () => {
  const steps: [Tx, Record<string, number>, Record<string, number>, number][] = [
    [dinner, { [F]: 4000, [K]: -2000, meera: -2000 }, { me: 6000, [F]: -6000 }, 1000],
    [
      bill({ bob: 900 }, { [F]: 300, [K]: 600 }),
      { [F]: 3700, [K]: -1700, meera: -2000 },
      { me: 6000, [F]: -6000 },
      150,
    ],
    [pays(K, F, 1700), { [F]: 2000, meera: -2000 }, { me: 6000, [F]: -6000 }, 0],
    [pays(F, ME, 6000, F), { [F]: 2000, meera: -2000 }, {}, 0],
    [bill({ meera: 700 }, { me: 700 }), { [F]: 1300, meera: -1300 }, { me: -700, [F]: 700 }, 700],
  ];
  steps.forEach(([t, between, inside, mine], i) => {
    const all = steps.slice(0, i + 1).map(x => x[0]);
    expect([usd(groupNets(all, A, groups)), usd(groupNets(all, F, groups))]).toEqual([between, inside]);
    expect(myExpense(t, { groups })).toBe(mine);
  });
});
it('what one of the family got for themselves, they owe the family', () => {
  const kite = bill({ meera: 700 }, { me: 700 });
  expect(usd(groupNets([kite], A, groups))).toEqual({ meera: 700, [F]: -700 });
  expect(openDebts(kite, groups)).toEqual({ [F]: -700 });
  expect(myExpense(kite, { groups, scope: { who: 'own' } })).toBe(700);
  // Something I paid for another family alone is owed to mine, too.
  const theirs = bill({ me: 500 }, { [K]: 500 });
  expect(usd(groupNets([theirs], A, groups))).toEqual({ [F]: 500, [K]: -500 });
  expect(usd(groupNets([theirs], F, groups))).toEqual({ me: 500, [F]: -500 });
});
it('a family that does not settle up still settles with the others', () => {
  const easy = [{ ...family, joint: { noDebts: true as const } }, goa];
  expect(usd(groupNets([dinner], A, easy))).toEqual({ [F]: 4000, [K]: -2000, meera: -2000 });
  expect(openDebts(dinner, easy)).toEqual({});
  expect(personDebts([dinner], easy)).toEqual({});
});
it('alone with a family: it owes me as one', () => {
  const trip = { ...goa, memberIds: [K, 'bob', 'carla'], sides: { of: { bob: K, carla: K } } },
    b = bill({ me: 900 }, { me: 300, [K]: 600 }),
    c = bill({ carla: 200 }, { me: 100, [K]: 100 });
  expect(openDebts(b, [trip])).toEqual({ [K]: 600 });
  expect(openDebts(c, [trip])).toEqual({ [K]: -100 });
  expect(personBalances([b, c], [trip])).toEqual({ [K]: { USD: 500 } });
});
it('adds up whatever the bills are, and every way of paying settles it', () => {
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n,
    all = [ME, 'ravi', 'meera', 'bob', 'carla', F, K];
  for (let round = 0; round < 150; round++) {
    const txs = Array.from({ length: 1 + rnd(6) }, () => {
      const shares: Record<string, number> = {};
      for (let i = 0; i <= rnd(4); i++) shares[all[rnd(all.length)]] = 1 + rnd(5000);
      const amount = Object.values(shares).reduce((a, b) => a + b, 0),
        first = rnd(amount + 1),
        [p, q] = [all[rnd(all.length)], all[rnd(all.length)]];
      return bill(p === q || !first ? { [q]: amount } : { [p]: first, [q]: amount - first }, shares, { amount });
    }).filter(t => t.amount === Object.values(t.shared!.payers).reduce((a, b) => a + b, 0));
    const sum = (n: Record<string, number>) => Object.values(n).reduce((a, b) => a + b, 0),
      out = usd(groupNets(txs, A, groups)),
      own = usd(groupNets(txs, F, groups));
    expect([sum(out), sum(own)]).toEqual([0, 0]);
    expect(Object.keys(out).every(p => sidesOf(goa).includes(p))).toBe(true);
    expect(Object.keys(own).every(p => [ME, 'ravi', F].includes(p))).toBe(true);
    // One bill by one, I and my family see the same as in the sum.
    expect(txs.reduce((a, t) => a + (openDebts(t, groups)[F] ?? 0), 0)).toBe(own[ME] ?? 0);
    const settled = [
      ...txs,
      ...simplify(out).map(x => pays(x.from, x.to, x.amount)),
      ...simplify(own).map(x => pays(x.from, x.to, x.amount, F)),
    ];
    expect([usd(groupNets(settled, A, groups)), usd(groupNets(settled, F, groups))]).toEqual([{}, {}]);
  }
});
it('the copy for others has each family in one line', () => {
  const d = data({
      groups,
      people: [
        { id: 'meera', name: 'Meera' },
        { id: 'bob', name: 'Bob' },
        { id: K, name: 'Bob’s family', joint: true },
      ],
      transactions: [dinner, bill({ bob: 900 }, { [F]: 300, [K]: 300, meera: 300 }), pays(F, ME, 100, F)],
    }),
    r = tripReport(d, goa, 'Ann', '2026-01-06');
  expect(r.people).toEqual(['Our family', 'Meera', 'Bob’s family']);
  expect(r.parts[0].people.map(p => [p.name, p.paid, p.share, p.balance])).toEqual([
    ['Our family', 6000, 2300, 3700],
    ['Bob’s family', 900, 2300, -1400],
    ['Meera', 0, 2300, -2300],
  ]);
  expect(r.parts[0].pay!.map(p => `${p.from} ${p.to} ${p.amount}`).sort()).toEqual([
    'Bob’s family Our family 1400',
    'Meera Our family 2300',
  ]);
  expect(r.bills).toHaveLength(2);
  expect(tripPage(r)).toContain('Bob’s family pays Our family');
  expect(tripSpent(d.transactions, goa, d.settings).spent).toBe(6900);
});
it('combines two changes, and restores what an older version left out', () => {
  const was: GroupContent = { name: 'Goa', members: ['a', 'b', 'm'], trip: {} },
    mine = { ...was, members: ['a', 'r', F, 'b', 'm'], sides: { of: { a: F, r: F } } },
    theirs = { ...was, members: ['a', 'b', 'c', K, 'm'], sides: { of: { b: K, c: K }, heads: true as const } };
  // Two families join at the same moment.
  expect(mergeGroup(was, mine, theirs)).toMatchObject({
    members: ['a', 'b', 'c', 'm', 'r', F, K].sort(),
    sides: { of: { a: F, r: F, b: K, c: K }, heads: true },
  });
  expect(mergeGroup(was, theirs, mine).sides).toEqual(mergeGroup(was, mine, theirs).sides);
  // One takes a family out while the other changes the name.
  expect(mergeGroup(mine, { ...mine, name: 'Goa 2' }, { ...was, sides: { of: {} } })).toMatchObject({
    name: 'Goa 2',
    members: ['a', 'b', 'm'],
    sides: { of: {} },
  });
  // An older version says nothing about it. Without the family among the members, its people count by themselves.
  expect(mergeGroup(mine, mine, { ...mine, sides: undefined, name: 'Old' }).sides).toEqual(mine.sides);
  expect(mergeGroup(mine, mine, { ...was, name: 'Old' }).sides).toEqual({ of: {} });
});
it('takes in nothing that makes no sense', () => {
  const real = () => true,
    c = (sides: unknown) => ({ name: 'Goa', members: ['a', 'b', F], trip: {}, sides });
  expect(goodGroup(c({ of: { a: F } }), real)).toBe(true);
  for (const bad of [
    null,
    [],
    {},
    { of: [] },
    { of: { a: 5 } },
    { of: { me: F } },
    { of: { a: 'me' } },
    { of: {}, heads: 1 },
  ])
    expect(goodGroup(c(bad), real)).toBe(false);
  // Someone who is not in it, a group that is not in it, and a group inside another.
  expect(tidyGroup(c({ of: { a: F, x: F, b: K }, extra: 1 }) as never).sides).toEqual({ of: { a: F } });
  expect(tidyGroup(c({ of: { a: F, [F]: 'b' } }) as never).sides).toEqual({ of: { [F]: 'b' } });
  // In a backup, "me" is right.
  const kept = (sides: unknown) => clean({ groups: [{ ...goa, sides }] }).tables.groups;
  expect(kept(goa.sides)).toMatchObject([{ sides: goa.sides }]);
  expect(kept({ of: { me: 5 } })).toHaveLength(0);
});
it('says what a friend changed', () => {
  const g = (o: object): never => ({ t: 'group', x: A, c: { name: 'Goa', members: ['a'], ...o } }) as never,
    more = (a: object, b: object) => friendNotice(g(a), g(b), 'Bob', 'a')?.more;
  expect(more({}, { members: ['a', 'b', K], sides: { of: { b: K } } })).toEqual([
    'Who is in it was changed.',
    'Who takes part as one was changed.',
  ]);
  expect(more({ sides: { of: { b: K } } }, { sides: { of: { b: K }, heads: true } })).toEqual([
    'New bills are split by the number of people now.',
  ]);
  expect(more({ sides: { of: { b: K }, heads: true } }, { sides: { of: { b: K } } })).toEqual([
    'New bills are split equally between the names now, and a group counts as one.',
  ]);
  expect(more({ sides: { of: { b: K } } }, { sides: { of: { b: K } } })).toBeUndefined();
});

/* ---------- Two families, through the server ---------- */
let server: Server, ann: Device, ravi: Device, bob: Device, carla: Device;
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
async function befriend(a: Device, b: Device, pid: string, aName: string, bName: string) {
  a.use();
  if (!a.data.people.some(p => p.id === pid)) await a.app.store.put('people', { id: pid, name: bName });
  const link = await a.app.share.invite(pid, `${bName.toLowerCase()}@example.com`, aName);
  b.use();
  await b.app.share.acceptInvite(await b.app.share.readInvite(b.app.share.secretIn(link)!), undefined, bName);
  await settle(a, b);
}
const get = (d: Device, id: string) => d.data.transactions.find(t => t.id === id);
const trip = (d: Device) => d.data.groups.find(g => g.id === A)!;
/** Balances in the activity, with names instead of IDs. */
const nets = (d: Device, g: string) =>
  Object.fromEntries(
    Object.entries(usd(groupNets(d.data.transactions, g, d.data.groups)))
      .map(([p, v]) => [p === ME ? 'me' : [...d.data.groups, ...d.data.people].find(x => x.id === p)!.name, v])
      .sort(),
  );
beforeEach(async () => {
  server = makeServer();
  // One after the other: the tests have one network, which each device takes in turn.
  ann = await person('ann@example.com');
  ravi = await person('ravi@example.com');
  bob = await person('bob@example.com');
  carla = await person('carla@example.com');
});
afterEach(() => {
  vi.unstubAllGlobals();
  totalsAreRight(server);
  filesAreRight(server);
});

it('two families on a trip: each joins as one, all see the same, and nothing of a family gets out', async () => {
  await befriend(ann, ravi, 'r', 'Ann', 'Ravi');
  await befriend(ann, bob, 'b', 'Ann', 'Bob');
  await befriend(bob, carla, 'c', 'Bob', 'Carla');
  // Ann plans the trip with her family and Bob.
  ann.use();
  const home: Group = { id: F, name: 'Our family', memberIds: ['r'], joint: {} };
  await ann.app.store.put(
    'groups',
    home,
    joinAs({ id: A, name: 'Goa', memberIds: ['b'], trip: { currency: 'USD' } }, home),
  );
  await ann.app.store.put('transactions', bill({ [F]: 800 }, { [F]: 800 }, { id: 'food' }, F));
  await settle(ann, ravi, bob);
  expect(sidesOf(trip(bob))).toHaveLength(2);
  expect(
    peopleWith(trip(bob), F)
      .map(p => bob.data.people.find(x => x.id === p)!.name)
      .sort(),
  ).toEqual(['Ann', 'Ravi']);
  // Bob's family has the same name. He joins with it, and Carla gets the trip through him.
  bob.use();
  const theirs: Group = { id: K, name: 'Our family', memberIds: ['c'], joint: {} };
  await bob.app.store.put('groups', theirs, joinAs(trip(bob), theirs));
  await settle(bob, carla, ann, ravi, bob);
  expect(everyoneIn(trip(carla))).toHaveLength(4);
  expect(ann.data.people.find(p => p.id === K)).toMatchObject({ name: 'Our family (Bob’s)', joint: true });
  expect(carla.data.people.find(p => p.id === F)).toMatchObject({ name: 'Our family (Ann’s)', joint: true });

  // Ann pays a dinner for both, Carla a taxi.
  ann.use();
  await ann.app.store.put(
    'transactions',
    bill({ me: 6000 }, { [F]: 3000, [K]: 3000 }, { id: 'dinner', accountId: 'chk' }),
  );
  carla.use();
  await carla.app.store.put('transactions', bill({ me: 1000 }, { [F]: 500, [K]: 500 }, { id: 'taxi' }));
  await settle(ann, ravi, bob, carla);
  expect([ann, ravi].map(d => nets(d, A))).toEqual(Array(2).fill({ 'Our family': 2500, 'Our family (Bob’s)': -2500 }));
  expect([bob, carla].map(d => nets(d, A))).toEqual(Array(2).fill({ 'Our family': -2500, 'Our family (Ann’s)': 2500 }));
  // Inside each family it is another sum, and only its own people have the group.
  expect([nets(ann, F), nets(ravi, F)]).toEqual([
    { me: 6000, 'Our family': -6000 },
    { Ann: 6000, 'Our family': -6000 },
  ]);
  expect([nets(bob, K), nets(carla, K)]).toEqual([
    { Carla: 1000, 'Our family': -1000 },
    { me: 1000, 'Our family': -1000 },
  ]);
  expect([bob, carla].flatMap(d => d.data.groups.map(g => g.id)).sort()).toEqual([K, A, K, A].sort());
  expect([get(bob, 'food'), get(carla, 'food'), get(ravi, 'food')?.id]).toEqual([undefined, undefined, 'food']);
  expect([ann, ravi, bob, carla].map(d => myExpense(get(d, 'dinner')!, d.data))).toEqual([1500, 1500, 1500, 1500]);

  // Bob's family pays Ann's. The family settles with Ann, which is nobody else's business.
  bob.use();
  await bob.app.store.put('transactions', { ...pays(K, F, 2500), id: 'paid' });
  await settle(bob, ann);
  ann.use();
  await ann.app.store.put('transactions', { ...pays(F, ME, 6000, F), id: 'inside' });
  await settle(ann, ravi, bob, carla);
  expect([ann, ravi, bob, carla].map(d => nets(d, A))).toEqual([{}, {}, {}, {}]);
  expect([nets(ann, F), nets(ravi, F)]).toEqual([{}, {}]);
  expect([get(bob, 'inside'), get(carla, 'inside')]).toEqual([undefined, undefined]);
  // It is at rest: another look sends nothing.
  const rows = () => server.sql.prepare('SELECT count(*) AS n, max(r) AS r FROM shared').get(),
    before = rows();
  await settle(ann, ravi, bob, carla);
  expect(rows()).toEqual(before);
});
it('an older version leaves it out, and it comes back', async () => {
  await befriend(ann, bob, 'b', 'Ann', 'Bob');
  ann.use();
  const home: Group = { id: F, name: 'Our family', memberIds: ['r'], joint: {} };
  await ann.app.store.put('people', { id: 'r', name: 'Ravi' });
  await ann.app.store.put('groups', home, joinAs({ id: A, name: 'Goa', memberIds: ['b'], trip: {} }, home));
  await ann.app.store.put('transactions', bill({ me: 600 }, { [F]: 300, b: 300 }, { id: 'x' }));
  await settle(ann, bob);
  const seen = { 'Our family': 300, me: -300 };
  expect(nets(bob, A)).toEqual(seen);
  // What an older version has kept of it, before the update.
  bob.use();
  await bob.app.store.change(w => {
    const { sides: _, ...g } = w.get('groups', A)!,
      m = w.all('mirror').find(x => x.t === 'group')!,
      { sides: __, ...c } = m.c as GroupContent;
    w.put('groups', g);
    w.put('mirror', { ...m, c });
    w.remove('device', 'reads');
  }, 'sync');
  expect(nets(bob, A)).not.toEqual(seen);
  await settle(bob);
  expect(nets(bob, A)).toEqual(seen);
  // It changes the name, and says nothing of who takes part as one.
  bob.use();
  await bob.app.store.change(w => {
    const { sides: _, ...g } = w.get('groups', A)!,
      { sides: __, ...was } = w.all('mirror').find(x => x.t === 'group')!.c as GroupContent;
    w.put('groups', { ...g, name: 'Goa 2', share: { ...g.share!, was } });
  });
  await settle(bob, ann, bob);
  expect([trip(ann), trip(bob)].map(g => [g.name, Object.values(g.sides!.of)])).toEqual([
    ['Goa 2', [F, F]],
    ['Goa 2', [F, F]],
  ]);
  // Ravi starts with ExFin. He gets the trip, in Ann's family as before.
  await befriend(ann, ravi, 'r', 'Ann', 'Ravi');
  await settle(ann, ravi, bob);
  expect(sideOf(trip(ravi), ME)).toBe(F);
  expect([nets(ann, A), nets(ravi, A), nets(bob, A)]).toEqual([
    { Bob: -300, 'Our family': 300 },
    { Bob: -300, 'Our family': 300 },
    seen,
  ]);
  expect(Object.keys(trip(bob).sides!.of)).toHaveLength(2);
});
it.each([3, 11, 29])(
  'four people of two families do as they like, also offline, and all see the same (%i)',
  async start => {
    let seed = start;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n,
      any = <T>(list: T[]) => list[rnd(list.length)];
    await befriend(ann, ravi, 'r', 'Ann', 'Ravi');
    await befriend(ann, bob, 'b', 'Ann', 'Bob');
    await befriend(bob, carla, 'c', 'Bob', 'Carla');
    ann.use();
    await ann.app.store.put(
      'groups',
      { id: F, name: 'Family A', memberIds: ['r'], joint: {} },
      { id: A, name: 'Goa', memberIds: ['b'], trip: {} },
    );
    bob.use();
    await bob.app.store.put('groups', { id: K, name: 'Family K', memberIds: ['c'], joint: {} });
    await settle(ann, bob, carla, ravi, ann);
    const all = [ann, ravi, bob, carla],
      names = new Map([
        [ann, 'Ann'],
        [ravi, 'Ravi'],
        [bob, 'Bob'],
        [carla, 'Carla'],
      ]),
      /** Balances in a group, with names that are the same on every device. */
      same = (d: Device, g: string): Record<string, number> =>
        Object.fromEntries(
          Object.entries(usd(groupNets(d.data.transactions, g, d.data.groups)))
            .map(([p, v]) => [
              p === ME ? names.get(d)! : p === F || p === K ? p : d.data.people.find(x => x.id === p)!.name,
              v,
            ])
            .sort(),
        );
    let n = 0;
    for (let i = 0; i < 40; i++) {
      const d = any(all.filter(x => x.data.groups.some(g => g.id === A))),
        g = d.data.groups.find(x => x.id === A)!,
        mine = d.data.groups.find(x => x.joint),
        bills = d.data.transactions.filter(t => t.shared?.groupId === A);
      d.use();
      const what = rnd(10);
      if (what < 5) {
        const parties = [...new Set([...sidesOf(g), ...(rnd(3) ? [] : everyoneIn(g))])],
          shares = Object.fromEntries(parties.filter(() => rnd(4)).map(p => [p, 1 + rnd(900)]));
        if (!Object.keys(shares).length) shares[ME] = 500;
        const amount = Object.values(shares).reduce((a, b) => a + b, 0);
        await d.app.store.put('transactions', { ...bill({ [any(parties)]: amount }, shares), id: `t${n++}` });
      } else if (what === 5 && bills.length) await d.app.store.remove('transactions', any(bills).id);
      else if (what === 6 && bills.length) {
        const t = any(bills);
        await d.app.store.put('transactions', { ...t, description: `Changed ${i}` });
      } else if (what === 7 && mine) {
        if (!g.memberIds.includes(mine.id)) await d.app.store.put('groups', joinAs(g, mine as JointGroup));
        else if (!bills.some(t => mine.id in t.shared!.shares || mine.id in t.shared!.payers))
          await d.app.store.put('groups', leaveAs(g, mine.id, g.memberIds));
      } else if (what === 8)
        await d.app.store.put('groups', {
          ...g,
          sides: { of: g.sides?.of ?? {}, ...(rnd(2) && { heads: true as const }) },
        });
      else await settle(...all.filter(() => rnd(2)));
    }
    await settle(...all, ...all);
    const inside = all.filter(d => d.data.groups.some(g => g.id === A));
    expect(inside.length).toBeGreaterThan(1);
    const [first, ...rest] = inside.map(d => same(d, A));
    for (const x of rest) expect(x).toEqual(first);
    expect(Object.values(first).reduce((a, b) => a + b, 0)).toBe(0);
    expect(new Set(inside.map(d => JSON.stringify([trip(d).sides?.heads, sidesOf(trip(d)).length]))).size).toBe(1);
    for (const [g, ds] of [
      [F, [ann, ravi]],
      [K, [bob, carla]],
    ] as const) {
      const [x, y] = ds.filter(d => inside.includes(d)).map(d => same(d, g));
      if (y) expect(y).toEqual(x);
    }
  },
);
