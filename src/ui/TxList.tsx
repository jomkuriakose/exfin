/**
 * Lists of transactions, and the actions every page can start.
 * @module
 */
import { Fragment, useMemo, useState } from 'react';
import { ME, type AccountType, type ID, type Tx } from '../lib/types';
import { fmt } from '../lib/money';
import { accountDelta, moved, myExpense, owedToMe, tagPath } from '../lib/ledger';
import { fmtDate, parse, today } from '../lib/dates';
import { useAct } from './act';
import { Money, personName, TagMark, useData } from './common';
import { TYPE_LABEL } from './TxForm';

/** The names of the kinds of account. */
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
/**
 * Transactions grouped by day.
 * @param accountId shows amounts as this account sees them
 */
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
                    : t.accountSplits
                      ? t.accountSplits.map(x => acct(x.accountId) ?? 'No account').join(' + ')
                      : acct(t.accountId);
              const tagIds = t.tagSplits ? t.tagSplits.map(x => x.tagId) : t.tags;
              const v = accountId
                ? accountDelta(t, accountId)
                : t.type === 'transfer'
                  ? t.amount
                  : t.shared
                    ? myExpense(t)
                      ? -myExpense(t)
                      : t.accountId
                        ? moved(t)
                        : 0
                    : moved(t);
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
                      <small>
                        {where}
                        {where && tagIds.length > 0 && ' · '}
                        {tagIds.map((id, i) => (
                          <Fragment key={i}>
                            {i > 0 && ', '}
                            <TagMark id={id} />
                            {tagPath(d.tags, id)}
                          </Fragment>
                        ))}
                        {t.status === 'pending' && `${where || tagIds.length ? ' · ' : ''}Pending`}
                      </small>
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

/** The short name of the month a day is in. */
export const monthName = (s: string) => parse(s).toLocaleDateString(undefined, { month: 'short' });
