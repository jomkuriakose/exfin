/**
 * Repeating transactions and their calendar.
 * @module
 */
import { Fragment, useMemo, useState } from 'react';
import type { Data } from '../lib/types';
import { inScope } from '../lib/joint';
import { toBase } from '../lib/ledger';
import { fmt } from '../lib/money';
import { recurringTx } from '../lib/planning';
import { CYCLES, perCycle, regularPayments, repeatingCosts, type Cycle } from '../lib/reports';
import { Meter } from '../ui/charts';
import { addDays, addMonths, fmtDate, freqLabel, iso, occurrences, parse, today } from '../lib/dates';
import { Card, count, Empty, Field, go, Page, Sheet, useData, Stepper } from '../ui/common';
import { DueRows, dueOf, repeatName, RepeatRows } from '../ui/Repeat';
import { ScopeSwitch, useScoped } from '../ui/Scope';
import { TYPE_LABEL } from '../ui/TxForm';
import { useAct } from '../ui/act';

/** The Repeating page. */
export function RecurringPage() {
  const all = useData(),
    d = useScoped(),
    act = useAct(),
    [off, setOff] = useState(0),
    [day, setDay] = useState<string | null>(null);
  const now = parse(today()),
    first = iso(new Date(now.getFullYear(), now.getMonth() + off, 1)),
    last = addDays(addMonths(first, 1), -1),
    lead = (parse(first).getDay() - d.settings.weekStart + 7) % 7;
  // What is due waits for an answer, whatever is shown below it.
  const due = dueOf(all.recurring),
    list = useMemo(() => d.recurring.filter(r => inScope(recurringTx(r, r.startDate), d)), [d]);
  const items = useMemo(() => {
    const m: Record<string, { name: string; future: boolean }[]> = {};
    const put = (k: string, name: string, future: boolean) => (m[k] ??= []).push({ name, future });
    for (const t of d.transactions)
      if (t.date >= first && t.date <= last && inScope(t, d)) put(t.date, t.description || TYPE_LABEL[t.type], false);
    for (const r of list)
      for (const x of occurrences(
        r,
        r.doneThrough && addDays(r.doneThrough, 1) > first ? addDays(r.doneThrough, 1) : first,
        last,
      ))
        put(x, repeatName(r), true);
    return m;
  }, [d, list, first]);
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
          <DueRows due={due} />
        </Card>
      )}
      <ScopeSwitch />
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
              list = items[date] ?? [],
              more = list.length > 2 && `+${list.length - 2}`,
              said = [i + 1, ...list.slice(0, 2).map(x => x.name), more].filter(Boolean).join(' ');
            return (
              <button
                key={date}
                className={date === today() ? 'day now' : 'day'}
                onClick={() => setDay(date)}
                // It begins with what stands there, for someone who tells the device by voice what to press.
                aria-label={list.length ? `${said}, ${fmtDate(date)}` : fmtDate(date)}
              >
                <span>{i + 1}</span>{' '}
                {list.slice(0, 2).map((x, k) => (
                  <Fragment key={k}>
                    <small className={x.future ? 'future' : ''}>{x.name}</small>{' '}
                  </Fragment>
                ))}
                {more && <small>{more}</small>}
                {list.length > 0 && <i className="dot" />}
              </button>
            );
          })}
        </div>
      </Card>
      <Costs d={d} />
      {list.length ? (
        <Card title="All repeating transactions">
          <RepeatRows list={list} />
        </Card>
      ) : (
        <Empty
          text={
            d.recurring.length
              ? 'Nothing repeats here. Choose All mine to see everything.'
              : 'Nothing repeats yet. When you add a transaction, choose how often under Repeat. Shared bills such as rent can repeat too.'
          }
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
const CYCLE_NAME: Record<Cycle, string> = {
  week: 'Week',
  '2week': '2 weeks',
  month: 'Month',
  '3month': '3 months',
  '6month': '6 months',
  year: 'Year',
};
/** What repeating payments add up to, for the cycle the person chooses. */
function Costs({ d }: { d: Data }) {
  const cur = d.settings.baseCurrency,
    [cycle, setCycle] = useState<Cycle>('month'),
    c = useMemo(() => repeatingCosts(d, cycle), [d, cycle]),
    year = useMemo(() => repeatingCosts(d, 'year').total, [d]),
    found = useMemo(() => regularPayments(d), [d]),
    all = c.paid + c.due,
    foundCost = perCycle(
      found.reduce((a, x) => a + toBase(x.yearly, x.cur, d.settings), 0),
      cycle,
    ),
    name = CYCLE_NAME[cycle].toLowerCase();
  if (!c.items.length && !all && !found.length) return null;
  return (
    <Card title="What repeating payments cost">
      <Field label="Per">
        <select value={cycle} onChange={e => setCycle(e.target.value as Cycle)}>
          {CYCLES.map(k => (
            <option key={k} value={k}>
              {CYCLE_NAME[k]}
            </option>
          ))}
        </select>
      </Field>
      <p className="hero">{fmt(c.total, cur)}</p>
      <p className="muted">
        on average per {name}
        {cycle !== 'year' && c.total > 0 && `, which is ${fmt(year, cur)} a year`}
      </p>
      {all > 0 && (
        <>
          <Meter
            goal
            pct={c.paid / all}
            label={`${fmt(c.paid, cur)} of ${fmt(all, cur)} paid from ${fmtDate(c.range.from)} to ${fmtDate(c.range.to)}`}
          />
          <small>
            {fmtDate(c.range.from)} to {fmtDate(c.range.to)}: {fmt(c.paid, cur)} paid, {fmt(c.due, cur)} still to come
          </small>
        </>
      )}
      {c.items.length > 0 && (
        <ul className="rows">
          {c.items.map(x => (
            <li key={x.r.id}>
              <div>
                <span>
                  {repeatName(x.r)}
                  <small>
                    {fmt(x.once, cur)} {freqLabel(x.r.freq).toLowerCase()}
                    {x.r.template.type === 'shared' && d.scope?.who !== 'group' && ', your part'}
                  </small>
                </span>
                <b className="num">{fmt(x.amount, cur)}</b>
              </div>
            </li>
          ))}
        </ul>
      )}
      {found.length > 0 && (
        <p>
          {count(found.length, 'more payment')} {found.length === 1 ? 'seems' : 'seem'} to repeat, about{' '}
          {fmt(foundCost, cur)} per {name}. Not counted above.{' '}
          <button className="link" onClick={() => go('insights')}>
            See them in Insights
          </button>
        </p>
      )}
    </Card>
  );
}
