/**
 * Reminders of payments that are coming, budgets that run out and targets not reached yet.
 * @module
 */
import { addDays, fmtDate, iso, occurrences, parse } from './dates';
import { repeatsIn } from './joint';
import { fmt } from './money';
import type { Notice } from './notices';
import { budgetName, budgetStatus, isTarget, jointBudgets } from './planning';
import type { Budget, Data, Recurring, Remind } from './types';

/** What applies until the person chooses. */
export const REMIND: Remind = { pay: 1, budgets: true, hour: 9 };
const wish = (d: Data): Remind => ({ ...REMIND, ...d.settings.remind });
/** The moment on a day from which something is said. */
const moment = (day: string, hour: number) => {
  const t = parse(day);
  t.setHours(hour, 0, 0, 0);
  return t.getTime();
};
/** How many days before its end a target that is not reached is mentioned. */
const BEFORE_END: Record<Budget['period'], number> = { week: 1, month: 4, year: 30 };
const isPayment = (r: Recurring) => r.template.type !== 'income' && r.template.type !== 'refund';
/** All budgets that can remind: mine, and those of my joint groups with the group's name before their own. */
const allBudgets = (d: Data) => [
  ...d.budgets.map(b => ({ b, d, cur: d.settings.baseCurrency, name: budgetName(b, d), to: 'budgets' })),
  ...jointBudgets(d).map(({ g, b, d: of }) => ({
    b,
    d: of,
    cur: b.currency,
    name: `${g.name}: ${budgetName(b, of)}`,
    to: `shared/${g.id}`,
  })),
];
/** The days a repeating payment is due from one day to another, without those already added or skipped. */
const upcoming = (r: Recurring, from: string, to: string) =>
  occurrences(r, r.doneThrough && r.doneThrough >= from ? addDays(r.doneThrough, 1) : from, to);

/**
 * All reminders that apply at a moment. Each has the same ID every time, so it is told once only.
 * @param now in milliseconds
 */
export function reminders(d: Data, now = Date.now()): Pick<Notice, 'id' | 'kind' | 'text' | 'to' | 'more'>[] {
  const w = wish(d),
    day = iso(new Date(now)),
    out: ReturnType<typeof reminders> = [];
  if (w.pay >= 0)
    for (const r of d.recurring.filter(isPayment))
      for (const date of upcoming(r, day, addDays(day, w.pay))) {
        if (now < moment(addDays(date, -w.pay), w.hour)) continue;
        const when = date === day ? 'today' : date === addDays(day, 1) ? 'tomorrow' : `on ${fmtDate(date)}`,
          g = repeatsIn(r, d.groups),
          name = `${g ? `${g.name}: ` : ''}${r.template.description.trim() || 'A repeating payment'}`;
        out.push({
          id: `pay/${r.id}/${date}`,
          kind: 'pay',
          text: `${name} is due ${when}: ${fmt(r.template.amount, r.template.currency)}.`,
          more: r.autoAdd ? ['ExFin adds it by itself.'] : undefined,
          to: 'recurring',
        });
      }
  if (w.budgets)
    for (const { b, d: of, cur, name, to } of allBudgets(d)) {
      const st = budgetStatus(b, of, day),
        id = `budget/${b.id}/${st.range.from}`;
      if (isTarget(b)) {
        if (st.left > 0 && now >= moment(addDays(st.range.to, -BEFORE_END[b.period]), w.hour))
          out.push({
            id: `${id}/target`,
            kind: 'budget',
            text: `${name}: ${fmt(st.left, cur)} to go by ${fmtDate(st.range.to)}.`,
            to,
          });
      } else if (b.kind === 'expense' && st.left < 0)
        out.push({
          id: `${id}/over`,
          kind: 'budget',
          text: `${name} is ${fmt(-st.left, cur)} over its budget.`,
          to,
        });
      else if (b.kind === 'expense' && st.pct >= 0.8)
        out.push({
          id: `${id}/near`,
          kind: 'budget',
          text: `${name} has ${fmt(st.left, cur)} left until ${fmtDate(st.range.to)}.`,
          more: [`${Math.floor(st.pct * 100)}% of the budget is used.`],
          to,
        });
    }
  return out;
}
/** How many moments the server keeps for a device. */
export const MOST_WAKES = 40;
/**
 * When this device should be woken for a reminder while ExFin is closed, soonest first, in milliseconds. A budget
 * runs out only when something is added, and then ExFin is open.
 */
export function wakes(d: Data, now = Date.now(), days = 60): number[] {
  const w = wish(d),
    day = iso(new Date(now)),
    out = new Set<number>();
  if (w.pay >= 0)
    for (const r of d.recurring.filter(isPayment))
      for (const date of upcoming(r, day, addDays(day, days))) out.add(moment(addDays(date, -w.pay), w.hour));
  if (w.budgets)
    for (const { b, d: of } of allBudgets(d)) {
      const st = budgetStatus(b, of, day);
      if (isTarget(b) && st.left > 0) out.add(moment(addDays(st.range.to, -BEFORE_END[b.period]), w.hour));
    }
  return [...out]
    .filter(t => t > now)
    .sort((a, b) => a - b)
    .slice(0, MOST_WAKES);
}
