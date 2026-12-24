/**
 * Budgets.
 * @module
 */
import { useState } from 'react';
import { type Budget, type BudgetKind, type Period } from '../lib/types';
import { fmt } from '../lib/money';
import {
  budgetName,
  budgetStatus,
  isTarget,
  monthly,
  pace,
  periodIncome,
  topBudgets,
  toSetAside,
} from '../lib/planning';
import { addMonths, periodLabel, periodRange, today } from '../lib/dates';
import {
  Amount,
  Card,
  count,
  Empty,
  fail,
  Field,
  Page,
  Seg,
  Sheet,
  TagMark,
  TagPicker,
  toast,
  useData,
  Stepper,
} from '../ui/common';
import { Meter } from '../ui/charts';
import { put, remove, uid } from '../data/store';

const PERIODS: [Period, string][] = [
  ['week', 'Week'],
  ['month', 'Month'],
  ['year', 'Year'],
];
const TITLE: Record<BudgetKind, string> = {
  expense: 'Spending limits',
  income: 'Income targets',
  saving: 'Saving targets',
  invest: 'Investment targets',
};
const DONE: Record<BudgetKind, string> = {
  expense: 'spent',
  income: 'received',
  saving: 'saved',
  invest: 'invested',
};
/** The Budgets page. */
export function Budgets() {
  const d = useData(),
    s = d.settings,
    cur = s.baseCurrency,
    [off, setOff] = useState(0),
    [form, setForm] = useState<Budget | 'budget' | 'target' | null>(null);
  const date = addMonths(periodRange('month', today(), s).from, off),
    range = periodRange('month', date, s),
    when = off ? date : today();
  const { received, expected } = periodIncome(d, range),
    planned = topBudgets(d, 'expense').reduce((a, b) => a + monthly(b), 0),
    aside = toSetAside(d),
    free = received + expected - planned - aside;
  const section = (kind: BudgetKind) => {
    const list = d.budgets.filter(b => b.kind === kind);
    return (
      list.length > 0 && (
        <Card title={TITLE[kind]}>
          {list.map(b => {
            const st = budgetStatus(b, d, when),
              name = budgetName(b, d),
              goal = kind !== 'expense',
              way = isTarget(b) ? pace(b, d, when) : null;
            return (
              <button key={b.id} className="budget" onClick={() => setForm(b)}>
                <span className="row">
                  <b className="grow">
                    <TagMark id={b.tagId} />
                    {name}
                  </b>
                  <span>
                    {goal
                      ? st.left <= 0 && way
                        ? 'Reached'
                        : `${fmt(st.used, cur)} ${DONE[kind]}`
                      : st.left >= 0
                        ? `${fmt(st.left, cur)} left`
                        : `${fmt(-st.left, cur)} over`}
                  </span>
                </span>
                <Meter goal={goal} pct={st.pct} label={`${name}: ${fmt(st.used, cur)} of ${fmt(st.limit, cur)}`} />
                <small>
                  {fmt(st.used, cur)} of {fmt(b.amount, cur)} per {b.period}
                  {b.rollover && st.carry
                    ? st.carry > 0
                      ? `, plus ${fmt(st.carry, cur)} ${goal ? 'missing' : 'left'} from before`
                      : `, less ${fmt(-st.carry, cur)} ${goal ? 'extra' : 'overspent'} before`
                    : ''}
                  {way && way.left > 0 && (
                    <>
                      <br />
                      {way.days
                        ? `${fmt(way.left, cur)} to go, ${count(way.days, 'day')} left${way.aMonth ? `. That is ${fmt(way.aMonth, cur)} a month` : ''}`
                        : `${fmt(way.left, cur)} was missing`}
                    </>
                  )}
                  {way && way.of > 1 && (
                    <>
                      <br />
                      Reached in {way.reached} of the last {count(way.of, b.period)}
                    </>
                  )}
                </small>
              </button>
            );
          })}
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
          <button className="primary" onClick={() => setForm('budget')}>
            Add budget
          </button>
          <button onClick={() => setForm('target')}>Add target</button>
        </>
      }
    >
      {!d.budgets.length && (
        <Empty text="Set a limit for a category, or for all spending, and ExFin shows what is left as you go. With a target, you decide what to save or invest each month or year." />
      )}
      {d.budgets.some(b => b.kind === 'expense') && (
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
      {section('income')}
      {form && (
        <BudgetForm
          b={typeof form === 'string' ? undefined : form}
          target={form === 'target' || (typeof form === 'object' && isTarget(form))}
          onClose={() => setForm(null)}
        />
      )}
    </Page>
  );
}
/** Accounts to save in. */
const KEEPS = ['checking', 'savings', 'cash', 'wallet', 'other'];
function BudgetForm({ b, target, onClose }: { b?: Budget; target: boolean; onClose: () => void }) {
  const [newId] = useState(uid);
  const d = useData(),
    cur = d.settings.baseCurrency,
    [f, set] = useState<Partial<Budget>>(
      b ?? { kind: target ? 'saving' : 'expense', period: 'month', rollover: false },
    ),
    [all, setAll] = useState(b ? !b.tagId : false);
  const clash = d.budgets.some(
    x =>
      x.id !== b?.id &&
      x.kind === f.kind &&
      x.period === f.period &&
      (target ? (x.accountId ?? '') === (f.accountId ?? '') : (x.tagId ?? '') === (all ? '' : (f.tagId ?? '-'))),
  );
  const ok = !!f.amount && (target || all || !!f.tagId) && !clash,
    word = target ? 'target' : 'budget',
    accounts = d.accounts.filter(
      a =>
        a.id === f.accountId ||
        (!a.archived && (f.kind === 'invest' ? a.type === 'investment' : KEEPS.includes(a.type))),
    );
  return (
    <Sheet title={`${b ? 'Edit' : 'Add'} ${word}`} onClose={onClose}>
      <form
        onSubmit={async e => {
          e.preventDefault();
          if (!ok) return;
          try {
            await put('budgets', {
              id: b?.id ?? newId,
              kind: f.kind!,
              period: f.period!,
              amount: f.amount!,
              rollover: !!f.rollover,
              tagId: target || all ? undefined : f.tagId,
              accountId: target ? f.accountId : undefined,
              startDate: b?.startDate && b.rollover === f.rollover ? b.startDate : today(),
            });
            toast(target ? 'Target saved.' : 'Budget saved.');
            onClose();
          } catch (x) {
            fail(x);
          }
        }}
      >
        {target ? (
          <>
            <Seg<BudgetKind>
              label="Target type"
              value={f.kind!}
              options={[
                ['saving', 'Save'],
                ['invest', 'Invest'],
              ]}
              onChange={kind => set({ ...f, kind, accountId: undefined })}
            />
            <Field
              label="What counts"
              hint={
                f.accountId
                  ? 'What you put into this account, less what you take out.'
                  : f.kind === 'invest'
                    ? 'What you move to investment accounts or buy, less what you take out or sell. Changes in price don’t count.'
                    : 'Your income less your spending. Money you invest or move between your accounts counts as saved.'
              }
            >
              <select value={f.accountId ?? ''} onChange={e => set({ ...f, accountId: e.target.value || undefined })}>
                <option value="">{f.kind === 'invest' ? 'Everything I invest' : 'Everything I keep'}</option>
                {accounts.map(a => (
                  <option key={a.id} value={a.id}>
                    Money put into {a.name}
                  </option>
                ))}
              </select>
            </Field>
          </>
        ) : (
          <>
            <Seg
              label="Budget type"
              value={f.kind!}
              options={[
                ['expense', 'Spending limit'],
                ['income', 'Income target'],
              ]}
              onChange={kind => set({ ...f, kind })}
            />
            <label className="check">
              <input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} />{' '}
              {f.kind === 'income' ? 'All income' : 'All spending'}, not one tag
            </label>
            {!all && (
              <TagPicker
                single
                label="Tag"
                value={f.tagId ? [f.tagId] : []}
                onChange={v => set({ ...f, tagId: v[0] })}
              />
            )}
          </>
        )}
        <div className="grid2">
          <Field label={`Amount (${cur})`}>
            <Amount cur={cur} value={f.amount} onChange={amount => set({ ...f, amount })} />
          </Field>
          <Field label="Every">
            <select value={f.period} onChange={e => set({ ...f, period: e.target.value as Period })}>
              {PERIODS.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <label className="check">
          <input type="checkbox" checked={!!f.rollover} onChange={e => set({ ...f, rollover: e.target.checked })} />{' '}
          {target
            ? 'Carry what is missing (or extra) into the next period'
            : 'Carry what is left over (or overspent) into the next period'}
        </label>
        {clash && <small className="err">There is already a {word} like this.</small>}
        <div className="actions">
          <button className="primary" disabled={!ok}>
            {b ? 'Save' : 'Add'} {word}
          </button>
          {b && (
            <button
              type="button"
              className="danger"
              onClick={() =>
                remove('budgets', b.id).then(() => {
                  onClose();
                  toast(target ? 'Target deleted.' : 'Budget deleted.', {
                    action: { label: 'Undo', run: () => void put('budgets', b) },
                  });
                }, fail)
              }
            >
              Delete
            </button>
          )}
        </div>
      </form>
    </Sheet>
  );
}
