/**
 * Accounts and their transactions.
 * @module
 */
import { useMemo, useState } from 'react';
import { type Account, type AccountType, type ID } from '../lib/types';
import { CURRENCIES, fmt, rescale } from '../lib/money';
import { balances, LIABILITY, toBase } from '../lib/ledger';
import { today } from '../lib/dates';
import {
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
  Sheet,
  toast,
  useCurrencyChange,
  useData,
  useRoute,
} from '../ui/common';
import { Num } from '../ui/SplitEditor';
import { put, update, change, uid } from '../data/store';
import { useAct } from '../ui/act';
import { TxList, ACCOUNT_TYPES } from '../ui/TxList';

/** The Accounts page. */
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
              update('accounts', a.id, { archived: !a.archived }).then(
                () => toast(a.archived ? 'Account restored.' : 'Account archived. It still counts towards net worth.'),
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
            await change(w => {
              const clear = (t: { accountId?: ID; toAccountId?: ID }) => {
                if (t.accountId === a.id) delete t.accountId;
                if (t.toAccountId === a.id) delete t.toAccountId;
              };
              w.edit('transactions', clear);
              w.edit('recurring', r => clear(r.template));
              w.remove(
                'holdings',
                ...w
                  .all('holdings')
                  .filter(h => h.accountId === a.id)
                  .map(h => h.id),
              );
              w.remove(
                'budgets',
                ...w
                  .all('budgets')
                  .filter(b => b.accountId === a.id)
                  .map(b => b.id),
              );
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
              await put('transactions', {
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
            await put('accounts', {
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
