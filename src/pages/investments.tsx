/**
 * Holdings, their value and how they are spread.
 * @module
 */
import { useMemo, useState } from 'react';
import { update } from '../data/store';
import { drift, gainOf, HOLDING_KINDS, holdingsIn, portfolio, valueOf } from '../lib/invest';
import { accountInScope, groupOf, jointOf, partIn } from '../lib/joint';
import { fmt } from '../lib/money';
import { holdingValue } from '../lib/planning';
import type { Data, Holding, HoldingKind } from '../lib/types';
import { Bars } from '../ui/charts';
import { Card, count, Empty, fail, go, Page, Sheet, useData } from '../ui/common';
import { Gain, HoldingForm, HoldingRows, PricesForm } from '../ui/Holdings';
import { ScopeSwitch, useScoped } from '../ui/Scope';
import { Num } from '../ui/SplitEditor';

/** The Investments page. */
export function Investments() {
  const d = useScoped(),
    cur = d.settings.baseCurrency,
    whole = d.scope?.who === 'group',
    theirs = d.scope?.groups?.[0] ?? [...jointOf(d.groups).values()].find(g => !g.archived)?.id,
    [form, setForm] = useState<Holding | 'new' | null>(null),
    [prices, setPrices] = useState(false),
    accts = d.accounts.filter(a => a.type === 'investment' && accountInScope(a, d)),
    held = holdingsIn(d),
    { total, paid, gain } = gainOf(d, held);
  const alloc = Object.entries(HOLDING_KINDS)
    .map(([k, name]) => ({
      key: k,
      name,
      value: held.filter(h => h.kind === k).reduce((a, h) => a + valueOf(d, h), 0),
    }))
    .filter(x => x.value)
    .sort((a, b) => b.value - a.value);
  return (
    <Page
      title="Investments"
      actions={
        accts.length > 0 && (
          <>
            {held.length > 0 && <button onClick={() => setPrices(true)}>Update prices</button>}
            <button className="primary" onClick={() => setForm('new')}>
              Add holding
            </button>
          </>
        )
      }
    >
      <ScopeSwitch label="Whose investments" />
      {!accts.length ? (
        <Empty
          text={
            whole
              ? 'Add an account of type Investment that belongs to the group first, then list what it holds.'
              : 'Add an account of type Investment first, then list what it holds.'
          }
          action={
            <button
              className="primary"
              onClick={() => go(`accounts?new=1&type=investment${whole ? `&group=${theirs}` : ''}`)}
            >
              Add an account
            </button>
          }
        />
      ) : (
        !held.length && <Empty text="No holdings yet. Add shares, funds or crypto with the price you paid." />
      )}
      {held.length > 0 && (
        <>
          <Card>
            <p className="muted">{whole ? 'What the group holds' : 'Portfolio value'}</p>
            <p className="hero">{fmt(total, cur)}</p>
            <Gain gain={gain} paid={paid} cur={cur} />
          </Card>
          <Card title="Allocation">
            <Bars cur={cur} rows={alloc.map(a => ({ ...a, note: `${Math.round((a.value / total) * 100)}%` }))} />
          </Card>
          <Analysis d={d} />
          {accts.map(a => {
            const list = held.filter(h => h.accountId === a.id),
              g = groupOf(a, d.groups),
              all = list.reduce((x, h) => x + holdingValue(h), 0);
            return (
              list.length > 0 && (
                <Card key={a.id} title={a.name} aside={g && <a href={`#/shared/${g.id}`}>{g.name}</a>}>
                  <HoldingRows list={list} onEdit={setForm} />
                  {g && !whole && (
                    <small>
                      A joint account. Your part of the {fmt(all, a.currency)} in it is{' '}
                      {fmt(partIn(all, a, d), a.currency)}, and that counts above.
                    </small>
                  )}
                </Card>
              )
            );
          })}
          <p className="muted">Prices are the ones you enter. Use Update prices when you want a fresh value.</p>
        </>
      )}
      {prices && <PricesForm list={held} onClose={() => setPrices(false)} />}
      {form && (
        <HoldingForm
          h={form === 'new' ? undefined : form}
          accountId={accts.find(a => !a.archived)?.id}
          onClose={() => setForm(null)}
        />
      )}
    </Page>
  );
}
/** Return, spread, the chosen mix, and what a fall would do. */
function Analysis({ d }: { d: Data }) {
  const s = d.settings,
    cur = s.baseCurrency,
    p = useMemo(() => portfolio(d), [d]),
    [fall, setFall] = useState(30),
    [edit, setEdit] = useState(false);
  const held = holdingsIn(d),
    risky = held.filter(h => ['stock', 'fund', 'crypto'].includes(h.kind)).reduce((a, h) => a + valueOf(d, h), 0),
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
                    {p.largest.part > 0.25 && held.length > 1 && '. If it falls, so does much of your portfolio'}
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
      {/* The mix is mine, so it says nothing about all that a group holds. */}
      {d.scope?.who !== 'group' && (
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
                      {HOLDING_KINDS[x.kind]}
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
              Choose how much should be in stocks, funds, bonds and so on. ExFin shows how far you are from it.
            </p>
          )}
        </Card>
      )}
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
          {(Object.entries(HOLDING_KINDS) as [HoldingKind, string][]).map(([k, l]) => (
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
