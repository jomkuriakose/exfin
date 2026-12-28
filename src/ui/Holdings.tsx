/**
 * What investment accounts hold, as a list, with the forms to change it and to enter prices. The same for my own
 * accounts and for those of joint groups.
 * @module
 */
import { useState } from 'react';
import { change, put, remove, uid } from '../data/store';
import { fmtDate, today } from '../lib/dates';
import { HOLDING_KINDS } from '../lib/invest';
import { groupOf } from '../lib/joint';
import { fmt, rescale } from '../lib/money';
import { holdingValue } from '../lib/planning';
import { holdingOut } from '../lib/sharing';
import type { Data, Holding, HoldingKind, ID } from '../lib/types';
import { AccountSelect, Amount, fail, Field, Money, Sheet, toast, useCurrencyChange, useData } from './common';
import { DateBox } from './DateBox';
import { Num } from './SplitEditor';

/** The investment accounts that a joint group has, or that are mine alone. Without archived ones. */
export const investsIn = (d: Data, group?: ID) =>
  d.accounts.filter(a => a.type === 'investment' && !a.archived && groupOf(a, d.groups)?.id === group);
/** What holdings gained since they were bought. */
export const Gain = ({ gain, paid, cur }: { gain: number; paid: number; cur: string }) => (
  <p className={gain >= 0 ? 'pos' : 'neg'}>
    {fmt(gain, cur, { sign: true })}
    {paid > 0 && ` (${((gain / paid) * 100).toFixed(1)}%)`} since purchase
  </p>
);
/**
 * Holdings with what each is worth and gained: all of it, also where only a part is mine.
 * @param named says which account each is in
 */
