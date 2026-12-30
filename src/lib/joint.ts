/**
 * Joint groups, such as a family: groups that pay and share like a person, and can have accounts of their own. In a
 * bill, the group's own ID stands among those who paid it or share it. Here is what that means for each member, what
 * counts as whose spending, and which part of an account is mine.
 * @module
 */
import { distribute } from './split';
import {
  ME,
  type Account,
  type Data,
  type Group,
  type Holding,
  type ID,
  type Joint,
  type Recurring,
  type Shared,
  type Tx,
} from './types';

/** A group that is a joint one. */
export type JointGroup = Group & { joint: Joint };
const NONE: ReadonlyMap<ID, JointGroup> = new Map();
const known = new WeakMap<Group[], ReadonlyMap<ID, JointGroup>>();
/** The joint groups, by ID. Worked out once for each list, as every transaction asks for it. */
export function jointOf(groups: Group[]): ReadonlyMap<ID, JointGroup> {
  let m = known.get(groups);
  if (!m) {
    const list = groups.filter((g): g is JointGroup => !!g.joint);
    known.set(groups, (m = list.length ? new Map(list.map(g => [g.id, g])) : NONE));
  }
  return m;
}

/* ---------- Everyone's part ---------- */
/** Everyone in a group, you first. */
export const membersOf = (g: Pick<Group, 'memberIds'>): ID[] => [ME, ...g.memberIds];
/**
 * The part of each member as a weight, such as 60 and 40, always in the same order, so that amounts are rounded the
 * same way on everyone's device. Someone added by an older version of ExFin has none yet: they get as much as the
 * others if those are equal, and nothing until someone decides if they are not.
 */
export function partsOf(g: Group): [ID, number][] {
  const members = membersOf(g),
    set = Object.entries(g.joint?.parts ?? {}).filter(([p]) => members.includes(p)),
    equal = set.every(([, v]) => v === set[0][1]),
    all: [ID, number][] = [
      ...set,
      ...members.filter(m => !set.some(([p]) => p === m)).map((m): [ID, number] => [m, equal ? (set[0]?.[1] ?? 1) : 0]),
    ];
  return all.some(([, v]) => v > 0) ? all : all.map(([p]) => [p, 1]);
}
/** Whether everyone in the group has the same part. */
export const equalParts = (g: Group) => partsOf(g).every(([, v], _, all) => v === all[0][1]);
/** An amount of the group's divided over its members. The parts add up to it. */
export function divide(amount: number, g: Group): Record<ID, number> {
  const parts = partsOf(g),
    cut = distribute(
      amount,
      parts.map(([, v]) => v),
    );
  return Object.fromEntries(parts.map(([p], i) => [p, cut[i]]));
}

/* ---------- Which bills are a group's ---------- */
/** Whether a bill has to do with a group: it belongs to the group, or the group paid or shares it. */
export const isIn = (t: Pick<Tx, 'shared'>, g: ID) =>
  !!t.shared && (t.shared.groupId === g || g in t.shared.payers || g in t.shared.shares);
/** The joint groups a bill has to do with. */
export const jointIn = (t: Pick<Tx, 'shared'>, groups: Group[]): JointGroup[] => {
  const all = t.shared && jointOf(groups);
  return all?.size ? [...all.values()].filter(g => isIn(t, g.id)) : [];
};
/**
 * The group a bill belongs to, which is who gets to see it. A joint group in it decides that: everyone in the group
 * sees the bill. With someone from outside the group in it too, it belongs to no group, and goes to each of them. An
 * activity that the joint group takes part in keeps its bills: all of them are in the activity.
 * @param people everyone in the bill
 * @param chosen the group chosen in the form, for a bill without a joint group in it
 */
export function groupFor(people: ID[], chosen: ID | undefined, groups: Group[]): ID | undefined {
  const all = jointOf(groups),
    there = people.filter(p => all.has(p));
  if (!there.length || (chosen && takesPart(groups, chosen, there))) return chosen;
  const g = all.get(there[0])!;
  return there.length === 1 && people.every(p => p === g.id || membersOf(g).includes(p)) ? g.id : undefined;
}
/**
 * The joint group a repeating payment belongs to: the one that all of it stays in. With someone from outside in it, it
 * is mine, and only the bills that come from it are shared.
 */
