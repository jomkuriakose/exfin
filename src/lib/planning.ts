/**
 * Budgets, repeating transactions, forecast, insights, retirement and alerts.
 * @module
 */
import type { Budget, Data, Holding, ID, JointBudget, Plan, Recurring, Tx } from './types';
import { addDays, daysBetween, iso, longestGap, occurrences, parse, periodRange, today, type Range } from './dates';
import { firstOf } from './categories';
import { addedByAny, isIn, jointOf, type JointGroup } from './joint';
import { rebase } from './money';
import {
  accountDelta,
  accountsIn,
  balances,
  inRange,
  invested,
  isLiquid,
  lines,
  knownSince,
  netWorth,
  saved,
  subtree,
  sumLines,
  tagPath,
  toBase,
  worthOf,
  type Line,
} from './ledger';

/* ---------- Budgets ---------- */
/** Which parts of transactions a budget counts: its tag and everything below, or all. */
export function budgetMatcher(b: Budget, d: Data) {
  if (!b.tagId) return () => true;
  const set = subtree(d.tags, firstOf(d.tags, b.tagId));
  return (l: Line) => l.tags.some(t => set.has(t));
}
/** How a budget stands. Amounts in the main currency; `carry` is what came over from earlier periods. */
export interface BudgetStatus {
  range: Range;
  used: number;
  carry: number;
  limit: number;
  left: number;
  pct: number;
}
/** Whether this is a target for saving or investing, not a budget. */
export const isTarget = (b: Budget) => b.kind === 'saving' || b.kind === 'invest';
/** What a budget or target is for, such as "Food / Lunch" or "All saving". */
export function budgetName(b: Budget, d: Data): string {
  if (b.tagId) return tagPath(d.tags, b.tagId);
  if (b.accountId) return d.accounts.find(a => a.id === b.accountId)?.name ?? 'Deleted account';
  return { expense: 'All spending', income: 'All income', saving: 'All saving', invest: 'All investments' }[b.kind];
}
/** The spending, income, saving or investing that a budget counts in a period. */
export function budgetUsed(b: Budget, d: Data, r: Range): number {
  if (b.kind === 'saving') return saved(d, r, b.accountId);
  if (b.kind === 'invest') return invested(d, r, b.accountId);
  return sumLines(
    d.transactions.filter(t => inRange(t, r)),
    b.kind,
    d,
    budgetMatcher(b, d),
  );
}
/** How a budget stands in the period that holds `date`. */
export function budgetStatus(b: Budget, d: Data, date = today()): BudgetStatus {
  const s = d.settings,
    range = periodRange(b.period, date, s);
  let carry = 0;
  if (b.rollover) {
    let r = periodRange(b.period, b.startDate, s);
    for (let i = 0; r.from < range.from && i < 600; i++) {
      carry += b.amount - budgetUsed(b, d, r);
      r = periodRange(b.period, addDays(r.to, 1), s);
    }
  }
  const used = budgetUsed(b, d, range),
    limit = b.amount + carry,
    pct = limit > 0 ? used / limit : isTarget(b) ? 1 : used > 0 ? Infinity : 0;
  return { range, used, carry, limit, left: limit - used, pct };
}
/** A budget of a joint group, and the data to work it out with: use `d` wherever a budget of my own takes all data. */
export interface TheirBudget {
  g: JointGroup;
  b: JointBudget;
  d: Data;
}
/**
 * The data as a joint group sees them: its own transactions, accounts and categories, and all of what it spends. They
 * are the same for everyone in it.
 */
export const asGroup = (d: Data, g: JointGroup): Data => ({
  ...d,
  transactions: d.transactions.filter(t => isIn(t, g.id)),
  accounts: accountsIn(d, g.id),
  tags: d.tags.filter(t => t.groupId === g.id),
  budgets: [],
  recurring: [],
  scope: { who: 'group', groups: [g.id] },
});
/**
 * The budgets of my joint groups, targets first and then by name. Each is worked out in its own currency, and its month
 * begins on the same day for everyone.
 * @param id only of this group. Without it, of all that are not archived
 */
