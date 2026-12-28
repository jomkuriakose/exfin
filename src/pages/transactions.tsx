/**
 * All transactions, with search and filters.
 * @module
 */
import { DateBox } from '../ui/DateBox';
import { useMemo, useState } from 'react';
import { type ID } from '../lib/types';
import { categoryIn, countsFor, hasTag, tagsOf } from '../lib/categories';
import { fmt } from '../lib/money';
import { inScope, jointOf } from '../lib/joint';
import { accountsOf, myExpense, myIncome, subtree, tagPath, toBase } from '../lib/ledger';
import {
  AccountSelect,
  Card,
  Confirm,
  count,
  Empty,
  fail,
  Field,
  Page,
  personName,
  Seg,
  TagPicker,
  toast,
  useRoute,
} from '../ui/common';
import { TYPE_LABEL } from '../ui/TxForm';
import { change, local, put, remove, useStore } from '../data/store';
import { useAct } from '../ui/act';
import { TxList } from '../ui/TxList';
import { HeatCalendar } from '../ui/HeatCalendar';
import { ScopeSwitch, useScoped } from '../ui/Scope';

/** The Transactions page. */
export function Transactions() {
  const d = useScoped(),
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
    [untagged, setUntagged] = useState(query.get('untagged') === '1'),
    [none, setNone] = useState(query.get('nocategory') ?? ''); // what this joint group has not sorted yet
  const last = useStore().device.txView;
  // A link that asks for certain transactions shows them as a list. Otherwise it is as this device had it last.
  const [view, setView] = useState<'list' | 'calendar'>(
    query.get('view') === 'calendar' || (!query.size && last === 'calendar') ? 'calendar' : 'list',
  );
  const [filters, setFilters] = useState([...query.keys()].some(k => k !== 'view')),
    [sel, setSel] = useState<Set<ID> | null>(null),
    [bulkTags, setBulkTags] = useState<ID[]>([]),
    [confirm, setConfirm] = useState(false);
  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean),
      set = tag[0] ? subtree(d.tags, tag[0]) : null,
      one = query.get('tx');
    return d.transactions.filter(t => {
      if (one && !q) return t.id === one;
      if (!inScope(t, d)) return false;
      const ids = tagsOf(t, d),
        bare = none && countsFor(t, d.groups).find(g => g.id === none);
      if (
        (type && t.type !== type) ||
        (account && !accountsOf(t).includes(account)) ||
        (from && t.date < from) ||
        (to && t.date > to) ||
        (status && t.status !== status)
      )
        return false;
      if (
        (set && !hasTag(t, set, d)) ||
        (none && (!bare || categoryIn(t, bare))) ||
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
        ...accountsOf(t).map(id => d.accounts.find(a => a.id === id)?.name),
        d.groups.find(g => g.id === t.shared?.groupId)?.name,
      ]
        .join(' ')
        .toLowerCase();
      return words.every(w => text.includes(w));
    });
  }, [d, q, type, account, tag, person, from, to, status, untagged, none, query]);
  const out = list.reduce((a, t) => a + toBase(myExpense(t, d), t.currency, d.settings), 0),
    inc = list.reduce((a, t) => a + toBase(myIncome(t, d), t.currency, d.settings), 0);
  const chosen = sel ? d.transactions.filter(t => sel.has(t.id)) : [];
  return (
    <Page
      title="Transactions"
      actions={
        <>
          <Seg
            label="Show as"
            value={view}
            options={[
              ['list', 'List'],
              ['calendar', 'Calendar'],
            ]}
            onChange={v => {
              setView(v);
              setSel(null);
              void local.set('txView', v);
            }}
          />
          {view === 'list' && <button onClick={() => setSel(sel ? null : new Set())}>{sel ? 'Done' : 'Select'}</button>}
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
          placeholder="Any word or amount"
          value={q}
          onChange={e => setQ(e.target.value)}
        />
        <button aria-expanded={filters} onClick={() => setFilters(!filters)}>
          Filters
        </button>
      </div>
      <ScopeSwitch />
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
                {[...jointOf(d.groups).values(), ...d.people].map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="From">
              <DateBox optional value={from} onChange={setFrom} />
            </Field>
            <Field label="To">
              <DateBox optional value={to} onChange={setTo} />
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
          <TagPicker single all value={tag} onChange={setTag} label="Tag" />
          <label className="check">
            <input type="checkbox" checked={untagged} onChange={e => setUntagged(e.target.checked)} /> Only untagged
          </label>
          {[...jointOf(d.groups).values()]
            .filter(g => g.joint.categories?.length || g.id === none)
            .map(g => (
              <label className="check" key={g.id}>
                <input type="checkbox" checked={none === g.id} onChange={e => setNone(e.target.checked ? g.id : '')} />{' '}
                Only without a category of {g.name}
              </label>
            ))}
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
                await put(
                  'transactions',
                  ...chosen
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
          {[...jointOf(d.groups).values()].map(g => {
            const its = chosen.filter(t => countsFor(t, d.groups).includes(g));
            return (
              its.length > 0 && (
                <TagPicker
                  key={g.id}
                  single
                  of={g.id}
                  value={[]}
                  label={`Category of ${g.name} for ${its.length} of them`}
                  onChange={([id]) =>
                    void change(w => {
                      for (const t of its)
                        w.put('transactions', {
                          ...t,
                          shared: { ...t.shared!, categories: { ...t.shared!.categories, [g.id]: id } },
                        });
                    }).then(() => {
                      toast('Category saved.');
                      setSel(null);
                    }, fail)
                  }
                />
              )
            );
          })}
        </Card>
      )}
      <p className="muted">
        {list.length === 1 ? '1 transaction' : `${list.length} transactions`}. Spent {fmt(out, d.settings.baseCurrency)}
        {(d.scope?.who !== 'group' || inc !== 0) && `, income ${fmt(inc, d.settings.baseCurrency)}`}.
      </p>
      {view === 'calendar' ? (
        <HeatCalendar txs={list} d={d} />
      ) : list.length ? (
        <Card>
          <h2 className="sr">By day</h2>
          <TxList
            txs={list}
            eyes={d}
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
            await remove('transactions', ...old.map(t => t.id));
            setSel(null);
            toast(`${old.length} deleted.`, {
              action: { label: 'Undo', run: () => void put('transactions', ...old) },
            });
          }}
        />
      )}
    </Page>
  );
}
