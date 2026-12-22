/**
 * Budgets.
 * @module
 */
import { useState } from 'react';
import { type Budget, type Period } from '../lib/types';
import { fmt } from '../lib/money';
import { tagPath } from '../lib/ledger';
import { budgetStatus, monthly, periodIncome, topBudgets } from '../lib/planning';
import { addMonths, periodLabel, periodRange, today } from '../lib/dates';
import { Amount, Card, Empty, fail, Field, Page, Seg, Sheet, TagPicker, toast, useData, Stepper } from '../ui/common';
import { Meter } from '../ui/charts';
import { put, remove, uid } from '../data/store';

const PERIODS: [Period, string][] = [
  ['week', 'Week'],
  ['month', 'Month'],
  ['year', 'Year'],
];
/** The Budgets page. */
export function Budgets() {
  const d = useData(),
    s = d.settings,
    cur = s.baseCurrency,
    [off, setOff] = useState(0),
    [form, setForm] = useState<Budget | 'new' | null>(null);
  const date = addMonths(periodRange('month', today(), s).from, off),
    range = periodRange('month', date, s),
    when = off ? date : today();
  const { received, expected } = periodIncome(d, range),
    planned = topBudgets(d, 'expense').reduce((a, b) => a + monthly(b), 0),
    free = received + expected - planned;
  const section = (kind: Budget['kind']) => {
    const list = d.budgets.filter(b => b.kind === kind);
    return (
      list.length > 0 && (
        <Card title={kind === 'expense' ? 'Spending limits' : 'Income targets'}>
          {list.map(b => {
            const st = budgetStatus(b, d, when),
              name = b.tagId ? tagPath(d.tags, b.tagId) : kind === 'expense' ? 'All spending' : 'All income';
            return (
              <button key={b.id} className="budget" onClick={() => setForm(b)}>
                <span className="row">
                  <b className="grow">{name}</b>
                  <span>
                    {kind === 'income'
                      ? `${fmt(st.used, cur)} received`
                      : st.left >= 0
                        ? `${fmt(st.left, cur)} left`
                        : `${fmt(-st.left, cur)} over`}
                  </span>
                </span>
                <Meter
                  pct={kind === 'income' ? Math.min(st.pct, 0.89) : st.pct}
                  label={`${name}: ${fmt(st.used, cur)} of ${fmt(st.limit, cur)}`}
                />
                <small>
                  {fmt(st.used, cur)} of {fmt(b.amount, cur)} per {b.period}
                  {b.rollover && st.carry
                    ? st.carry > 0
                      ? `, plus ${fmt(st.carry, cur)} left from before`
                      : `, less ${fmt(-st.carry, cur)} overspent before`
                    : ''}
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
          <button className="primary" onClick={() => setForm('new')}>
            Add budget
          </button>
        </>
      }
    >
      {!d.budgets.length && (
        <Empty text="Set a limit for a category, or for all spending, and ExFin shows what is left as you go." />
      )}
      {d.budgets.some(b => b.kind === 'expense') && (
        <Card>
          <p className="muted">Left to budget</p>
          <p className="hero">{fmt(free, cur)}</p>
          <p className="muted">
            {fmt(received, cur)} income received{expected > 0 && `, ${fmt(expected, cur)} expected`},{' '}
            {fmt(planned, cur)} budgeted
          </p>
        </Card>
      )}
      {section('expense')}
      {section('income')}
      {form && <BudgetForm b={form === 'new' ? undefined : form} onClose={() => setForm(null)} />}
    </Page>
  );
}
function BudgetForm({ b, onClose }: { b?: Budget; onClose: () => void }) {
  const d = useData(),
    cur = d.settings.baseCurrency,
    [f, set] = useState<Partial<Budget>>(b ?? { kind: 'expense', period: 'month', rollover: false }),
    [all, setAll] = useState(b ? !b.tagId : false);
  const clash = d.budgets.some(
    x =>
      x.id !== b?.id && x.kind === f.kind && x.period === f.period && (x.tagId ?? '') === (all ? '' : (f.tagId ?? '-')),
  );
  const ok = !!f.amount && (all || !!f.tagId) && !clash;
  return (
    <Sheet title={b ? 'Edit budget' : 'Add budget'} onClose={onClose}>
      <form
        onSubmit={async e => {
          e.preventDefault();
          if (!ok) return;
          try {
            await put('budgets', {
              id: b?.id ?? uid(),
              kind: f.kind!,
              period: f.period!,
              amount: f.amount!,
              rollover: !!f.rollover,
              tagId: all ? undefined : f.tagId,
              startDate: b?.startDate && b.rollover === f.rollover ? b.startDate : today(),
            });
            toast('Budget saved.');
            onClose();
          } catch (x) {
            fail(x);
          }
        }}
      >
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
          <TagPicker single label="Tag" value={f.tagId ? [f.tagId] : []} onChange={v => set({ ...f, tagId: v[0] })} />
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
          Carry what is left over (or overspent) into the next period
        </label>
        {clash && <small className="err">There is already a budget like this.</small>}
        <div className="actions">
          <button className="primary" disabled={!ok}>
            {b ? 'Save budget' : 'Add budget'}
          </button>
          {b && (
            <button
              type="button"
              className="danger"
              onClick={() =>
                remove('budgets', b.id).then(() => {
                  onClose();
                  toast('Budget deleted.', { action: { label: 'Undo', run: () => void put('budgets', b) } });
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
