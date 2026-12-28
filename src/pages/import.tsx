/**
 * Importing statements and exporting transactions.
 * @module
 */
import { useMemo, useState } from 'react';
import { type ID, type Tx } from '../lib/types';
import { digits, fmt } from '../lib/money';
import { fmtDate, stamp } from '../lib/dates';
import { categoryLike, tagsOf } from '../lib/categories';
import { tagPath } from '../lib/ledger';
import { applyRules } from '../lib/rules';
import { groupOf, withCategory } from '../lib/joint';
import {
  alreadyThere,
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
import {
  AccountSelect,
  Card,
  download,
  Empty,
  fail,
  Field,
  go,
  Page,
  personName,
  toast,
  useData,
  Wait,
} from '../ui/common';
import { TYPE_LABEL } from '../ui/TxForm';
import { put, remove, uid } from '../data/store';
import { ensureCategory, ensureTag } from '../data/actions';

/** The Import and export page. */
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
    joint = groupOf(acct, d.groups),
    have = useMemo(() => {
      const known = new Set(d.transactions.map(t => t.importKey));
      // Of a joint account, someone else may have imported or typed some of it already.
      if (acct && joint) for (const i of alreadyThere(parsed.rows, keys, d.transactions, acct.id)) known.add(keys[i]);
      return known;
    }, [d, parsed, keys, acct, joint]),
    fresh = parsed.rows.filter((_, i) => !have.has(keys[i])).length;
  const run = async () => {
    if (!acct || busy) return;
    setBusy(true);
    try {
      const cats: Record<string, ID> = {};
      if (useCats)
        for (const r of parsed.rows)
          if (r.category && !cats[r.category])
            cats[r.category] = await (joint
              ? ensureCategory(joint.id, r.category.replace(/:/g, '-'))
              : ensureTag(r.category.replace(/:/g, ' / ')));
      const txs = parsed.rows.flatMap((r, i) =>
        have.has(keys[i])
          ? []
          : [
              ((t: Tx) => {
                const now = useRules ? applyRules(t, d.rules, d.accounts, d.settings) : t;
                // Of a joint group's account, everyone in the group sees what it was for.
                return joint
                  ? withCategory(
                      now,
                      joint.id,
                      (useCats && cats[r.category ?? '']) || categoryLike(now.tags, joint, d.tags),
                    )
                  : now;
              })({
                id: uid(),
                type: r.amount < 0 ? 'expense' : 'income',
                date: r.date,
                amount: Math.abs(r.amount),
                currency: acct.currency,
                accountId: acct.id,
                description: r.description,
                memo: r.memo !== r.description ? r.memo : undefined,
                tags: useCats && r.category && !joint ? [cats[r.category]] : [],
                status: 'cleared',
                importKey: keys[i],
                createdAt: Date.now() - i,
              }),
            ],
      );
      await put('transactions', ...txs);
      setFile(null);
      go('transactions');
      toast(`${txs.length} transactions imported.`, {
        action: { label: 'Undo', run: () => void remove('transactions', ...txs.map(t => t.id)) },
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
      t.accountSplits
        ?.map(x => `${d.accounts.find(a => a.id === x.accountId)?.name ?? 'No account'} ${amt(x.amount, t.currency)}`)
        .join('; ') ??
        [t.accountId, ...Object.values(t.shared?.accounts ?? {})]
          .map(id => d.accounts.find(a => a.id === id)?.name)
          .filter(Boolean)
          .join('; '),
      d.accounts.find(a => a.id === t.toAccountId)?.name,
      tagsOf(t, d)
        .map(x => tagPath(d.tags, x))
        .join('; '),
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
                {joint && <small>Everyone in {joint.name} sees what you import here, so one of you is enough.</small>}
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
                    <input type="checkbox" checked={useCats} onChange={e => setCats(e.target.checked)} />{' '}
                    {joint ? `Turn categories into those of ${joint.name}` : 'Turn categories into tags'}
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
                  {fresh} new
                  {parsed.rows.length - fresh > 0 &&
                    `, ${parsed.rows.length - fresh} already ${joint ? 'there' : 'imported'}`}
                  {parsed.skipped > 0 &&
                    `, ${parsed.skipped} ${parsed.skipped === 1 ? 'row' : 'rows'} skipped without a valid date and amount`}
                  .
                </p>
                <div className="actions">
                  <button className="primary" disabled={!fresh || busy} onClick={() => void run()}>
                    {busy ? <Wait>Importing…</Wait> : `Import ${fresh}`}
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
          Download every transaction as a spreadsheet file. <b>This file is not encrypted.</b> To move to another
          device, use a backup instead.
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
