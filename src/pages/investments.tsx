/**
 * Holdings, their value and how they are spread.
 * @module
 */
import { DateBox } from '../ui/DateBox';
import { useMemo, useState } from 'react';
import { fmtDate, today } from '../lib/dates';
import { drift, portfolio, valueOf } from '../lib/invest';
import { type Holding, type HoldingKind } from '../lib/types';
import { fmt, rescale } from '../lib/money';
import { toBase } from '../lib/ledger';
import { holdingValue } from '../lib/planning';
import {
  AccountSelect,
  Amount,
  Card,
  count,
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
import { change, put, remove, uid, update } from '../data/store';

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
    [prices, setPrices] = useState(false),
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
          <>
            {d.holdings.length > 0 && <button onClick={() => setPrices(true)}>Update prices</button>}
            <button className="primary" onClick={() => setForm('new')}>
              Add holding
            </button>
          </>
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
          <Analysis />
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
                                {h.priced && `, price from ${fmtDate(h.priced)}`}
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
          <p className="muted">Prices are the ones you enter. Use Update prices when you want a fresh value.</p>
        </>
      )}
      {prices && <PricesForm onClose={() => setPrices(false)} />}
      {form && <HoldingForm h={form === 'new' ? undefined : form} onClose={() => setForm(null)} />}
    </Page>
  );
}
/** Return, spread, the chosen mix, and what a fall would do. */
function Analysis() {
  const d = useData(),
    s = d.settings,
    cur = s.baseCurrency,
    p = useMemo(() => portfolio(d), [d]),
    [fall, setFall] = useState(30),
    [edit, setEdit] = useState(false);
  const risky = d.holdings
      .filter(h => ['stock', 'fund', 'crypto'].includes(h.kind))
      .reduce((a, h) => a + valueOf(d, h), 0),
    loss = Math.round((risky * fall) / 100),
    off = s.mix ? drift(d, s.mix) : [];
  return (
    <>
      <Card title="Analysis">
        <ul className="rows">
          <li>
            <div>
              <span>
                Return a year
                <small>
                  {p.yearly === undefined
                    ? 'Enter when you bought your holdings. It needs at least one held for a year.'
                    : `Growth in price, without dividends${p.undated ? `. Without ${count(p.undated, 'holding')} that ${p.undated === 1 ? 'has' : 'have'} no date` : ''}`}
                </small>
              </span>
              {p.yearly !== undefined && (
                <b className={p.yearly >= 0 ? 'num pos' : 'num neg'}>
                  {p.yearly > 0 ? '+' : ''}
                  {(p.yearly * 100).toFixed(1)}%
                </b>
              )}
            </div>
          </li>
          <li>
            <div>
              <span>
                Dividends, last 12 months
                {p.total > 0 && p.dividends > 0 && (
                  <small>{((p.dividends / p.total) * 100).toFixed(1)}% of today’s value</small>
                )}
              </span>
              <b className="num">{fmt(p.dividends, cur)}</b>
            </div>
          </li>
          {p.largest && (
            <li>
              <div>
                <span>
                  Largest holding
                  <small>
                    {p.largest.name}
                    {p.largest.part > 0.25 && d.holdings.length > 1 && '. If it falls, so does much of your portfolio'}
                  </small>
                </span>
                <b className="num">{Math.round(p.largest.part * 100)}%</b>
              </div>
            </li>
          )}
          <li>
            <div>
              <span>
                If stocks, funds and crypto fell by
                <Num label="Fall in percent" suffix="%" value={fall} onChange={v => v >= 0 && v <= 100 && setFall(v)} />
              </span>
              <span className="tx-amt">
                <b className="num neg">{fmt(-loss, cur)}</b>
                <small>{fmt(p.total - loss, cur)} left</small>
              </span>
            </div>
          </li>
        </ul>
        <small>Worked out from what you entered. Not investment advice.</small>
      </Card>
      <Card
        title="The mix you aim for"
        aside={<button onClick={() => setEdit(true)}>{s.mix ? 'Change' : 'Set'}</button>}
      >
        {off.length ? (
          <ul className="rows">
            {off.map(x => (
              <li key={x.kind}>
                <div>
                  <span>
                    {KINDS[x.kind]}
                    <small>
                      {Math.round(x.now * 100)}% now, {Math.round(x.want * 100)}% wanted
                    </small>
                  </span>
                  <span className="tx-amt">
                    <b className="num">{fmt(Math.abs(x.move), cur)}</b>
                    <small>{x.move > 0 ? 'too little' : x.move < 0 ? 'too much' : 'as wanted'}</small>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">
            Say how much should be in stocks, funds, bonds and so on, and ExFin shows how far you are from it.
          </p>
        )}
      </Card>
      {edit && <MixForm onClose={() => setEdit(false)} />}
    </>
  );
}
function MixForm({ onClose }: { onClose: () => void }) {
  const d = useData(),
    [m, set] = useState<Partial<Record<HoldingKind, number>>>(d.settings.mix ?? {}),
    sum = Object.values(m).reduce((a, b) => a + (b || 0), 0),
    ok = Math.abs(sum - 100) < 0.01;
  return (
    <Sheet title="The mix you aim for" onClose={onClose}>
      <form
        onSubmit={e => {
          e.preventDefault();
          if (ok) void update('settings', 'main', { mix: m }).then(onClose, fail);
        }}
      >
        <div className="grid2">
          {(Object.entries(KINDS) as [HoldingKind, string][]).map(([k, l]) => (
            <div className="field" key={k}>
              <span>{l}</span>
              <Num label={l} suffix="%" value={m[k]} onChange={v => set({ ...m, [k]: Math.max(0, v || 0) })} />
            </div>
          ))}
        </div>
        <p role="status" className={ok ? 'muted' : 'err'}>
          {ok ? 'Adds up to 100%.' : `Adds up to ${+sum.toFixed(2)}%. It has to be 100%.`}
        </p>
        <div className="actions">
          <button className="primary" disabled={!ok}>
            Save mix
          </button>
          {d.settings.mix && (
            <button
              type="button"
              onClick={() => void update('settings', 'main', { mix: undefined }).then(onClose, fail)}
            >
              Remove
            </button>
          )}
        </div>
      </form>
    </Sheet>
  );
}
/** All prices in one go. */
function PricesForm({ onClose }: { onClose: () => void }) {
  const d = useData(),
    [p, set] = useState<Record<string, number | undefined>>(Object.fromEntries(d.holdings.map(h => [h.id, h.price])));
  return (
    <Sheet title="Update prices" onClose={onClose}>
      <form
        onSubmit={e => {
          e.preventDefault();
          void change(w =>
            w.edit('holdings', h => {
              const now = p[h.id];
              if (now === undefined) return;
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
          {d.holdings.map(h => {
            const cur = d.accounts.find(a => a.id === h.accountId)?.currency ?? d.settings.baseCurrency;
            return (
              <Field key={h.id} label={`${h.symbol} (${cur})`}>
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
function HoldingForm({ h, onClose }: { h?: Holding; onClose: () => void }) {
  const d = useData(),
    [f, set] = useState<Partial<Holding>>(
      h ?? { kind: 'stock', symbol: '', accountId: d.accounts.find(a => a.type === 'investment' && !a.archived)?.id },
    ),
    // One for the whole form, so that pressing Save twice does not add it twice. The same in the other forms.
    [newId] = useState(uid);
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
              id: h?.id ?? newId,
              accountId: f.accountId!,
              symbol: f.symbol!.trim(),
              kind: f.kind!,
              quantity: f.quantity!,
              price: f.price!,
              cost: f.cost ?? Math.round(f.quantity! * f.price!),
              bought: f.bought || undefined,
              priced: h && h.price === f.price ? h.priced : today(),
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
