/**
 * GST records for a month, quarter or financial year. Shown when turned on in Settings.
 * @module
 */
import { useMemo, useState } from 'react';
import { fmtDate, today } from '../lib/dates';
import { goodGstin, gstLines, gstPeriod, gstTotals, type GstLine } from '../lib/gst';
import { toCSV } from '../lib/importers';
import { digits, fmt } from '../lib/money';
import { missingRates } from '../lib/ledger';
import { Card, download, Empty, Page, Seg, Stepper, useData } from '../ui/common';
import { useAct } from '../ui/TxList';

type Kind = 'month' | 'quarter' | 'year';
const FULL = { day: 'numeric', month: 'short', year: 'numeric' } as const;

/** The list as a file for a spreadsheet or an accountant. */
function csv(lines: GstLine[], cur: string): string {
  const n = (v: number) => (v / 10 ** digits(cur)).toFixed(digits(cur));
  return toCSV([
    [
      'Date',
      'Sale or purchase',
      'Description',
      'Invoice',
      'GSTIN',
      'Rate %',
      `Taxable value (${cur})`,
      'CGST',
      'SGST',
      'IGST',
      'Total',
      'Claimed',
    ],
    ...lines.map(x => {
      const g = x.tx.gst!;
      return [
        x.tx.date,
        x.side === 'sale' ? 'Sale' : 'Purchase',
        x.tx.description,
        g.invoice,
        g.gstin,
        g.rate,
        Number(n(x.taxable)),
        Number(n(x.cgst)),
        Number(n(x.sgst)),
        Number(n(x.igst)),
        Number(n(x.taxable + x.tax)),
        x.side === 'sale' ? '' : g.claim ? 'Yes' : 'No',
      ];
    }),
  ]);
}
/** The GST page. */
export function GstPage() {
  const d = useData(),
    act = useAct(),
    cur = d.settings.baseCurrency,
    [kind, setKind] = useState<Kind>('month'),
    [off, setOff] = useState(0);
  const r = gstPeriod(kind, today(), off),
    lines = useMemo(() => gstLines(d, r), [d, r.from, r.to]),
    t = gstTotals(lines),
    odd = lines.filter(x => x.tx.gst!.gstin && !goodGstin(x.tx.gst!.gstin)).length,
    missing = missingRates(d);
  const label =
    kind === 'month'
      ? fmtDate(r.from, { month: 'long', year: 'numeric' })
      : kind === 'quarter'
        ? `${fmtDate(r.from, { month: 'short' })} to ${fmtDate(r.to, { month: 'short', year: 'numeric' })}`
        : `April ${r.from.slice(0, 4)} to March ${r.to.slice(0, 4)}`;
  const side = (title: string, s: typeof t.sales, empty: string) => (
    <Card title={title}>
      {s.rates.length ? (
        <div className="scroll">
          <table className="figures">
            <thead>
              <tr>
                <th>Rate</th>
                <th>Taxable value</th>
                <th>GST</th>
              </tr>
            </thead>
            <tbody>
              {s.rates.map(x => (
                <tr key={x.rate}>
                  <td>{x.rate}%</td>
                  <td>{fmt(x.taxable, cur)}</td>
                  <td>{fmt(x.tax, cur)}</td>
                </tr>
              ))}
              <tr className="sum">
                <td>Total</td>
                <td>{fmt(s.taxable, cur)}</td>
                <td>{fmt(s.tax, cur)}</td>
              </tr>
            </tbody>
          </table>
          <small>
            CGST {fmt(s.cgst, cur)}, SGST {fmt(s.sgst, cur)}, IGST {fmt(s.igst, cur)}
          </small>
        </div>
      ) : (
        <Empty text={empty} />
      )}
    </Card>
  );
  return (
    <Page
      title="GST"
      actions={
        lines.length > 0 && (
          <button
            onClick={() => download(new Blob([csv(lines, cur)], { type: 'text/csv' }), `gst-${r.from}-to-${r.to}.csv`)}
          >
            Export for a spreadsheet
          </button>
        )
      }
    >
      <div className="row wrap">
        <Seg
          label="Period"
          value={kind}
          options={[
            ['month', 'Month'],
            ['quarter', 'Quarter'],
            ['year', 'Financial year'],
          ]}
          onChange={k => {
            setKind(k);
            setOff(0);
          }}
        />
        <Stepper label={label} onStep={n => setOff(off + n)} />
      </div>
      {missing.length > 0 && (
        <p className="err">Amounts in {missing.join(', ')} count as 0 until you add the exchange rate in Settings.</p>
      )}
      <Card>
        <p className="muted">{t.due >= 0 ? 'GST on sales, less what you claim' : 'You claim more than you took'}</p>
        <p className="hero">{fmt(Math.abs(t.due), cur)}</p>
        <p className="muted">
          {fmt(t.sales.tax, cur)} on sales, {fmt(t.claimed.tax, cur)} claimed on purchases
          {t.other.tax !== 0 && `, ${fmt(t.other.tax, cur)} paid but not claimed`}
        </p>
        <small>
          These are your own records, not a return or tax advice. Which purchases you may claim, and how CGST, SGST and
          IGST are set against each other, is for your accountant or the GST portal to settle.
        </small>
      </Card>
      {odd > 0 && (
        <p className="err">
          {odd === 1 ? '1 GST number does' : `${odd} GST numbers do`} not look right. Check the transactions below.
        </p>
      )}
      <div className="cols">
        {side('Sales', t.sales, 'No income with GST in this period.')}
        {side('Purchases you claim', t.claimed, 'No claimed purchases in this period.')}
      </div>
      <Card title="Transactions with GST">
        {lines.length ? (
          <ul className="rows">
            {lines.map(x => (
              <li key={x.tx.id}>
                <button onClick={() => act.edit(x.tx)}>
                  <span>
                    {x.tx.description || (x.side === 'sale' ? 'Sale' : 'Purchase')}
                    <small>
                      {[
                        fmtDate(x.tx.date, FULL),
                        x.side === 'sale' ? 'sale' : x.tx.gst!.claim ? 'claimed' : 'not claimed',
                        x.tx.gst!.invoice && `invoice ${x.tx.gst!.invoice}`,
                        x.tx.gst!.gstin && !goodGstin(x.tx.gst!.gstin) && 'check the GST number',
                      ]
                        .filter(Boolean)
                        .join(', ')}
                    </small>
                  </span>
                  <span className="tx-amt">
                    <b className="num">{fmt(x.tax, cur)}</b>
                    <small>
                      {x.tx.gst!.rate}% of {fmt(x.taxable, cur)}
                    </small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty text="Nothing yet. Add an income or expense, open More details, and enter the GST rate." />
        )}
      </Card>
    </Page>
  );
}
