/**
 * Lists of transactions, and the actions every page can start.
 * @module
 */
import { Fragment, useMemo, useState } from 'react';
import { ME, type AccountType, type Data, type ID, type Tx } from '../lib/types';
import { fmt } from '../lib/money';
import { tagsOf } from '../lib/categories';
import { isBill, jointIn, jointOf } from '../lib/joint';
import { accountDelta, moved, myExpense, myIncome, openDebts, tagPath } from '../lib/ledger';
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
 * With `eyes`, amounts are as those data look at spending, such as all that a joint group spends.
 * @param accountId shows amounts as this account sees them
 */
export function TxList({
  txs,
  accountId,
  selected,
  toggle,
  eyes,
}: {
  txs: Tx[];
  accountId?: ID;
  selected?: Set<ID>;
  toggle?: (id: ID) => void;
  eyes?: Data;
}) {
  const mine = useData(),
    d = eyes ?? mine,
    act = useAct(),
    [limit, setLimit] = useState(100);
  const days = useMemo(() => {
    const m = new Map<string, Tx[]>();
    for (const t of txs.slice(0, limit)) m.set(t.date, [...(m.get(t.date) ?? []), t]);
    return [...m];
  }, [txs, limit]);
  const acct = (id?: ID) => d.accounts.find(a => a.id === id)?.name,
    /** Someone who put money into a joint account or took it out, where their own account is not known here. */
    member = (t: Tx, side: 'payers' | 'shares') => {
      const p = Object.keys(t.shared?.[side] ?? {})[0];
      return p && p !== t.shared!.groupId ? (p === ME && side === 'shares' ? 'you' : personName(d, p)) : undefined;
    };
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
                  ? `${acct(t.accountId) ?? member(t, 'payers') ?? 'Outside'} to ${acct(t.toAccountId) ?? member(t, 'shares') ?? 'outside'}`
                  : t.shared && isBill(t)
                    ? sharedNote(d, t)
                    : t.accountSplits
                      ? t.accountSplits.map(x => acct(x.accountId) ?? 'No account').join(' + ')
                      : acct(t.accountId);
              const tagIds = tagsOf(t, d);
              const spent = t.shared && !accountId ? myExpense(t, d) - myIncome(t, d) : 0,
                ofGroup = d.scope?.who === 'group';
              const v = accountId
                ? accountDelta(t, accountId)
                : t.type === 'transfer'
                  ? t.amount
                  : t.shared
                    ? spent
                      ? -spent
                      : t.accountId && !ofGroup && t.type !== 'investment'
                        ? moved(t)
                        : 0
                    : moved(t);
              // Between others only, or nothing of it is what these data count, such as what a joint group buys as an
              // investment: the whole amount, neither in nor out.
              const between =
                !accountId &&
                t.shared &&
                !v &&
                (ofGroup || (!(ME in t.shared.payers) && !(ME in t.shared.shares)) || jointIn(t, d.groups).length > 0);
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
                      {t.shared &&
                        !['loan', 'settlement', 'transfer'].includes(t.type) &&
                        !accountId &&
                        !between &&
                        Math.abs(spent) !== t.amount && <small>of {fmt(t.amount, t.currency)}</small>}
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
    net = Object.values(openDebts(t, d.groups)).reduce((a, b) => a + b, 0),
    through = Object.values(t.shared!.accounts ?? {})
      .map(id => d.accounts.find(a => a.id === id)?.name)
      .filter(Boolean)
      .join(', '),
    // Worth saying only where someone else paid for the group: "Our family paid" says it already.
    group = Object.keys(t.shared!.shares).find(p => jointOf(d.groups).has(p) && !(p in t.shared!.payers));
  if (t.type !== 'shared')
    return `${pay} to ${Object.keys(t.shared!.shares)
      .map(p => (p === ME ? 'you' : personName(d, p)))
      .join(', ')}`;
  return `${pay} paid${through ? ` from ${through}` : ''}${group ? ` for ${personName(d, group)}` : ''}${net ? `, ${net > 0 ? 'you lent' : 'you owe'} ${fmt(Math.abs(net), t.currency)}` : ''}`;
}

/** The short name of the month a day is in. */
export const monthName = (s: string) => parse(s).toLocaleDateString(undefined, { month: 'short' });
