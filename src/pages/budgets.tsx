/**
 * Budgets: mine, and those of my joint groups.
 * @module
 */
import { useMemo, useState } from 'react';
import type { BudgetKind } from '../lib/types';
import { jointOf } from '../lib/joint';
import { fmt } from '../lib/money';
import { jointBudgets, monthly, periodIncome, topBudgets, toSetAside } from '../lib/planning';
import { periodLabel, periodRange, today } from '../lib/dates';
import { Card, Empty, go, Page, Stepper, useData } from '../ui/common';
import { BudgetForm, BudgetRow, JointRows, monthAt, type Editing } from '../ui/Budget';
import { ScopeSwitch, useScoped } from '../ui/Scope';

const TITLE: Record<BudgetKind, string> = {
  expense: 'Spending limits',
  income: 'Income targets',
  saving: 'Saving targets',
  invest: 'Investment targets',
};
/** The Budgets page. */
export function Budgets() {
  const d = useData(),
    seen = useScoped(),
    who = seen.scope?.who,
    s = d.settings,
    cur = s.baseCurrency,
    [off, setOff] = useState(0),
    [form, setForm] = useState<Editing | null>(null);
  const date = monthAt(d, off),
    range = periodRange('month', date, s),
    when = off ? date : today();
  const { received, expected } = periodIncome(d, range),
    planned = topBudgets(d, 'expense').reduce((a, b) => a + monthly(b), 0),
    aside = toSetAside(d),
    free = received + expected - planned - aside,
    limits = d.budgets.some(b => b.kind === 'expense'),
    // The whole group has budgets of its own. Mine are about my part of what it spends.
    whole = who === 'group',
    theirs = useMemo(() => jointBudgets(d), [d]),
    chosen = (id: string) => seen.scope?.groups?.includes(id) ?? true,
    groups = [...jointOf(d.groups).values()].filter(
      g => !g.archived && (who === 'own' ? !chosen(g.id) : !whole || chosen(g.id)),
    );
  const section = (kind: BudgetKind) => {
    const list = d.budgets.filter(b => b.kind === kind);
    return (
      list.length > 0 && (
        <Card title={TITLE[kind]}>
          {list.map(b => (
            <BudgetRow
              key={b.id}
              b={b}
              d={kind === 'expense' ? seen : d} // only limits follow the switch
              cur={cur}
              when={when}
              onEdit={() => setForm({ b, target: kind === 'saving' || kind === 'invest' })}
            />
          ))}
        </Card>
      )
    );
  };
  return (
    <Page
      title="Budgets"
      actions={
        <>
          <Stepper label={periodLabel('month', range, s)} onStep={n => setOff(off + n)} />
          <button
            className="primary"
            onClick={() => setForm({ target: false, group: whole ? groups[0]?.id : undefined })}
          >
            Add budget
          </button>
          <button onClick={() => setForm({ target: true, group: whole ? groups[0]?.id : undefined })}>
            Add target
          </button>
        </>
      }
    >
      {(limits || theirs.length > 0) && <ScopeSwitch />}
      {!d.budgets.length && !whole && (
        <Empty text="Set a limit for a category, or for all spending, and ExFin shows what is left as you go. With a target, you decide what to save or invest each month or year." />
      )}
      {!whole && (
        <>
          {limits && (
            <Card>
              <p className="muted">Left to budget</p>
              <p className="hero">{fmt(free, cur)}</p>
              <p className="muted">
                {fmt(received, cur)} income received{expected > 0 && `, ${fmt(expected, cur)} expected`},{' '}
                {fmt(planned, cur)} budgeted
                {aside > 0 && `, ${fmt(aside, cur)} to save or invest`}
              </p>
            </Card>
          )}
          {section('saving')}
          {section('invest')}
          {section('expense')}
          {who === 'own' && limits && (
            <small>
              Your limits, compared with what you spend without the group. Warnings count your part of the group too.
            </small>
          )}
          {section('income')}
        </>
      )}
      {groups.map(g => {
        const list = theirs.filter(x => x.g.id === g.id);
        return (
          (list.length > 0 || whole) && (
            <Card
              key={g.id}
              title={g.name}
              aside={
                <button className="link" onClick={() => go(`shared/${g.id}`)}>
                  Open group
                </button>
              }
            >
              {list.length > 0 ? (
                <JointRows list={list} when={when} onEdit={setForm} />
              ) : (
                <Empty
                  text={`${g.name} has no budgets yet. One counts all that the group spends, whoever paid.`}
                  action={<button onClick={() => setForm({ target: false, group: g.id })}>Add one</button>}
                />
              )}
            </Card>
          )
        );
      })}
      {form && <BudgetForm {...form} onClose={() => setForm(null)} />}
    </Page>
  );
}