export const repeatsIn = (r: Pick<Recurring, 'template'>, groups: Group[]): JointGroup | undefined =>
  r.template.shared?.groupId ? jointOf(groups).get(r.template.shared.groupId) : undefined;
/**
 * Whether others in the group can add a repeating payment too. Then a device first reads what they did, so that nothing
 * is added twice, or with an amount that someone has changed since.
 */
export const addedByAny = (r: Pick<Recurring, 'template'>, groups: Group[]): boolean =>
  !!repeatsIn(r, groups)?.share?.s;
/* ---------- Taking part in an activity as one ---------- */
type Taking = Pick<Group, 'memberIds' | 'sides'>;
/** Whom someone counts as in an activity: the joint group they take part with, or themselves. */
export const sideOf = (g: Pick<Group, 'sides'> | undefined, p: ID): ID => g?.sides?.of[p] ?? p;
/** Those who share an activity: people, and joint groups that take part as one. You come first, or your group. */
export const sidesOf = (g: Taking): ID[] => [...new Set(membersOf(g).map(p => sideOf(g, p)))];
/** The people who take part in an activity with a joint group. */
export const peopleWith = (g: Taking, side: ID): ID[] => membersOf(g).filter(p => p !== side && sideOf(g, p) === side);
/** Everyone in a group, without the joint groups that stand for some of them. */
export function everyoneIn(g: Taking): ID[] {
  const groups = new Set(Object.values(g.sides?.of ?? {}));
  return membersOf(g).filter(p => !groups.has(p));
}
/** How many people someone in an activity counts for: a joint group for all that are in it with it. */
export const headsOf = (g: Taking, side: ID): number => Math.max(1, peopleWith(g, side).length);
/** Whether all these joint groups take part in a group as one. */
const takesPart = (groups: Group[], id: ID, joint: ID[]): boolean => {
  const sides = groups.find(g => g.id === id)?.sides;
  return !!sides && joint.every(j => Object.values(sides.of).includes(j));
};
/** The activities that a joint group takes part in as one. */
export const activitiesOf = (groups: Group[], joint: ID): Group[] =>
  groups.filter(g => takesPart(groups, g.id, [joint]));
/** Everyone named in the bills of a group. */
export const namedIn = (txs: Pick<Tx, 'shared'>[], group: ID): ID[] => [
  ...new Set(
    txs.flatMap(t => (t.shared?.groupId === group ? Object.keys({ ...t.shared.payers, ...t.shared.shares }) : [])),
  ),
];
/**
 * An activity with a joint group in it as one, or with the people that are in the group now. Someone who takes part
 * with another group already stays there. Whoever left the group leaves the activity too.
 * @param keep who stays all the same, still counted for the group: without them, their earlier bills would become debts
 */
export function joinAs<T extends Taking>(g: T, joint: Pick<Group, 'id' | 'memberIds'>, keep: ID[] = []): T {
  const now = membersOf(joint),
    gone = peopleWith(g, joint.id).filter(p => !now.includes(p) && !keep.includes(p)),
    of = Object.fromEntries(Object.entries(g.sides?.of ?? {}).filter(([p]) => !gone.includes(p)));
  for (const p of now) of[p] ??= joint.id;
  return {
    ...g,
    memberIds: [...new Set([...g.memberIds.filter(p => !gone.includes(p)), joint.id, ...joint.memberIds])],
    sides: { ...g.sides, of },
  };
}
/**
 * An activity without someone, or without a joint group and its people. I stay in it myself.
 * @param keep which of the people of the group stay too, by themselves
 */
export function leaveAs<T extends Taking>(g: T, side: ID, keep: ID[] = []): T {
  const gone = [side, ...peopleWith(g, side).filter(p => !keep.includes(p))];
  return {
    ...g,
    memberIds: g.memberIds.filter(p => !gone.includes(p)),
    ...(g.sides && {
      sides: {
        ...g.sides,
        of: Object.fromEntries(Object.entries(g.sides.of).filter(([p, s]) => s !== side && !gone.includes(p))),
      },
    }),
  };
}
/** The activities to change when the people in a joint group have: they take part through it. */
export const followed = (groups: Group[], joint: Pick<Group, 'id' | 'memberIds'>, txs: Pick<Tx, 'shared'>[]): Group[] =>
  activitiesOf(groups, joint.id).flatMap(g => {
    const next = joinAs(g, joint, namedIn(txs, g.id)),
      people = (x: Group) => [...everyoneIn(x)].sort().join();
    return people(next) === people(g) ? [] : [next];
  });

