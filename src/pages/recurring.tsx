/**
 * Repeating transactions and their calendar.
 * @module
 */
import { useMemo, useState } from 'react';
import { type Recurring } from '../lib/types';
import { fmt } from '../lib/money';
import { dueDates, nextDate } from '../lib/planning';
import { addDays, addMonths, fmtDate, FREQ_LABEL, iso, occurrences, parse, today } from '../lib/dates';
import { Card, Confirm, Empty, fail, go, Money, Page, Sheet, toast, useData, Stepper } from '../ui/common';
import { TxForm, TYPE_LABEL } from '../ui/TxForm';
import { remove } from '../data/store';
import { postOccurrence } from '../data/actions';
import { useAct } from '../ui/TxList';

/** The Repeating page. */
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
          onYes={() => remove('recurring', del.id)}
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
