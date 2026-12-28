/**
 * The overview.
 * @module
 */
import { useMemo } from 'react';
import type { Data, TxType } from '../lib/types';
import { showsAll } from '../lib/features';
import { fmt } from '../lib/money';
import { accountInScope, groupOf, inScope, partIn, repeatsIn } from '../lib/joint';
import { tagIcon } from '../lib/tagicons';
import {
  balances,
  inRange,
  missingRates,
  netWorth,
  owedTotals,
  personBalances,
  sumLines,
  tagPath,
} from '../lib/ledger';
import {
  alerts,
  breakdown,
  budgetName,
  budgetStatus,
  isTarget,
  jointBudgets,
  nextDate,
  recurringTx,
  worthHistory,
} from '../lib/planning';
import { addDays, fmtDate, periodRange, today } from '../lib/dates';
import { Card, Empty, go, Icon, Money, Page, TagMark, useData } from '../ui/common';
import { Bars, LineChart, Meter } from '../ui/charts';
import { TYPE_LABEL } from '../ui/TxForm';
import { useAct } from '../ui/act';
import { TxList } from '../ui/TxList';
import { ToCheck } from '../ui/Friends';
import { ScopeSwitch, useScoped } from '../ui/Scope';

/** What the buttons under the net worth add. */
const QUICK: [TxType, string, string][] = [
  ['expense', 'Expense', 'card'],
  ['income', 'Income', 'coins'],
  ['shared', 'Shared bill', 'people'],
  ['transfer', 'Transfer', 'repeat'],
];
/** The same data without what the chosen joint groups spend. */
const without = (d: Data): Data => ({ ...d, scope: { ...d.scope, who: 'own' } });
/** The Home page. */
export function Home() {
  const all = useData(),
    d = useScoped(),
    who = d.scope?.who ?? 'mine',
    act = useAct(),
    s = d.settings,
    cur = s.baseCurrency;
  // Without joint accounts there is only one net worth, whatever is chosen.
  const joint = d.accounts.some(a => groupOf(a, d.groups)),
    owns = joint ? d : all,
    worth = netWorth(owns),
    r = periodRange('month', today(), s),
    month = d.transactions.filter(t => inRange(t, r));
  const spent = sumLines(month, 'expense', d),
    income = sumLines(month, 'income', all),
    theirs = who === 'group' ? sumLines(month, 'income', d) : 0,
    // My part of what the chosen groups spent.
    part = who === 'mine' ? 0 : sumLines(month, 'expense', all) - sumLines(month, 'expense', without(d));
  const { owed, owe } = owedTotals(personBalances(d.transactions, d.groups), s);
  // Warnings are about all that is mine, whatever is shown below them.
  const notes = useMemo(() => alerts(all, (n, c = cur) => fmt(n, c), missingRates(all)), [all]);
  const history = useMemo(() => worthHistory(owns, 12), [owns]),
    bal = useMemo(() => balances(d), [d]),
    lastMonth = addDays(today().slice(0, 8) + '01', -1),
    // What an account held when it was added is not a gain, so here it counts for last month too.
    change = worth.total - netWorth(owns, lastMonth).total;
  // The whole group has budgets of its own, and mine are about my part of what it spends.
  const plans = useMemo(
    () =>
      [
        ...(who === 'group' ? [] : d.budgets).map(b => ({ b, of: isTarget(b) ? all : d, cur, name: budgetName(b, d) })),
        ...jointBudgets(all)
          .filter(({ g }) => who === 'mine' || (d.scope?.groups?.includes(g.id) ?? true) === (who === 'group'))
          .map(({ g, b, d: of }) => ({ b, of, cur: b.currency, name: `${g.name}: ${budgetName(b, of)}` })),
      ]
        .filter(x => x.b.kind !== 'income')
        .sort((a, b) => Number(isTarget(b.b)) - Number(isTarget(a.b))) // the few targets first
        .slice(0, 6),
    [all, d, who, cur],
  );
  const next = d.recurring
    .filter(r => inScope(recurringTx(r, r.startDate), d))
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
                  {a.text.replace(/ -(?=\S)/g, ' -\u2060') /* a minus stays with its amount */}
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <ToCheck edit={act.edit} />
      <ScopeSwitch />
      <section className="card hero-card" aria-label="Net worth">
        <div className="card-head">
          <h2>
            {!joint || who === 'mine'
              ? 'Net worth'
              : who === 'own'
                ? 'Net worth without the group'
                : 'What the group has'}
          </h2>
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
        {who === 'mine' ? (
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
        ) : (
          <div className="tiles two">
            <button className="tile" onClick={() => go('insights')}>
              <span>{who === 'own' ? 'Spent on your own this month' : 'Spent by the group this month'}</span>
              <b>{fmt(spent, cur)}</b>
            </button>
            <button className="tile" onClick={() => go('insights')}>
              <span>{who === 'own' ? 'Left out: your part of the group' : 'Your part of it'}</span>
              <b>{fmt(part, cur)}</b>
            </button>
            {theirs > 0 && (
              <button className="tile" onClick={() => go('insights?kind=income')}>
                <span>Income of the group this month</span>
                <b>{fmt(theirs, cur)}</b>
              </button>
            )}
          </div>
        )}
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
          <button className="tile" onClick={() => go('people')}>
            <span>Friends owe you</span>
            <b>{fmt(owed, cur)}</b>
          </button>
          <button className="tile" onClick={() => go('people')}>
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
              .filter(a => !a.archived && (!joint || accountInScope(a, d)))
              .slice(0, 8)
              .map(a => {
                const g = groupOf(a, d.groups);
                return (
                  <li key={a.id}>
                    <button onClick={() => go(`accounts/${a.id}`)}>
                      <span>
                        {a.name}
                        {g && (
                          <small>
                            {g.name}, your part {fmt(partIn(bal[a.id], a, all), a.currency)}
                          </small>
                        )}
                      </span>
                      <Money v={bal[a.id]} cur={a.currency} />
                    </button>
                  </li>
                );
              })}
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
                  name: x.tagId ? tagPath(d.tags, x.tagId) : who === 'group' ? 'No category' : 'Untagged',
                  mark: tagIcon(d.tags, x.tagId),
                  value: x.amount,
                }))}
            />
          ) : (
            <Empty text="No spending recorded this month." />
          )}
        </Card>
        {plans.length > 0 && (
          <Card
            title="Budgets"
            aside={
              <button className="link" onClick={() => go('budgets')}>
                All budgets
              </button>
            }
          >
            {plans.map(({ b, of, cur, name }) => {
              const st = budgetStatus(b, of),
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
                      <small>{[fmtDate(x.date!), repeatsIn(x.r, d.groups)?.name].filter(Boolean).join(', ')}</small>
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
          <TxList txs={d.transactions.filter(t => t.date <= today() && inScope(t, d)).slice(0, 8)} eyes={d} />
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
