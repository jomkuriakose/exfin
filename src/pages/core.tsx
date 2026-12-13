import { createContext, useContext, useMemo, useState } from 'react';
import { ME, type Account, type AccountType, type Group, type ID, type Person, type Tx } from '../lib/types';
import { CURRENCIES, fmt, rescale } from '../lib/money';
import {
  accountDelta,
  balances,
  groupNets,
  inRange,
  LIABILITY,
  missingRates,
  myExpense,
  myIncome,
  netWorth,
  owedToMe,
  personBalances,
  personDebts,
  subtree,
  sumLines,
  tagPath,
  toBase,
  type Debt,
} from '../lib/ledger';
import { simplify } from '../lib/split';
import { alerts, breakdown, budgetStatus, nextDate, worthHistory } from '../lib/planning';
import { addDays, fmtDate, parse, periodRange, today } from '../lib/dates';
import { db, uid } from '../lib/db';
import {
  AccountSelect,
  Amount,
  Card,
  Confirm,
  count,
  Empty,
  ensurePerson,
  fail,
  Field,
  go,
  Icon,
  Money,
  Page,
  personName,
  Sheet,
  shareText,
  TagPicker,
  toast,
  useCurrencyChange,
  useData,
  useRoute,
} from '../ui/common';
import { Bars, LineChart, Meter } from '../ui/charts';
import { Num, PersonPicker } from '../ui/SplitEditor';
import { TYPE_LABEL, type TxPreset } from '../ui/TxForm';

export const ActCtx = createContext<{ add: (p?: TxPreset) => void; edit: (t: Tx) => void; bulk: () => void }>(null!);
export const useAct = () => useContext(ActCtx);

export const ACCOUNT_TYPES: Record<AccountType, string> = {
  checking: 'Checking',
  savings: 'Savings',
  cash: 'Cash',
  wallet: 'Digital wallet',
  credit: 'Credit card',
  loan: 'Loan',
  investment: 'Investment',
  house: 'House',
  vehicle: 'Vehicle',
  other: 'Other',
};