/* ---------- Whose spending it is ---------- */
/** What a bill costs a joint group, and which part of that is mine. */
export interface GroupCost {
  all: number;
  mine: number;
  /** The members share it by name, so their shares are the group's spending and not their own. */
  byName?: boolean;
}
const FREE: GroupCost = { all: 0, mine: 0 };
/**
 * What a bill costs a joint group. Its share, if it has one: anyone named beside it has a share of their own then.
 * Without the group in it, a bill of the group that several share is the group's as well, as it was before the group
 * became a joint one. A bill for one person alone is that person's. A refund into the group's account is below zero.
 */
export function groupCost(t: Pick<Tx, 'type' | 'amount' | 'shared'>, g: JointGroup): GroupCost {
  const s = t.shared;
  if (t.type === 'refund' && s && g.id in s.shares) return { all: -t.amount, mine: -divide(t.amount, g)[ME] || 0 };
  if (t.type !== 'shared' || !s) return FREE;
  if (g.id in s.shares) return { all: s.shares[g.id], mine: divide(s.shares[g.id], g)[ME] };
  if (s.groupId === g.id && Object.values(s.shares).filter(v => v).length > 1)
    return { all: t.amount, mine: s.shares[ME] ?? 0, byName: true };
  return FREE;
}
/** What of a transaction is mine and what is a joint group's, as the person looks at it (`Scope`). */
function counted(t: Tx, d: Pick<Data, 'groups' | 'scope'>, own: number, of: (g: JointGroup) => GroupCost): number {
  const who = d.scope?.who ?? 'mine',
    chosen = (g: ID) => !d.scope?.groups || d.scope.groups.includes(g);
  let part = 0;
  for (const g of jointIn(t, d.groups)) {
    const c = of(g);
    if (c.byName) own -= c.mine;
    if (who === 'group') part += chosen(g.id) ? c.all : 0;
    else if (who === 'mine' || !chosen(g.id)) part += c.mine;
  }
  return (who === 'group' ? 0 : own) + part;
}
/**
 * How much of a shared bill, or of a refund into a joint account, counts as spending, as the person looks at it.
 * Without a choice, all that is theirs: their own share, and their part of what a joint group spends.
 */
export const shareCost = (t: Tx, d: Pick<Data, 'groups' | 'scope'>): number =>
  counted(t, d, t.type === 'shared' ? (t.shared?.shares[ME] ?? 0) : 0, g => groupCost(t, g));
/**
 * How much of an income into a joint account counts, as the person looks at it. It is the group's, whoever earned it.
 * The same goes for what the group buys or sells as an investment.
 */
export const shareIncome = (t: Tx, d: Pick<Data, 'groups' | 'scope'>): number =>
  counted(t, d, 0, g => ({ all: t.amount, mine: divide(t.amount, g)[ME] }));
/** Whether a transaction belongs in a list, as the person looks at it. */
export function inScope(t: Tx, d: Pick<Data, 'groups' | 'scope'>): boolean {
  const s = d.scope;
  if (!s || s.who === 'mine') return true;
  const theirs = jointIn(t, d.groups).filter(g => !s.groups || s.groups.includes(g.id));
  if (s.who === 'group') return theirs.length > 0;
  if (!theirs.length) return true;
  // Money between an account of mine and a joint one is mine to see too.
  if (t.type === 'transfer') return ME in t.shared!.payers || ME in t.shared!.shares;
  return (isIncome(t) ? shareIncome(t, d) : shareCost(t, d)) !== 0;
}
/** Who paid for what a bill costs a group, in proportion to what each of them paid for all of it. */
export function paidFor(t: Tx, g: JointGroup): Record<ID, number> {
  const { all } = groupCost(t, g),
    payers = Object.entries(t.shared?.payers ?? {}),
    cut = distribute(
      all,
      payers.map(([, v]) => v),
    );
  return all ? Object.fromEntries(payers.map(([p], i) => [p, cut[i]])) : {};
}

/* ---------- Joint accounts ---------- */
/** Whether a transaction is a bill, a loan or a settlement: the kinds that can leave someone owing something. */
export const isBill = (t: Pick<Tx, 'type'>) => t.type === 'shared' || t.type === 'loan' || t.type === 'settlement';
/** Whether a transaction is an income. What an investment pays out is one too. */
export const isIncome = (t: Pick<Tx, 'type' | 'action'>) =>
  t.type === 'income' || (t.type === 'investment' && t.action === 'dividend');
