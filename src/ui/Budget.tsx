/**
 * A budget or target as a line with a bar, and the form to change one. Mine and those of joint groups look the same.
 * @module
 */
import { useState } from 'react';
import type { Budget, BudgetKind, Data, ID, JointBudget, Period } from '../lib/types';
import { addMonths, fmtDate, periodRange, today } from '../lib/dates';
import { groupOf, jointOf } from '../lib/joint';
import { fmt } from '../lib/money';
import { budgetName, budgetStatus, isTarget, pace, type TheirBudget } from '../lib/planning';
import { deleteJointBudget, saveJointBudget } from '../data/actions';
import { put, remove, uid } from '../data/store';
import { Meter } from './charts';
import { Amount, count, fail, Field, Seg, Sheet, TagMark, TagPicker, toast, useData } from './common';

const PERIODS: [Period, string][] = [
  ['week', 'Week'],
  ['month', 'Month'],
  ['year', 'Year'],
];
const DONE: Record<BudgetKind, string> = {
  expense: 'spent',
  income: 'received',
  saving: 'saved',
  invest: 'invested',
};
/** The first day of my month, some months from now. */
export const monthAt = (d: Data, off: number) => addMonths(periodRange('month', today(), d.settings).from, off);
/**
 * How a budget stands in the period that holds a day.
 * @param d the data to work it out with
 */