export function jointBudgets(d: Data, id?: ID): TheirBudget[] {
  return [...jointOf(d.groups).values()]
    .filter(g => (id ? g.id === id : !g.archived) && g.joint.budgets?.length)
    .flatMap(g => {
      const seen = asGroup(d, g),
        rank = (b: JointBudget) => [Number(!isTarget(b)), Number(b.kind === 'income'), Number(!!b.tagId)].join('');
      return g.joint
        .budgets!.filter(
          // Someone may have deleted what it is about a moment ago.
          b =>
            (!b.tagId || seen.tags.some(t => t.id === b.tagId)) &&
            (!b.accountId || seen.accounts.some(a => a.id === b.accountId)),
        )
        .map(b => {
          const s = rebase(d.settings, b.currency);
          return {
            g,
            b,
            d: {
              ...seen,
              settings: {
                ...s,
                monthStart: b.period === 'month' ? b.starts || 1 : 1,
                weekStart: b.period === 'week' ? (b.starts ?? 0) % 7 : 0,
              },
            },
          };
        })
        .sort((x, y) => rank(x.b).localeCompare(rank(y.b)) || budgetName(x.b, x.d).localeCompare(budgetName(y.b, y.d)));
    });
}
/** How the way to a target looks. */
export interface Pace {
  /** Still to go, and how much of it each remaining month of a yearly target, this one included. Not in the last month. */
  left: number;
  aMonth?: number;
  /** Days left in the period, today included. 0 when it is over. */
  days: number;
  /** In how many of the last full periods, 6 at most, the target was reached. Without what was carried over. */
  reached: number;
  of: number;
}
/** The way to a saving or investing target. */
export function pace(b: Budget, d: Data, date = today(), now = today()): Pace {
  const st = budgetStatus(b, d, date),
    left = Math.max(0, st.left),
    days = now > st.range.to ? 0 : daysBetween(now < st.range.from ? st.range.from : now, st.range.to) + 1,
    months = 12 - (now.slice(0, 4) === st.range.from.slice(0, 4) ? Number(now.slice(5, 7)) - 1 : 0),
    first = d.transactions.reduce((a, t) => (t.date < a ? t.date : a), '9999');
  let reached = 0,
    of = 0;
  for (let k = 1; k <= 6; k++) {
    const r = periodRange(b.period, date, d.settings, -k);
    if (r.to < first || r.to >= now) continue;
    of++;
    if (budgetUsed(b, d, r) >= b.amount) reached++;
  }
  return {
    left,
    aMonth: b.period === 'year' && days && left && months > 1 ? Math.ceil(left / months) : undefined,
    days,
    reached,
    of,
  };
}
/** What the targets ask to put aside in a month. What is invested or put into an account was also kept, so it counts once. */
export function toSetAside(d: Data): number {
  const sum = (list: Budget[]) => list.reduce((a, b) => a + monthly(b), 0),
    parts = (kind: Budget['kind']) => {
      const all = d.budgets.filter(b => b.kind === kind),
        one = all.filter(b => b.accountId);
      return [sum(all.filter(b => !b.accountId)), sum(one)];
    },
    [keep, into] = parts('saving'),
    [invest, some] = parts('invest');
  return Math.max(keep, into + Math.max(invest, some));
}
/** Budgets not already covered by a wider budget, so totals do not count the same money twice. */
export function topBudgets(d: Data, kind: 'expense' | 'income') {
  const all = d.budgets.filter(b => b.kind === kind);
  const whole = all.find(b => !b.tagId);
  if (whole) return [whole];
  return all.filter(
    (b, i) => !all.some((o, j) => j !== i && (o.tagId === b.tagId ? j < i : subtree(d.tags, o.tagId!).has(b.tagId!))),
  );
}
/** A budget as an amount per month, to compare budgets with different periods. */
export const monthly = (b: Budget) =>
  Math.round(b.amount * (b.period === 'week' ? 52 / 12 : b.period === 'year' ? 1 / 12 : 1));