/** The joint group an account belongs to. Undefined for an account of my own. */
export const groupOf = (a: Pick<Account, 'groupId'> | undefined, groups: Group[]): JointGroup | undefined =>
  a?.groupId ? jointOf(groups).get(a.groupId) : undefined;
/**
 * Which part of an amount in an account counts, as the person looks at it: all of it in an account of my own, my part
 * in a joint one. With a choice in `d.scope`, only what is mine alone, or all that the groups have.
 */
export function partIn(n: number, a: Account, d: Pick<Data, 'groups' | 'scope'>): number {
  const g = groupOf(a, d.groups),
    who = d.scope?.who ?? 'mine';
  if (!g) return who === 'group' ? 0 : n;
  const chosen = !d.scope?.groups || d.scope.groups.includes(g.id);
  if (who === 'group') return chosen ? n : 0;
  return who === 'own' && chosen ? 0 : divide(n, g)[ME];
}
/** Whether an account belongs in a list, as the person looks at it. */
export function accountInScope(a: Account, d: Pick<Data, 'groups' | 'scope'>): boolean {
  const g = groupOf(a, d.groups),
    s = d.scope;
  if (!s || s.who === 'mine') return true;
  return s.who === 'group' ? !!g && (!s.groups || s.groups.includes(g.id)) : !g || !(s.groups?.includes(g.id) ?? true);
}
/** The joint group that a holding belongs to, through its account. Undefined for one of my own. */
export const holderOf = (h: Pick<Holding, 'accountId'>, d: Pick<Data, 'accounts' | 'groups'>): JointGroup | undefined =>
  groupOf(
    d.accounts.find(a => a.id === h.accountId),
    d.groups,
  );
/** What a bill, a loan or a settlement moves in or out of the money of someone, or of a joint group. */
export const movedBy = (t: Pick<Tx, 'type' | 'shared'>, p: ID): number =>
  !t.shared || !isBill(t) ? 0 : (t.type === 'shared' ? 0 : (t.shared.shares[p] ?? 0)) - (t.shared.payers[p] ?? 0) || 0;
/**
 * The joint group in a bill whose account is not known yet: it paid or got something, and nobody has said through which
 * of its accounts, such as when a friend entered the bill. Bills from before the group had an account don't count.
 */
export function unsaid(t: Tx, d: Pick<Data, 'accounts' | 'groups'>): JointGroup | undefined {
  if (!t.shared || t.shared.accounts || !isBill(t)) return undefined;
  return jointIn(t, d.groups).find(
    g =>
      movedBy(t, g.id) !== 0 &&
      d.accounts.some(a => a.groupId === g.id && !a.archived && a.currency === t.currency && a.order <= t.createdAt),
  );
}
/** The joint accounts a bill names, without any that its money can't have gone through. */
export const rightAccounts = (t: Pick<Tx, 'type' | 'currency' | 'shared'>, accounts: Account[]): Record<ID, ID> =>
  Object.fromEntries(
    Object.entries(t.shared?.accounts ?? {}).filter(([g, id]) => {
      const a = accounts.find(x => x.id === id);
      return movedBy(t, g) !== 0 && (!a || (a.groupId === g && a.currency === t.currency));
    }),
  );
/** A new transaction in a joint account with what it was for. {@link jointly} fills in the rest when it is saved. */
export const withCategory = (t: Tx, g: ID, category: ID | undefined): Tx =>
  category && t.type !== 'transfer'
    ? {
        ...t,
        shared: {
          payers: { [g]: t.amount },
          shares: { [g]: t.amount },
          mode: 'equal',
          ...t.shared,
          groupId: g,
          categories: { [g]: category },
        },
      }
    : t;
/** What arrives in a joint account, or leaves it, in that account's currency. */
export const jointSide = (t: Pick<Tx, 'amount' | 'toAmount' | 'currency' | 'shared'>) =>
  t.shared?.arrives
    ? { amount: t.toAmount ?? t.amount, currency: t.shared.arrives }
    : { amount: t.amount, currency: t.currency };
