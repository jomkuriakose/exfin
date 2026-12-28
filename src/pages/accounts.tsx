/**
 * Accounts and their transactions.
 * @module
 */
import { useMemo, useState } from 'react';
import { type Account, type AccountType, type Holding } from '../lib/types';
import { CURRENCIES, fmt, rescale } from '../lib/money';
import { groupOf, jointOf, partIn, type JointGroup } from '../lib/joint';
import { accountsOf, balances, LIABILITY, toBase, worthOf } from '../lib/ledger';
import { today } from '../lib/dates';
import { holdingValue } from '../lib/planning';
import {
  Amount,
  Card,
  Confirm,
  count,
  Empty,
  fail,
  Field,
  go,
  Icon,
  Money,
  Page,
  Sheet,
  toast,
  useCurrencyChange,
  useData,
  useRoute,
} from '../ui/common';
import { Num } from '../ui/SplitEditor';
import { put, update, change, uid } from '../data/store';
import { dropAccount, dropFromRepeats, dropTargets, makeJoint } from '../data/actions';
import { useAct } from '../ui/act';
import { TxList, ACCOUNT_TYPES } from '../ui/TxList';
import { Gain, HoldingForm, HoldingRows, PricesForm } from '../ui/Holdings';

/** The Accounts page. */
export function Accounts() {
  const { id, query } = useRoute(),
    d = useData(),
    bal = useMemo(() => balances(d), [d]);
  const [form, setForm] = useState<Account | 'new' | null>(query.get('new') ? 'new' : null),
    cur = d.settings.baseCurrency;
  const one = d.accounts.find(a => a.id === id);
  if (one) return <AccountDetail key={one.id} a={one} balance={bal[one.id]} />;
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
          <small>
            {ACCOUNT_TYPES[a.type]}
            {a.archived && groupOf(a, d.groups) && `, ${groupOf(a, d.groups)!.name}`}
          </small>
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
        const list = d.accounts.filter(a => !a.archived && !groupOf(a, d.groups) && f(a));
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
      {[...jointOf(d.groups).values()].map(g => {
        const list = d.accounts.filter(a => !a.archived && a.groupId === g.id),
          sum = (worth: (a: Account) => number) => list.reduce((x, a) => x + worth(a), 0);
        return (
          list.length > 0 && (
            <Card
              key={g.id}
              title={g.name}
              aside={<Money v={sum(a => toBase(bal[a.id], a.currency, d.settings))} cur={cur} />}
            >
              <ul className="rows">{list.map(row)}</ul>
              <small>
                Joint accounts. Your part of them is{' '}
                {fmt(
                  sum(a => worthOf(bal[a.id], a, d)),
                  cur,
                )}
                , and that counts in your net worth.
              </small>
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
          group={query.get('group') ?? undefined}
          type={query.get('type') === 'investment' ? 'investment' : undefined}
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
    [del, setDel] = useState(false),
    [share, setShare] = useState(false),
    g = groupOf(a, d.groups),
    groups = [...jointOf(d.groups).values()].filter(x => !x.archived);
  const txs = d.transactions.filter(t => accountsOf(t).includes(a.id)),
    held = d.holdings.some(h => h.accountId === a.id),
    invests = held || a.type === 'investment';
  return (
    <Page
      title={a.name}
      actions={
        <>
          <button onClick={() => setEdit(true)}>Edit</button>
          <button
            onClick={() =>
              update('accounts', a.id, { archived: !a.archived }).then(
                () => toast(a.archived ? 'Account restored.' : 'Account archived. It still counts towards net worth.'),
                fail,
              )
            }
          >
            {a.archived ? 'Restore' : 'Archive'}
          </button>
          {/* Everyone's balance would change if one of them could take payments out of a joint account. */}
          {(!g || (!txs.length && !held)) && (
            <button className="danger" onClick={() => setDel(true)}>
              Delete
            </button>
          )}
        </>
      }
    >
      <button className="link back" onClick={() => go('accounts')}>
        <Icon n="left" size={16} /> Accounts
      </button>
      <Card>
        <p className="muted">
          {ACCOUNT_TYPES[a.type]} balance
          {g && (
            <>
              {' '}
              of <a href={`#/shared/${g.id}`}>{g.name}</a>
            </>
          )}
        </p>
        <p className="hero">{fmt(balance, a.currency)}</p>
        {g && (
          <p className="muted">
            Your part is <b>{fmt(partIn(balance, a, d), a.currency)}</b>. Everyone in {g.name} sees this account and all
            that goes through it.
          </p>
        )}
        {a.creditLimit ? (
          <p className="muted">
            <span className="num">{fmt(a.creditLimit + balance, a.currency)}</span> of {fmt(a.creditLimit, a.currency)}{' '}
            credit available
          </p>
        ) : null}
        <div className="row wrap">
          <button className="primary" onClick={() => act.add({ accountId: a.id })}>
            {g ? 'Add payment' : 'Add transaction'}
          </button>
          {g && !a.archived && (
            <>
              <button onClick={() => act.add({ type: 'transfer', toAccountId: a.id })}>Put money in</button>
              <button onClick={() => act.add({ type: 'transfer', accountId: a.id })}>Take money out</button>
            </>
          )}
          {!held && <button onClick={() => setFix(true)}>Correct balance</button>}
          {!g && !a.archived && groups.length > 0 && (
            <button onClick={() => setShare(true)}>Make it a joint account</button>
          )}
        </div>
      </Card>
      {invests && <Holdings a={a} />}
      {txs.length ? (
        <Card title="Transactions">
          <TxList txs={txs} accountId={a.id} />
        </Card>
      ) : (
        <Empty text="No transactions in this account." />
      )}
      {edit && <AccountForm a={a} onClose={() => setEdit(false)} />}
      {fix && <FixBalance a={a} balance={balance} onClose={() => setFix(false)} />}
      {share && <MakeJoint a={a} balance={balance} groups={groups} onClose={() => setShare(false)} />}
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
            await change(w => {
              w.edit('transactions', t => dropAccount(t, a.id));
              dropFromRepeats(w, a);
              w.remove(
                'holdings',
                ...w
                  .all('holdings')
                  .filter(h => h.accountId === a.id)
                  .map(h => h.id),
              );
              dropTargets(w, a);
              w.remove('accounts', a.id);
            });
            go('accounts');
            toast('Account deleted.');
          }}
        />
      )}
    </Page>
  );
}
/** What an investment account holds. */
function Holdings({ a }: { a: Account }) {
  const d = useData(),
    list = d.holdings.filter(h => h.accountId === a.id),
    paid = list.reduce((x, h) => x + h.cost, 0),
    gain = list.reduce((x, h) => x + holdingValue(h), 0) - paid,
    [form, setForm] = useState<Holding | 'new' | null>(null),
    [prices, setPrices] = useState(false);
  return (
    <Card title="Holdings">
      {list.length > 0 ? (
        <>
          <Gain gain={gain} paid={paid} cur={a.currency} />
          <HoldingRows list={list} onEdit={setForm} />
        </>
      ) : (
        <p className="muted">
          Add the shares, funds or crypto in this account. It is then worth the total of what it holds.
        </p>
      )}
      <div className="row wrap">
        {!a.archived && <button onClick={() => setForm('new')}>Add holding</button>}
        {list.length > 0 && <button onClick={() => setPrices(true)}>Update prices</button>}
      </div>
      {prices && <PricesForm list={list} onClose={() => setPrices(false)} />}
      {form && <HoldingForm h={form === 'new' ? undefined : form} accountId={a.id} onClose={() => setForm(null)} />}
    </Card>
  );
}
/** Gives an account of my own to a joint group: a new account there, with all the money that is in this one. */
function MakeJoint({
  a,
  balance,
  groups,
  onClose,
}: {
  a: Account;
  balance: number;
  groups: JointGroup[];
  onClose: () => void;
}) {
  const d = useData(),
    [group, setGroup] = useState(groups[0].id),
    [busy, setBusy] = useState(false),
    name = groups.find(g => g.id === group)?.name,
    held = d.holdings.filter(h => h.accountId === a.id).length,
    ahead = [...d.transactions.filter(t => t.date > today()), ...d.recurring.map(r => r.template)].filter(t =>
      accountsOf(t).includes(a.id),
    ),
    divided = ahead.filter(t => t.accountSplits).length;
  return (
    <Sheet title={`Make ${a.name} a joint account`} onClose={onClose}>
      <form
        onSubmit={async e => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          try {
            const newId = await makeJoint(a, group);
            onClose();
            go(`accounts/${newId}`);
            toast(`${a.name} is a joint account of ${name} now.`);
          } catch (x) {
            setBusy(false);
            fail(x);
          }
        }}
      >
        {groups.length > 1 && (
          <Field label="Joint group">
            <select value={group} onChange={e => setGroup(e.target.value)}>
              {groups.map(g => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <p>
          {name} gets a new account called {a.name}
          {held
            ? `, and its ${held === 1 ? 'holding' : `${held} holdings`}, worth ${fmt(balance, a.currency)}, ${held === 1 ? 'moves' : 'move'} there`
            : balance
              ? `, and the ${fmt(balance, a.currency)} in it now ${balance > 0 ? 'moves' : 'move'} there`
              : ''}
          {`. From then on, everyone in ${name} sees ${held ? 'what it holds, what was paid for that, and ' : ''}all that goes through it.`}
        </p>
        <p>
          Your own account is archived. Its earlier transactions stay yours, and nobody else sees them.
          {ahead.length > divided &&
            ` What repeats or is still to come goes through the joint account, and everyone in ${name} sees it.`}
        </p>
        {divided > 0 && (
          <p>
            {count(divided, 'payment')} to come {divided === 1 ? 'is' : 'are'} split across several accounts, and still{' '}
            {divided === 1 ? 'names' : 'name'} your own account. Check {divided === 1 ? 'it' : 'them'} afterwards.
          </p>
        )}
        <div className="actions">
          <button className="primary" disabled={busy}>
            Make it a joint account
          </button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Sheet>
  );
}
function FixBalance({ a, balance, onClose }: { a: Account; balance: number; onClose: () => void }) {
  const [v, setV] = useState<number | undefined>(balance),
    [newId] = useState(uid),
    diff = (v ?? balance) - balance;
  return (
    <Sheet title="Correct balance" onClose={onClose}>
      <form
        onSubmit={async e => {
          e.preventDefault();
          try {
            if (diff)
              await put('transactions', {
                id: newId,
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
function AccountForm({
  a,
  group,
  type = 'savings',
  onClose,
}: {
  a?: Account;
  group?: string;
  type?: AccountType;
  onClose: () => void;
}) {
  const [newId] = useState(uid);
  const d = useData(),
    groups = [...jointOf(d.groups).values()].filter(g => !g.archived || g.id === a?.groupId),
    held = !!a && d.holdings.some(h => h.accountId === a.id),
    used = held || (!!a && d.transactions.some(t => accountsOf(t).includes(a.id)));
  const [f, set] = useState<Partial<Account>>(
    a ?? {
      type,
      currency: d.settings.baseCurrency,
      name: '',
      groupId: groups.find(g => g.id === group)?.id,
    },
  );
  const g = groups.find(x => x.id === f.groupId),
    owes = LIABILITY.includes(f.type!),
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
            await put('accounts', {
              ...f,
              id: a?.id ?? newId,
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
        {groups.length > 0 && (!a || g) && (
          <Field
            label="Belongs to"
            hint={g && `Everyone in ${g.name} sees this account, what it holds and all that goes through it.`}
          >
            <select
              disabled={!!a}
              value={f.groupId ?? ''}
              onChange={e => set({ ...f, groupId: e.target.value || undefined })}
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
        <div className="grid2">
          <Field label="Type" hint={held ? 'Fixed, because the account has holdings.' : undefined}>
            <select disabled={held} value={f.type} onChange={e => set({ ...f, type: e.target.value as AccountType })}>
              {Object.entries(ACCOUNT_TYPES).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Currency"
            hint={used ? `Fixed, because the account has ${held ? 'holdings' : 'transactions'}.` : undefined}
          >
            <select disabled={used} value={cur} onChange={e => set({ ...f, currency: e.target.value })}>
              {[...new Set([cur, ...CURRENCIES])].map(c => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
        </div>
        {!held && (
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
        )}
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