/* ---------- Transaction list ---------- */
export function TxList({
  txs,
  accountId,
  selected,
  toggle,
}: {
  txs: Tx[];
  accountId?: ID;
  selected?: Set<ID>;
  toggle?: (id: ID) => void;
}) {
  const d = useData(),
    act = useAct(),
    [limit, setLimit] = useState(100);
  const days = useMemo(() => {
    const m = new Map<string, Tx[]>();
    for (const t of txs.slice(0, limit)) m.set(t.date, [...(m.get(t.date) ?? []), t]);
    return [...m];
  }, [txs, limit]);
  const acct = (id?: ID) => d.accounts.find(a => a.id === id)?.name;
  return (
    <div className="txs">
      {days.map(([date, list]) => (
        <section key={date}>
          <h3>
            {fmtDate(date, {
              weekday: 'short',
              day: 'numeric',
              month: 'short',
              year: date.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric',
            })}
            {date > today() && ' (upcoming)'}
          </h3>
          <ul>
            {list.map(t => {
              const where =
                t.type === 'transfer'
                  ? `${acct(t.accountId) ?? 'Outside'} to ${acct(t.toAccountId) ?? 'outside'}`
                  : t.shared
                    ? sharedNote(d, t)
                    : acct(t.accountId);
              const tagText = (t.tagSplits ? t.tagSplits.map(x => x.tagId) : t.tags)
                .map(id => tagPath(d.tags, id))
                .join(', ');
              const v = accountId
                ? accountDelta(t, accountId)
                : t.type === 'transfer'
                  ? t.amount
                  : t.shared
                    ? myExpense(t)
                      ? -myExpense(t)
                      : accountDelta(t, t.accountId ?? '')
                    : accountDelta({ ...t, accountId: 'x' }, 'x');
              const between = !accountId && t.shared && !(ME in t.shared.payers) && !(ME in t.shared.shares);
              const cur = accountId ? d.accounts.find(a => a.id === accountId)!.currency : t.currency;
              return (
                <li key={t.id}>
                  {toggle && (
                    <input
                      type="checkbox"
                      aria-label={`Select ${t.description || TYPE_LABEL[t.type]}`}
                      checked={selected!.has(t.id)}
                      onChange={() => toggle(t.id)}
                    />
                  )}
                  <button className="tx" onClick={() => act.edit(t)}>
                    <span className="tx-main">
                      <b>{t.description || TYPE_LABEL[t.type]}</b>
                      <small>{[where, tagText, t.status === 'pending' && 'Pending'].filter(Boolean).join(' · ')}</small>
                    </span>
                    <span className="tx-amt">
                      <Money
                        v={between ? t.amount : v}
                        cur={cur}
                        sign={!between && (t.type !== 'transfer' || !!accountId)}
                        tone={v > 0 && (t.type !== 'transfer' || !!accountId)}
                      />
                      {t.type === 'shared' && !accountId && !between && <small>of {fmt(t.amount, t.currency)}</small>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {txs.length > limit && (
        <button onClick={() => setLimit(limit + 200)}>Show more ({txs.length - limit} left)</button>
      )}
    </div>
  );
}
function sharedNote(d: ReturnType<typeof useData>, t: Tx) {
  const pay = Object.keys(t.shared!.payers)
      .map(p => personName(d, p))
      .join(', '),
    o = owedToMe(t),
    net = Object.values(o).reduce((a, b) => a + b, 0);
  if (t.type !== 'shared')
    return `${pay} to ${Object.keys(t.shared!.shares)
      .map(p => (p === ME ? 'you' : personName(d, p)))
      .join(', ')}`;
  return `${pay} paid${net ? `, ${net > 0 ? 'you lent' : 'you owe'} ${fmt(Math.abs(net), t.currency)}` : ''}`;
}

/* ---------- Home ---------- */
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
    bal = useMemo(() => balances(d), [d]);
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
      <Card
        title="Net worth"
        aside={
          <button className="link" onClick={() => go('insights')}>
            Insights
          </button>
        }
      >
        <p className="hero">{fmt(worth.total, cur)}</p>
        <p className="muted">
          {fmt(worth.assets, cur)} owned, {fmt(-worth.debts, cur)} owed
        </p>
        {d.transactions.length > 0 && (
          <LineChart
            title="Net worth over 12 months"
            labels={history.map(h => fmtDate(h.date, { month: 'short' }))}
            series={[{ name: 'Net worth', values: history.map(h => h.value), color: 'var(--accent)', area: true }]}
            cur={cur}
            height={150}
          />
        )}
      </Card>
      <div className="tiles">
        <button className="tile" onClick={() => go('insights')}>
          <span>Spent this month</span>
          <b>{fmt(spent, cur)}</b>
        </button>
        <button className="tile" onClick={() => go('insights?kind=income')}>
          <span>Income this month</span>
          <b>{fmt(income, cur)}</b>
        </button>
        <button className="tile" onClick={() => go('shared')}>
          <span>Friends owe you</span>
          <b>{fmt(owed, cur)}</b>
        </button>
        <button className="tile" onClick={() => go('shared')}>
          <span>You owe friends</span>
          <b>{fmt(owe, cur)}</b>
        </button>
      </div>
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
                  value: x.amount,
                }))}
            />
          ) : (
            <Empty text="No spending recorded this month." />
          )}
        </Card>
        {d.budgets.length > 0 && (
          <Card
            title="Budgets"
            aside={
              <button className="link" onClick={() => go('budgets')}>
                All budgets
              </button>
            }
          >
            {d.budgets
              .filter(b => b.kind === 'expense')
              .slice(0, 5)
              .map(b => {
                const st = budgetStatus(b, d),
                  name = b.tagId ? tagPath(d.tags, b.tagId) : 'All spending';
                return (
                  <div key={b.id} className="budget-mini">
                    <div className="row">
                      <span className="grow">{name}</span>
                      <small>{st.left >= 0 ? `${fmt(st.left, cur)} left` : `${fmt(-st.left, cur)} over`}</small>
                    </div>
                    <Meter pct={st.pct} label={`${name}: ${fmt(st.used, cur)} of ${fmt(st.limit, cur)}`} />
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

/* ---------- Transactions ---------- */
export function Transactions() {
  const d = useData(),
    act = useAct(),
    { query } = useRoute();
  const [q, setQ] = useState(query.get('q') ?? ''),
    [type, setType] = useState(''),
    [account, setAccount] = useState<ID | undefined>(),
    [tag, setTag] = useState<ID[]>(query.get('tag') ? [query.get('tag')!] : []);
  const [person, setPerson] = useState(''),
    [from, setFrom] = useState(query.get('from') ?? ''),
    [to, setTo] = useState(query.get('to') ?? ''),
    [status, setStatus] = useState(''),
    [untagged, setUntagged] = useState(query.get('untagged') === '1');
  const [filters, setFilters] = useState(query.size > 0),
    [sel, setSel] = useState<Set<ID> | null>(null),
    [bulkTags, setBulkTags] = useState<ID[]>([]),
    [confirm, setConfirm] = useState(false);
  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean),
      set = tag[0] ? subtree(d.tags, tag[0]) : null,
      one = query.get('tx');
    return d.transactions.filter(t => {
      if (one && !q) return t.id === one;
      const ids = [...t.tags, ...(t.tagSplits ?? []).map(x => x.tagId)];
      if (
        (type && t.type !== type) ||
        (account && t.accountId !== account && t.toAccountId !== account) ||
        (from && t.date < from) ||
        (to && t.date > to) ||
        (status && t.status !== status)
      )
        return false;
      if (
        (set && !ids.some(x => set.has(x))) ||
        (untagged && (ids.length || t.type === 'transfer' || t.type === 'loan' || t.type === 'settlement'))
      )
        return false;
      const who = t.shared ? [...Object.keys(t.shared.payers), ...Object.keys(t.shared.shares)] : [];
      if (person && !who.includes(person)) return false;
      if (!words.length) return true;
      const text = [
        t.description,
        t.memo,
        fmt(t.amount, t.currency),
        (t.amount / 100).toFixed(2),
        ...ids.map(x => tagPath(d.tags, x)),
        ...who.map(p => personName(d, p)),
        d.accounts.find(a => a.id === t.accountId)?.name,
        d.groups.find(g => g.id === t.shared?.groupId)?.name,
      ]
        .join(' ')
        .toLowerCase();
      return words.every(w => text.includes(w));
    });
  }, [d, q, type, account, tag, person, from, to, status, untagged, query]);
  const out = list.reduce((a, t) => a + toBase(myExpense(t), t.currency, d.settings), 0),
    inc = list.reduce((a, t) => a + toBase(myIncome(t), t.currency, d.settings), 0);
  const chosen = sel ? d.transactions.filter(t => sel.has(t.id)) : [];
  return (
    <Page
      title="Transactions"
      actions={
        <>
          <button onClick={() => setSel(sel ? null : new Set())}>{sel ? 'Done' : 'Select'}</button>
          <button className="desk" onClick={act.bulk}>
            Add several
          </button>
        </>
      }
    >
      <div className="row">
        <input
          type="search"
          className="grow"
          aria-label="Search transactions"
          placeholder="Search description, tag, person, amount"
          value={q}
          onChange={e => setQ(e.target.value)}
        />
        <button aria-expanded={filters} onClick={() => setFilters(!filters)}>
          Filters
        </button>
      </div>
      {filters && (
        <Card>
          <div className="grid3">
            <Field label="Type">
              <select value={type} onChange={e => setType(e.target.value)}>
                <option value="">Any</option>
                {Object.entries(TYPE_LABEL).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Account">
              <AccountSelect value={account} onChange={setAccount} none="Any" />
            </Field>
            <Field label="Person">
              <select value={person} onChange={e => setPerson(e.target.value)}>
                <option value="">Anyone</option>
                {d.people.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="From">
              <input type="date" value={from} onChange={e => setFrom(e.target.value)} />
            </Field>
            <Field label="To">
              <input type="date" value={to} onChange={e => setTo(e.target.value)} />
            </Field>
            <Field label="Status">
              <select value={status} onChange={e => setStatus(e.target.value)}>
                <option value="">Any</option>
                <option value="cleared">Cleared</option>
                <option value="pending">Pending</option>
                <option value="reconciled">Reconciled</option>
              </select>
            </Field>
          </div>
          <TagPicker single value={tag} onChange={setTag} label="Tag" />
          <label className="check">
            <input type="checkbox" checked={untagged} onChange={e => setUntagged(e.target.checked)} /> Only untagged
          </label>
        </Card>
      )}
      {sel && (
        <Card>
          <div className="row wrap">
            <b>{sel.size} selected</b>
            <button onClick={() => setSel(new Set(list.map(t => t.id)))}>Select all {list.length}</button>
            <button className="danger" disabled={!sel.size} onClick={() => setConfirm(true)}>
              Delete
            </button>
          </div>
          <TagPicker value={bulkTags} onChange={setBulkTags} label="Add tags to selected" />
          <button
            disabled={!sel.size || !bulkTags.length}
            onClick={async () => {
              try {
                await db.transactions.bulkPut(
                  chosen
                    .filter(t => !t.tagSplits && !['transfer', 'loan', 'settlement'].includes(t.type))
                    .map(t => ({ ...t, tags: [...new Set([...t.tags, ...bulkTags])] })),
                );
                toast('Tags added.');
                setSel(null);
                setBulkTags([]);
              } catch (e) {
                fail(e);
              }
            }}
          >
            Add tags
          </button>
        </Card>
      )}
      <p className="muted">
        {list.length === 1 ? '1 transaction' : `${list.length} transactions`}. Spent {fmt(out, d.settings.baseCurrency)}
        , income {fmt(inc, d.settings.baseCurrency)}.
      </p>
      {list.length ? (
        <Card>
          <TxList
            txs={list}
            selected={sel ?? undefined}
            toggle={
              sel
                ? id => {
                    const n = new Set(sel);
                    if (!n.delete(id)) n.add(id);
                    setSel(n);
                  }
                : undefined
            }
          />
        </Card>
      ) : (
        <Empty
          text={d.transactions.length ? 'Nothing matches these filters.' : 'No transactions yet.'}
          action={
            !d.transactions.length && (
              <button className="primary" onClick={() => act.add()}>
                Add a transaction
              </button>
            )
          }
        />
      )}
      {confirm && (
        <Confirm
          title="Delete transactions?"
          text={`This deletes ${count(chosen.length, 'transaction')} and changes the balances affected.`}
          label={`Delete ${chosen.length}`}
          onClose={() => setConfirm(false)}
          onYes={async () => {
            const old = chosen;
            await db.transactions.bulkDelete(old.map(t => t.id));
            setSel(null);
            toast(`${old.length} deleted.`, {
              action: { label: 'Undo', run: () => void db.transactions.bulkPut(old) },
            });
          }}
        />
      )}
    </Page>
  );
}

/* ---------- Accounts ---------- */
export function Accounts() {
  const { id, query } = useRoute(),
    d = useData(),
    bal = useMemo(() => balances(d), [d]);
  const [form, setForm] = useState<Account | 'new' | null>(query.get('new') ? 'new' : null),
    cur = d.settings.baseCurrency;
  const one = d.accounts.find(a => a.id === id);
  if (one) return <AccountDetail a={one} balance={bal[one.id]} />;
  const groups: [string, (a: Account) => boolean][] = [
    ['Everyday', a => ['checking', 'savings', 'cash', 'wallet', 'other'].includes(a.type)],
    ['Cards and loans', a => LIABILITY.includes(a.type)],
    ['Investments and property', a => ['investment', 'house', 'vehicle'].includes(a.type)],
  ];
  const row = (a: Account) => (
    <li key={a.id}>
      <button onClick={() => go(`accounts/${a.id}`)}>
        <span>
          {a.name}
          <small>{ACCOUNT_TYPES[a.type]}</small>
        </span>
        <Money v={bal[a.id]} cur={a.currency} />
      </button>
    </li>
  );
  const archived = d.accounts.filter(a => a.archived);
  return (
    <Page
      title="Accounts"
      actions={
        <button className="primary" onClick={() => setForm('new')}>
          Add account
        </button>
      }
    >
      {!d.accounts.length && <Empty text="No accounts yet. Add one for each place you keep or owe money." />}
      {groups.map(([name, f]) => {
        const list = d.accounts.filter(a => !a.archived && f(a));
        return (
          list.length > 0 && (
            <Card
              key={name}
              title={name}
              aside={<Money v={list.reduce((x, a) => x + toBase(bal[a.id], a.currency, d.settings), 0)} cur={cur} />}
            >
              <ul className="rows">{list.map(row)}</ul>
            </Card>
          )
        );
      })}
      {archived.length > 0 && (
        <details className="card">
          <summary>Archived ({archived.length})</summary>
          <ul className="rows">{archived.map(row)}</ul>
        </details>
      )}
      {form && (
        <AccountForm
          a={form === 'new' ? undefined : form}
          onClose={() => {
            setForm(null);
            if (query.get('new')) go('accounts', true);
          }}
        />
      )}
    </Page>
  );
}
function AccountDetail({ a, balance }: { a: Account; balance: number }) {
  const d = useData(),
    act = useAct(),
    [edit, setEdit] = useState(false),
    [fix, setFix] = useState(false),
    [del, setDel] = useState(false);
  const txs = d.transactions.filter(t => t.accountId === a.id || t.toAccountId === a.id),
    held = d.holdings.some(h => h.accountId === a.id);
  return (
    <Page
      title={a.name}
      actions={
        <>
          <button onClick={() => setEdit(true)}>Edit</button>
          <button
            onClick={() =>
              db.accounts
                .update(a.id, { archived: !a.archived })
                .then(
                  () =>
                    toast(a.archived ? 'Account restored.' : 'Account archived. It still counts towards net worth.'),
                  fail,
                )
            }
          >
            {a.archived ? 'Restore' : 'Archive'}
          </button>
          <button className="danger" onClick={() => setDel(true)}>
            Delete
          </button>
        </>
      }
    >
      <button className="link back" onClick={() => go('accounts')}>
        <Icon n="left" size={16} /> Accounts
      </button>
      <Card>
        <p className="muted">{ACCOUNT_TYPES[a.type]} balance</p>
        <p className="hero">{fmt(balance, a.currency)}</p>
        {a.creditLimit ? (
          <p className="muted">
            {fmt(a.creditLimit + balance, a.currency)} of {fmt(a.creditLimit, a.currency)} credit available
          </p>
        ) : null}
        <div className="row wrap">
          <button className="primary" onClick={() => act.add({ accountId: a.id })}>
            Add transaction
          </button>
          {held ? (
            <button onClick={() => go('investments')}>Manage holdings</button>
          ) : (
            <button onClick={() => setFix(true)}>Correct balance</button>
          )}
        </div>
      </Card>
      {txs.length ? (
        <Card title="Transactions">
          <TxList txs={txs} accountId={a.id} />
        </Card>
      ) : (
        <Empty text="No transactions in this account." />
      )}
      {edit && <AccountForm a={a} onClose={() => setEdit(false)} />}
      {fix && <FixBalance a={a} balance={balance} onClose={() => setFix(false)} />}
      {del && (
        <Confirm
          title={`Delete ${a.name}?`}
          label="Delete account"
          onClose={() => setDel(false)}
          text={
            txs.length
              ? `${txs.length === 1 ? 'Its transaction is' : `Its ${txs.length} transactions are`} kept without an account, so your spending history stays. Archive it instead to keep everything.`
              : 'This account has no transactions.'
          }
          onYes={async () => {
            await db.transaction('rw', db.accounts, db.transactions, db.holdings, db.recurring, async () => {
              const clear = (t: { accountId?: ID; toAccountId?: ID }) => {
                if (t.accountId === a.id) delete t.accountId;
                if (t.toAccountId === a.id) delete t.toAccountId;
              };
              await db.transactions.toCollection().modify(clear);
              await db.recurring.toCollection().modify(r => clear(r.template));
              await db.holdings.filter(h => h.accountId === a.id).delete();
              await db.accounts.delete(a.id);
            });
            go('accounts');
            toast('Account deleted.');
          }}
        />
      )}
    </Page>
  );
}
function FixBalance({ a, balance, onClose }: { a: Account; balance: number; onClose: () => void }) {
  const [v, setV] = useState<number | undefined>(balance),
    diff = (v ?? balance) - balance;
  return (
    <Sheet title="Correct balance" onClose={onClose}>
      <form
        onSubmit={async e => {
          e.preventDefault();
          try {
            if (diff)
              await db.transactions.add({
                id: uid(),
                type: 'transfer',
                date: today(),
                amount: Math.abs(diff),
                toAmount: Math.abs(diff),
                currency: a.currency,
                ...(diff > 0 ? { toAccountId: a.id } : { accountId: a.id }),
                description: 'Balance correction',
                tags: [],
                status: 'cleared',
                createdAt: Date.now(),
              });
            onClose();
          } catch (x) {
            fail(x);
          }
        }}
      >
        <Field
          label="Actual balance"
          hint="Adds a correction entry for the difference. It does not count as spending or income."
        >
          <Amount signed data-focus cur={a.currency} value={v} onChange={setV} />
        </Field>
        <p>{diff ? `Correction of ${fmt(diff, a.currency, { sign: true })}` : 'No change'}</p>
        <div className="actions">
          <button className="primary" disabled={!diff}>
            Save correction
          </button>
        </div>
      </form>
    </Sheet>
  );
}
function AccountForm({ a, onClose }: { a?: Account; onClose: () => void }) {
  const d = useData(),
    used = !!a && d.transactions.some(t => t.accountId === a.id || t.toAccountId === a.id);
  const [f, set] = useState<Partial<Account>>(a ?? { type: 'checking', currency: d.settings.baseCurrency, name: '' });
  const owes = LIABILITY.includes(f.type!),
    cur = f.currency!;
  // People think of debts as positive numbers, so the form shows what is owed.
  const [open, setOpen] = useState<number | undefined>(a ? (owes ? -a.openingBalance : a.openingBalance) : undefined);
  useCurrencyChange(cur, (x, y) => {
    setOpen(v => rescale(v, x, y));
    set(o => ({ ...o, creditLimit: rescale(o.creditLimit, x, y), lowAlert: rescale(o.lowAlert, x, y) }));
  });
  return (
    <Sheet title={a ? 'Edit account' : 'Add account'} onClose={onClose}>
      <form
        onSubmit={async e => {
          e.preventDefault();
          if (!f.name?.trim()) return;
          try {
            await db.accounts.put({
              ...f,
              id: a?.id ?? uid(),
              name: f.name.trim(),
              type: f.type!,
              currency: cur,
              openingBalance: (open ?? 0) * (owes ? -1 : 1) || 0,
              order: a?.order ?? Date.now(),
            } as Account);
            toast(a ? 'Account saved.' : 'Account added.');
            onClose();
          } catch (x) {
            fail(x);
          }
        }}
      >
        <Field label="Name">
          <input data-focus required value={f.name} onChange={e => set({ ...f, name: e.target.value })} />
        </Field>
        <div className="grid2">
          <Field label="Type">
            <select value={f.type} onChange={e => set({ ...f, type: e.target.value as AccountType })}>
              {Object.entries(ACCOUNT_TYPES).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Currency" hint={used ? 'Fixed, because the account has transactions.' : undefined}>
            <select disabled={used} value={cur} onChange={e => set({ ...f, currency: e.target.value })}>
              {[...new Set([cur, ...CURRENCIES])].map(c => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
        </div>
        <Field
          label={
            owes
              ? 'Amount owed when you start'
              : ['house', 'vehicle'].includes(f.type!)
                ? 'Current value'
                : 'Balance when you start'
          }
          hint={
            f.type === 'investment'
              ? 'Leave empty if you will add holdings. The account is then worth what they are worth.'
              : 'Before any transactions you add in ExFin.'
          }
        >
          <Amount signed cur={cur} value={open} onChange={setOpen} placeholder="0" />
        </Field>
        {f.type === 'credit' && (
          <Field label="Credit limit (optional)">
            <Amount cur={cur} value={f.creditLimit} onChange={creditLimit => set({ ...f, creditLimit })} />
          </Field>
        )}
        {f.type === 'savings' && (
          <div className="field">
            <span>Interest rate per year (optional)</span>
            <Num label="Interest rate" suffix="%" value={f.apy} onChange={apy => set({ ...f, apy })} />
          </div>
        )}
        {!owes && !['investment', 'house', 'vehicle'].includes(f.type!) && (
          <Field label="Warn me below (optional)" hint="Overrides the general low-balance setting.">
            <Amount cur={cur} value={f.lowAlert} onChange={lowAlert => set({ ...f, lowAlert })} />
          </Field>
        )}
        <div className="actions">
          <button className="primary">{a ? 'Save account' : 'Add account'}</button>
        </div>
      </form>
    </Sheet>
  );
}

/* ---------- Shared expenses ---------- */
const Bal = ({ by }: { by: Record<string, number> }) => {
  const e = Object.entries(by).filter(([, v]) => v);
  return e.length ? (
    <span className="bal">
      {e.map(([c, v]) => (
        <span key={c}>
          <small>{v > 0 ? 'owes you' : 'you owe'}</small>{' '}
          <b className={`num ${v > 0 ? 'pos' : 'neg'}`}>{fmt(Math.abs(v), c)}</b>
        </span>
      ))}
    </span>
  ) : (
    <small>settled up</small>
  );
};
export function SharedPage() {
  const d = useData(),
    act = useAct(),
    { id } = useRoute(),
    bal = useMemo(() => personBalances(d.transactions), [d]);
  const [group, setGroup] = useState<Group | 'new' | null>(null),
    [person, setPerson] = useState<'new' | null>(null);
  const g = d.groups.find(x => x.id === id),
    p = d.people.find(x => x.id === id);
  if (g) return <GroupDetail g={g} />;
  if (p) return <PersonDetail p={p} by={bal[p.id] ?? {}} />;
  return (
    <Page
      title="Shared"
      actions={
        <>
          <button onClick={() => setPerson('new')}>Add person</button>
          <button onClick={() => setGroup('new')}>Add group</button>
          <button className="primary" onClick={() => act.add({ type: 'shared' })}>
            Split a bill
          </button>
        </>
      }
    >
      {!d.people.length && (
        <Card>
          <Empty
            text="Split rent, trips or dinners with anyone. They don’t need an account: add a name, and ExFin keeps track of who owes what."
            action={
              <button className="primary" onClick={() => act.add({ type: 'shared' })}>
                Split a bill
              </button>
            }
          />
        </Card>
      )}
      {d.groups.some(x => !x.archived) && (
        <Card title="Groups">
          <ul className="rows">
            {d.groups
              .filter(x => !x.archived)
              .map(x => {
                const nets = groupNets(d.transactions, x.id);
                return (
                  <li key={x.id}>
                    <button onClick={() => go(`shared/${x.id}`)}>
                      <span>
                        {x.name}
                        <small>{x.memberIds.length + 1} people</small>
                      </span>
                      <Net by={Object.fromEntries(Object.entries(nets).map(([c, n]) => [c, n[ME] ?? 0]))} />
                    </button>
                  </li>
                );
              })}
          </ul>
        </Card>
      )}
      {d.people.length > 0 && (
        <Card title="People">
          <ul className="rows">
            {d.people
              .filter(x => !x.archived || Object.values(bal[x.id] ?? {}).some(Boolean))
              .map(x => (
                <li key={x.id}>
                  <button onClick={() => go(`shared/${x.id}`)}>
                    <span>{x.name}</span>
                    <Bal by={bal[x.id] ?? {}} />
                  </button>
                </li>
              ))}
          </ul>
        </Card>
      )}
      {(d.groups.some(x => x.archived) || d.people.some(x => x.archived)) && (
        <details className="card">
          <summary>Archived</summary>
          <ul className="rows">
            {[...d.groups, ...d.people]
              .filter(x => x.archived)
              .map(x => (
                <li key={x.id}>
                  <button onClick={() => go(`shared/${x.id}`)}>
                    <span>{x.name}</span>
                  </button>
                </li>
              ))}
          </ul>
        </details>
      )}
      {group && <GroupForm g={group === 'new' ? undefined : group} onClose={() => setGroup(null)} />}
      {person && <PersonForm onClose={() => setPerson(null)} />}
    </Page>
  );
}
const Net = ({ by }: { by: Record<string, number> }) => {
  const e = Object.entries(by).filter(([, v]) => v);
  return e.length ? (
    <span className="bal">
      {e.map(([c, v]) => (
        <span key={c}>
          <small>{v > 0 ? 'you are owed' : 'you owe'}</small>{' '}
          <b className={`num ${v > 0 ? 'pos' : 'neg'}`}>{fmt(Math.abs(v), c)}</b>
        </span>
      ))}
    </span>
  ) : (
    <small>settled up</small>
  );
};
function GroupDetail({ g }: { g: Group }) {
  const d = useData(),
    act = useAct(),
    [edit, setEdit] = useState(false),
    [del, setDel] = useState(false),
    nets = groupNets(d.transactions, g.id);
  const txs = d.transactions.filter(t => t.shared?.groupId === g.id),
    plans = Object.entries(nets).flatMap(([c, n]) => simplify(n).map(s => ({ ...s, c })));
  const used = txs.length > 0 || d.recurring.some(r => r.template.shared?.groupId === g.id);
  const total = (c: string) =>
    txs.filter(t => t.type === 'shared' && t.currency === c).reduce((a, t) => a + t.amount, 0);
  const summary = () =>
    `${g.name}\n${Object.keys(nets)
      .map(c => `Total spent: ${fmt(total(c), c)}`)
      .join(
        '\n',
      )}\n\n${plans.length ? plans.map(p => `${p.from === ME ? 'I' : personName(d, p.from)} ${p.from === ME ? 'pay' : 'pays'} ${p.to === ME ? 'me' : personName(d, p.to)} ${fmt(p.amount, p.c)}`).join('\n') : 'Everyone is settled up.'}`;
  return (
    <Page
      title={g.name}
      actions={
        <>
          <button onClick={() => void shareText(g.name, summary())}>
            <Icon n="share" size={16} /> Share summary
          </button>
          <button onClick={() => setEdit(true)}>Edit</button>
          {used ? (
            <button onClick={() => db.groups.update(g.id, { archived: !g.archived }).catch(fail)}>
              {g.archived ? 'Restore' : 'Archive'}
            </button>
          ) : (
            <button className="danger" onClick={() => setDel(true)}>
              Delete
            </button>
          )}
        </>
      }
    >
      <button className="link back" onClick={() => go('shared')}>
        <Icon n="left" size={16} /> Shared
      </button>
      <Card
        title="Who pays whom"
        aside={
          <button className="primary" onClick={() => act.add({ type: 'shared', groupId: g.id })}>
            Add bill
          </button>
        }
      >
        {plans.length ? (
          <ul className="rows">
            {plans.map((p, i) => (
              <li key={i}>
                <div>
                  <span>
                    {personName(d, p.from)} {p.from === ME ? 'pay' : 'pays'} {p.to === ME ? 'you' : personName(d, p.to)}
                  </span>
                  <span className="row">
                    <b className="num">{fmt(p.amount, p.c)}</b>
                    <button
                      onClick={() =>
                        act.add({
                          type: 'settlement',
                          from: p.from,
                          to: p.to,
                          amount: p.amount,
                          currency: p.c,
                          groupId: g.id,
                        })
                      }
                    >
                      Settle
                    </button>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Everyone is settled up.</p>
        )}
        {plans.length > 0 && <small>Debts are combined into as few payments as possible.</small>}
      </Card>
      {Object.entries(nets).map(([c, n]) => (
        <Card
          key={c}
          title={`Balances${Object.keys(nets).length > 1 ? ` in ${c}` : ''}`}
          aside={<span className="muted">{fmt(total(c), c)} spent together</span>}
        >
          <ul className="rows">
            {Object.entries(n).map(([p, v]) => (
              <li key={p}>
                <div>
                  <span>{personName(d, p)}</span>
                  <span>
                    <small>{v > 0 ? 'gets back' : v < 0 ? 'owes' : 'settled'}</small>{' '}
                    {v ? <b className={`num ${v > 0 ? 'pos' : 'neg'}`}>{fmt(Math.abs(v), c)}</b> : null}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ))}
      {txs.length ? (
        <Card title="Activity">
          <TxList txs={txs} />
        </Card>
      ) : (
        <Empty text="No bills in this group yet." />
      )}
      {edit && <GroupForm g={g} onClose={() => setEdit(false)} />}
      {del && (
        <Confirm
          title={`Delete ${g.name}?`}
          text="It has no bills yet. The people in it stay in ExFin."
          label="Delete group"
          onClose={() => setDel(false)}
          onYes={async () => {
            await db.groups.delete(g.id);
            go('shared');
          }}
        />
      )}
    </Page>
  );
}
function PersonDetail({ p, by }: { p: Person; by: Record<string, number> }) {
  const d = useData(),
    act = useAct(),
    [edit, setEdit] = useState(false),
    open = Object.entries(by).filter(([, v]) => v);
  const debts = (personDebts(d.transactions)[p.id] ?? []).filter(x => x.amount),
    where = (x: Debt) => (x.groupId ? (d.groups.find(g => g.id === x.groupId)?.name ?? 'Group') : 'Other bills');
  const txs = d.transactions.filter(t => t.shared && (p.id in t.shared.payers || p.id in t.shared.shares));
  const text = () =>
    open.length
      ? open
          .map(([c, v]) =>
            v > 0 ? `Hi ${p.name}, you owe me ${fmt(v, c)}.` : `Hi ${p.name}, I owe you ${fmt(-v, c)}.`,
          )
          .join(' ') +
        '\n\n' +
        debts.map(x => `${where(x)}: ${fmt(x.amount, x.currency, { sign: true })}`).join('\n')
      : `Hi ${p.name}, we’re settled up.`;
  const unused =
    !txs.length &&
    !d.groups.some(g => g.memberIds.includes(p.id)) &&
    !d.recurring.some(r => r.template.shared && (p.id in r.template.shared.payers || p.id in r.template.shared.shares));
  return (
    <Page
      title={p.name}
      actions={
        <>
          <button onClick={() => void shareText(`Balance with ${p.name}`, text())}>
            <Icon n="share" size={16} /> {open.some(([, v]) => v > 0) ? 'Send reminder' : 'Share summary'}
          </button>
          <button onClick={() => setEdit(true)}>Edit</button>
          {unused ? (
            <button className="danger" onClick={() => db.people.delete(p.id).then(() => go('shared'), fail)}>
              Delete
            </button>
          ) : (
            <button onClick={() => db.people.update(p.id, { archived: !p.archived })}>
              {p.archived ? 'Restore' : 'Archive'}
            </button>
          )}
        </>
      }
    >
      <button className="link back" onClick={() => go('shared')}>
        <Icon n="left" size={16} /> Shared
      </button>
      <Card aside={<button onClick={() => act.add({ type: 'shared', to: p.id })}>Split a bill</button>} title="Balance">
        {open.map(([c, v]) => (
          <p key={c}>
            <small>{v > 0 ? `${p.name} owes you` : `You owe ${p.name}`}</small>
            <br />
            <b className="hero">{fmt(Math.abs(v), c)}</b>
          </p>
        ))}
        {debts.length ? (
          <ul className="rows">
            {debts.map((x, i) => (
              <li key={i}>
                <div>
                  <span>
                    {where(x)}
                    <small>
                      {x.amount > 0 ? 'owes you' : 'you owe'} {fmt(Math.abs(x.amount), x.currency)}
                    </small>
                  </span>
                  <button
                    className="primary"
                    onClick={() =>
                      act.add({
                        type: 'settlement',
                        from: x.amount > 0 ? p.id : ME,
                        to: x.amount > 0 ? ME : p.id,
                        amount: Math.abs(x.amount),
                        currency: x.currency,
                        groupId: x.groupId,
                      })
                    }
                  >
                    Settle up
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">You’re settled up.</p>
        )}
      </Card>
      {txs.length > 0 && (
        <Card title="Activity">
          <TxList txs={txs} />
        </Card>
      )}
      {edit && <PersonForm p={p} onClose={() => setEdit(false)} />}
    </Page>
  );
}
function PersonForm({ p, onClose }: { p?: Person; onClose: () => void }) {
  const [name, setName] = useState(p?.name ?? ''),
    [contact, setContact] = useState(p?.contact ?? '');
  return (
    <Sheet title={p ? 'Edit person' : 'Add person'} onClose={onClose}>
      <form
        onSubmit={async e => {
          e.preventDefault();
          if (!name.trim()) return;
          try {
            const id = p?.id ?? (await ensurePerson(name));
            await db.people.update(id, { name: name.trim(), contact: contact.trim() || undefined });
            onClose();
          } catch (x) {
            fail(x);
          }
        }}
      >
        <Field label="Name">
          <input data-focus required value={name} onChange={e => setName(e.target.value)} />
        </Field>
        <Field label="Phone or email (optional)" hint="For your reference. ExFin never contacts anyone.">
          <input value={contact} onChange={e => setContact(e.target.value)} />
        </Field>
        <div className="actions">
          <button className="primary">{p ? 'Save person' : 'Add person'}</button>
        </div>
      </form>
    </Sheet>
  );
}
function GroupForm({ g, onClose }: { g?: Group; onClose: () => void }) {
  const d = useData(),
    [name, setName] = useState(g?.name ?? ''),
    [ids, setIds] = useState<ID[]>(g?.memberIds ?? []);
  return (
    <Sheet title={g ? 'Edit group' : 'Add group'} onClose={onClose}>
      <form
        onSubmit={async e => {
          e.preventDefault();
          if (!name.trim() || !ids.length) return;
          const id = g?.id ?? uid();
          try {
            await db.groups.put({ ...g, id, name: name.trim(), memberIds: ids });
            onClose();
            go(`shared/${id}`);
          } catch (x) {
            fail(x);
          }
        }}
      >
        <Field label="Group name">
          <input
            data-focus
            required
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder="Flatmates, Summer trip"
          />
        </Field>
        <div className="field">
          <span>Members</span>
          <div className="row wrap">
            <span className="chip on">You</span>
            {ids.map(i => (
              <button
                type="button"
                className="chip on"
                key={i}
                onClick={() => setIds(ids.filter(x => x !== i))}
                aria-label={`Remove ${personName(d, i)}`}
              >
                {personName(d, i)} <Icon n="x" size={12} />
              </button>
            ))}
          </div>
          <PersonPicker exclude={[ME, ...ids]} label="Add a person" onPick={i => setIds([...ids, i])} />
        </div>
        <div className="actions">
          <button className="primary" disabled={!name.trim() || !ids.length}>
            {g ? 'Save group' : 'Add group'}
          </button>
        </div>
      </form>
    </Sheet>
  );
}
export const monthName = (s: string) => parse(s).toLocaleDateString(undefined, { month: 'short' });
