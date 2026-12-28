import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { upcoming } from '../mcp/tools';
import { newSecret, toWords } from '../src/crypto/words';
import { clean, realDate } from '../src/data/check';
import { addDays, today } from '../src/lib/dates';
import { addedByAny, jointly, repeatsIn, type JointGroup } from '../src/lib/joint';
import { friendNotice } from '../src/lib/notices';
import { alerts, dueDates, forecast, nextDate, occurrenceOf, periodIncome, recurringTx } from '../src/lib/planning';
import { reminders, wakes } from '../src/lib/reminders';
import { repeatingCosts } from '../src/lib/reports';
import {
  goodRepeat,
  mergeRepeat,
  repeatIn,
  repeatOut,
  same,
  sameRepeat,
  tidyRepeat,
  type RepeatContent,
} from '../src/lib/sharing';
import type { Account, Data, Recurring, Scope, Tx } from '../src/lib/types';
import { filesAreRight, makeDevice, makeServer, totalsAreRight, type Device, type Server } from './server';
import { balances, data, tx } from './helpers';

const G = '7c1f0f6e-1111-4222-8333-444455556666',
  J = 'joint-bank',
  NOW = today(),
  day = (n: number) => addDays(NOW, n),
  family: JointGroup = { id: G, name: 'Our family', memberIds: ['ravi'], joint: {} },
  bank: Account = {
    id: J,
    name: 'Home account',
    type: 'checking',
    currency: 'USD',
    openingBalance: 100000,
    order: 2,
    groupId: G,
  };
type Template = Recurring['template'];
const same3 = (s: string) => s.replace(/\s+/g, ' ');
/** A repeating payment as a page saves it: sorted out like every change. */
const repeat = (t: Partial<Tx>, o: Partial<Recurring> = {}, d: Data = home()): Recurring => {
    const { id: _, date: __, createdAt: ___, ...template } = tx({ description: 'Rent', ...t });
    return {
      id: 'rent',
      template: jointly(template as Template, d),
      freq: 'month',
      startDate: day(3),
      autoAdd: true,
      ...o,
    };
  },
  home = (recurring: Recurring[] = [], o: Partial<Data> = {}): Data =>
    data({ groups: [family], accounts: [...data().accounts, bank], recurring, ...o }),
  split = (payers: Record<string, number>, shares: Record<string, number>, groupId: string | null = G) => ({
    type: 'shared' as const,
    amount: Object.values(payers).reduce((a, b) => a + b, 0),
    shared: { payers, shares, mode: 'exact' as const, groupId: groupId ?? undefined },
  });
/** Names as they are sent: with account IDs. */
const out = (id: string) => ({ me: 'u-ann', ravi: 'u-bob' })[id] ?? id,
  toBob = (id: string) => ({ 'u-ann': 'ann', 'u-bob': 'me' })[id] ?? id,
  toAnn = (id: string) => ({ 'u-ann': 'me', 'u-bob': 'ravi' })[id] ?? id;

