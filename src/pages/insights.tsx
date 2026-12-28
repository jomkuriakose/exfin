/**
 * Reports.
 * @module
 */
import { useMemo, useState } from 'react';
import { type ID, type Period } from '../lib/types';
import { fmt } from '../lib/money';
import { tagIcon } from '../lib/tagicons';
import { holdingsIn } from '../lib/invest';
import { groupOf, inScope } from '../lib/joint';
import { balances, inRange, sumLines, tagPath, worthOf } from '../lib/ledger';
import { breakdown, comparable, cumulative, monthlyTrend, movers, worthHistory } from '../lib/planning';
import { regularPayments, safety, topPlaces } from '../lib/reports';
import { addDays, daysBetween, fmtDate, freqLabel, parse, periodLabel, periodRange, today } from '../lib/dates';
import { Card, Empty, go, Page, Seg, TagMark, useData, useRoute, Stepper } from '../ui/common';
import { Bars, ColumnChart, LineChart } from '../ui/charts';
import { ACCOUNT_TYPES, monthName } from '../ui/TxList';
import { ScopeSwitch, useScoped } from '../ui/Scope';

const PERIODS: [Period, string][] = [
  ['week', 'Week'],
  ['month', 'Month'],
  ['year', 'Year'],
];
/** The Insights page. */
export function Insights() {
  const all = useData(),
    d = useScoped(),
    s = d.settings,
    cur = s.baseCurrency,
    { query } = useRoute();
  const whole = d.scope?.who === 'group',
    // With accounts of its own, a group has an income and something to its name.
    joint = d.accounts.some(a => groupOf(a, d.groups)),
    owns = joint ? d : all,
    bare = whole && !joint,
    [chosen, setKind] = useState<'expense' | 'income'>(query.get('kind') === 'income' ? 'income' : 'expense'),
    kind = bare ? 'expense' : chosen,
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
      total: sumLines(a, kind, d),
      before: sumLines(b, kind, d),
      partial: cmp.to !== prev.to,
      now: cumulative(d.transactions, r, kind, d, r.to > today() ? today() : r.to),
      then: cumulative(d.transactions, prev, kind, d),
      trend: monthlyTrend(d),
      worth: worthHistory(owns),
    };
  }, [d, owns, kind, period, off, parent]);
  // What is kept, and how long money lasts, is about all that is mine. With the whole group, such cards are left out.
  const safe = useMemo(() => safety(all), [all]),
    regular = useMemo(() => regularPayments({ ...d, transactions: d.transactions.filter(t => inScope(t, d)) }), [d]),
    places = useMemo(
      () =>
        topPlaces(
          d.transactions.filter(t => inRange(t, r)),
          d,
        ),
      [d, r.from, r.to],
    );
  const days = Math.max(v.then.length, daysBetween(r.from, r.to) + 1),
    diff = v.total - v.before,
    noun = kind === 'expense' ? 'Spent' : 'Received',
    bal = balances(d);
  const name = (id: ID | null) => (id ? tagPath(d.tags, id) : whole ? 'No category' : 'Untagged'),
    alloc = Object.entries(ACCOUNT_TYPES)
      .map(([k, l]) => ({
        key: k,
        name: l,
        value: d.accounts.filter(a => a.type === k).reduce((x, a) => x + Math.max(0, worthOf(bal[a.id], a, owns)), 0),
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
      <ScopeSwitch />
      <div className="row wrap">
        {!bare && (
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
        )}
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
                mark: tagIcon(d.tags, x.tagId),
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
                      <TagMark id={m.tagId} />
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
      <Card title={bare ? 'Spending, last 12 months' : 'Income and spending, last 12 months'}>
        <ColumnChart
          title={bare ? 'Monthly spending' : 'Monthly income and spending'}
          cur={cur}
          labels={v.trend.map(t => monthName(t.date))}
          series={[
            ...(bare ? [] : [{ name: 'Income', values: v.trend.map(t => t.income), color: 'var(--series-1)' }]),
            { name: 'Spending', values: v.trend.map(t => t.expense), color: 'var(--series-2)' },
          ]}
        />
      </Card>
      <div className="cols">
        {!whole && (
          <Card title="How safe you are">
            {safe.rate === undefined && safe.lasts === undefined ? (
              <Empty text="Appears after your first full month." />
            ) : (
              <ul className="rows">
                {safe.rate !== undefined && (
                  <li>
                    <div>
                      <span>
                        {safe.rate >= 0 ? 'You keep' : 'You spend more than you earn, by'}
                        <small>
                          of your income, on average over{' '}
                          {safe.months === 1 ? 'the last full month' : `${safe.months} full months`}
                        </small>
                      </span>
                      <b className={safe.rate >= 0 ? 'num pos' : 'num neg'}>{Math.round(Math.abs(safe.rate) * 100)}%</b>
                    </div>
                  </li>
                )}
                {safe.lasts !== undefined && (
                  <li>
                    <div>
                      <span>
                        Your money would last
                        <small>
                          without income, from {fmt(safe.atHand, cur)} in bank, cash and card accounts. Often suggested:
                          3 to 6 months.
                        </small>
                      </span>
                      <b className="num">
                        {safe.lasts < 24 ? `${+safe.lasts.toFixed(1)} months` : `${Math.floor(safe.lasts / 12)} years`}
                      </b>
                    </div>
                  </li>
                )}
              </ul>
            )}
          </Card>
        )}
        <Card title={whole ? 'Where the group spends most' : 'Where you spend most'}>
          {places.length ? (
            <Bars
              cur={cur}
              onPick={k => go(`transactions?q=${encodeURIComponent(k)}&from=${r.from}&to=${r.to}`)}
              rows={places.map(x => ({
                key: x.name,
                name: x.name,
                value: x.amount,
                pick: true,
                note: x.times === 1 ? 'once' : `${x.times} times`,
              }))}
            />
          ) : (
            <Empty text="No spending with a description in this period." />
          )}
        </Card>
      </div>
      {regular.length > 0 && (
        <Card title="Payments that keep coming back">
          <ul className="rows">
            {regular.slice(0, 10).map(x => (
              <li key={x.name + x.cur}>
                <button onClick={() => go(`transactions?q=${encodeURIComponent(x.name)}`)}>
                  <span>
                    {x.name}
                    <small>
                      {freqLabel(x.every).toLowerCase()}, last on {fmtDate(x.last)}
                    </small>
                  </span>
                  <span className="tx-amt">
                    <b className="num">{fmt(x.amount, x.cur)}</b>
                    <small>{fmt(x.yearly, x.cur)} a year</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <small>Found by description, amount and dates. Those you set up as repeating are not listed.</small>
        </Card>
      )}
      {!bare && (
        <div className="cols">
          <Card title={whole ? 'What the group has, last 12 months' : 'Net worth, last 12 months'}>
            {v.worth.length > 1 ? (
              <LineChart
                title="Net worth"
                cur={cur}
                labels={v.worth.map(h => monthName(h.date))}
                series={[{ name: 'Net worth', values: v.worth.map(h => h.value), color: 'var(--accent)', area: true }]}
              />
            ) : (
              <Empty text="This chart begins next month. ExFin knows your balances from the day you add your accounts." />
            )}
            {v.worth.length > 1 && holdingsIn(d).length > 0 && (
              <small>Earlier months use today’s value for holdings.</small>
            )}
          </Card>
          <Card title={whole ? 'Where its assets are' : 'Where your assets are'}>
            {alloc.length ? (
              <Bars cur={cur} rows={alloc.map(a => ({ ...a, note: `${Math.round((a.value / assets) * 100)}%` }))} />
            ) : (
              <Empty text="No accounts with a positive balance." />
            )}
          </Card>
        </div>
      )}
    </Page>
  );
}
