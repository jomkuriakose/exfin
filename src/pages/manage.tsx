import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { ID, Rule, RuleAction, RuleActionKind, RuleField, RuleFilter, Settings, Tag, Tx } from '../lib/types';
import { CURRENCIES, digits, fmt, rescale } from '../lib/money';
import { fmtDate, stamp } from '../lib/dates';
import { missingRates, subtree, tagPath } from '../lib/ledger';
import { applyRules, matches, OPS } from '../lib/rules';
import {
  detectOrder,
  guessMapping,
  importKeys,
  mapRows,
  parseCSV,
  parseOFX,
  parseQIF,
  toCSV,
  type DateOrder,
  type Mapping,
  type Row,
} from '../lib/importers';
import { db, deleteTag, local, uid } from '../lib/db';
import {
  decode,
  deriveKey,
  encode,
  encodeNow,
  isProtected,
  NeedPassphrase,
  restore,
  snapshot,
  type BackupDoc,
} from '../lib/backup';
import * as drive from '../lib/drive';
import {
  AccountSelect,
  Amount,
  Card,
  Confirm,
  count,
  download,
  Empty,
  ensureTag,
  fail,
  Field,
  go,
  Icon,
  Page,
  personName,
  Sheet,
  TagPicker,
  toast,
  useData,
  useRoute,
} from '../ui/common';
import { Num } from '../ui/SplitEditor';
import { TYPE_LABEL } from '../ui/TxForm';

