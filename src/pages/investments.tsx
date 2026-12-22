/**
 * Holdings, their value and how they are spread.
 * @module
 */
import { useState } from 'react';
import { type Holding, type HoldingKind } from '../lib/types';
import { fmt, rescale } from '../lib/money';
import { toBase } from '../lib/ledger';
import { holdingValue } from '../lib/planning';
import {
  AccountSelect,
  Amount,
  Card,
  Empty,
  fail,
  Field,
  go,
  Money,
  Page,
  Sheet,
  toast,
  useCurrencyChange,
  useData,
} from '../ui/common';
import { Bars } from '../ui/charts';
import { Num } from '../ui/SplitEditor';
import { put, remove, uid } from '../data/store';

const KINDS: Record<HoldingKind, string> = {
  stock: 'Stock',
  fund: 'Fund or ETF',
  bond: 'Bond',
  crypto: 'Crypto',
  cash: 'Cash',
  other: 'Other',
};
/** The Investments page. */
export function Investments() {
  const d = useData(),
    cur = d.settings.baseCurrency,
    [form, setForm] = useState<Holding | 'new' | null>(null),
    accts = d.accounts.filter(a => a.type === 'investment');
  const ac = (h: Holding) => d.accounts.find(a => a.id === h.accountId)?.currency ?? cur,
    val = (h: Holding) => toBase(holdingValue(h), ac(h), d.settings),
    cost = (h: Holding) => toBase(h.cost, ac(h), d.settings);
  const total = d.holdings.reduce((a, h) => a + val(h), 0),
    paid = d.holdings.reduce((a, h) => a + cost(h), 0),
    gain = total - paid;
  const alloc = Object.entries(KINDS)
    .map(([k, name]) => ({ key: k, name, value: d.holdings.filter(h => h.kind === k).reduce((a, h) => a + val(h), 0) }))
    .filter(x => x.value)
    .sort((a, b) => b.value - a.value);
  return (
    <Page
      title="Investments"
      actions={
        accts.length > 0 && (
          <button className="primary" onClick={() => setForm('new')}>
            Add holding
          </button>
        )
      }
    >
      {!accts.length ? (
        <Empty
          text="Add an account of type Investment first, then list what it holds."
          action={
            <button className="primary" onClick={() => go('accounts?new=1')}>
              Add an account
            </button>
          }
        />
      ) : (
        !d.holdings.length && <Empty text="No holdings yet. Add shares, funds or crypto with the price you paid." />
      )}
      {d.holdings.length > 0 && (
        <>
          <Card>
            <p className="muted">Portfolio value</p>
            <p className="hero">{fmt(total, cur)}</p>
            <p className={gain >= 0 ? 'pos' : 'neg'}>
              {fmt(gain, cur, { sign: true })}
              {paid > 0 && ` (${((gain / paid) * 100).toFixed(1)}%)`} since purchase
            </p>
          </Card>
          <Card title="Allocation">
            <Bars cur={cur} rows={alloc.map(a => ({ ...a, note: `${Math.round((a.value / total) * 100)}%` }))} />
          </Card>
          {accts.map(a => {
            const list = d.holdings.filter(h => h.accountId === a.id);
            return (
              list.length > 0 && (
                <Card key={a.id} title={a.name}>
                  <ul className="rows">
                    {list.map(h => {
                      const v = holdingValue(h),
                        g = v - h.cost;
                      return (
                        <li key={h.id}>
                          <button onClick={() => setForm(h)}>
                            <span>
                              {h.symbol}
                              <small>
                                {h.quantity} × {fmt(h.price, a.currency)}, {KINDS[h.kind]}
                              </small>
                            </span>
                            <span className="tx-amt">
                              <Money v={v} cur={a.currency} />
                              <small className={g >= 0 ? 'pos' : 'neg'}>{fmt(g, a.currency, { sign: true })}</small>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </Card>
              )
            );
          })}
          <p className="muted">Prices are the ones you enter. Update them when you want a fresh value.</p>
        </>
      )}
      {form && <HoldingForm h={form === 'new' ? undefined : form} onClose={() => setForm(null)} />}
    </Page>
  );
}
function HoldingForm({ h, onClose }: { h?: Holding; onClose: () => void }) {
  const d = useData(),
    [f, set] = useState<Partial<Holding>>(
      h ?? { kind: 'stock', symbol: '', accountId: d.accounts.find(a => a.type === 'investment' && !a.archived)?.id },
    );
  const cur = d.accounts.find(a => a.id === f.accountId)?.currency ?? d.settings.baseCurrency,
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
              id: h?.id ?? uid(),
              accountId: f.accountId!,
              symbol: f.symbol!.trim(),
              kind: f.kind!,
              quantity: f.quantity!,
              price: f.price!,
              cost: f.cost ?? Math.round(f.quantity! * f.price!),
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
              {Object.entries(KINDS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Account">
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
          <Field label="Total you paid" hint="Leave empty to use today’s value.">
            <Amount cur={cur} value={f.cost} onChange={c => set({ ...f, cost: c })} />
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