/** Income in the period: what has arrived, and what repeating transactions will still bring. */
export function periodIncome(d: Data, r: Range, now = today()) {
  const inPeriod = d.transactions.filter(t => inRange(t, r));
  const received = sumLines(
    inPeriod.filter(t => t.date <= now),
    'income',
    d,
  );
  const booked = sumLines(
    inPeriod.filter(t => t.date > now),
    'income',
    d,
  );
  const repeating = d.recurring.flatMap(x =>
    dueDates(x, r.to)
      .filter(date => date >= r.from)
      .map(date => recurringTx(x, date)),
  );
  return { received, expected: booked + sumLines(repeating, 'income', d) };
}

/* ---------- Repeating ---------- */
/** The days a repeating transaction was due and has not been added or skipped yet. */
export const dueDates = (r: Recurring, to = today()) =>
  occurrences(r, r.doneThrough ? addDays(r.doneThrough, 1) : r.startDate, to);
/** The next day a repeating transaction is due. Undefined when it has ended. */
export const nextDate = (r: Recurring) => {
  const from = r.doneThrough ? addDays(r.doneThrough, 1) : r.startDate;
  const at = from > r.startDate ? from : r.startDate;
  return occurrences(r, from, addDays(at, longestGap(r.freq) + 1))[0];
};
/** The repeating payment and the day that a transaction's ID stands for. Undefined for any other transaction. */
export function occurrenceOf(id: ID): { id: ID; date: string } | undefined {
  const m = /^rec-(.+)-(\d{4}-\d\d-\d\d)$/.exec(id);
  return m ? { id: m[1], date: m[2] } : undefined;
}
/** The transaction for one due day. Its ID follows from the day, so it can't be added twice. */
export const recurringTx = (r: Recurring, date: string): Tx => ({
  ...structuredClone(r.template),
  id: `rec-${r.id}-${date}`,
  date,
  recurringId: r.id,
  createdAt: Date.now(),
});

/* ---------- Forecast ---------- */
/** Something expected on a day of the forecast. */
export interface ForecastEvent {
  date: string;
  label: string;
  amount: number;
}
/** An account that is expected to go below its limit. */
export interface Warning {
  accountId: ID;
  date: string;
  balance: number;
}
/**
 * Balances for the coming days, from repeating transactions and what is left in budgets.
 * @param d all data
 * @param days how far to look ahead
 * @param now the day to start from
 */
