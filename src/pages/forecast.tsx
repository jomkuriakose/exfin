/**
 * Expected balances.
 * @module
 */
import { useMemo, useState } from 'react';
import { fmt } from '../lib/money';
import { forecast } from '../lib/planning';
import { fmtDate } from '../lib/dates';
import { Card, Empty, Icon, Money, Page, Seg, useData } from '../ui/common';
import { LineChart } from '../ui/charts';

/** The Forecast page. */
export function Forecast() {
  const d = useData(),
    cur = d.settings.baseCurrency,
    [days, setDays] = useState('90'),
    f = useMemo(() => forecast(d, Number(days)), [d, days]);
  const end = f.points.at(-1)!,
    start = f.points[0],
    low = f.points.reduce((a, p) => (p.value < a.value ? p : a));
  return (
    <Page title="Forecast">
      <div className="row wrap">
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
      </div>
      {f.warnings.map(w => {
        const a = d.accounts.find(x => x.id === w.accountId)!;
        return (
          <Card key={w.accountId} className="alerts">
            <ul>
              <li className="warn">
                <Icon n="alert" size={18} />
                <span>
                  {a.name} is expected to reach <span className="num">{fmt(w.balance, a.currency)}</span> on{' '}
                  {fmtDate(w.date)}.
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
          <span className="num">{fmt(start.value, cur)}</span> today. Lowest point{' '}
          <span className="num">{fmt(low.value, cur)}</span> on {fmtDate(low.date)}.
        </p>
        <LineChart
          title="Forecast balance"
          cur={cur}
          height={240}
          labels={f.points.map(p => fmtDate(p.date))}
          series={[{ name: 'Balance', values: f.points.map(p => p.value), color: 'var(--accent)', area: true }]}
        />
        <small>
          Everyday accounts and cards, with upcoming and repeating transactions, what is left in your budgets, and
          savings interest.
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