export function BudgetRow({
  b,
  d,
  cur,
  when,
  onEdit,
}: {
  b: Budget;
  d: Data;
  cur: string;
  when: string;
  onEdit: () => void;
}) {
  const st = budgetStatus(b, d, when),
    name = budgetName(b, d),
    goal = b.kind !== 'expense',
    way = isTarget(b) ? pace(b, d, when) : null,
    // A joint group's month can begin on another day than mine.
    other = periodRange(b.period, when, useData().settings).from !== st.range.from;
  return (
    <button className="budget" onClick={onEdit}>
      <span className="row">
        <b className="grow">
          <TagMark id={b.tagId} />
          {name}
        </b>
        <span>
          {goal
            ? st.left <= 0 && way
              ? 'Reached'
              : `${fmt(st.used, cur)} ${DONE[b.kind]}`
            : st.left >= 0
              ? `${fmt(st.left, cur)} left`
              : `${fmt(-st.left, cur)} over`}
        </span>
      </span>
      <Meter goal={goal} pct={st.pct} label={`${name}: ${fmt(st.used, cur)} of ${fmt(st.limit, cur)}`} />
      <small>
        {fmt(st.used, cur)} of {fmt(b.amount, cur)} per {b.period}
        {other && `, ${fmtDate(st.range.from)} to ${fmtDate(st.range.to)}`}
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
}
/** What the form is open for: a new budget or target, or one that exists, with the joint group it belongs to. */
export interface Editing {
  b?: Budget | JointBudget;
  target: boolean;
  group?: ID;
}
/** The budgets of a joint group, the same for everyone in it. */
export const JointRows = ({
  list,
  when,
  onEdit,
}: {
  list: TheirBudget[];
  when: string;
  onEdit: (e: Editing) => void;
}) =>
  list.map(({ g, b, d }) => (
    <BudgetRow
      key={b.id}
      b={b}
      d={d}
      cur={b.currency}
      when={when}
      onEdit={() => onEdit({ b, group: g.id, target: isTarget(b) })}
    />
  ));

/** Accounts to save in. */
const KEEPS = ['checking', 'savings', 'cash', 'wallet', 'other'];
/** Adds or changes a budget or a target. */
export function BudgetForm({ b, target, group, onClose }: Editing & { onClose: () => void }) {
  const [newId] = useState(uid);
  const d = useData(),
    s = d.settings,
    groups = [...jointOf(d.groups).values()].filter(x => !x.archived || x.id === group),
    [of, setOf] = useState(group),
    g = groups.find(x => x.id === of),
    cur = (b && 'currency' in b && b.currency) || s.baseCurrency,
    [f, set] = useState<Partial<Budget>>(
      b ?? { kind: target ? 'saving' : 'expense', period: 'month', rollover: false },
    ),
    [all, setAll] = useState(b ? !b.tagId : false);
  const clash = (g ? (g.joint.budgets ?? []) : d.budgets).some(
    x =>
      x.id !== b?.id &&
      x.kind === f.kind &&
      x.period === f.period &&
      (target ? (x.accountId ?? '') === (f.accountId ?? '') : (x.tagId ?? '') === (all ? '' : (f.tagId ?? '-'))),
  );
  const word = target ? 'target' : 'budget',
    accounts = d.accounts.filter(
      a =>
        a.id === f.accountId ||
        (!a.archived &&
          groupOf(a, d.groups)?.id === g?.id &&
          (f.kind === 'invest' ? a.type === 'investment' : KEEPS.includes(a.type))),
    ),
    // What a group saves is what its accounts gain.
    bare = target && !!g && !d.accounts.some(a => a.groupId === g.id),
    ok = !!f.amount && (target || all || !!f.tagId) && !clash && !bare;
  const save = () => {
    const body = {
      id: b?.id ?? newId,
      period: f.period!,
      amount: f.amount!,
      rollover: !!f.rollover,
      tagId: target || all ? undefined : f.tagId,
      accountId: target ? f.accountId : undefined,
      startDate: b?.startDate && b.rollover === f.rollover ? b.startDate : today(),
    };
    if (!g) return put('budgets', { ...body, kind: f.kind! });
    // Everyone's month begins on the day mine does now, or their numbers would differ.
    const starts =
      b?.period === f.period
        ? (b as JointBudget).starts
        : f.period === 'month'
          ? s.monthStart
          : f.period === 'week'
            ? s.weekStart
            : undefined;
    return saveJointBudget(g.id, { ...body, kind: f.kind!, currency: cur, starts });
  };
  return (
    <Sheet title={`${b ? 'Edit' : 'Add'} ${word}`} onClose={onClose}>
      <form
        onSubmit={async e => {
          e.preventDefault();
          if (!ok) return;
          try {
            await save();
            toast(target ? 'Target saved.' : 'Budget saved.');
            onClose();
          } catch (x) {
            fail(x);
          }
        }}
      >
        {groups.length > 0 && (!b || g) && (
          <Field
            label="Belongs to"
            hint={
              g &&
              `Everyone in ${g.name} sees this ${word} and can change it. It counts all of the group’s money, whoever paid.`
            }
          >
            <select
              disabled={!!b}
              value={of ?? ''}
              onChange={e => {
                const next = e.target.value || undefined;
                setOf(next);
                set({
                  ...f,
                  tagId: undefined,
                  accountId: undefined,
                });
              }}
            >
              <option value="">You</option>
              {groups.map(x => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {bare ? (
          <p className="note">
            Add a joint account to {g!.name} first. A target counts what the accounts of the group gain.
          </p>
        ) : target ? (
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
                f.kind === 'invest'
                  ? `What ${g ? 'the group puts into its' : 'you move to'} investment accounts or ${g ? 'buys' : 'buy'}, less what ${g ? 'it takes out or sells' : 'you take out or sell'}. Changes in price don’t count.`
                  : f.accountId
                    ? g
                      ? 'What is put into this account, less what is spent or taken out.'
                      : 'What you put into this account, less what you take out.'
                    : g
                      ? 'What all accounts of the group gain: income and money put in, less what is spent or taken out.'
                      : 'Your income less your spending. Money you invest or move between your accounts counts as saved.'
              }
            >
              <select value={f.accountId ?? ''} onChange={e => set({ ...f, accountId: e.target.value || undefined })}>
                <option value="">
                  {`Everything ${g ? 'the group' : 'I'} ${f.kind === 'invest' ? 'invest' : 'keep'}${g ? 's' : ''}`}
                </option>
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
              {f.kind === 'income' ? 'All income' : 'All spending'}, not one {g ? 'category' : 'tag'}
            </label>
            {!all && (
              <TagPicker
                key={of}
                single
                of={g?.id}
                label={g ? `Category of ${g.name}` : 'Tag'}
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
                (g ? deleteJointBudget(g.id, b.id) : remove('budgets', b.id)).then(() => {
                  onClose();
                  toast(target ? 'Target deleted.' : 'Budget deleted.', {
                    action: {
                      label: 'Undo',
                      run: () => void (g ? saveJointBudget(g.id, b as JointBudget) : put('budgets', b)),
                    },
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
