/**
 * The overview.
 * @module
 */
import { useMemo } from 'react';
import type { TxType } from '../lib/types';
import { showsAll } from '../lib/features';
import { fmt } from '../lib/money';
import { tagIcon } from '../lib/tagicons';
import { balances, inRange, missingRates, netWorth, personBalances, sumLines, tagPath, toBase } from '../lib/ledger';
import { alerts, breakdown, budgetName, budgetStatus, isTarget, nextDate, worthHistory } from '../lib/planning';
import { addDays, fmtDate, periodRange, today } from '../lib/dates';
import { Card, Empty, go, Icon, Money, Page, TagMark, useData } from '../ui/common';
import { Bars, LineChart, Meter } from '../ui/charts';
import { TYPE_LABEL } from '../ui/TxForm';
import { useAct } from '../ui/act';
import { TxList } from '../ui/TxList';
import { ToCheck } from '../ui/Friends';

/** What the buttons under the net worth add. */
const QUICK: [TxType, string, string][] = [
  ['expense', 'Expense', 'card'],
  ['income', 'Income', 'coins'],
  ['shared', 'Shared bill', 'people'],
  ['transfer', 'Transfer', 'repeat'],
];
/** The Home page. */
export function Home() {
  const d = useData(),
    act = useAct(),
    s = d.settings,
    cur = s.baseCurrency;
  const worth = netWorth(d),
    r = periodRange('month', today(), s),
    month = d.transactions.filter(t => inRange(t, r));
  const spent = sumLines(month, 'expense', s),
    income = sumLines(month, 'income', s);
  const people = personBalances(d.transactions);
  let owed = 0,
    owe = 0;
  for (const p of Object.values(people)) {
    const v = Object.entries(p).reduce((a, [c, n]) => a + toBase(n, c, s), 0);
    if (v > 0) owed += v;
    else owe -= v;
  }
  const notes = useMemo(() => alerts(d, (n, c = cur) => fmt(n, c), missingRates(d)), [d]);
  const history = useMemo(() => worthHistory(d, 12), [d]),
    bal = useMemo(() => balances(d), [d]),
    lastMonth = addDays(today().slice(0, 8) + '01', -1),
    // What an account held when it was added is not a gain, so here it counts for last month too.
    change = worth.total - netWorth(d, lastMonth).total;
  const next = d.recurring
    .map(x => ({ r: x, date: nextDate(x) }))
    .filter(x => x.date && x.date <= addDays(today(), 14))
    .sort((a, b) => a.date!.localeCompare(b.date!));
  if (!d.accounts.length && !d.transactions.length)
    return (
      <Page title="Welcome to ExFin">
        <Card>
          <Empty
            text="Start by adding the accounts you use: bank, cash, cards or loans. Then record what you spend."
            action={
              <div className="row wrap center">
                <button className="primary" onClick={() => go('accounts?new=1')}>
                  Add an account
                </button>
                <button onClick={() => go('backup')}>Restore a backup</button>
                <button onClick={() => go('import')}>Import a statement</button>
              </div>
            }
          />
        </Card>
      </Page>
    );
  return (
    <Page
      title="Home"
      actions={
        <button className="desk" onClick={act.bulk}>
          Add several
        </button>
      }
    >
      {notes.length > 0 && (
        <Card className="alerts">
          <ul>
            {notes.slice(0, 6).map((a, i) => (
              <li key={i} className={a.level}>
                <Icon n="alert" size={18} />
                <button className="link" onClick={() => go(a.to)}>
                  {a.text}
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <ToCheck edit={act.edit} />
      <section className="card hero-card" aria-label="Net worth">
        <div className="card-head">
          <h2>Net worth</h2>
          <button className="link" onClick={() => go('insights')}>
            Insights
          </button>
        </div>
        <p className="hero">{fmt(worth.total, cur)}</p>
        <p className="muted">
          {fmt(worth.assets, cur)} owned, {fmt(-worth.debts, cur)} owed
          {change !== 0 && (
            <>
              <br />
              {fmt(Math.abs(change), cur)} {change > 0 ? 'more' : 'less'} than on {fmtDate(lastMonth)}
            </>
          )}
        </p>
        {history.length > 1 && history.some(h => h.value) && (
          <LineChart
            title="Net worth by month"
            labels={history.map(h => fmtDate(h.date, { month: 'short' }))}
            series={[{ name: 'Net worth', values: history.map(h => h.value), color: 'var(--beside)', area: true }]}
            cur={cur}
            height={150}
          />
        )}
        <div className="tiles">
          <button className="tile" onClick={() => go('insights?kind=income')}>
            <span>Income this month</span>
            <b>{fmt(income, cur)}</b>
          </button>
          <button className="tile" onClick={() => go('insights')}>
            <span>Spent this month</span>
            <b>{fmt(spent, cur)}</b>
          </button>
          <button className="tile" onClick={() => go(showsAll(s) ? 'forecast' : 'insights')}>
            <span>{income >= spent ? 'Left this month' : 'Over this month'}</span>
            <b>{fmt(Math.abs(income - spent), cur)}</b>
          </button>
        </div>
      </section>
      <div className="quick" role="group" aria-label="Add">
        {QUICK.map(([type, label, icon]) => (
          <button key={type} onClick={() => act.add({ type })}>
            <Icon n={icon} size={20} />
            {label}
          </button>
        ))}
      </div>
      {(owed > 0 || owe > 0) && (
        <div className="tiles">
          <button className="tile" onClick={() => go('shared')}>
            <span>Friends owe you</span>
            <b>{fmt(owed, cur)}</b>
          </button>
          <button className="tile" onClick={() => go('shared')}>
            <span>You owe friends</span>
            <b>{fmt(owe, cur)}</b>
          </button>
        </div>
      )}
      <div className="cols">
        <Card
          title="Accounts"
          aside={
            <button className="link" onClick={() => go('accounts')}>
              All accounts
            </button>
          }
        >
          <ul className="rows">
            {d.accounts
              .filter(a => !a.archived)
              .slice(0, 8)
              .map(a => (
                <li key={a.id}>
                  <button onClick={() => go(`accounts/${a.id}`)}>
                    <span>{a.name}</span>
                    <Money v={bal[a.id]} cur={a.currency} />
                  </button>
                </li>
              ))}
          </ul>
        </Card>
        <Card
          title="Top spending this month"
          aside={
            <button className="link" onClick={() => go('insights')}>
              Details
            </button>
          }
        >
          {spent > 0 ? (
            <Bars
              cur={cur}
              rows={breakdown(month, d, 'expense')
                .slice(0, 6)
                .map(x => ({
                  key: x.tagId ?? '',
                  name: x.tagId ? tagPath(d.tags, x.tagId) : 'Untagged',
                  mark: tagIcon(d.tags, x.tagId),
                  value: x.amount,
                }))}
            />
          ) : (
            <Empty text="No spending recorded this month." />
          )}
        </Card>
        {d.budgets.some(b => b.kind !== 'income') && (
          <Card
            title="Budgets"
            aside={
              <button className="link" onClick={() => go('budgets')}>
                All budgets
              </button>
            }
          >
            {d.budgets
              .filter(b => b.kind !== 'income')
              .sort((a, b) => Number(isTarget(b)) - Number(isTarget(a))) // the few targets first
              .slice(0, 6)
              .map(b => {
                const st = budgetStatus(b, d),
                  name = budgetName(b, d),
                  goal = isTarget(b);
                return (
                  <div key={b.id} className="budget-mini">
                    <div className="row">
                      <span className="grow">
                        <TagMark id={b.tagId} />
                        {name}
                      </span>
                      <small>
                        {goal
                          ? st.left <= 0
                            ? 'Reached'
                            : `${fmt(st.left, cur)} to go this ${b.period}`
                          : st.left >= 0
                            ? `${fmt(st.left, cur)} left`
                            : `${fmt(-st.left, cur)} over`}
                      </small>
                    </div>
                    <Meter goal={goal} pct={st.pct} label={`${name}: ${fmt(st.used, cur)} of ${fmt(st.limit, cur)}`} />
                  </div>
                );
              })}
          </Card>
        )}
        {next.length > 0 && (
          <Card
            title="Coming up"
            aside={
              <button className="link" onClick={() => go('recurring')}>
                Calendar
              </button>
            }
          >
            <ul className="rows">
              {next.slice(0, 6).map(x => (
                <li key={x.r.id}>
                  <button onClick={() => go('recurring')}>
                    <span>
                      {x.r.template.description || TYPE_LABEL[x.r.template.type]}
                      <small>{fmtDate(x.date!)}</small>
                    </span>
                    <Money v={x.r.template.amount} cur={x.r.template.currency} />
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
      <Card
        title="Recent"
        aside={
          <button className="link" onClick={() => go('transactions')}>
            All transactions
          </button>
        }
      >
        {d.transactions.length ? (
          <TxList txs={d.transactions.filter(t => t.date <= today()).slice(0, 8)} />
        ) : (
          <Empty
            text="No transactions yet."
            action={
              <button className="primary" onClick={() => act.add()}>
                Add a transaction
              </button>
            }
          />
        )}
      </Card>
    </Page>
  );
}