/* ---------- Whose it is, and what it counts ---------- */
it('belongs to the group when all of it stays in the group', () => {
  const groups = [family],
    whose = (t: Partial<Tx>) => repeatsIn(repeat(t), groups)?.id;
  expect(whose({ accountId: J })).toBe(G);
  expect(whose({ type: 'income', accountId: J })).toBe(G);
  expect(whose({ type: 'transfer', toAmount: 100, accountId: 'chk', toAccountId: J })).toBe(G);
  expect(whose(split({ me: 90 }, { [G]: 90 }))).toBe(G);
  // My own, and a bill with someone from outside: only my ExFin adds that one.
  expect(whose({ accountId: 'chk' })).toBeUndefined();
  expect(whose(split({ [G]: 90 }, { [G]: 60, meera: 30 }, null))).toBeUndefined();
  // A simple group has none.
  expect(repeatsIn(repeat(split({ me: 90 }, { me: 45, ravi: 45 })), [{ ...family, joint: undefined }])).toBeUndefined();
  // Only once others can see it, a device has to ask them first.
  expect(addedByAny(repeat({ accountId: J }), groups)).toBe(false);
  expect(addedByAny(repeat({ accountId: J }), [{ ...family, share: { s: 's1', r: 1 } }])).toBe(true);
  expect(addedByAny(repeat({ accountId: J }), [{ ...family, share: { s: '', r: 0 } }])).toBe(false);
});
it('is in what repeats, in the forecast and in what is expected, with my part of it', () => {
  const d = home([
      repeat({ amount: 32000, accountId: J }),
      repeat({ amount: 1000, accountId: 'chk', description: 'Gym' }, { id: 'gym' }),
      repeat({ type: 'income', amount: 8000, accountId: J, description: 'Interest' }, { id: 'interest' }),
    ]),
    month = (who: Scope['who']) => repeatingCosts({ ...d, scope: { who } }, 'month', NOW).total;
  expect([month('mine'), month('own'), month('group')]).toEqual([17000, 1000, 32000]);
  const f = forecast(d, 5, NOW),
    at = (what: string) => f.events.find(e => e.label === what)!.amount;
  expect([at('Rent'), at('Gym'), at('Interest')]).toEqual([-16000, -1000, 4000]);
  // The whole of it leaves the joint account.
  expect(forecast({ ...d, accounts: [{ ...bank, openingBalance: 5000 }] }, 5, NOW).warnings).toMatchObject([
    { accountId: J, date: day(3) },
  ]);
  expect(periodIncome(d, { from: NOW, to: day(5) }, NOW).expected).toBe(4000);
  expect(upcoming(d, 5, NOW).repeating).toMatchObject([
    { what: 'Rent', amount: 320, joint_group: 'Our family' },
    { what: 'Gym', amount: 10 },
    { what: 'Interest' },
  ]);
  expect(upcoming(d, 5, NOW).repeating[1]).not.toHaveProperty('joint_group');
});
it('reminds with the name of the group, and does not call for me where ExFin adds it', () => {
  const at9 = new Date(`${day(2)}T09:30:00`).getTime(),
    shared: JointGroup = { ...family, share: { s: 's1', r: 1 } },
    due = repeat({ accountId: J }, { startDate: day(-1) }),
    said = (r: Recurring, g = shared) =>
      alerts(home([r], { groups: [g] }), String, []).filter(a => a.text.includes('repeating'));
  expect(reminders(home([repeat({ amount: 3200000, accountId: J })]), at9).map(x => same3(x.text))).toEqual([
    'Our family: Rent is due tomorrow: $32,000.00.',
  ]);
  expect(wakes(home([repeat({ accountId: J })]), at9 - 864e5)).toHaveLength(2);
  expect(said(due)).toEqual([]);
  // It asks me where nobody else can add it, or where nobody wants it added by itself.
  expect(said(due, family)).toHaveLength(1);
  expect(said({ ...due, autoAdd: false })).toHaveLength(1);
});
it('knows which payment a transaction is one of', () => {
  const r = repeat({ accountId: J }, { id: '7c1f0f6e-1111-4222-8333-444455556667' });
  expect(occurrenceOf(recurringTx(r, '2026-05-01').id)).toEqual({ id: r.id, date: '2026-05-01' });
  for (const id of ['x', 'rec-', 'rec-a', '2026-05-01', r.id]) expect(occurrenceOf(id)).toBeUndefined();
});

