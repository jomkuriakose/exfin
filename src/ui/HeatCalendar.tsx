/**
 * Transactions as a calendar: a month, or a whole year, with the days coloured by what happened on them.
 * @module
 */
import { useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { addDays, addMonths, fmtDate, parse, today } from '../lib/dates';
import { byDay, heatOf, HEATS, isHeat, scaleOf, type Heat, type Scale } from '../lib/heat';
import { fmt } from '../lib/money';
import type { Data, Tx } from '../lib/types';
import { local, useStore } from '../data/store';
import { useAct } from './act';
import { Card, count, Field, Icon, Seg, Stepper, useData } from './common';
import { TxList } from './TxList';

const LONG: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' };
const firstOf = (day: string) => `${day.slice(0, 8)}01`;
const daysOf = (first: string) =>
  Array.from({ length: Number(addDays(addMonths(first, 1), -1).slice(8)) }, (_, i) => addDays(first, i));

/** A value of a day as text: in full, short, or as short as it gets. */
type Show = (v: number, how?: 'compact' | 'bare') => string;
/**
 * The calendar, with the transactions of the chosen day below it.
 * @param d all data, as the person looks at spending
 */
export function HeatCalendar({ txs, d }: { txs: Tx[]; d: Data }) {
  const act = useAct(),
    cur = d.settings.baseCurrency,
    now = today(),
    grid = useRef<HTMLDivElement>(null);
  const saved = useStore().device.heat,
    [what, setWhat] = useState<Heat>(isHeat(saved) ? saved : 'spent'),
    [span, setSpan] = useState<'month' | 'year'>('month'),
    [day, setDay] = useState(now);
  const first = firstOf(day),
    year = day.slice(0, 4),
    months = span === 'month' ? [first] : Array.from({ length: 12 }, (_, i) => addMonths(`${year}-01-01`, i));
  const days = useMemo(() => byDay(txs), [txs]),
    values = useMemo(() => {
      const m = new Map<string, number>(),
        within = span === 'month' ? first.slice(0, 7) : year;
      for (const [date, list] of days) if (date.startsWith(within)) m.set(date, heatOf(what, list, d));
      return m;
    }, [days, d, what, span, first.slice(0, 7), year]),
    scale = useMemo(() => scaleOf([...values.values()]), [values]);
  const show: Show = (v, how) => (HEATS[what].money ? fmt(v, cur, how && { [how]: true }) : String(v)),
    say = (date: string) => {
      const n = days.get(date)?.length ?? 0;
      return `${fmtDate(date, LONG)}: ${n ? `${HEATS[what].money ? `${HEATS[what].label} ${show(values.get(date) ?? 0)}, ` : ''}${count(n, 'transaction')}` : 'no transactions'}`;
    };
  const list = days.get(day) ?? [];
  return (
    <>
      <Card>
        <div className="row wrap heat-top">
          <Seg
            label="How much the calendar shows"
            value={span}
            options={[
              ['month', 'Month'],
              ['year', 'Year'],
            ]}
            onChange={setSpan}
          />
          <Stepper
            label={span === 'month' ? fmtDate(first, { month: 'long', year: 'numeric' }) : year}
            onStep={n => setDay(addMonths(day, span === 'month' ? n : n * 12))}
          />
          {!day.startsWith(span === 'month' ? now.slice(0, 7) : now.slice(0, 4)) && (
            <button onClick={() => setDay(now)}>Today</button>
          )}
        </div>
        <Field label="Colour the days by">
          <select
            value={what}
            onChange={e => {
              setWhat(e.target.value as Heat);
              void local.set('heat', e.target.value);
            }}
          >
            {Object.entries(HEATS).map(([k, x]) => (
              <option key={k} value={k}>
                {x.label}
              </option>
            ))}
          </select>
        </Field>
        <div
          ref={grid}
          className={span === 'year' ? 'heat-year' : undefined}
          onKeyDown={e => {
            const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
            if (!step || !(e.target as HTMLElement).matches('.heat-day')) return;
            e.preventDefault();
            flushSync(() => setDay(addDays(day, step)));
            grid.current?.querySelector<HTMLElement>('.heat-day[tabindex="0"]')?.focus();
          }}
        >
          {months.map(m => (
            <Month
              key={m}
              first={m}
              small={span === 'year'}
              day={day}
              values={values}
              scale={scale}
              show={show}
              say={say}
              onDay={x => {
                setDay(x);
                setSpan('month');
              }}
              onAdd={date => act.add({ date })}
            />
          ))}
        </div>
        <Key scale={scale} show={show} both={[...values.values()].some(v => v < 0)} />
      </Card>
      {span === 'month' && (
        <Card
          className="oneday"
          title={fmtDate(day, LONG)}
          aside={<button onClick={() => act.add({ date: day })}>Add transaction</button>}
        >
          {list.length ? <TxList txs={list} /> : <p className="muted">No transactions on this day.</p>}
        </Card>
      )}
    </>
  );
}
function Month({
  first,
  small,
  day,
  values,
  scale,
  show,
  say,
  onDay,
  onAdd,
}: {
  first: string;
  small: boolean;
  day: string;
  values: Map<string, number>;
  scale: Scale;
  show: Show;
  say: (date: string) => string;
  onDay: (date: string) => void;
  onAdd: (date: string) => void;
}) {
  const { weekStart } = useData().settings,
    now = today(),
    lead = (parse(first).getDay() - weekStart + 7) % 7;
  return (
    <section className={small ? 'heat small' : 'heat'}>
      {small && <h2>{fmtDate(first, { month: 'long' })}</h2>}
      <div className="heat-days">
        {Array.from({ length: 7 }, (_, i) => (
          <small key={i} aria-hidden>
            {new Date(2023, 0, 1 + ((i + weekStart) % 7)).toLocaleDateString(undefined, {
              weekday: small ? 'narrow' : 'short',
            })}
          </small>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`l${i}`} />
        ))}
        {daysOf(first).map(date => {
          const v = values.get(date) ?? 0,
            level = scale.level(v);
          return (
            <div key={date} className="heat-cell">
              <button
                className="heat-day"
                data-level={Math.abs(level) || undefined}
                data-less={level < 0 || undefined}
                tabIndex={date === day ? 0 : -1}
                aria-label={say(date)}
                aria-pressed={small ? undefined : date === day}
                aria-current={date === now ? 'date' : undefined}
                title={say(date)}
                onClick={() => onDay(date)}
              >
                <span>{Number(date.slice(8))}</span>
                {!small && v !== 0 && (
                  <>
                    <b>{show(v, 'compact')}</b>
                    <b className="narrow">{show(v, 'bare')}</b>
                  </>
                )}
              </button>
              {!small && (
                <button
                  className="heat-add"
                  aria-label={`Add a transaction on ${fmtDate(date, LONG)}`}
                  tabIndex={date === day ? 0 : -1}
                  onClick={() => onAdd(date)}
                >
                  <Icon n="plus" size={16} />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
/** What the colours stand for. */
function Key({ scale, show, both }: { scale: Scale; show: Show; both: boolean }) {
  if (!scale.tops.some(v => v !== undefined)) return <p className="muted">Nothing to colour in this time.</p>;
  return (
    <div className="heat-key">
      {scale.tops.map(
        (v, i) =>
          v !== undefined && (
            <span key={i}>
              <i data-level={i + 1} />
              {both && <i data-level={i + 1} data-less />}
              up to {show(v, 'compact')}
            </span>
          ),
      )}
      {both && <span>The second colour: more went out than came in.</span>}
    </div>
  );
}