export function forecast(d: Data, days: number, now = today()) {
  const end = addDays(now, days),
    s = d.settings;
  const accts = d.accounts.filter(isLiquid),
    start = balances(d, now);
  const perDay: Record<string, number> = {},
    acctMoves: Record<ID, Record<string, number>> = {};
  const events: ForecastEvent[] = [];
  const bump = (date: string, n: number) => {
    perDay[date] = (perDay[date] ?? 0) + n;
  };
  const apply = (tx: Tx, date: string) => {
    let total = 0;
    for (const a of accts) {
      const v = accountDelta(tx, a.id);
      if (!v) continue;
      (acctMoves[a.id] ??= {})[date] = (acctMoves[a.id][date] ?? 0) + v;
      total += worthOf(v, a, d);
    }
    bump(date, total);
    if (total || tx.type === 'transfer') events.push({ date, label: tx.description || 'Transaction', amount: total });
  };
  for (const tx of d.transactions) if (tx.date > now && tx.date <= end) apply(tx, tx.date);
  const reminders: Tx[] = [];
  for (const r of d.recurring)
    for (const date of dueDates(r, end)) {
      const tx = { ...recurringTx(r, date), date: date < now ? now : date };
      reminders.push(tx);
      apply(tx, tx.date);
    }
  // What is left in each budget, spread over the rest of its period. Reminders already cover part of it.
  for (const kind of ['expense', 'income'] as const)
    for (const b of topBudgets(d, kind)) {
      const match = budgetMatcher(b, d);
      let r = periodRange(b.period, addDays(now, 1), s);
      while (r.from <= end) {
        const known = sumLines(
          [...d.transactions, ...reminders].filter(t => inRange(t, r)),
          kind,
          d,
          match,
        );
        const from = r.from > now ? r.from : addDays(now, 1),
          n = daysBetween(from, r.to) + 1,
          left = Math.max(0, b.amount - known);
        if (left) {
          let seen = 0;
          for (let i = 0; i < n; i++) {
            const upto = Math.round((left * (i + 1)) / n),
              date = addDays(from, i);
            if (date <= end) bump(date, (upto - seen) * (kind === 'expense' ? -1 : 1));
            seen = upto;
          }
          if (r.to <= end)
            events.push({
              date: r.to,
              label: `${b.tagId ? tagPath(d.tags, b.tagId) : 'All'} budget (remaining)`,
              amount: kind === 'expense' ? -left : left,
            });
        }
        r = periodRange(b.period, addDays(r.to, 1), s);
      }
    }
  const bal = { ...start },
    warnings: Warning[] = [],
    warned = new Set<ID>();
  let total = accts.reduce((a, x) => a + worthOf(start[x.id], x, d), 0);
  const points: { date: string; value: number }[] = [];
  for (let i = 0; i <= days; i++) {
    const date = addDays(now, i);
    for (const a of accts) {
      bal[a.id] += acctMoves[a.id]?.[date] ?? 0;
      if (i && a.apy && bal[a.id] > 0 && addDays(date, 1).endsWith('-01')) {
        const interest = Math.round((bal[a.id] * a.apy) / 1200);
        bal[a.id] += interest;
        bump(date, worthOf(interest, a, d));
      }
      const floor =
        a.type === 'credit'
          ? a.creditLimit
            ? -a.creditLimit
            : -Infinity
          : (a.lowAlert ?? (a.currency === s.baseCurrency ? s.lowBalance : 0));
      // Only warn about a drop that is coming, not a balance that is already low today.
      if (bal[a.id] < floor && start[a.id] >= floor && !warned.has(a.id)) {
        warned.add(a.id);
        warnings.push({ accountId: a.id, date, balance: bal[a.id] });
      }
    }
    total += perDay[date] ?? 0;
    points.push({ date, value: total });
  }
  return { points, warnings, events: events.sort((a, b) => a.date.localeCompare(b.date)) };
}

/* ---------- Insights ---------- */
/** One tag's share of a total. Null: no tag. */
export interface Slice {
  tagId: ID | null;
  amount: number;
}
/** Totals by the direct children of `parent` (top level when null). */
export function breakdown(txs: Tx[], d: Data, kind: 'expense' | 'income', parent: ID | null = null): Slice[] {
  const out = new Map<ID | null, number>();
  const byId = new Map(d.tags.map(t => [t.id, t]));
  for (const tx of txs)
    for (const l of lines(tx, kind, d)) {
      const chain: ID[] = [];
      for (let t = byId.get(l.tags[0]); t && chain.length < 10; t = t.parentId ? byId.get(t.parentId) : undefined)
        chain.unshift(t.id);
      let key: ID | null = chain[0] ?? null;
      if (parent) {
        const i = chain.indexOf(parent);
        if (i < 0) continue;
        key = chain[i + 1] ?? parent;
      }
      out.set(key, (out.get(key) ?? 0) + l.amount);
    }
  return [...out]
    .map(([tagId, amount]) => ({ tagId, amount }))
    .filter(s => s.amount)
    .sort((a, b) => b.amount - a.amount);
}
/** Previous period, cut to the same number of elapsed days when the current one is still running. */
export function comparable(cur: Range, prev: Range, now = today()): Range {
  if (now < cur.from || now >= cur.to) return prev;
  const to = addDays(prev.from, daysBetween(cur.from, now));
  return { from: prev.from, to: to < prev.to ? to : prev.to };
}
/** Compares two periods, biggest change first. */
export function movers(cur: Slice[], prev: Slice[]) {
  const ids = new Set([...cur, ...prev].map(s => s.tagId));
  const get = (a: Slice[], id: ID | null) => a.find(s => s.tagId === id)?.amount ?? 0;
  return [...ids]
    .map(tagId => ({
      tagId,
      now: get(cur, tagId),
      before: get(prev, tagId),
      change: get(cur, tagId) - get(prev, tagId),
    }))
    .filter(m => m.change)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
}
/**
 * The running total for each day of a period.
 * @param until stop here, for a period that is not over
 */