type Money = Pick<Tx, 'type' | 'amount' | 'currency' | 'accountId' | 'toAccountId' | 'accountSplits' | 'shared'>;
/** What I paid or got from an account of the group was paid by the group, not by me. */
function paidJointly<T extends Money>(t: T, g: JointGroup, account: ID, groups: Group[]): T {
  const swap = (o: Record<ID, number>) => {
      const { [ME]: mine, ...rest } = o;
      return mine === undefined ? o : { ...rest, [g.id]: (rest[g.id] ?? 0) + mine };
    },
    s = t.shared!,
    payers = swap(s.payers),
    shares = t.type === 'shared' ? s.shares : swap(s.shares),
    rest = { ...t, accountId: undefined, accountSplits: undefined };
  // Nobody can lend to themselves, or pay themselves back.
  if (t.type !== 'shared' && g.id in payers && g.id in shares) return rest;
  return {
    ...rest,
    shared: {
      ...s,
      payers,
      shares,
      groupId: groupFor([...Object.keys(payers), ...Object.keys(shares)], s.groupId, groups),
      accounts: { ...s.accounts, [g.id]: account },
    },
  };
}
/**
 * Puts a transaction that goes through a joint account into the form in which everyone in the group sees it. An
 * expense becomes one that the group paid for itself. For an income, a refund, a transfer or an investment it says who
 * put the money in or took it out. What has nothing to do with a joint account comes back unchanged.
 *
 * Every change passes through here (`data/track.ts`), so no page can leave a payment in a joint account that the
 * others don't see: their balance would be another one.
 */
export function jointly<T extends Money>(t: T, d: Pick<Data, 'accounts' | 'groups'>): T {
  const account = (id?: ID) => (id ? d.accounts.find(a => a.id === id) : undefined),
    at = (id?: ID) => groupOf(account(id), d.groups);
  // In a list of several accounts, one that others see too would change without them knowing.
  if (t.accountSplits?.some(x => at(x.accountId)))
    t = { ...t, accountSplits: t.accountSplits.map(x => (at(x.accountId) ? { ...x, accountId: '' } : x)) };
  if (isBill(t)) {
    const joint = at(t.accountId);
    if (joint) t = paidJointly(t, joint, t.accountId!, d.groups);
    const now = t.shared?.accounts,
      kept = now && rightAccounts(t, d.accounts);
    return !now || Object.keys(kept!).length === Object.keys(now).length
      ? t
      : { ...t, shared: { ...t.shared!, accounts: kept } };
  }
  const from = at(t.accountId),
    to = t.type === 'transfer' ? at(t.toAccountId) : undefined,
    g = to ?? from;
  if (!g) {
    // An account that is not here can be a joint one that was deleted. What others see stays as it is then.
    if (!t.shared || [t.accountId, t.toAccountId].some(id => id && !account(id))) return t;
    const { shared: _, ...rest } = t;
    return rest as T;
  }
  const member = [...Object.keys(t.shared?.payers ?? {}), ...Object.keys(t.shared?.shares ?? {})].find(
      p => p !== g.id && membersOf(g).includes(p),
    ),
    as = (payer: ID, share: ID, more: Partial<Shared> = {}): Shared => ({
      payers: { [payer]: t.amount },
      shares: { [share]: t.amount },
      mode: 'equal',
      groupId: g.id,
      ...(t.type !== 'transfer' && t.shared?.categories && { categories: t.shared.categories }),
      ...more,
    });
  switch (t.type) {
    case 'expense':
      return {
        ...t,
        type: 'shared',
        shared: as(g.id, g.id, { accounts: { [g.id]: t.accountId! } }),
        accountId: undefined,
        accountSplits: undefined,
      };
    case 'income':
    case 'refund':
    case 'investment':
      return { ...t, shared: as(g.id, g.id), accountSplits: undefined };
    case 'transfer': {
      if (from && to && from.id === to.id) return { ...t, shared: as(g.id, g.id) };
      if (!to) return { ...t, shared: as(g.id, t.toAccountId ? ME : (member ?? g.id)) };
      const cur = account(t.toAccountId)!.currency;
      return {
        ...t,
        // Two groups can't see each other's accounts. The form asks for two transfers instead.
        accountId: from ? undefined : t.accountId,
        shared: as(t.accountId ? ME : (member ?? g.id), g.id, cur === t.currency ? {} : { arrives: cur }),
      };
    }
    default:
      return { ...t, accountId: undefined };
  }
}