/* ---------- Rules ---------- */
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
    [past, setPast] = useState(false);
  const ok =
    filters.length > 0 &&
    filters.every(f => f.value.trim()) &&
    actions.length > 0 &&
    actions.every(a => a.value.trim());
  const rule: Rule = { id: r?.id ?? uid(), filters, actions, order: r?.order ?? Date.now() };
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
            await db.rules.put(rule);
            let n = 0;
            if (past) {
              const changed = hits
                .map(t => applyRules(t, [rule], d.accounts, d.settings))
                .filter((t, i) => t !== hits[i]);
              n = changed.length;
              await db.transactions.bulkPut(changed);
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
                  value={f.value}
                  onChange={e => setf(i, { value: e.target.value })}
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
              <div className="grow">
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
                db.rules.delete(r.id).then(() => {
                  onClose();
                  toast('Rule deleted.', { action: { label: 'Undo', run: () => void db.rules.put(r) } });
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

/* ---------- Tags ---------- */
export function Tags() {
  const d = useData(),
    [form, setForm] = useState<Tag | 'new' | null>(null),
    count = useMemo(() => {
      const c: Record<ID, number> = {};
      for (const t of d.transactions)
        for (const id of new Set([...t.tags, ...(t.tagSplits ?? []).map(x => x.tagId)])) c[id] = (c[id] ?? 0) + 1;
      return c;
    }, [d]);
  const tree = (parent?: ID, depth = 0): React.ReactNode[] =>
    depth > 9
      ? []
      : d.tags
          .filter(t => t.parentId === parent)
          .flatMap(t => [
            <li key={t.id}>
              <button style={{ paddingLeft: depth * 22 }} onClick={() => setForm(t)}>
                <span>{t.name}</span>
                <small>{count[t.id] ?? 0}</small>
              </button>
            </li>,
            ...tree(t.id, depth + 1),
          ]);
  return (
    <Page
      title="Tags"
      actions={
        <button className="primary" onClick={() => setForm('new')}>
          Add tag
        </button>
      }
    >
      {d.tags.length ? (
        <Card>
          <ul className="rows">{tree()}</ul>
        </Card>
      ) : (
        <Empty text="Tags are your categories. Nest them as deep as you like, such as Food / Lunch." />
      )}
      {form && <TagForm t={form === 'new' ? undefined : form} onClose={() => setForm(null)} />}
    </Page>
  );
}
function TagForm({ t, onClose }: { t?: Tag; onClose: () => void }) {
  const d = useData(),
    [name, setName] = useState(t?.name ?? ''),
    [parentId, setParent] = useState(t?.parentId ?? ''),
    [del, setDel] = useState(false),
    own = t ? subtree(d.tags, t.id) : new Set<ID>();
  const clash = d.tags.some(
    x => x.id !== t?.id && (x.parentId ?? '') === parentId && x.name.toLowerCase() === name.trim().toLowerCase(),
  );
  if (del)
    return (
      <Confirm
        title={`Delete ${t!.name}?`}
        text="It is removed from transactions, rules and repeating items, and any budget for it is deleted. Its sub-tags move up a level."
        label="Delete tag"
        onClose={onClose}
        onYes={() => deleteTag(t!.id)}
      />
    );
  return (
    <Sheet title={t ? 'Edit tag' : 'Add tag'} onClose={onClose}>
      <form
        onSubmit={async e => {
          e.preventDefault();
          if (!name.trim() || clash) return;
          try {
            await db.tags.put({
              id: t?.id ?? uid(),
              name: name.trim().replace(/\//g, '-'),
              parentId: parentId || undefined,
            });
            onClose();
          } catch (x) {
            fail(x);
          }
        }}
      >
        <Field label="Name" error={clash ? 'That tag already exists here.' : undefined}>
          <input data-focus required value={name} onChange={e => setName(e.target.value)} />
        </Field>
        <Field label="Inside">
          <select value={parentId} onChange={e => setParent(e.target.value)}>
            <option value="">Top level</option>
            {d.tags
              .filter(x => !own.has(x.id))
              .map(x => (
                <option key={x.id} value={x.id}>
                  {tagPath(d.tags, x.id)}
                </option>
              ))}
          </select>
        </Field>
        <div className="actions">
          <button className="primary" disabled={clash}>
            {t ? 'Save tag' : 'Add tag'}
          </button>
          {t && (
            <>
              <button type="button" onClick={() => go(`transactions?tag=${t.id}`)}>
                View transactions
              </button>
              <button type="button" className="danger" onClick={() => setDel(true)}>
                Delete
              </button>
            </>
          )}
        </div>
      </form>
    </Sheet>
  );
}

/* ---------- Import and export ---------- */
export function ImportPage() {
  const d = useData(),
    [accountId, setAccount] = useState<ID | undefined>(d.accounts.find(a => !a.archived)?.id),
    [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [map, setMap] = useState<Mapping | null>(null),
    [order, setOrder] = useState<DateOrder>(
      new Intl.DateTimeFormat().formatToParts(new Date()).findIndex(p => p.type === 'day') <
        new Intl.DateTimeFormat().formatToParts(new Date()).findIndex(p => p.type === 'month')
        ? 'dmy'
        : 'mdy',
    ),
    [flip, setFlip] = useState(false),
    [useRules, setRules] = useState(true),
    [useCats, setCats] = useState(true),
    [busy, setBusy] = useState(false);
  const acct = d.accounts.find(a => a.id === accountId),
    kind = file && (/<STMTTRN>/i.test(file.text) ? 'ofx' : /^!Type:/im.test(file.text) ? 'qif' : 'csv');
  const csv = useMemo(() => {
    if (!file || kind !== 'csv') return null;
    const rows = parseCSV(file.text),
      h = rows.findIndex(r => r.some(c => /date/i.test(c)) && r.length > 2);
    return { head: rows[Math.max(0, h)] ?? [], rows: rows.slice(Math.max(0, h) + 1) };
  }, [file, kind]);
  const load = async (f?: File) => {
    if (!f) return;
    if (/\.xlsx?$/i.test(f.name)) return toast('Open this in Excel or Sheets and save it as CSV first.', { bad: true });
    const buf = await f.arrayBuffer();
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
      text = new TextDecoder('windows-1252').decode(buf);
    }
    setFile({ name: f.name, text });
    setMap(null);
  };
  const m = map ?? (csv ? guessMapping(csv.head) : null),
    proven = csv && m && m.date >= 0 ? detectOrder(csv.rows.map(r => r[m.date] ?? '')) : null,
    ord = proven ?? order;
  const parsed = useMemo(
    (): { rows: Row[]; skipped: number } =>
      !file || !acct
        ? { rows: [], skipped: 0 }
        : kind === 'ofx'
          ? { rows: parseOFX(file.text, acct.currency), skipped: 0 }
          : kind === 'qif'
            ? { rows: parseQIF(file.text, acct.currency, ord), skipped: 0 }
            : mapRows(csv!.rows, m!, ord, acct.currency, flip),
    [file, acct, kind, csv, m, ord, flip],
  );
  const keys = useMemo(() => (acct ? importKeys(parsed.rows, acct.id) : []), [parsed, acct]),
    have = useMemo(() => new Set(d.transactions.map(t => t.importKey)), [d]),
    fresh = parsed.rows.filter((_, i) => !have.has(keys[i])).length;
  const run = async () => {
    if (!acct || busy) return;
    setBusy(true);
    try {
      const cats: Record<string, ID> = {};
      if (useCats)
        for (const r of parsed.rows)
          if (r.category && !cats[r.category]) cats[r.category] = await ensureTag(r.category.replace(/:/g, ' / '));
      const txs = parsed.rows.flatMap((r, i) =>
        have.has(keys[i])
          ? []
          : [
              ((t: Tx) => (useRules ? applyRules(t, d.rules, d.accounts, d.settings) : t))({
                id: uid(),
                type: r.amount < 0 ? 'expense' : 'income',
                date: r.date,
                amount: Math.abs(r.amount),
                currency: acct.currency,
                accountId: acct.id,
                description: r.description,
                memo: r.memo !== r.description ? r.memo : undefined,
                tags: useCats && r.category ? [cats[r.category]] : [],
                status: 'cleared',
                importKey: keys[i],
                createdAt: Date.now() - i,
              }),
            ],
      );
      await db.transactions.bulkAdd(txs);
      setFile(null);
      go('transactions');
      toast(`${txs.length} transactions imported.`, {
        action: { label: 'Undo', run: () => void db.transactions.bulkDelete(txs.map(t => t.id)) },
      });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const exportCSV = () => {
    const amt = (n: number, c: string) => Number((n / 10 ** digits(c)).toFixed(digits(c)));
    const rows = d.transactions.map(t => [
      t.date,
      TYPE_LABEL[t.type],
      t.description,
      amt(t.amount, t.currency),
      t.currency,
      d.accounts.find(a => a.id === t.accountId)?.name,
      d.accounts.find(a => a.id === t.toAccountId)?.name,
      (t.tagSplits?.map(x => x.tagId) ?? t.tags).map(x => tagPath(d.tags, x)).join('; '),
      t.status,
      t.memo,
      t.shared &&
        Object.entries(t.shared.payers)
          .map(([p, v]) => `${personName(d, p)} ${amt(v, t.currency)}`)
          .join('; '),
      t.shared &&
        Object.entries(t.shared.shares)
          .map(([p, v]) => `${personName(d, p)} ${amt(v, t.currency)}`)
          .join('; '),
    ]);
    download(
      new Blob(
        [
          '﻿' +
            toCSV([
              [
                'Date',
                'Type',
                'Description',
                'Amount',
                'Currency',
                'Account',
                'To account',
                'Tags',
                'Status',
                'Note',
                'Paid by',
                'Split',
              ],
              ...rows,
            ]),
        ],
        { type: 'text/csv' },
      ),
      `exfin-transactions-${stamp()}.csv`,
    );
  };
  const col = (k: keyof Mapping, label: string) => (
    <Field label={label} key={k}>
      <select value={m![k]} onChange={e => setMap({ ...m!, [k]: Number(e.target.value) })}>
        <option value={-1}>None</option>
        {csv!.head.map((h, i) => (
          <option key={i} value={i}>
            {h || `Column ${i + 1}`}
          </option>
        ))}
      </select>
    </Field>
  );
  return (
    <Page title="Import and export">
      <Card title="Import a bank statement">
        {!d.accounts.length ? (
          <Empty
            text="Add the account this statement belongs to first."
            action={
              <button className="primary" onClick={() => go('accounts?new=1')}>
                Add an account
              </button>
            }
          />
        ) : (
          <>
            <div className="grid2">
              <Field label="Into account">
                <AccountSelect value={accountId} onChange={setAccount} />
              </Field>
              <Field label="Statement file" hint="CSV, OFX, QFX or QIF, from your bank’s download or export page.">
                <input
                  type="file"
                  accept=".csv,.ofx,.qfx,.qif,.txt,.tsv"
                  onChange={e => void load(e.target.files?.[0])}
                />
              </Field>
            </div>
            {file && (
              <>
                {csv && (
                  <div className="grid3">
                    {col('date', 'Date column')}
                    {col('description', 'Description column')}
                    {col('amount', 'Amount column')}
                    {col('debit', 'Money out column')}
                    {col('credit', 'Money in column')}
                    {col('category', 'Category column')}
                  </div>
                )}
                {kind !== 'ofx' && !proven && (
                  <Field label="Dates are written" hint="This file doesn’t make the order clear. Check the preview.">
                    <select value={order} onChange={e => setOrder(e.target.value as DateOrder)}>
                      <option value="dmy">Day / month / year</option>
                      <option value="mdy">Month / day / year</option>
                    </select>
                  </Field>
                )}
                {csv && m!.amount >= 0 && (
                  <label className="check">
                    <input type="checkbox" checked={flip} onChange={e => setFlip(e.target.checked)} /> Spending is shown
                    as positive numbers
                  </label>
                )}
                <label className="check">
                  <input type="checkbox" checked={useRules} onChange={e => setRules(e.target.checked)} /> Apply my rules
                </label>
                {parsed.rows.some(r => r.category) && (
                  <label className="check">
                    <input type="checkbox" checked={useCats} onChange={e => setCats(e.target.checked)} /> Turn
                    categories into tags
                  </label>
                )}
                {parsed.rows.length ? (
                  <div className="scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Description</th>
                          <th className="r">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {parsed.rows.slice(0, 8).map((r, i) => (
                          <tr key={i}>
                            <td>{fmtDate(r.date, { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                            <td>{r.description}</td>
                            <td className="r num">{fmt(r.amount, acct!.currency, { sign: true })}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="err">No transactions found. Check the columns above.</p>
                )}
                <p className="muted">
                  {fresh} new{parsed.rows.length - fresh > 0 && `, ${parsed.rows.length - fresh} already imported`}
                  {parsed.skipped > 0 &&
                    `, ${parsed.skipped} ${parsed.skipped === 1 ? 'row' : 'rows'} skipped without a valid date and amount`}
                  .
                </p>
                <div className="actions">
                  <button className="primary" disabled={!fresh || busy} onClick={() => void run()}>
                    Import {fresh}
                  </button>
                  <button onClick={() => setFile(null)}>Cancel</button>
                </div>
              </>
            )}
          </>
        )}
      </Card>
      <Card title="Export">
        <p>
          Download every transaction as a spreadsheet file. To move everything to another device, use a backup instead.
        </p>
        <div className="row wrap">
          <button disabled={!d.transactions.length} onClick={exportCSV}>
            Download CSV
          </button>
          <button onClick={() => go('backup')}>Backups</button>
        </div>
      </Card>
    </Page>
  );
}

/* ---------- Backup ---------- */
const size = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1e6).toFixed(1)} MB`);
const when = (t: number | string) =>
  new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export function BackupPage() {
  const l = useLiveQuery(async () => Object.fromEntries((await db.local.toArray()).map(r => [r.key, r.value]))) as
      Record<string, any> | undefined,
    cid = useLiveQuery(drive.clientId),
    hasToken = !!l?.token && l.token.expires > Date.now() + 60_000;
  const [files, setFiles] = useState<drive.DriveFile[] | null>(null),
    [busy, setBusy] = useState(''),
    [open, setOpen] = useState<{ blob: Blob; label: string } | null>(null),
    [pass, setPass] = useState(false),
    [plain, setPlain] = useState<string[]>([]),
    [drop, setDrop] = useState(false),
    [setup, setSetup] = useState(false);
  const last = l?.lastBackup as { at: number; size: number; encrypted: boolean } | undefined;
  const task = async (name: string, f: () => Promise<unknown>) => {
    setBusy(name);
    try {
      await f();
    } catch (e) {
      fail(e);
    } finally {
      setBusy('');
    }
  };
  const refresh = async () => {
    const all = await drive.list();
    setFiles(all);
    setPlain(await drive.unprotected(all));
  };
  useEffect(() => {
    if (hasToken) refresh().catch(() => setFiles(null));
    else setFiles(null);
  }, [hasToken, last?.at]);
  if (!l || cid === undefined) return null;
  return (
    <Page title="Backup">
      <Card title="Google Drive">
        {!cid ? (
          <>
            <p>
              Connect your own Google Drive to keep backups there. It needs a one-time setup: a free Google client ID.
            </p>
            <button className="primary" onClick={() => setSetup(true)}>
              Set up Google Drive
            </button>
          </>
        ) : !l.driveConnected ? (
          <>
            <p>Backups go to a private ExFin folder in your Drive. ExFin can’t see any of your other files.</p>
            <div className="row wrap">
              <button className="primary" onClick={() => drive.signIn('connect').catch(fail)}>
                Connect Google Drive
              </button>
              <button onClick={() => setSetup(true)}>Change client ID</button>
            </div>
          </>
        ) : (
          <>
            <p>
              {l.driveEmail ? `Connected as ${l.driveEmail}. ` : 'Connected. '}
              {last
                ? `Last backup ${when(last.at)}, ${size(last.size)}${last.encrypted ? ', protected' : ''}.`
                : 'No backup yet.'}
            </p>
            <div className="row wrap">
              <button
                className="primary"
                disabled={!!busy}
                onClick={() =>
                  hasToken
                    ? void task('backup', async () => {
                        await drive.backupNow();
                        toast('Backed up to Google Drive.');
                      })
                    : drive.signIn('backup').catch(fail)
                }
              >
                {busy === 'backup' ? 'Backing up…' : 'Back up now'}
              </button>
              {!hasToken && <button onClick={() => drive.signIn('connect').catch(fail)}>Show backups</button>}
              <button
                onClick={() =>
                  void task('off', async () => {
                    await drive.disconnect();
                    setFiles(null);
                    toast('Disconnected. Your backups stay in Google Drive.');
                  })
                }
              >
                Disconnect
              </button>
            </div>
            <Field
              label="Back up automatically"
              hint="Runs while ExFin is open. Google access lasts about an hour, so ExFin may ask you to tap once when a backup is due."
            >
              <select value={l.frequency ?? 'off'} onChange={e => void local.set('frequency', e.target.value)}>
                <option value="off">Off</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
            </Field>
            {files && (
              <div className="field">
                <span>Backups in Google Drive</span>
                {files.length ? (
                  <ul className="rows">
                    {files.map(f => (
                      <li key={f.id}>
                        <div>
                          <span>
                            {when(f.createdTime)}
                            <small>
                              {size(Number(f.size ?? 0))}
                              {plain.includes(f.id) && ', not protected'}
                            </small>
                          </span>
                          <button
                            disabled={!!busy}
                            onClick={() =>
                              void task('dl', async () =>
                                setOpen({ blob: await drive.download(f.id), label: when(f.createdTime) }),
                              )
                            }
                          >
                            Restore
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <small>None yet. The latest seven are kept.</small>
                )}
                {l.encKey && plain.length > 0 && files.length > plain.length && (
                  <div className="row wrap">
                    <small className="grow">
                      {count(plain.length, 'older backup')} in Drive can be opened without your passphrase.
                    </small>
                    <button className="danger" disabled={!!busy} onClick={() => setDrop(true)}>
                      Delete unprotected
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </Card>
      <Card title="Protect backups with a passphrase">
        <p>
          {l.encKey
            ? 'New backups are encrypted. You need the passphrase to restore them, and nobody can recover it for you.'
            : 'Backups are not encrypted. Add a passphrase so only you can open them.'}
        </p>
        <div className="row wrap">
          <button onClick={() => setPass(true)}>{l.encKey ? 'Change passphrase' : 'Add passphrase'}</button>
          {l.encKey && (
            <button onClick={() => void local.del('encKey').then(() => toast('New backups will not be encrypted.'))}>
              Turn off
            </button>
          )}
        </div>
      </Card>
      <Card title="Backup file">
        <p>Save a full backup to this device, or restore one. Works without Google.</p>
        <div className="row wrap">
          <button
            disabled={!!busy}
            onClick={() => void task('file', async () => download(await encodeNow(), `exfin-backup-${stamp()}.exfin`))}
          >
            Download backup
          </button>
          <label className="button">
            Restore from file
            <input
              type="file"
              className="sr"
              onChange={e => {
                const f = e.target.files?.[0];
                if (f) setOpen({ blob: f, label: f.name });
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </Card>
      {drop && (
        <Confirm
          title="Delete unprotected backups?"
          text={`This permanently deletes ${count(plain.length, 'backup')} from Google Drive. Your protected backups stay. Check first that you can open one with your passphrase.`}
          label={`Delete ${plain.length}`}
          onClose={() => setDrop(false)}
          onYes={async () => {
            try {
              await drive.remove(plain);
              toast('Unprotected backups deleted.');
            } finally {
              await refresh();
            }
          }}
        />
      )}
      {open && <RestoreSheet {...open} onClose={() => setOpen(null)} />}
      {pass && <PassSheet onClose={() => setPass(false)} />}
      {setup && <SetupSheet onClose={() => setSetup(false)} />}
      {l.undo && (
        <Card title="Undo last restore">
          <p>The data that was here before your last restore is kept on this device.</p>
          <div className="row wrap">
            <button
              onClick={() =>
                void task('undo', async () => {
                  await restore(await decode(new Blob([l.undo])));
                  await local.del('undo');
                  toast('Earlier data is back.');
                })
              }
            >
              Bring it back
            </button>
            <button onClick={() => void local.del('undo')}>Discard it</button>
          </div>
        </Card>
      )}
    </Page>
  );
}
function RestoreSheet({ blob, label, onClose }: { blob: Blob; label: string; onClose: () => void }) {
  const d = useData(),
    [doc, setDoc] = useState<BackupDoc | null>(null),
    [err, setErr] = useState(''),
    [need, setNeed] = useState(false),
    [pw, setPw] = useState(''),
    [busy, setBusy] = useState(false),
    [odd, setOdd] = useState(false);
  const tryOpen = async (p?: string) => {
    setErr('');
    setBusy(true);
    try {
      setOdd((await isProtected(blob)) === false && !!(await local.get('encKey')));
      setDoc(await decode(blob, p));
    } catch (e) {
      if (e instanceof NeedPassphrase) {
        setNeed(true);
        if (p) setErr(e.message);
      } else setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void tryOpen();
  }, []);
  return (
    <Sheet title="Restore backup" onClose={onClose}>
      {doc ? (
        <>
          <p>
            Backup from <b>{when(doc.createdAt)}</b> with {count(doc.tables.transactions.length, 'transaction')} and{' '}
            {count(doc.tables.accounts.length, 'account')}.
          </p>
          {odd && (
            <p className="err" role="alert">
              This backup is not protected, though you use a passphrase. That is normal for one made before you set it.
              If you didn’t expect this, don’t restore it: someone may have replaced the file.
            </p>
          )}
          {!!doc.skipped && (
            <p className="err" role="alert">
              {doc.skipped === 1 ? '1 damaged item' : `${doc.skipped} damaged items`} in this backup can’t be used and
              will be left out.
            </p>
          )}
          <p>
            This replaces what is on this device now ({count(d.transactions.length, 'transaction')},{' '}
            {count(d.accounts.length, 'account')}). You can undo it from the Backup page.
          </p>
          <div className="actions">
            <button
              className="danger"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  if (d.transactions.length || d.accounts.length)
                    await local.set('undo', await (await encode(await snapshot())).arrayBuffer());
                  await restore(doc);
                  toast('Backup restored.');
                  onClose();
                } catch (e) {
                  fail(e);
                  setBusy(false);
                }
              }}
            >
              Replace and restore
            </button>
            <button onClick={onClose}>Cancel</button>
          </div>
        </>
      ) : need ? (
        <form
          onSubmit={e => {
            e.preventDefault();
            void tryOpen(pw);
          }}
        >
          <p>{label} is protected.</p>
          <Field label="Passphrase" error={err}>
            <input type="password" data-focus autoComplete="off" value={pw} onChange={e => setPw(e.target.value)} />
          </Field>
          <div className="actions">
            <button className="primary" disabled={!pw || busy}>
              {busy ? 'Opening…' : 'Open backup'}
            </button>
          </div>
        </form>
      ) : err ? (
        <p className="err" role="alert">
          {err}
        </p>
      ) : (
        <p>Reading backup…</p>
      )}
    </Sheet>
  );
}
function PassSheet({ onClose }: { onClose: () => void }) {
  const [a, setA] = useState(''),
    [b, setB] = useState(''),
    [busy, setBusy] = useState(false),
    short = a.length < 10;
  return (
    <Sheet title="Backup passphrase" onClose={onClose}>
      <form
        onSubmit={async e => {
          e.preventDefault();
          if (short || a !== b) return;
          setBusy(true);
          try {
            await local.set('encKey', await deriveKey(a));
            toast('Passphrase set. Back up again to protect your latest data.');
            onClose();
          } catch (x) {
            fail(x);
            setBusy(false);
          }
        }}
      >
        <p>
          Write it down somewhere safe. If you lose it, protected backups can’t be opened by anyone. Backups made
          earlier keep their old passphrase, or none.
        </p>
        <Field label="Passphrase" hint="At least 10 characters.">
          <input
            type="password"
            data-focus
            autoComplete="new-password"
            value={a}
            onChange={e => setA(e.target.value)}
          />
        </Field>
        <Field label="Type it again" error={b && a !== b ? 'These don’t match.' : undefined}>
          <input type="password" autoComplete="new-password" value={b} onChange={e => setB(e.target.value)} />
        </Field>
        <div className="actions">
          <button className="primary" disabled={short || a !== b || busy}>
            Save passphrase
          </button>
        </div>
      </form>
    </Sheet>
  );
}
function SetupSheet({ onClose }: { onClose: () => void }) {
  const [id, setId] = useState(''),
    good = /^[\w-]+\.apps\.googleusercontent\.com$/.test(id.trim()),
    copy = (s: string) =>
      navigator.clipboard.writeText(s).then(
        () => toast('Copied.'),
        () => toast('Could not copy. Select the text instead.', { bad: true }),
      );
  useEffect(() => {
    void drive.clientId().then(v => setId(now => now || v));
  }, []);
  const uri = drive.redirectUri();
  return (
    <Sheet wide title="Set up Google Drive" onClose={onClose}>
      <form
        onSubmit={async e => {
          e.preventDefault();
          if (!good) return;
          await local.set('clientId', id.trim());
          onClose();
        }}
      >
        <p>Google requires every app that uses Drive to have its own ID. It is free and takes about five minutes.</p>
        <ol>
          <li>
            Open{' '}
            <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noreferrer">
              Google Cloud Console
            </a>{' '}
            and create a project.
          </li>
          <li>
            Open{' '}
            <a
              href="https://console.cloud.google.com/apis/library/drive.googleapis.com"
              target="_blank"
              rel="noreferrer"
            >
              Google Drive API
            </a>{' '}
            and choose Enable.
          </li>
          <li>
            Set up the{' '}
            <a href="https://console.cloud.google.com/auth/overview" target="_blank" rel="noreferrer">
              consent screen
            </a>{' '}
            as External, and add your own email as a test user.
          </li>
          <li>
            Create an{' '}
            <a href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noreferrer">
              OAuth client
            </a>{' '}
            of type Web application.
          </li>
          <li>
            Under Authorized redirect URIs, add exactly:
            <br />
            <code>{uri}</code>{' '}
            <button type="button" onClick={() => void copy(uri)}>
              Copy
            </button>
          </li>
          <li>Paste the client ID here.</li>
        </ol>
        <Field
          label="Client ID"
          error={id && !good ? 'It should end in .apps.googleusercontent.com' : undefined}
          hint="This is not a secret. Don’t paste the client secret; ExFin doesn’t need it."
        >
          <input value={id} onChange={e => setId(e.target.value)} autoComplete="off" />
        </Field>
        <div className="actions">
          <button className="primary" disabled={!good}>
            Save
          </button>
        </div>
      </form>
    </Sheet>
  );
}

/* ---------- Settings ---------- */
export function SettingsPage({ install }: { install: (() => void) | null }) {
  const d = useData(),
    s = d.settings,
    cur = s.baseCurrency,
    [wipe, setWipe] = useState(false),
    set = (o: Partial<Settings>) => db.settings.put({ ...s, ...o }).catch(fail),
    [base, setBase] = useState<string | null>(null);
  const others = [...new Set([...missingRates(d), ...Object.keys(s.rates)])].filter(c => c !== cur),
    [add, setAdd] = useState(''),
    standalone = matchMedia('(display-mode: standalone)').matches,
    ios = /iPhone|iPad/.test(navigator.userAgent);
  return (
    <Page title="Settings">
      {!standalone && (
        <Card title="Install ExFin">
          <p>
            {install ? (
              'Add ExFin to your home screen or dock. It opens in its own window and works offline.'
            ) : ios ? (
              <>
                In Safari, open the menu beside the address, tap Share, then Add to Home Screen (it may be under View
                More).{' '}
                {d.transactions.length || d.accounts.length ? (
                  <>
                    <b>The installed app starts empty.</b> To bring your data across, download a backup first, then
                    restore it in the app.
                  </>
                ) : (
                  'Do this before adding your accounts: the installed app keeps its own data, separate from Safari.'
                )}
              </>
            ) : (
              'In your browser’s menu, choose Install app or Add to Home screen.'
            )}
          </p>
          {install && (
            <button className="primary" onClick={install}>
              Install
            </button>
          )}
          {ios && (d.transactions.length || d.accounts.length) ? (
            <div className="row">
              <a className="button" href="#/backup">
                Go to Backup
              </a>
            </div>
          ) : null}
        </Card>
      )}
      <Card title="Currency">
        <Field label="Main currency" hint="Totals, budgets and reports use this.">
          <select
            value={cur}
            onChange={e =>
              d.budgets.length || s.plan || s.bigTx || s.lowBalance
                ? setBase(e.target.value)
                : void set({ baseCurrency: e.target.value, rates: {} })
            }
          >
            {CURRENCIES.map(c => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        {others.map(c => (
          <div className="row" key={c}>
            <span className="grow">1 {c} is worth</span>
            <Num
              label={`${c} rate`}
              suffix={cur}
              value={s.rates[c] || undefined}
              onChange={v => v > 0 && void set({ rates: { ...s.rates, [c]: v } })}
            />
            <button
              className="icon"
              aria-label={`Remove ${c}`}
              disabled={missingRates({ ...d, settings: { ...s, rates: {} } }).includes(c)}
              onClick={() => {
                const { [c]: _, ...rates } = s.rates;
                void set({ rates });
              }}
            >
              <Icon n="x" size={16} />
            </button>
          </div>
        ))}
        <div className="row">
          <select aria-label="Currency to add" value={add} onChange={e => setAdd(e.target.value)}>
            <option value="">Add another currency</option>
            {CURRENCIES.filter(c => c !== cur && !others.includes(c)).map(c => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <button
            disabled={!add}
            onClick={() => {
              void set({ rates: { ...s.rates, [add]: 0 } });
              setAdd('');
            }}
          >
            Add
          </button>
        </div>
      </Card>
      <Card title="Calendar">
        <div className="grid2">
          <Field label="Week starts on">
            <select value={s.weekStart} onChange={e => void set({ weekStart: Number(e.target.value) })}>
              {[0, 1, 6].map(n => (
                <option key={n} value={n}>
                  {['Sunday', 'Monday', '', '', '', '', 'Saturday'][n]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Month starts on day" hint="Use your payday if you budget from it.">
            <select value={s.monthStart} onChange={e => void set({ monthStart: Number(e.target.value) })}>
              {Array.from({ length: 28 }, (_, i) => (
                <option key={i}>{i + 1}</option>
              ))}
            </select>
          </Field>
        </div>
      </Card>
      <Card title="Alerts">
        <div className="grid2">
          <Field label="Account balance below">
            <Amount
              cur={cur}
              value={s.lowBalance || undefined}
              onChange={v => void set({ lowBalance: v ?? 0 })}
              placeholder="0"
            />
          </Field>
          <Field label="Single expense above" hint="Empty turns this off.">
            <Amount cur={cur} value={s.bigTx || undefined} onChange={v => void set({ bigTx: v ?? 0 })} />
          </Field>
        </div>
        <small>Alerts appear on Home. Budget and repeating alerts are always on.</small>
      </Card>
      <Card title="Appearance">
        <Field label="Theme">
          <select value={s.theme} onChange={e => void set({ theme: e.target.value as Settings['theme'] })}>
            <option value="auto">Same as device</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </Field>
      </Card>
      <Card title="Erase everything">
        <p>
          Deletes all ExFin data on this device, disconnects Google Drive and turns off automatic backup. Backups
          already in Google Drive are not touched.
        </p>
        <button className="danger" onClick={() => setWipe(true)}>
          Erase this device
        </button>
      </Card>
      {base && (
        <Confirm
          title={`Switch to ${base}?`}
          text={`Budgets, alert levels and your retirement plan were typed in ${cur}. Their numbers stay the same but will mean ${base}, and exchange rates need entering again.`}
          label={`Switch to ${base}`}
          onClose={() => setBase(null)}
          onYes={() =>
            db.transaction('rw', db.settings, db.budgets, async () => {
              const r = <T extends number | undefined>(n: T) => rescale(n, cur, base),
                p = s.plan;
              await db.budgets.toCollection().modify(b => {
                b.amount = r(b.amount);
              });
              await db.settings.put({
                ...s,
                baseCurrency: base,
                rates: {},
                bigTx: r(s.bigTx),
                lowBalance: r(s.lowBalance),
                plan: p && {
                  ...p,
                  income: r(p.income),
                  expense: r(p.expense),
                  retireExpense: r(p.retireExpense),
                  startSavings: r(p.startSavings),
                  events: p.events.map(e => ({ ...e, amount: r(e.amount) })),
                },
              });
            })
          }
        />
      )}
      {wipe && (
        <Confirm
          title="Erase everything?"
          text={`This deletes ${count(d.transactions.length, 'transaction')} and ${count(d.accounts.length, 'account')} from this device. It can’t be undone unless you have a backup.`}
          label="Erase everything"
          onClose={() => setWipe(false)}
          onYes={async () => {
            await drive.eraseDevice();
            go('home');
          }}
        />
      )}
    </Page>
  );
}