export function cumulative(txs: Tx[], r: Range, kind: 'expense' | 'income', d: Data, until = r.to): number[] {
  const day: number[] = Array(Math.max(0, daysBetween(r.from, until < r.to ? until : r.to) + 1)).fill(0);
  for (const tx of txs)
    if (inRange(tx, r)) {
      const i = daysBetween(r.from, tx.date);
      if (i < day.length) day[i] += sumLines([tx], kind, d);
    }
  let t = 0;
  return day.map(v => (t += v));
}
/** Income and spending for each of the last `n` months. */
export function monthlyTrend(d: Data, n = 12, now = today()) {
  return Array.from({ length: n }, (_, i) => {
    const r = periodRange('month', now, d.settings, i - n + 1),
      txs = d.transactions.filter(t => inRange(t, r));
    return { date: r.from, income: sumLines(txs, 'income', d), expense: sumLines(txs, 'expense', d) };
  });
}
/**
 * Net worth at the end of each of the last `n` months. An account counts from when ExFin knows about it, and months
 * before the first account are left out: what someone had then is not known.
 */
export function worthHistory(d: Data, n = 12, now = today()) {
  const since = knownSince(d);
  return Array.from({ length: n }, (_, i) => {
    const end = addDays(iso(new Date(parse(now).getFullYear(), parse(now).getMonth() - n + 2 + i, 1)), -1);
    const date = end > now ? now : end;
    // The last one is today's, with every account, whatever the clock of the device that added it said.
    return { date, accounts: date === now ? d.accounts : d.accounts.filter(a => since[a.id] <= date) };
  })
    .filter(m => m.accounts.length || m.date === now)
    .map(m => ({ date: m.date, value: netWorth({ ...d, accounts: m.accounts }, m.date).total }));
}

/* ---------- Investments ---------- */
/** What a holding is worth: quantity times price. */
export const holdingValue = (h: Holding) => Math.round(h.quantity * h.price);

/* ---------- Retirement, in today's money ---------- */
/**
 * Savings for every year until the end of the plan, in today's money.
 * @param p the plan
 * @param savings what there is now
 * @param year the first year
 * @returns the yearly values, and the age at which the money runs out, if it does
 */
export function project(p: Plan, savings: number, year = new Date().getFullYear()) {
  const real = (1 + p.returnPct / 100) / (1 + p.inflationPct / 100) - 1;
  const points: { age: number; year: number; value: number }[] = [];
  let v = savings,
    runsOut: number | undefined;
  for (let age = year - p.birthYear, y = year; age <= p.lifeExpectancy; age++, y++) {
    points.push({ age, year: y, value: Math.round(v) });
    const flow = age < p.retireAge ? p.income * (1 - p.taxPct / 100) - p.expense : -p.retireExpense;
    v = v * (1 + (v > 0 ? real : 0)) + flow - p.events.filter(e => e.year === y).reduce((a, e) => a + e.amount, 0);
    if (v < 0 && runsOut === undefined && age < p.lifeExpectancy) runsOut = age + 1;
  }
  return { points, runsOut, atRetirement: points.find(x => x.age === p.retireAge)?.value };
}

