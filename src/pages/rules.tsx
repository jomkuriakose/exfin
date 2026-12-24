/**
 * Rules for filling in transactions.
 * @module
 */
import { useState } from 'react';
import {
  type Rule,
  type RuleAction,
  type RuleActionKind,
  type RuleField,
  type RuleFilter,
  type Tx,
} from '../lib/types';
import { tagPath } from '../lib/ledger';
import { applyRules, matches, OPS } from '../lib/rules';
import {
  AccountSelect,
  Card,
  Empty,
  fail,
  go,
  Icon,
  Page,
  Sheet,
  TagPicker,
  toast,
  useData,
  useRoute,
  typedAmount,
} from '../ui/common';
import { TYPE_LABEL } from '../ui/TxForm';
import { put, remove, uid } from '../data/store';

const FIELD_LABEL: Record<RuleField, string> = {
  description: 'Description',
  amount: 'Amount',
  date: 'Date',
  account: 'Account',
  type: 'Type',
};
const ACTION_LABEL: Record<RuleActionKind, string> = {
  addTags: 'Add tags',
  setDescription: 'Change description to',
  removeWords: 'Remove words',
  setType: 'Set type',
  setStatus: 'Set status',
  setTo: 'Make it a transfer to',
  setFrom: 'Make it a transfer from',
};
/** The Rules page. */
export function Rules() {
  const d = useData(),
    { query } = useRoute(),
    preset = query.get('from'),
    [form, setForm] = useState<Rule | 'new' | null>(preset ? 'new' : null);
  const val = (f: string, v: string) =>
    f === 'account' || f === 'setTo' || f === 'setFrom'
      ? (d.accounts.find(a => a.id === v)?.name ?? 'a deleted account')
      : f === 'addTags'
        ? v
            .split(',')
            .filter(Boolean)
            .map(t => tagPath(d.tags, t))
            .join(', ')
        : f === 'type' || f === 'setType'
          ? TYPE_LABEL[v as Tx['type']]
          : `“${v}”`;
  return (
    <Page
      title="Rules"
      actions={
        <button className="primary" onClick={() => setForm('new')}>
          Add rule
        </button>
      }
    >
      {d.rules.length ? (
        <Card>
          <ul className="rows">
            {d.rules.map(r => (
              <li key={r.id}>
                <button onClick={() => setForm(r)}>
                  <span>
                    {r.filters
                      .map(
                        f =>
                          `${FIELD_LABEL[f.field]} ${OPS[f.field].find(o => o[0] === f.op)?.[1]} ${val(f.field, f.value)}`,
                      )
                      .join(' and ')}
                    <small>{r.actions.map(a => `${ACTION_LABEL[a.kind]} ${val(a.kind, a.value)}`).join('; ')}</small>
                  </span>
                  <Icon n="right" size={16} />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      ) : (
        <Empty text="Rules tidy up transactions for you. For example: when the description contains “uber”, add the tag Travel." />
      )}
      <p className="muted">Rules run on imported statements, and suggest tags when you type a description.</p>
      {form && (
        <RuleForm
          r={form === 'new' ? undefined : form}
          preset={preset ?? ''}
          onClose={() => {
            setForm(null);
            if (preset) go('rules', true);
          }}
        />
      )}
    </Page>
  );
}
function RuleForm({ r, preset, onClose }: { r?: Rule; preset: string; onClose: () => void }) {
  const d = useData(),
    [filters, setF] = useState<RuleFilter[]>(r?.filters ?? [{ field: 'description', op: 'contains', value: preset }]),
    [actions, setA] = useState<RuleAction[]>(r?.actions ?? [{ kind: 'addTags', value: '' }]),
    [past, setPast] = useState(false),
    [newId] = useState(uid);
  const ok =
    filters.length > 0 &&
    filters.every(f => f.value.trim()) &&
    actions.length > 0 &&
    actions.every(a => a.value.trim());
  const rule: Rule = { id: r?.id ?? newId, filters, actions, order: r?.order ?? Date.now() };
  const hits = ok ? d.transactions.filter(t => filters.every(f => matches(t, f))) : [];
  const setf = (i: number, o: Partial<RuleFilter>) => setF(filters.map((f, k) => (k === i ? { ...f, ...o } : f))),
    seta = (i: number, o: Partial<RuleAction>) => setA(actions.map((a, k) => (k === i ? { ...a, ...o } : a)));
  return (
    <Sheet wide title={r ? 'Edit rule' : 'Add rule'} onClose={onClose}>
      <form
        onSubmit={async e => {
          e.preventDefault();
          if (!ok) return;
          try {
            await put('rules', rule);
            let n = 0;
            if (past) {
              const changed = hits
                .map(t => applyRules(t, [rule], d.accounts, d.settings))
                .filter((t, i) => t !== hits[i]);
              n = changed.length;
              await put('transactions', ...changed);
            }
            toast(past ? `Rule saved. ${n} transactions updated.` : 'Rule saved.');
            onClose();
          } catch (x) {
            fail(x);
          }
        }}
      >
        <div className="field">
          <span>When a transaction matches all of these</span>
          {filters.map((f, i) => (
            <div className="row wrap" key={i}>
              <select
                aria-label="Field"
                value={f.field}
                onChange={e => {
                  const field = e.target.value as RuleField;
                  setf(i, { field, op: OPS[field][0][0], value: '' });
                }}
              >
                {Object.entries(FIELD_LABEL).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
              <select aria-label="Condition" value={f.op} onChange={e => setf(i, { op: e.target.value })}>
                {OPS[f.field].map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
              {f.field === 'account' ? (
                <AccountSelect none="Choose" value={f.value} onChange={v => setf(i, { value: v ?? '' })} />
              ) : f.field === 'type' ? (
                <select aria-label="Type" value={f.value} onChange={e => setf(i, { value: e.target.value })}>
                  <option value="">Choose</option>
                  {Object.entries(TYPE_LABEL).map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  className="grow"
                  aria-label="Value"
                  type={f.field === 'date' ? 'date' : 'text'}
                  inputMode={f.field === 'amount' ? 'decimal' : undefined}
                  value={f.value}
                  onChange={e => setf(i, { value: f.field === 'amount' ? typedAmount(e, f.value) : e.target.value })}
                />
              )}
              {filters.length > 1 && (
                <button
                  type="button"
                  className="icon"
                  aria-label="Remove condition"
                  onClick={() => setF(filters.filter((_, k) => k !== i))}
                >
                  <Icon n="x" size={16} />
                </button>
              )}
            </div>
          ))}
          <button type="button" onClick={() => setF([...filters, { field: 'amount', op: 'gt', value: '' }])}>
            Add condition
          </button>
        </div>
        <div className="field">
          <span>Do this</span>
          {actions.map((a, i) => (
            <div className="row wrap" key={i}>
              <select
                aria-label="Action"
                value={a.kind}
                onChange={e => seta(i, { kind: e.target.value as RuleActionKind, value: '' })}
              >
                {Object.entries(ACTION_LABEL).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
              <div className="grow" style={{ minWidth: 200 }}>
                {a.kind === 'addTags' ? (
                  <TagPicker
                    value={a.value.split(',').filter(Boolean)}
                    onChange={v => seta(i, { value: v.join(',') })}
                  />
                ) : a.kind === 'setTo' || a.kind === 'setFrom' ? (
                  <AccountSelect none="Choose" value={a.value} onChange={v => seta(i, { value: v ?? '' })} />
                ) : a.kind === 'setType' || a.kind === 'setStatus' ? (
                  <select aria-label="Value" value={a.value} onChange={e => seta(i, { value: e.target.value })}>
                    <option value="">Choose</option>
                    {(a.kind === 'setType'
                      ? ['expense', 'income', 'refund']
                      : ['cleared', 'pending', 'reconciled']
                    ).map(x => (
                      <option key={x} value={x}>
                        {x[0].toUpperCase() + x.slice(1)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input aria-label="Value" value={a.value} onChange={e => seta(i, { value: e.target.value })} />
                )}
              </div>
              {actions.length > 1 && (
                <button
                  type="button"
                  className="icon"
                  aria-label="Remove action"
                  onClick={() => setA(actions.filter((_, k) => k !== i))}
                >
                  <Icon n="x" size={16} />
                </button>
              )}
            </div>
          ))}
          <button type="button" onClick={() => setA([...actions, { kind: 'setDescription', value: '' }])}>
            Add action
          </button>
        </div>
        <label className="check">
          <input type="checkbox" checked={past} onChange={e => setPast(e.target.checked)} /> Also apply to past
          transactions{ok && ` (${hits.length} match)`}
        </label>
        <div className="actions">
          <button className="primary" disabled={!ok}>
            {r ? 'Save rule' : 'Add rule'}
          </button>
          {r && (
            <button
              type="button"
              className="danger"
              onClick={() =>
                remove('rules', r.id).then(() => {
                  onClose();
                  toast('Rule deleted.', { action: { label: 'Undo', run: () => void put('rules', r) } });
                }, fail)
              }
            >
              Delete
            </button>
          )}
        </div>
      </form>
    </Sheet>
  );
}
