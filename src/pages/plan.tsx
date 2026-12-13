import { useMemo, useState } from 'react';
import type { Budget, Holding, HoldingKind, ID, Period, Plan, Recurring } from '../lib/types';
import { fmt, rescale } from '../lib/money';
import { balances, inRange, sumLines, tagPath, toBase } from '../lib/ledger';
import {
  breakdown,
  budgetStatus,
  comparable,
  cumulative,
  dueDates,
  forecast,
  holdingValue,
  monthly,
  monthlyTrend,
  movers,
  nextDate,
  periodIncome,
  project,
  topBudgets,
  worthHistory,
} from '../lib/planning';
import {
  addDays,
  addMonths,
  daysBetween,
  fmtDate,
  FREQ_LABEL,
  iso,
  occurrences,
  parse,
  periodLabel,
  periodRange,
  today,
} from '../lib/dates';
import { db, postOccurrence, uid } from '../lib/db';
import {
  AccountSelect,
  Amount,
  Card,
  Confirm,
  Empty,
  fail,
  Field,
  go,
  Icon,
  Money,
  Page,
  Seg,
  Sheet,
  TagPicker,
  toast,
  useCurrencyChange,
  useData,
  useRoute,
} from '../ui/common';
import { Bars, ColumnChart, LineChart, Meter } from '../ui/charts';
import { Num } from '../ui/SplitEditor';
import { TxForm, TYPE_LABEL } from '../ui/TxForm';
import { ACCOUNT_TYPES, monthName, useAct } from './core';

const PERIODS: [Period, string][] = [
  ['week', 'Week'],
  ['month', 'Month'],
  ['year', 'Year'],
];
const Stepper = ({ label, onStep }: { label: string; onStep: (n: number) => void }) => (
  <div className="stepper">
    <button className="icon" aria-label="Previous" onClick={() => onStep(-1)}>
      <Icon n="left" />
    </button>
    <span aria-live="polite">{label}</span>
    <button className="icon" aria-label="Next" onClick={() => onStep(1)}>
      <Icon n="right" />
    </button>
  </div>
);