/* ---------- Alerts ---------- */
/** A notice for the home page. `to` is the page that deals with it. */
export interface Alert {
  level: 'bad' | 'warn' | 'info';
  text: string;
  to: string;
}
/**
 * Everything that needs attention now.
 * @param f writes an amount
 * @param missing currencies without a rate
 */
export function alerts(d: Data, f: (n: number, cur?: string) => string, missing: string[]): Alert[] {
  const out: Alert[] = [],
    now = today(),
    b = balances(d),
    base = d.settings.baseCurrency;
  if (missing.length)
    out.push({
      level: 'bad',
      text: `No exchange rate for ${missing.join(', ')}. Those amounts are left out of totals.`,
      to: 'settings',
    });
  // What a joint group pays by itself is added after the next sync, and needs nobody.
  const due = d.recurring
    .filter(r => !(r.autoAdd && addedByAny(r, d.groups)))
    .reduce((a, r) => a + dueDates(r).length, 0);
  if (due)
    out.push({
      level: 'warn',
      text: due === 1 ? '1 repeating transaction is due.' : `${due} repeating transactions are due.`,
      to: 'recurring',
    });
  for (const x of d.budgets)
    if (x.kind === 'expense') {
      const st = budgetStatus(x, d),
        name = x.tagId ? tagPath(d.tags, x.tagId) : 'Total spending';
      if (st.left < 0) out.push({ level: 'bad', text: `${name} is ${f(-st.left)} over budget.`, to: 'budgets' });
      else if (st.pct >= 0.9)
        out.push({ level: 'warn', text: `${name} has ${f(st.left)} left in its budget.`, to: 'budgets' });
    }
  for (const { g, b: x, d: of } of jointBudgets(d))
    if (x.kind === 'expense') {
      const st = budgetStatus(x, of),
        name = `${g.name}: ${budgetName(x, of)}`,
        to = `shared/${g.id}`;
      if (st.left < 0) out.push({ level: 'bad', text: `${name} is ${f(-st.left, x.currency)} over budget.`, to });
      else if (st.pct >= 0.9)
        out.push({ level: 'warn', text: `${name} has ${f(st.left, x.currency)} left in its budget.`, to });
    }
  for (const a of d.accounts)
    if (isLiquid(a)) {
      if (a.type === 'credit') {
        const room = (a.creditLimit ?? 0) + b[a.id];
        if (a.creditLimit && room < a.creditLimit * 0.1)
          out.push({
            level: 'warn',
            text:
              room < 0
                ? `${a.name} is ${f(-room, a.currency)} over its credit limit.`
                : `${a.name} has ${f(room, a.currency)} of credit left.`,
            to: `accounts/${a.id}`,
          });
      } else {
        const floor = a.lowAlert ?? (a.currency === base ? d.settings.lowBalance : 0);
        if (b[a.id] < floor)
          out.push({ level: 'warn', text: `${a.name} is low: ${f(b[a.id], a.currency)}.`, to: `accounts/${a.id}` });
      }
    }
  for (const w of forecast(d, 30).warnings) {
    const a = d.accounts.find(x => x.id === w.accountId)!;
    out.push({
      level: 'warn',
      text: `${a.name} is forecast to reach ${f(w.balance, a.currency)} on ${parse(w.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}.`,
      to: 'forecast',
    });
  }
  for (const tx of d.transactions)
    if (
      d.settings.bigTx &&
      (tx.type === 'expense' || tx.type === 'shared') &&
      tx.date <= now &&
      tx.date >= addDays(now, -7) &&
      toBase(tx.amount, tx.currency, d.settings) >= d.settings.bigTx
    )
      out.push({
        level: 'info',
        text: `Large expense: ${tx.description || 'Untitled'}, ${f(tx.amount, tx.currency)}.`,
        to: `transactions?tx=${tx.id}`,
      });
  return out;
}