/* ---------- What the others get ---------- */
const mine: [string, Recurring][] = [
  [
    'rent from the joint account',
    repeat({ amount: 32000, accountId: J, memo: 'secret', tags: ['food'], url: 'https://secret.example' }),
  ],
  ['an income of the group', repeat({ type: 'income', amount: 500, accountId: J, memo: 'secret' })],
  [
    'money I put in',
    repeat({ type: 'transfer', amount: 700, toAmount: 700, accountId: 'chk', toAccountId: J, tags: ['fun'] }),
  ],
  [
    'money I take out',
    repeat({ type: 'transfer', amount: 700, toAmount: 700, accountId: J, toAccountId: 'sav', memo: 'secret' }),
  ],
  [
    'a bill I pay from my own account',
    repeat({ ...split({ me: 900 }, { [G]: 900 }), accountId: 'chk', tags: ['fun', 'food'], memo: 'secret' }),
  ],
  ['paying the group back', repeat({ ...split({ me: 50 }, { [G]: 50 }), type: 'settlement', accountId: 'chk' })],
];
it.each(mine)('%s: the others see all but my side of it, and it comes back the same', (_, r) => {
  const c = JSON.parse(JSON.stringify(repeatOut(r, out))) as RepeatContent;
  expect(goodRepeat(c, realDate, G)).toBe(true);
  expect(same(tidyRepeat(c), c)).toBe(true);
  expect(JSON.stringify(c)).not.toMatch(/secret|"chk"|"sav"|food|fun|"me"/);
  // To Bob, whose account it is not, and back from him with nothing of mine lost.
  const his = repeatIn(undefined, r.id, c, toBob, G, [bank]);
  expect(his).toMatchObject({ id: 'rent', freq: 'month', startDate: r.startDate, autoAdd: true });
  expect(his.template.tags).toEqual([]);
  const back = repeatOut(his, id => ({ me: 'u-bob', ann: 'u-ann' })[id] ?? id);
  expect(same(back, c)).toBe(true);
  expect(same(repeatIn(r, r.id, back, toAnn, G, [...data().accounts, bank]), r)).toBe(true);
  // What comes from it is right for both of them, and the same.
  const bobs = home([], { groups: [{ ...family, memberIds: ['ann'] }] });
  expect(same(repeatOut({ ...his, template: jointly(his.template, bobs) }, toAnnOut), c)).toBe(true);
});
const toAnnOut = (id: string) => ({ me: 'u-bob', ann: 'u-ann' })[id] ?? id;
it('asks once for my account when someone else says that I pay', () => {
  const his = repeat({ ...split({ ravi: 900 }, { [G]: 900 }) }),
    c = repeatOut(his, out),
    got = repeatIn(undefined, 'rent', c, toBob, G, [bank, ...data().accounts]);
  expect(got.template).toMatchObject({ check: 'account', shared: { payers: { me: 900 } } });
  expect(recurringTx(got, NOW).check).toBe('account');
  // I have chosen one. A later change of theirs does not ask again.
  const { check: _, ...template } = got.template,
    set: Recurring = { ...got, template: { ...template, accountId: 'chk' } },
    next = repeatIn(set, 'rent', { ...c, bill: { ...c.bill, description: 'Flat' } }, toBob, G, data().accounts);
  expect(next.template).toMatchObject({ accountId: 'chk', description: 'Flat' });
  expect(next.template.check).toBeUndefined();
});
it('keeps both changes, and the later day that was added', () => {
  const was = repeatOut(repeat({ amount: 100, accountId: J }), out),
    amount = { ...was, bill: { ...was.bill, amount: 200, payers: { [G]: 200 }, shares: { [G]: 200 } } },
    done = (d?: string, c = was) => ({ ...c, doneThrough: d });
  expect(mergeRepeat(was, amount, { ...was, freq: 'week', until: day(90) })).toEqual({
    ...amount,
    freq: 'week',
    until: day(90),
  });
  // Someone's ExFin added one while I changed the amount.
  expect(mergeRepeat(was, amount, done(day(3)))).toEqual(done(day(3), amount));
  expect(mergeRepeat(was, done(day(3)), amount)).toEqual(done(day(3), amount));
  expect(mergeRepeat(was, done(day(3)), done(day(9))).doneThrough).toBe(day(9));
  expect(mergeRepeat(was, done(day(9)), done(day(3))).doneThrough).toBe(day(9));
  // It begins again on a later day: what was added before does not count any more.
  expect(mergeRepeat(done(day(3)), done(undefined), done(day(3))).doneThrough).toBeUndefined();
  // Both changed the amount: the first saved stands.
  const other = { ...was, bill: { ...was.bill, amount: 300, payers: { [G]: 300 }, shares: { [G]: 300 } } };
  expect(mergeRepeat(was, amount, other).bill.amount).toBe(300);
  expect([sameRepeat(was, done(day(3))), sameRepeat(was, amount)]).toEqual([true, false]);
});
it('takes only repeating payments that make sense', () => {
  const c = repeatOut(repeat({ amount: 100, accountId: J }), out),
    good = (o: object) => goodRepeat({ ...c, ...o }, realDate, G);
  expect(good({})).toBe(true);
  expect(good({ until: day(30), doneThrough: day(3), freq: '6month' })).toBe(true);
  for (const bad of [
    { freq: 'often' },
    { freq: undefined },
    { autoAdd: 1 },
    { until: 'later' },
    { doneThrough: '2026-02-30' },
    { bill: undefined },
    { bill: { ...c.bill, amount: 5 } },
    { bill: { ...c.bill, date: 'x' } },
    // It would fill everyone's list: due each day for years.
    { freq: 'day', bill: { ...c.bill, date: '1990-01-01' } },
  ])
    expect(good(bad)).toBe(false);
  expect(good({ freq: 'day', bill: { ...c.bill, date: '1990-01-01' }, doneThrough: day(-2) })).toBe(true);
  for (const v of [null, 'x', [], {}]) expect(goodRepeat(v, realDate, G)).toBe(false);
  // Money through a joint account is only right in its own group.
  const inc = repeatOut(repeat({ type: 'income', accountId: J }), out);
  expect(goodRepeat(inc, realDate, G)).toBe(true);
  expect(goodRepeat(inc, realDate, 'another')).toBe(false);
  // Nothing that ExFin does not know is kept.
  expect(tidyRepeat({ ...c, more: 1, bill: { ...c.bill, more: 1 } } as RepeatContent)).toEqual(tidyRepeat(c));
  // And from a file.
  const r = repeat({ accountId: J });
  expect(clean({ recurring: [r, { ...r, freq: 'x' }] })).toMatchObject({ tables: { recurring: [r] }, skipped: 1 });
});
it('says what someone did to it, and nothing when ExFin only added one', () => {
  const c = repeatOut(repeat({ amount: 3200000, accountId: J }), out),
    say = (a: RepeatContent | undefined, b: RepeatContent, gone?: boolean) =>
      friendNotice(
        a && { t: 'repeat', x: 'rent', c: a },
        { t: 'repeat', x: 'rent', c: b, gone },
        'Ravi',
        'u-ann',
        [family],
        [bank],
      );
  expect(say(undefined, c)).toMatchObject({
    text: 'Ravi added a repeating payment: Rent, $32,000.00 every month.',
    to: 'recurring',
  });
  expect(say(undefined, c)!.more![1]).toBe('$32,000.00 of it is for Our family. Your part is $16,000.00.');
  expect(say(c, { ...c, doneThrough: day(3) })).toBeUndefined();
  const now = {
    ...c,
    freq: '2week' as const,
    until: '2027-01-31',
    autoAdd: false,
    bill: { ...c.bill, date: '2027-01-05', description: 'Flat' },
  };
  expect(say(c, now)).toMatchObject({ text: 'Ravi changed the repeating payment Flat.' });
  expect(say(c, now)!.more).toEqual([
    'Description: Rent → Flat',
    expect.stringMatching(/^First date: /),
    'How often: every month → every 2 weeks',
    expect.stringMatching(/^Until: none → /),
    'ExFin asks before it adds it now.',
  ]);
  expect(say(c, c, true)).toMatchObject({ text: 'Ravi stopped the repeating payment Rent.' });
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
  the = (d: Device, id = 'rent') => d.data.recurring.find(r => r.id === id),
  bal = (d: Device, id = J) => balances(d.data)[id],
  of = (n: number, id = 'rent') => `rec-${id}-${day(n)}`,
  added = (d: Device) => d.data.transactions.map(t => t.id).sort(),
  save = async (d: Device, ...r: Recurring[]) => (d.use(), d.app.store.put('recurring', ...r)),
  edit = async (d: Device, t: Partial<Template>, o: Partial<Recurring> = {}) => {
    const r = the(d)!;
    await save(d, { ...r, ...o, template: { ...r.template, ...t } });
  },
  stop = async (d: Device, id = 'rent') => (d.use(), d.app.store.remove('recurring', id)),
  /** What ExFin does after it has asked for news, without having asked. */
  post = async (d: Device) => (d.use(), d.app.actions.postDue(true)),
  rows = () => server.sql.prepare('SELECT count(*) AS n, max(r) AS r FROM shared').get();
/** Paid by the joint account, each day from yesterday. */
const daily = (o: Partial<Recurring> = {}, t: Partial<Tx> = {}) =>
  repeat({ amount: 1000, accountId: J, ...t }, { freq: 'day', startDate: day(-1), ...o });
/** An amount, as everyone in the group has it. */
const amounts = (n: number): Partial<Template> => ({
  amount: n,
  shared: { payers: { [G]: n }, shares: { [G]: n }, mode: 'equal', groupId: G, accounts: { [G]: J } },
});
async function household(joint: object | undefined = {}) {
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob');
  ann.use();
  await ann.app.store.put('groups', { id: G, name: 'Our family', memberIds: ['b'], joint });
  if (joint) await ann.app.store.put('accounts', bank);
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

it('is the same for both, and each payment is added once, by whichever device asks first', async () => {
  await household();
  await befriend(ann, cat, 'c', 'cat@example.com', 'Ann', 'Cat');
  await save(ann, daily({}, { memo: 'secret', tags: ['food'] }));
  // Without having asked what the others did, nothing is added.
  ann.use();
  expect(await ann.app.actions.postDue()).toBe(false);
  expect(added(ann)).toEqual([]);
  await bob.sync();
  await ann.sync();
  const both = [of(-1), of(0)];
  expect(added(ann)).toEqual(both);
  await settle(ann, bob, cat);
  expect([added(ann), added(bob), added(cat)]).toEqual([both, both, []]);
  expect([bal(ann), bal(bob)]).toEqual([98000, 98000]);
  expect([the(ann)!.doneThrough, the(bob)!.doneThrough]).toEqual([NOW, NOW]);
  expect(get(bob, of(0))).toMatchObject({ recurringId: 'rent', tags: [], description: 'Rent' });
  expect(get(bob, of(0))!.memo).toBeUndefined();
  expect(get(ann, of(0))).toMatchObject({ memo: 'secret', tags: ['food'] });
  expect(cat.data.recurring).toEqual([]);
  expect(server.sent.join('\n')).not.toMatch(/Rent|secret/);
  // Nothing is sent again.
  const before = rows();
  await settle(ann, bob, cat);
  expect(rows()).toEqual(before);
  // Bob's is the first device the next time, and his phone needs no account of Ann's for it.
  await edit(ann, {}, { startDate: day(-3), doneThrough: day(-2) });
  await ann.sync();
  expect(added(ann)).toEqual(both);
});
it('two devices that add the same one at the same moment end with one', async () => {
  await household();
  await save(ann, daily());
  // Bob knows of it, and nothing has been added yet.
  await ann.app.store.update('recurring', 'rent', { autoAdd: false });
  await settle(ann, bob);
  expect(added(bob)).toEqual([]);
  await edit(ann, {}, { autoAdd: true });
  await ann.app.share.shareBills();
  bob.use();
  await bob.app.share.shareBills();
  expect([await post(ann), await post(bob)]).toEqual([true, true]);
  expect([added(ann).length, added(bob).length]).toEqual([2, 2]);
  await settle(bob, ann);
  expect([added(ann), added(bob)]).toEqual([
    [of(-1), of(0)],
    [of(-1), of(0)],
  ]);
  expect([bal(ann), bal(bob)]).toEqual([98000, 98000]);
  for (const d of [ann, bob]) expect(d.data.transactions.filter(t => !t.share?.s || t.share.was)).toEqual([]);
});
it('my account and my tags are in it, whoever’s device adds it', async () => {
  await household();
  await save(
    ann,
    daily(
      { startDate: day(0) },
      {
        ...split({ me: 1000 }, { [G]: 1000 }),
        accountId: 'chk',
        tags: ['food'],
        memo: 'secret',
      },
    ),
  );
  ann.use();
  await ann.app.share.shareBills();
  await bob.sync(); // Bob's device adds it
  expect(added(bob)).toEqual([of(0)]);
  expect(added(ann)).toEqual([]);
  expect(get(bob, of(0))!.accountId).toBeUndefined();
  await ann.sync();
  expect(get(ann, of(0))).toMatchObject({ accountId: 'chk', tags: ['food'], memo: 'secret', recurringId: 'rent' });
  expect(get(ann, of(0))!.check).toBeUndefined();
  expect(bal(ann, 'chk')).toBe(99000);
  // Bob says that Ann pays another one. Ann is asked for the account until she has chosen it in the repeating payment.
  const annForBob = bob.data.people[0].id;
  await save(
    bob,
    repeat(split({ [annForBob]: 500 }, { [G]: 500 }), { id: 'net', freq: 'day', startDate: day(0), autoAdd: false }),
  );
  await settle(bob, ann);
  expect(the(ann, 'net')!.template.check).toBe('account');
  bob.use();
  await bob.app.actions.postOccurrence('net', day(0), true);
  await settle(bob, ann);
  expect(get(ann, of(0, 'net'))!.check).toBe('account');
});
it('one changes it while the other’s device adds one: both count', async () => {
  await household();
  await save(ann, daily({ doneThrough: day(-1) }));
  ann.use();
  await ann.app.share.shareBills();
  bob.use();
  await bob.app.share.shareBills();
  await edit(ann, amounts(2500));
  await post(bob);
  await bob.app.share.shareBills();
  await settle(ann, bob);
  for (const d of [ann, bob]) {
    expect(the(d)).toMatchObject({ doneThrough: NOW, template: { amount: 2500 } });
    // Added before Bob could know of the new amount.
    expect(d.data.transactions.map(t => t.amount)).toEqual([1000]);
  }
  // A form that was open meanwhile: only what was changed in it counts.
  const open = the(ann)!,
    share = { ...open.share!, was: repeatOut(open, id => (id === 'me' ? ann.data.device.user : id)) };
  await edit(bob, {}, { freq: 'week' });
  await settle(bob, ann);
  await save(ann, { ...open, template: { ...open.template, description: 'Flat' }, share });
  await settle(ann, bob);
  for (const d of [ann, bob])
    expect(the(d)).toMatchObject({ freq: 'week', doneThrough: NOW, template: { description: 'Flat', amount: 2500 } });
});
it('stops for both, also while the other’s device adds one, but not while the other changes it', async () => {
  await household();
  await save(ann, daily({ doneThrough: day(-1) }));
  const first = async () => {
    ann.use();
    await ann.app.share.shareBills();
    bob.use();
    await bob.app.share.shareBills();
  };
  await first();
  // Bob's device adds one before it hears that it was stopped.
  await stop(ann);
  await post(bob);
  await bob.app.share.shareBills();
  await settle(ann, bob);
  expect([the(ann), the(bob)]).toEqual([undefined, undefined]);
  expect([added(ann), added(bob)]).toEqual([[of(0)], [of(0)]]);
  expect(ann.app.store.records('gone')).toEqual([]);
  // The other way round: it is stopped on the server before Bob's device has sent what it added.
  await save(ann, daily({ id: 'gas', doneThrough: day(-1) }));
  await first();
  await post(bob);
  await stop(ann, 'gas');
  await ann.app.share.shareBills();
  await settle(bob, ann);
  expect([the(ann, 'gas'), the(bob, 'gas')]).toEqual([undefined, undefined]);
  // Someone changed it at the same time: then it is still wanted.
  for (const [a, b] of [
    [ann, bob],
    [bob, ann],
  ]) {
    await save(ann, daily({ doneThrough: NOW }));
    await settle(ann, bob);
    await stop(a);
    await edit(b, amounts(700));
    await settle(ann, bob);
    for (const d of [ann, bob]) expect(the(d)!.template.amount).toBe(700);
    await stop(a);
    await settle(a, b);
    expect([the(ann), the(bob)]).toEqual([undefined, undefined]);
  }
});
it('one that was deleted or skipped does not come back', async () => {
  await household();
  await save(ann, daily({ autoAdd: false }));
  await settle(ann, bob);
  ann.use();
  await ann.app.actions.postOccurrence('rent', day(-1), true);
  await ann.sync();
  await ann.app.store.remove('transactions', of(-1));
  await ann.app.actions.postOccurrence('rent', day(0), false);
  await ann.sync();
  // Bob has not heard of any of it, and adds the first one by hand.
  bob.use();
  await bob.app.actions.postOccurrence('rent', day(-1), true);
  expect(added(bob)).toEqual([of(-1)]);
  await settle(bob, ann);
  expect([added(ann), added(bob)]).toEqual([[], []]);
  expect([dueDates(the(ann)!), dueDates(the(bob)!)]).toEqual([[], []]);
  // And what someone changed in one of them stays, when mine would be added after it.
  await save(ann, daily({ id: 'gas', startDate: day(0) }));
  await ann.sync();
  await ann.app.store.update('transactions', of(0, 'gas'), { description: 'Gas and water' });
  await settle(ann, bob);
  bob.use();
  await bob.app.store.change(w => w.update('recurring', 'gas', { doneThrough: undefined }));
  await settle(bob, ann);
  for (const d of [ann, bob]) expect(get(d, of(0, 'gas'))!.description).toBe('Gas and water');
});
it('works alone, comes along when the others join, and when a simple group becomes a joint one', async () => {
  ann.use();
  await ann.app.store.put('people', { id: 'b', name: 'Bob' });
  await ann.app.store.put('groups', { id: G, name: 'Our family', memberIds: ['b'] });
  // Mine, for a simple group.
  await save(ann, daily({ startDate: day(0) }, { ...split({ me: 1000 }, { me: 500, b: 500 }), accountId: 'chk' }));
  expect(await ann.app.actions.postDue()).toBe(true);
  expect(added(ann)).toEqual([of(0)]);
  await befriend(ann, bob, 'b', 'bob@example.com', 'Ann', 'Bob');
  expect([added(bob), bob.data.recurring]).toEqual([[of(0)], []]);
  // In a simple group nothing says that it repeats.
  expect(get(bob, of(0))!.recurringId).toBeUndefined();
  ann.use();
  await ann.app.store.update('groups', G, { joint: {} });
  await settle(ann, bob);
  expect(the(bob)).toMatchObject({ freq: 'day', doneThrough: NOW });
  expect(Object.keys(the(bob)!.template.shared!.payers)).toEqual([bob.data.people[0].id]);
  // It is mine alone again: it stops for Bob, and goes on for me.
  await save(ann, { ...the(ann)!, template: { ...the(ann)!.template, type: 'expense', shared: undefined } });
  await settle(ann, bob);
  expect([the(bob), the(ann)!.share]).toEqual([undefined, undefined]);
  expect(the(ann)!.template).toMatchObject({ type: 'expense', accountId: 'chk' });
  // And then the group's once more.
  await edit(ann, split({ me: 1000 }, { [G]: 1000 }));
  await settle(ann, bob);
  for (const d of [ann, bob]) expect(the(d)!.template.shared!.shares).toEqual({ [G]: 1000 });
  expect(the(ann)!.template.accountId).toBe('chk');
});
it('one that I take out of the group while the other changes it is mine alone', async () => {
  await household();
  await save(ann, daily({ doneThrough: day(-1), autoAdd: false }));
  await settle(ann, bob);
  await save(ann, { ...the(ann)!, template: { ...repeat({ amount: 1000, accountId: 'chk' }).template } });
  await edit(bob, amounts(700));
  await settle(ann, bob);
  expect([the(bob), the(ann)!.share]).toEqual([undefined, undefined]);
  expect(the(ann)!.template).toMatchObject({ type: 'expense', amount: 1000, accountId: 'chk' });
});
it('one with someone from outside stays mine, and nobody can take over what is mine', async () => {
  await household();
  await befriend(ann, cat, 'c', 'cat@example.com', 'Ann', 'Cat');
  await save(ann, daily({ startDate: day(0) }, split({ [G]: 90 }, { [G]: 60, c: 30 }, null)));
  ann.use();
  expect(await ann.app.actions.postDue()).toBe(true);
  await settle(ann, bob, cat);
  expect([added(ann), added(bob), added(cat)]).toEqual([[of(0)], [of(0)], [of(0)]]);
  expect([bob.data.recurring, cat.data.recurring, the(ann)!.share]).toEqual([[], [], undefined]);
  // Bob sends one with the ID of a payment of mine alone.
  await save(ann, repeat({ accountId: 'chk', description: 'Gym' }, { id: 'gym' }));
  await save(bob, repeat({ accountId: J, description: 'Trick' }, { id: 'gym' }));
  await settle(bob, ann);
  expect(the(ann, 'gym')!.template).toMatchObject({ description: 'Gym', accountId: 'chk' });
});
it('a deleted account takes along what went only through it', async () => {
  await household();
  await save(
    ann,
    repeat({ accountId: J }),
    repeat({ type: 'income', accountId: J }, { id: 'interest' }),
    repeat({ type: 'transfer', toAmount: 100, accountId: 'chk', toAccountId: J }, { id: 'in' }),
  );
  await settle(ann, bob);
  expect(bob.data.recurring).toHaveLength(3);
  const drop = async (d: Device) => {
    d.use();
    await d.app.store.change(w => {
      d.app.actions.dropFromRepeats(w, { id: J, groupId: G });
      w.remove('accounts', J);
    });
  };
  await drop(bob);
  await settle(bob, ann);
  for (const d of [ann, bob]) {
    expect(d.data.recurring.map(r => r.id)).toEqual(['rent']);
    expect(the(d)!.template.shared!.accounts).toEqual({});
    expect(d.data.accounts.some(a => a.id === J)).toBe(false);
  }
  // My own account goes: the payment stays, and only I notice.
  ann.use();
  await ann.app.store.put('accounts', { ...bank, id: 'j2' });
  await save(ann, repeat({ type: 'transfer', toAmount: 100, accountId: 'chk', toAccountId: 'j2' }, { id: 'in2' }));
  await settle(ann, bob);
  const before = rows();
  await ann.app.store.change(w => {
    ann.app.actions.dropFromRepeats(w, { id: 'chk' });
    w.remove('accounts', 'chk');
  });
  await settle(ann, bob);
  expect(the(ann, 'in2')!.template).toMatchObject({ toAccountId: 'j2', shared: { payers: { me: 100 } } });
  expect(rows()).toEqual(before);
  // Someone deletes the account while I set up a payment from it: the account is still needed.
  await save(ann, repeat({ type: 'income', accountId: 'j2' }, { id: 'again' }));
  bob.use();
  await bob.app.store.change(w => {
    bob.app.actions.dropFromRepeats(w, { id: 'j2', groupId: G });
    w.remove('accounts', 'j2');
  });
  await bob.sync();
  await settle(ann, bob);
  for (const d of [ann, bob]) {
    expect(d.data.accounts.some(a => a.id === 'j2')).toBe(true);
    expect(the(d, 'again')).toBeTruthy();
  }
});
it('whoever leaves the group gets no more of them, and the others go on', async () => {
  await household();
  await save(ann, daily({ doneThrough: NOW }));
  await settle(ann, bob);
  // Bob leaves by himself.
  bob.use();
  await bob.app.share.leaveGroup(bob.data.groups[0].share!.s);
  await bob.sync();
  await bob.app.actions.dropRepeats(G);
  await settle(bob, ann);
  expect([bob.data.recurring, bob.app.store.records('gone')]).toEqual([[], []]);
  expect(the(ann)).toMatchObject({ autoAdd: true });
  // Someone who is taken out is asked, as nobody can say here what still goes on.
  await befriend(ann, cat, 'c', 'cat@example.com', 'Ann', 'Cat');
  ann.use();
  await ann.app.store.update('groups', G, { memberIds: ['c'] });
  await settle(ann, cat);
  expect(the(cat)).toMatchObject({ autoAdd: true, doneThrough: NOW });
  ann.use();
  await ann.app.store.update('groups', G, { memberIds: ['b'] });
  await settle(ann, cat);
  expect(the(cat)).toMatchObject({ autoAdd: false });
  expect(the(cat)!.share).toEqual({ s: '', r: 0 });
  expect(the(ann)).toMatchObject({ autoAdd: true });
});
it('a backup brings back neither what was stopped nor what was added since', async () => {
  await household();
  await save(ann, daily({ doneThrough: day(-1) }), daily({ id: 'gas', doneThrough: day(-1), autoAdd: false }));
  await settle(ann, bob);
  ann.use();
  await edit(ann, { description: 'Flat' });
  const doc = JSON.parse(JSON.stringify(await ann.app.file.snapshot()));
  // Nobody did anything since: the change is sent after the restore.
  await ann.app.file.restore(doc);
  await settle(ann, bob);
  for (const d of [ann, bob]) expect(the(d)!.template.description).toBe('Flat');
  await stop(bob, 'gas');
  await edit(bob, amounts(5));
  await settle(bob, ann);
  ann.use();
  await ann.app.file.restore(doc);
  await settle(ann, bob);
  for (const d of [ann, bob]) {
    expect(d.data.recurring.map(r => r.id)).toEqual(['rent']);
    expect(the(d)).toMatchObject({ doneThrough: NOW, template: { amount: 5 } });
    expect(added(d)).toEqual([of(0)]);
  }
});
it('my other devices have it with my side of it, and nobody’s phone rings for what ExFin adds', async () => {
  await household();
  const ann2 = await alsoOf(ann, 'ann@example.com');
  await save(ann, daily({ startDate: day(0) }, { ...split({ me: 1000 }, { [G]: 1000 }), accountId: 'chk' }));
  server.sent.length = 0;
  await ann.sync();
  const news = () =>
    server.sent
      .filter(s => s.includes('/spaces/push'))
      .map(s => (JSON.parse(s.slice(s.indexOf('{'))) as { news: boolean }).news);
  // The new repeating payment is news. The first one that came from it is not, nor how far it was added.
  expect(news()).toEqual([true, false]);
  await settle(ann2, bob, ann);
  expect(get(ann2, of(0))).toMatchObject({ accountId: 'chk' });
  expect(the(ann2)!.template.accountId).toBe('chk');
  const note = bob.data.notices.find(n => n.id.startsWith(`bill/${of(0)}`))!;
  expect(note).toMatchObject({ kind: 'repeat' });
  expect(note.text).toMatch(/^ExFin added Rent, /);
  expect(bob.data.notices.map(n => n.text).join('\n')).toContain('Ann added a repeating payment: Rent');
  // The server forgets everything, as after a copy from before: it is all sent again.
  expect(nextDate(the(bob)!)).toBe(day(1));
});
it('random work on repeating payments by two people on three devices ends the same for all', async () => {
  await household();
  const ann2 = await alsoOf(ann, 'ann@example.com'),
    all = [ann, bob, ann2],
    r = (k: number) => Math.floor(Math.random() * k);
  for (let i = 0; i < 90; i++) {
    const d = all[r(3)],
      list = d.data.recurring,
      x = list[r(list.length)],
      n = 1 + r(900),
      o = { startDate: day(-r(3)), autoAdd: r(3) > 0, freq: r(2) ? ('day' as const) : ('week' as const) };
    d.use();
    const t = [
      { amount: n, accountId: J },
      { type: 'income' as const, amount: n, accountId: J },
      { type: 'transfer' as const, amount: n, toAmount: n, accountId: 'chk', toAccountId: J },
      { ...split({ me: n }, { [G]: n }), accountId: 'chk' },
    ][r(4)];
    await [
      () => save(d, repeat(t, { ...o, id: crypto.randomUUID() }, d.data)),
      () => x && save(d, { ...repeat(t, o, d.data), id: x.id, doneThrough: x.doneThrough }),
      () => x && d.app.store.update('recurring', x.id, { template: { ...x.template, description: `d${r(99)}` } }),
      () => x && stop(d, x.id),
      () => x && dueDates(x).length && d.app.actions.postOccurrence(x.id, dueDates(x)[0], !!r(2)),
      () => post(d),
    ][r(6)]();
    if (r(3) === 0) await d.sync();
  }
  for (let i = 0; i < 3; i++) await settle(...all);
  const view = (d: Device) => [
      d.data.recurring
        .map(x => [x.id, x.freq, x.startDate, x.autoAdd, x.doneThrough, x.template.type, x.template.amount])
        .map(x => JSON.stringify(x))
        .sort(),
      d.data.transactions.map(t => JSON.stringify([t.id, t.type, t.amount, t.description])).sort(),
    ],
    want = view(ann);
  expect([view(bob), view(ann2)]).toEqual([want, want]);
  expect([bal(bob), bal(ann2)]).toEqual([bal(ann), bal(ann)]);
  expect(balances(ann2.data)).toEqual(balances(ann.data));
  for (const d of all) {
    expect(d.data.recurring.filter(x => !x.share?.s || x.share.was)).toEqual([]);
    expect(d.data.transactions.filter(t => !t.share?.s || t.share.was)).toEqual([]);
    expect(d.app.store.records('gone')).toEqual([]);
    // Everything that ExFin adds by itself has been added.
    expect(d.data.recurring.filter(x => x.autoAdd && dueDates(x).length)).toEqual([]);
  }
  const before = rows();
  await settle(...all);
  expect(rows()).toEqual(before);
}, 60_000);
