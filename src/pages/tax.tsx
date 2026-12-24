/**
 * The Tax page: everything with the tag Tax, by tax year, for working out a tax return.
 * @module
 */
import { useMemo, useState } from 'react';
import { fmtDate, today } from '../lib/dates';
import { toCSV } from '../lib/importers';
import { missingRates, tagPath } from '../lib/ledger';
import { digits, fmt } from '../lib/money';
import { taxLines, taxTags, taxTotals, taxYear, usualTaxStart, type TaxLine, type TaxSide } from '../lib/tax';
import type { Data } from '../lib/types';
import { ensureTag } from '../data/actions';
import { update } from '../data/store';
import { useAct } from '../ui/act';
import { Card, download, Empty, fail, Field, Page, Stepper, TagMark, toast, useData } from '../ui/common';

const FULL = { day: 'numeric', month: 'short', year: 'numeric' } as const;
const SIDES: [TaxSide, string][] = [
  ['income', 'Income'],
  ['paid', 'Payments'],
  ['invested', 'Investments'],
];
const STARTS: [string, string][] = [
  ['01-01', '1 January'],
  ['03-01', '1 March'],
  ['04-01', '1 April'],
  ['04-06', '6 April'],
  ['07-01', '1 July'],
];
/** The list as a file for a spreadsheet or an accountant. */
function csv(lines: TaxLine[], d: Data): string {
  const cur = d.settings.baseCurrency;
  return toCSV([
    ['Date', 'Kind', 'Description', 'Tag', `Amount (${cur})`, 'Amount on the bill', 'Currency', 'Note'],
    ...lines.map(l => [
      l.tx.date,
      SIDES.find(s => s[0] === l.side)![1],
      l.tx.description,
      tagPath(d.tags, l.tagId),
      Number((l.amount / 10 ** digits(cur)).toFixed(digits(cur))),
      Number((l.tx.amount / 10 ** digits(l.tx.currency)).toFixed(digits(l.tx.currency))),
      l.tx.currency,
      l.tx.memo,
    ]),
  ]);
}
/** The Tax page. */
export function TaxPage() {
  const d = useData(),
    act = useAct(),
    cur = d.settings.baseCurrency,
    [off, setOff] = useState(0),
    start = d.settings.taxStart ?? usualTaxStart(cur),
    r = taxYear(start, today(), off),
    lines = useMemo(() => taxLines(d, r), [d, r.from, r.to]),
    t = taxTotals(lines),
    missing = missingRates(d),
    has = taxTags(d.tags).size > 0;
  return (
    <Page
      title="Tax"
      actions={
        lines.length > 0 && (
          <button
            onClick={() =>
              download(new Blob(['\ufeff' + csv(lines, d)], { type: 'text/csv' }), `tax-${r.from}-to-${r.to}.csv`)
            }
          >
            Export for a spreadsheet
          </button>
        )
      }
    >
      <Stepper label={`${fmtDate(r.from, FULL)} to ${fmtDate(r.to, FULL)}`} onStep={n => setOff(off + n)} />
      {missing.length > 0 && (
        <p className="err">Amounts in {missing.join(', ')} count as 0 until you add the exchange rate in Settings.</p>
      )}
      {lines.length > 0 ? (
        <>
          <div className="cols">
            {SIDES.filter(([s]) => t[s].tags.length).map(([s, name]) => (
              <Card key={s} title={name}>
                <p className="hero">{fmt(t[s].total, cur)}</p>
                <ul className="rows">
                  {t[s].tags.map(x => (
                    <li key={x.tagId}>
                      <div>
                        <span>
                          <TagMark id={x.tagId} />
                          {tagPath(d.tags, x.tagId)}
                        </span>
                        <b className="num">{fmt(x.amount, cur)}</b>
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>
          <Card title="Transactions for tax">
            <ul className="rows">
              {lines.map((l, i) => (
                <li key={i}>
                  <button onClick={() => act.edit(l.tx)}>
                    <span>
                      {l.tx.description || SIDES.find(s => s[0] === l.side)![1]}
                      <small>
                        {fmtDate(l.tx.date, FULL)}, <TagMark id={l.tagId} />
                        {tagPath(d.tags, l.tagId)}
                        {l.tx.attachmentId && ', with receipt'}
                      </small>
                    </span>
                    <b className="num">{fmt(l.amount, cur)}</b>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        </>
      ) : (
        <Card>
          <Empty
            text={
              has
                ? 'Nothing with the tag Tax in this year. Add the tag to an income, an expense or an investment, and it appears here.'
                : 'Give a transaction the tag Tax, and it appears here, ready for your tax return.'
            }
            action={
              !has && (
                <button
                  className="primary"
                  onClick={() => void ensureTag('Tax').then(() => toast('The tag Tax is ready to use.'), fail)}
                >
                  Make the tag Tax
                </button>
              )
            }
          />
        </Card>
      )}
      <Card title="How it works">
        <p>
          Tags inside Tax keep things apart, such as Tax / Insurance or Tax / Donations. A transaction can have its
          usual tag as well. Of a shared bill, only your own part counts.
        </p>
        <Field label="The tax year begins on">
          <select
            value={start}
            onChange={e => {
              setOff(0);
              update('settings', 'main', { taxStart: e.target.value }).catch(fail);
            }}
          >
            {STARTS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <small>
          These are your own records, not a tax return or tax advice. ExFin does not know which of them the law lets you
          deduct.
        </small>
      </Card>
    </Page>
  );
}