export function HoldingRows({
  list,
  named,
  onEdit,
}: {
  list: Holding[];
  named?: boolean;
  onEdit: (h: Holding) => void;
}) {
  const d = useData();
  return (
    <ul className="rows">
      {list.map(h => {
        const a = d.accounts.find(x => x.id === h.accountId),
          cur = a?.currency ?? d.settings.baseCurrency,
          v = holdingValue(h),
          gain = v - h.cost;
        return (
          <li key={h.id}>
            <button onClick={() => onEdit(h)}>
              <span>
                {h.symbol}
                <small>
                  {named && a && `${a.name}: `}
                  {h.quantity} × {fmt(h.price, cur)}, {HOLDING_KINDS[h.kind]}
                  {h.priced && `, price from ${fmtDate(h.priced)}`}
                </small>
              </span>
              <span className="tx-amt">
                <Money v={v} cur={cur} />
                <small className={gain >= 0 ? 'pos' : 'neg'}>{fmt(gain, cur, { sign: true })}</small>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
/** All prices of these holdings in one go. */
export function PricesForm({ list, onClose }: { list: Holding[]; onClose: () => void }) {
  const d = useData(),
    [p, set] = useState<Record<string, number | undefined>>(Object.fromEntries(list.map(h => [h.id, h.price])));
  return (
    <Sheet title="Update prices" onClose={onClose}>
      <form
        onSubmit={e => {
          e.preventDefault();
          void change(w =>
            w.edit('holdings', h => {
              const now = p[h.id],
                was = list.find(x => x.id === h.id)?.price;
              // Someone in the group entered a price while this was open, and I left it as it was.
              if (now === undefined || (now === was && h.price !== was)) return;
              h.price = now;
              h.priced = today();
            }),
          ).then(() => {
            onClose();
            toast('Prices updated.');
          }, fail);
        }}
      >
        <div className="grid2">
          {list.map(h => {
            const a = d.accounts.find(x => x.id === h.accountId),
              cur = a?.currency ?? d.settings.baseCurrency,
              // The same fund can be in an account of mine and in a joint one.
              twice = list.some(x => x.id !== h.id && x.symbol === h.symbol);
            return (
              <Field key={h.id} label={`${h.symbol} (${cur})${twice && a ? ` in ${a.name}` : ''}`}>
                <Amount cur={cur} value={p[h.id]} onChange={v => set({ ...p, [h.id]: v })} />
              </Field>
            );
          })}
        </div>
        <div className="actions">
          <button className="primary">Save prices</button>
        </div>
      </form>
    </Sheet>
  );
}
/**
 * Adds a holding, or changes one.
 * @param accountId the account chosen at first for a new one
 */
export function HoldingForm({ h, accountId, onClose }: { h?: Holding; accountId?: ID; onClose: () => void }) {
  const d = useData(),
    [f, set] = useState<Partial<Holding>>(
      h ?? {
        kind: 'stock',
        symbol: '',
        accountId: accountId ?? d.accounts.find(a => a.type === 'investment' && !a.archived)?.id,
      },
    ),
    // One for the whole form, so that pressing Save twice does not add it twice. The same in the other forms.
    [newId] = useState(uid);
  const account = d.accounts.find(a => a.id === f.accountId),
    g = groupOf(account, d.groups),
    // The group it is in now, when it moves to an account that is not theirs.
    left =
      h &&
      groupOf(
        d.accounts.find(a => a.id === h.accountId),
        d.groups,
      ),
    cur = account?.currency ?? d.settings.baseCurrency,
    ok = f.symbol?.trim() && f.accountId && f.quantity! > 0 && f.price !== undefined;
  useCurrencyChange(cur, (a, b) => set(o => ({ ...o, price: rescale(o.price, a, b), cost: rescale(o.cost, a, b) })));
  return (
    <Sheet title={h ? 'Edit holding' : 'Add holding'} onClose={onClose}>
      <form
        onSubmit={async e => {
          e.preventDefault();
          if (!ok) return;
          try {
            await put('holdings', {
              id: h?.id ?? newId,
              accountId: f.accountId!,
              symbol: f.symbol!.trim(),
              kind: f.kind!,
              quantity: f.quantity!,
              price: f.price!,
              cost: f.cost ?? Math.round(f.quantity! * f.price!),
              bought: f.bought || undefined,
              priced: h && h.price === f.price ? h.priced : today(),
              // What it was when the form was opened, in case someone in the group changes it meanwhile.
              share: h?.share && { ...h.share, was: h.share.was ?? holdingOut(h) },
            });
            onClose();
          } catch (x) {
            fail(x);
          }
        }}
      >
        <div className="grid2">
          <Field label="Name or symbol">
            <input data-focus value={f.symbol} onChange={e => set({ ...f, symbol: e.target.value })} />
          </Field>
          <Field label="Kind">
            <select value={f.kind} onChange={e => set({ ...f, kind: e.target.value as HoldingKind })}>
              {Object.entries(HOLDING_KINDS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Account"
            hint={
              g
                ? `Everyone in ${g.name} sees this holding, what was paid for it and its price.`
                : left && `It is then yours alone. ${left.name} no longer has it.`
            }
          >
            <AccountSelect
              value={f.accountId}
              onChange={accountId => set({ ...f, accountId })}
              filter={id => d.accounts.find(a => a.id === id)?.type === 'investment'}
            />
          </Field>
          <div className="field">
            <span>Quantity</span>
            <Num label="Quantity" value={f.quantity} onChange={quantity => set({ ...f, quantity })} />
          </div>
          <Field label={`Price now, each (${cur})`}>
            <Amount cur={cur} value={f.price} onChange={price => set({ ...f, price })} />
          </Field>
          <Field label={g ? 'Total paid' : 'Total you paid'} hint="Leave empty to use today’s value.">
            <Amount cur={cur} value={f.cost} onChange={c => set({ ...f, cost: c })} />
          </Field>
          <Field
            label="Bought on (optional)"
            hint="For the yearly return. Bought at different times? Use a day in between."
          >
            <DateBox optional max={today()} value={f.bought ?? ''} onChange={v => set({ ...f, bought: v })} />
          </Field>
        </div>
        {!h && !d.holdings.some(x => x.accountId === f.accountId) && (
          <small>From now on this account is worth the total of its holdings.</small>
        )}
        <div className="actions">
          <button className="primary" disabled={!ok}>
            {h ? 'Save holding' : 'Add holding'}
          </button>
          {h && (
            <button
              type="button"
              className="danger"
              onClick={() =>
                remove('holdings', h.id).then(() => {
                  onClose();
                  toast('Holding deleted.', { action: { label: 'Undo', run: () => void put('holdings', h) } });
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