/* ---------- Budgets ---------- */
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
            await db.budgets.put({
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
                db.budgets.delete(b.id).then(() => {
                  onClose();
                  toast('Budget deleted.', { action: { label: 'Undo', run: () => void db.budgets.put(b) } });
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

/* ---------- Insights ---------- */
export function Insights() {
  const d = useData(),
    s = d.settings,
    cur = s.baseCurrency,
    { query } = useRoute();
  const [kind, setKind] = useState<'expense' | 'income'>(query.get('kind') === 'income' ? 'income' : 'expense'),
    [period, setPeriod] = useState<Period>('month'),
    [off, setOff] = useState(0),
    [parent, setParent] = useState<ID | null>(null);
  const r = periodRange(period, today(), s, off),
    prev = periodRange(period, today(), s, off - 1);
  const v = useMemo(() => {
    const cmp = comparable(r, prev),
      a = d.transactions.filter(t => inRange(t, r)),
      b = d.transactions.filter(t => inRange(t, cmp));
    return {
      slices: breakdown(a, d, kind, parent),
      move: movers(breakdown(a, d, kind), breakdown(b, d, kind)).slice(0, 5),
      total: sumLines(a, kind, s),
      before: sumLines(b, kind, s),
      partial: cmp.to !== prev.to,
      now: cumulative(d.transactions, r, kind, d, r.to > today() ? today() : r.to),
      then: cumulative(d.transactions, prev, kind, d),
      trend: monthlyTrend(d),
      worth: worthHistory(d),
    };
  }, [d, kind, period, off, parent]);
  const days = Math.max(v.then.length, daysBetween(r.from, r.to) + 1),
    diff = v.total - v.before,
    noun = kind === 'expense' ? 'Spent' : 'Received',
    bal = balances(d);
  const name = (id: ID | null) => (id ? tagPath(d.tags, id) : 'Untagged'),
    alloc = Object.entries(ACCOUNT_TYPES)
      .map(([k, l]) => ({
        key: k,
        name: l,
        value: d.accounts
          .filter(a => a.type === k)
          .reduce((x, a) => x + Math.max(0, toBase(bal[a.id], a.currency, s)), 0),
      }))
      .filter(x => x.value)
      .sort((a, b) => b.value - a.value);
  const assets = alloc.reduce((a, x) => a + x.value, 0);
  if (!d.transactions.length)
    return (
      <Page title="Insights">
        <Empty text="Reports appear here once you have some transactions." />
      </Page>
    );
  return (
    <Page title="Insights">
      <div className="row wrap">
        <Seg
          label="Show"
          value={kind}
          options={[
            ['expense', 'Spending'],
            ['income', 'Income'],
          ]}
          onChange={k => {
            setKind(k);
            setParent(null);
          }}
        />
        <Seg
          label="Period"
          value={period}
          options={PERIODS}
          onChange={p => {
            setPeriod(p);
            setOff(0);
          }}
        />
        <Stepper label={periodLabel(period, r, s)} onStep={n => setOff(off + n)} />
      </div>
      <Card>
        <p className="muted">{noun}</p>
        <p className="hero">{fmt(v.total, cur)}</p>
        <p className="muted">
          {diff === 0 ? 'The same as' : `${fmt(Math.abs(diff), cur)} ${diff > 0 ? 'more' : 'less'} than`}{' '}
          {v.partial ? `this point in the previous ${period}` : `the previous ${period}`}
        </p>
        {period !== 'year' && (
          <LineChart
            title={`${noun} so far, compared with the previous ${period}`}
            cur={cur}
            labels={Array.from({ length: days }, (_, i) =>
              period === 'week'
                ? parse(addDays(r.from, i)).toLocaleDateString(undefined, { weekday: 'short' })
                : `Day ${i + 1}`,
            )}
            series={[
              { name: `Previous ${period}`, values: v.then, color: 'var(--quiet)' },
              { name: `This ${period}`, values: v.now, color: 'var(--accent)' },
            ]}
          />
        )}
      </Card>
      <div className="cols">
        <Card
          title={parent ? name(parent) : 'By category'}
          aside={
            parent && (
              <button className="link" onClick={() => setParent(d.tags.find(t => t.id === parent)?.parentId ?? null)}>
                Back
              </button>
            )
          }
        >
          {v.slices.length ? (
            <Bars
              cur={cur}
              onPick={k =>
                k === parent || !d.tags.some(t => t.parentId === k)
                  ? go(`transactions?${k ? `tag=${k}` : 'untagged=1'}&from=${r.from}&to=${r.to}`)
                  : setParent(k)
              }
              rows={v.slices.map(x => ({
                key: x.tagId ?? '',
                name: x.tagId === parent && parent ? `${name(parent)} (no sub-tag)` : name(x.tagId),
                value: x.amount,
                pick: true,
                note: v.total > 0 ? `${Math.round((x.amount / v.total) * 100)}%` : undefined,
              }))}
            />
          ) : (
            <Empty text="Nothing in this period." />
          )}
        </Card>
        <Card title="Biggest changes">
          {v.move.length ? (
            <ul className="rows">
              {v.move.map(m => (
                <li key={m.tagId ?? ''}>
                  <div>
                    <span>
                      {name(m.tagId)}
                      <small>
                        {fmt(m.before, cur)} to {fmt(m.now, cur)}
                      </small>
                    </span>
                    <b className="num">{fmt(m.change, cur, { sign: true })}</b>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty text="No change from the previous period." />
          )}
        </Card>
      </div>
      <Card title="Income and spending, last 12 months">
        <ColumnChart
          title="Monthly income and spending"
          cur={cur}
          labels={v.trend.map(t => monthName(t.date))}
          series={[
            { name: 'Income', values: v.trend.map(t => t.income), color: 'var(--series-1)' },
            { name: 'Spending', values: v.trend.map(t => t.expense), color: 'var(--series-2)' },
          ]}
        />
      </Card>
      <div className="cols">
        <Card title="Net worth, last 12 months">
          <LineChart
            title="Net worth"
            cur={cur}
            labels={v.worth.map(h => monthName(h.date))}
            series={[{ name: 'Net worth', values: v.worth.map(h => h.value), color: 'var(--accent)', area: true }]}
          />
          {d.holdings.length > 0 && <small>Earlier months use today’s value for holdings.</small>}
        </Card>
        <Card title="Where your assets are">
          {alloc.length ? (
            <Bars cur={cur} rows={alloc.map(a => ({ ...a, note: `${Math.round((a.value / assets) * 100)}%` }))} />
          ) : (
            <Empty text="No accounts with a positive balance." />
          )}
        </Card>
      </div>
    </Page>
  );
}

/* ---------- Repeating and calendar ---------- */
export function RecurringPage() {
  const d = useData(),
    act = useAct(),
    [off, setOff] = useState(0),
    [edit, setEdit] = useState<Recurring | null>(null),
    [del, setDel] = useState<Recurring | null>(null),
    [day, setDay] = useState<string | null>(null);
  const now = parse(today()),
    first = iso(new Date(now.getFullYear(), now.getMonth() + off, 1)),
    last = addDays(addMonths(first, 1), -1),
    lead = (parse(first).getDay() - d.settings.weekStart + 7) % 7;
  const due = d.recurring
    .flatMap(r => dueDates(r).map(date => ({ r, date })))
    .sort((a, b) => a.date.localeCompare(b.date));
  const items = useMemo(() => {
    const m: Record<string, { name: string; future: boolean }[]> = {};
    const put = (k: string, name: string, future: boolean) => (m[k] ??= []).push({ name, future });
    for (const t of d.transactions)
      if (t.date >= first && t.date <= last) put(t.date, t.description || TYPE_LABEL[t.type], false);
    for (const r of d.recurring)
      for (const x of occurrences(
        r,
        r.doneThrough && addDays(r.doneThrough, 1) > first ? addDays(r.doneThrough, 1) : first,
        last,
      ))
        put(x, r.template.description || TYPE_LABEL[r.template.type], true);
    return m;
  }, [d, first]);
  const week = Array.from({ length: 7 }, (_, i) =>
    new Date(2023, 0, 1 + ((i + d.settings.weekStart) % 7)).toLocaleDateString(undefined, { weekday: 'short' }),
  );
  return (
    <Page
      title="Repeating"
      actions={
        <button className="primary" onClick={() => act.add()}>
          Add transaction
        </button>
      }
    >
      {due.length > 0 && (
        <Card title="Due now">
          <ul className="rows">
            {due.map(({ r, date }, i) => {
              const firstOfSeries = due.findIndex(x => x.r.id === r.id) === i;
              return (
                <li key={r.id + date}>
                  <div>
                    <span>
                      {r.template.description || TYPE_LABEL[r.template.type]}
                      <small>
                        {fmtDate(date)}, {fmt(r.template.amount, r.template.currency)}
                      </small>
                    </span>
                    {firstOfSeries ? (
                      <span className="row">
                        <button
                          className="primary"
                          onClick={() => postOccurrence(r.id, date, true).then(() => toast('Transaction added.'), fail)}
                        >
                          Add
                        </button>
                        <button onClick={() => postOccurrence(r.id, date, false).catch(fail)}>Skip</button>
                      </span>
                    ) : (
                      <small>after the earlier one</small>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      <Card>
        <div className="row">
          <Stepper label={fmtDate(first, { month: 'long', year: 'numeric' })} onStep={n => setOff(off + n)} />
        </div>
        <div className="cal">
          {week.map(w => (
            <b key={w}>{w}</b>
          ))}
          {Array.from({ length: lead }, (_, i) => (
            <span key={i} />
          ))}
          {Array.from({ length: parse(last).getDate() }, (_, i) => {
            const date = addDays(first, i),
              list = items[date] ?? [];
            return (
              <button
                key={date}
                className={date === today() ? 'day now' : 'day'}
                onClick={() => setDay(date)}
                aria-label={`${fmtDate(date)}, ${list.length} items`}
              >
                <span>{i + 1}</span>
                {list.slice(0, 2).map((x, k) => (
                  <small key={k} className={x.future ? 'future' : ''}>
                    {x.name}
                  </small>
                ))}
                {list.length > 2 && <small>+{list.length - 2}</small>}
                {list.length > 0 && <i className="dot" />}
              </button>
            );
          })}
        </div>
      </Card>
      {d.recurring.length ? (
        <Card title="All repeating transactions">
          <ul className="rows roomy">
            {d.recurring.map(r => {
              const n = nextDate(r);
              return (
                <li key={r.id}>
                  <div>
                    <span>
                      {r.template.description || TYPE_LABEL[r.template.type]}
                      <small>
                        {FREQ_LABEL[r.freq]}, {n ? `next ${fmtDate(n)}` : 'finished'}
                        {r.autoAdd ? ', added automatically' : ''}
                      </small>
                    </span>
                    <span className="row wrap end">
                      <Money v={r.template.amount} cur={r.template.currency} />
                      <button onClick={() => setEdit(r)}>Edit</button>
                      <button onClick={() => setDel(r)}>Stop</button>
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      ) : (
        <Empty text="Nothing repeats yet. When you add a transaction, choose how often under Repeat. Shared bills such as rent can repeat too." />
      )}
      {edit && <TxForm recurring={edit} onClose={() => setEdit(null)} />}
      {del && (
        <Confirm
          title="Stop repeating?"
          text="Future entries stop. Transactions already added stay."
          label="Stop repeating"
          onClose={() => setDel(null)}
          onYes={() => db.recurring.delete(del.id)}
        />
      )}
      {day && (
        <Sheet title={fmtDate(day, { weekday: 'long', day: 'numeric', month: 'long' })} onClose={() => setDay(null)}>
          {items[day]?.length ? (
            <ul className="rows">
              {items[day].map((x, i) => (
                <li key={i}>
                  <div>
                    <span>{x.name}</span>
                    <small>{x.future ? 'Scheduled' : 'Recorded'}</small>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Nothing on this day.</p>
          )}
          <div className="actions">
            <button
              className="primary"
              onClick={() => {
                setDay(null);
                act.add({ date: day });
              }}
            >
              Add transaction
            </button>
            {items[day]?.length ? (
              <button onClick={() => go(`transactions?from=${day}&to=${day}`)}>View transactions</button>
            ) : null}
          </div>
        </Sheet>
      )}
    </Page>
  );
}

/* ---------- Forecast ---------- */
export function Forecast() {
  const d = useData(),
    cur = d.settings.baseCurrency,
    [days, setDays] = useState('90'),
    f = useMemo(() => forecast(d, Number(days)), [d, days]);
  const end = f.points.at(-1)!,
    start = f.points[0],
    low = f.points.reduce((a, p) => (p.value < a.value ? p : a));
  return (
    <Page
      title="Forecast"
      actions={
        <Seg
          label="How far ahead"
          value={days}
          options={[
            ['30', '30 days'],
            ['90', '3 months'],
            ['180', '6 months'],
            ['365', '1 year'],
          ]}
          onChange={setDays}
        />
      }
    >
      {f.warnings.map(w => {
        const a = d.accounts.find(x => x.id === w.accountId)!;
        return (
          <Card key={w.accountId} className="alerts">
            <ul>
              <li className="warn">
                <Icon n="alert" size={18} />
                <span>
                  {a.name} is expected to reach {fmt(w.balance, a.currency)} on {fmtDate(w.date)}.
                </span>
              </li>
            </ul>
          </Card>
        );
      })}
      <Card>
        <p className="muted">Expected on {fmtDate(end.date)}</p>
        <p className="hero">{fmt(end.value, cur)}</p>
        <p className="muted">
          {fmt(start.value, cur)} today. Lowest point {fmt(low.value, cur)} on {fmtDate(low.date)}.
        </p>
        <LineChart
          title="Forecast balance"
          cur={cur}
          height={240}
          labels={f.points.map(p => fmtDate(p.date))}
          series={[{ name: 'Balance', values: f.points.map(p => p.value), color: 'var(--accent)', area: true }]}
        />
        <small>
          Everyday accounts and cards together. Built from upcoming and repeating transactions, what is left in your
          budgets, and savings interest.
        </small>
      </Card>
      {f.events.length ? (
        <Card title="What is coming">
          <ul className="rows">
            {f.events.slice(0, 40).map((e, i) => (
              <li key={i}>
                <div>
                  <span>
                    {e.label}
                    <small>{fmtDate(e.date)}</small>
                  </span>
                  <Money v={e.amount} cur={cur} sign tone={e.amount > 0} />
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ) : (
        <Empty text="Add repeating transactions or budgets to make this forecast useful." />
      )}
    </Page>
  );
}

/* ---------- Investments ---------- */
const KINDS: Record<HoldingKind, string> = {
  stock: 'Stock',
  fund: 'Fund or ETF',
  bond: 'Bond',
  crypto: 'Crypto',
  cash: 'Cash',
  other: 'Other',
};
export function Investments() {
  const d = useData(),
    cur = d.settings.baseCurrency,
    [form, setForm] = useState<Holding | 'new' | null>(null),
    accts = d.accounts.filter(a => a.type === 'investment');
  const ac = (h: Holding) => d.accounts.find(a => a.id === h.accountId)?.currency ?? cur,
    val = (h: Holding) => toBase(holdingValue(h), ac(h), d.settings),
    cost = (h: Holding) => toBase(h.cost, ac(h), d.settings);
  const total = d.holdings.reduce((a, h) => a + val(h), 0),
    paid = d.holdings.reduce((a, h) => a + cost(h), 0),
    gain = total - paid;
  const alloc = Object.entries(KINDS)
    .map(([k, name]) => ({ key: k, name, value: d.holdings.filter(h => h.kind === k).reduce((a, h) => a + val(h), 0) }))
    .filter(x => x.value)
    .sort((a, b) => b.value - a.value);
  return (
    <Page
      title="Investments"
      actions={
        accts.length > 0 && (
          <button className="primary" onClick={() => setForm('new')}>
            Add holding
          </button>
        )
      }
    >
      {!accts.length ? (
        <Empty
          text="Add an account of type Investment first, then list what it holds."
          action={
            <button className="primary" onClick={() => go('accounts?new=1')}>
              Add an account
            </button>
          }
        />
      ) : (
        !d.holdings.length && <Empty text="No holdings yet. Add shares, funds or crypto with the price you paid." />
      )}
      {d.holdings.length > 0 && (
        <>
          <Card>
            <p className="muted">Portfolio value</p>
            <p className="hero">{fmt(total, cur)}</p>
            <p className={gain >= 0 ? 'pos' : 'neg'}>
              {fmt(gain, cur, { sign: true })}
              {paid > 0 && ` (${((gain / paid) * 100).toFixed(1)}%)`} since purchase
            </p>
          </Card>
          <Card title="Allocation">
            <Bars cur={cur} rows={alloc.map(a => ({ ...a, note: `${Math.round((a.value / total) * 100)}%` }))} />
          </Card>
          {accts.map(a => {
            const list = d.holdings.filter(h => h.accountId === a.id);
            return (
              list.length > 0 && (
                <Card key={a.id} title={a.name}>
                  <ul className="rows">
                    {list.map(h => {
                      const v = holdingValue(h),
                        g = v - h.cost;
                      return (
                        <li key={h.id}>
                          <button onClick={() => setForm(h)}>
                            <span>
                              {h.symbol}
                              <small>
                                {h.quantity} × {fmt(h.price, a.currency)}, {KINDS[h.kind]}
                              </small>
                            </span>
                            <span className="tx-amt">
                              <Money v={v} cur={a.currency} />
                              <small className={g >= 0 ? 'pos' : 'neg'}>{fmt(g, a.currency, { sign: true })}</small>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </Card>
              )
            );
          })}
          <p className="muted">Prices are the ones you enter. Update them when you want a fresh value.</p>
        </>
      )}
      {form && <HoldingForm h={form === 'new' ? undefined : form} onClose={() => setForm(null)} />}
    </Page>
  );
}
function HoldingForm({ h, onClose }: { h?: Holding; onClose: () => void }) {
  const d = useData(),
    [f, set] = useState<Partial<Holding>>(
      h ?? { kind: 'stock', symbol: '', accountId: d.accounts.find(a => a.type === 'investment' && !a.archived)?.id },
    );
  const cur = d.accounts.find(a => a.id === f.accountId)?.currency ?? d.settings.baseCurrency,
    ok = f.symbol?.trim() && f.accountId && f.quantity! > 0 && f.price !== undefined;
  useCurrencyChange(cur, (a, b) => set(o => ({ ...o, price: rescale(o.price, a, b), cost: rescale(o.cost, a, b) })));
  return (
    <Sheet title={h ? 'Edit holding' : 'Add holding'} onClose={onClose}>
      <form
        onSubmit={async e => {
          e.preventDefault();
          if (!ok) return;
          try {
            await db.holdings.put({
              id: h?.id ?? uid(),
              accountId: f.accountId!,
              symbol: f.symbol!.trim(),
              kind: f.kind!,
              quantity: f.quantity!,
              price: f.price!,
              cost: f.cost ?? Math.round(f.quantity! * f.price!),
            });
            onClose();
          } catch (x) {
            fail(x);
          }
        }}
      >
        <div className="grid2">
          <Field label="Name or symbol">
            <input data-focus value={f.symbol} onChange={e => set({ ...f, symbol: e.target.value })} />
          </Field>
          <Field label="Kind">
            <select value={f.kind} onChange={e => set({ ...f, kind: e.target.value as HoldingKind })}>
              {Object.entries(KINDS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Account">
            <AccountSelect
              value={f.accountId}
              onChange={accountId => set({ ...f, accountId })}
              filter={id => d.accounts.find(a => a.id === id)?.type === 'investment'}
            />
          </Field>
          <div className="field">
            <span>Quantity</span>
            <Num label="Quantity" value={f.quantity} onChange={quantity => set({ ...f, quantity })} />
          </div>
          <Field label={`Price now, each (${cur})`}>
            <Amount cur={cur} value={f.price} onChange={price => set({ ...f, price })} />
          </Field>
          <Field label="Total you paid" hint="Leave empty to use today’s value.">
            <Amount cur={cur} value={f.cost} onChange={c => set({ ...f, cost: c })} />
          </Field>
        </div>
        {!h && !d.holdings.some(x => x.accountId === f.accountId) && (
          <small>From now on this account is worth the total of its holdings.</small>
        )}
        <div className="actions">
          <button className="primary" disabled={!ok}>
            {h ? 'Save holding' : 'Add holding'}
          </button>
          {h && (
            <button
              type="button"
              className="danger"
              onClick={() =>
                db.holdings.delete(h.id).then(() => {
                  onClose();
                  toast('Holding deleted.', { action: { label: 'Undo', run: () => void db.holdings.put(h) } });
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

/* ---------- Retirement and long-term plan ---------- */
export function Retirement() {
  const d = useData(),
    cur = d.settings.baseCurrency,
    bal = balances(d),
    year = new Date().getFullYear();
  const savings = d.accounts
    .filter(a => !['house', 'vehicle'].includes(a.type))
    .reduce((a, x) => a + toBase(bal[x.id], x.currency, d.settings), 0);
  const [p, set] = useState<Partial<Plan>>(
      d.settings.plan ?? { retireAge: 65, lifeExpectancy: 95, returnPct: 6, inflationPct: 3, taxPct: 20, events: [] },
    ),
    [saved, setSaved] = useState(!!d.settings.plan);
  const age = year - (p.birthYear ?? 0),
    ready =
      !!p.birthYear &&
      age > 0 &&
      age < 110 &&
      p.income !== undefined &&
      p.expense !== undefined &&
      p.lifeExpectancy! > age &&
      p.lifeExpectancy! <= 120;
  const full = ready ? ({ ...p, retireExpense: p.retireExpense ?? p.expense } as Plan) : null,
    r = full && project(full, p.startSavings ?? savings);
  const upd = (o: Partial<Plan>) => {
      set({ ...p, ...o });
      setSaved(false);
    },
    ev = p.events ?? [],
    retIdx = r?.points.findIndex(x => x.age === p.retireAge) ?? -1;
  return (
    <Page title="Retirement">
      {r && (
        <Card>
          <p className="muted">{r.runsOut ? 'Savings run out at age' : 'Savings last beyond age'}</p>
          <p className="hero">{r.runsOut ?? p.lifeExpectancy}</p>
          <p className="muted">
            {r.atRetirement !== undefined
              ? `About ${fmt(r.atRetirement, cur)} when you stop working at ${p.retireAge}, in today’s money.`
              : 'In today’s money.'}
          </p>
          <LineChart
            title="Projected savings by age, in today’s money"
            cur={cur}
            height={240}
            labels={r.points.map(x => `Age ${x.age}`)}
            series={[{ name: 'Savings', values: r.points.map(x => x.value), color: 'var(--accent)', area: true }]}
            mark={retIdx > 0 ? { i: retIdx, text: `Retire at ${p.retireAge}` } : undefined}
          />
          <small>A simple projection with steady returns, not financial advice. Real markets vary.</small>
        </Card>
      )}
      <Card title="Your plan">
        <form
          onSubmit={async e => {
            e.preventDefault();
            if (!full) return;
            try {
              await db.settings.put({ ...d.settings, plan: full });
              setSaved(true);
              toast('Plan saved.');
            } catch (x) {
              fail(x);
            }
          }}
        >
          <div className="grid3">
            <div className="field">
              <span>Year of birth</span>
              <Num label="Year of birth" value={p.birthYear} onChange={birthYear => upd({ birthYear })} />
            </div>
            <div className="field">
              <span>Retire at age</span>
              <Num label="Retire at age" value={p.retireAge} onChange={v => upd({ retireAge: Math.round(v) })} />
            </div>
            <div className="field">
              <span>Plan until age</span>
              <Num
                label="Plan until age"
                value={p.lifeExpectancy}
                onChange={v => upd({ lifeExpectancy: Math.round(v) })}
              />
            </div>
            <Field label="Yearly income before tax">
              <Amount cur={cur} value={p.income} onChange={income => upd({ income })} />
            </Field>
            <Field label="Yearly spending now">
              <Amount cur={cur} value={p.expense} onChange={expense => upd({ expense })} />
            </Field>
            <Field label="Yearly spending, retired" hint="Empty means the same as now.">
              <Amount cur={cur} value={p.retireExpense} onChange={retireExpense => upd({ retireExpense })} />
            </Field>
            <div className="field">
              <span>Tax on income</span>
              <Num label="Tax" suffix="%" value={p.taxPct} onChange={taxPct => upd({ taxPct })} />
            </div>
            <div className="field">
              <span>Yearly return</span>
              <Num label="Return" suffix="%" value={p.returnPct} onChange={returnPct => upd({ returnPct })} />
            </div>
            <div className="field">
              <span>Inflation</span>
              <Num
                label="Inflation"
                suffix="%"
                value={p.inflationPct}
                onChange={inflationPct => upd({ inflationPct })}
              />
            </div>
            <Field label="Savings today" hint={`Empty uses your accounts: ${fmt(savings, cur)}.`}>
              <Amount signed cur={cur} value={p.startSavings} onChange={startSavings => upd({ startSavings })} />
            </Field>
          </div>
          <div className="field">
            <span>Big expenses on the way (in today’s money)</span>
            {ev.map((x, i) => (
              <div className="row" key={i}>
                <input
                  className="grow"
                  aria-label="What"
                  placeholder="House, education"
                  value={x.name}
                  onChange={e => upd({ events: ev.map((y, k) => (k === i ? { ...y, name: e.target.value } : y)) })}
                />
                <Num
                  label="Year"
                  value={x.year}
                  onChange={v => upd({ events: ev.map((y, k) => (k === i ? { ...y, year: v } : y)) })}
                />
                <Amount
                  aria-label="Cost"
                  cur={cur}
                  value={x.amount || undefined}
                  onChange={v => upd({ events: ev.map((y, k) => (k === i ? { ...y, amount: v ?? 0 } : y)) })}
                />
                <button
                  type="button"
                  className="icon"
                  aria-label="Remove"
                  onClick={() => upd({ events: ev.filter((_, k) => k !== i) })}
                >
                  <Icon n="x" size={16} />
                </button>
              </div>
            ))}
            <button type="button" onClick={() => upd({ events: [...ev, { name: '', year: year + 5, amount: 0 }] })}>
              Add an expense
            </button>
          </div>
          <div className="actions">
            <button className="primary" disabled={!ready || saved}>
              {saved ? 'Saved' : 'Save plan'}
            </button>
          </div>
        </form>
      </Card>
    </Page>
  );
}
