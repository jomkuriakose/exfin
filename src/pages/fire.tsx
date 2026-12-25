/**
 * FIRE: how much to save each month to stop working at a chosen age, and an example of how to spread it.
 * @module
 */
import { useDeferredValue, useMemo, useState, type ReactNode } from 'react';
import { asHoldings, ASSETS, complete, fire, fireInput, mixAt, sharedWith, type Asset } from '../lib/fire';
import { savingsOf } from '../lib/ledger';
import { about, fmt } from '../lib/money';
import { usualMonth } from '../lib/reports';
import type { FireInput, FireStyle } from '../lib/types';
import { valueOf } from '../lib/invest';
import { Amount, Card, count, fail, Field, Icon, Page, Seg, toast, useData } from '../ui/common';
import { LineChart, Meter } from '../ui/charts';
import { Num } from '../ui/SplitEditor';
import { put, uid, update } from '../data/store';
import { today } from '../lib/dates';

const NAMES: Record<Asset, string> = { shares: 'Shares', bonds: 'Bonds and deposits', gold: 'Gold', cash: 'Cash' };
const ABOUT: Record<Asset, string> = {
  shares: 'Grow most, fall most. Broad index funds hold many companies in many countries at once',
  bonds: 'Government bonds, bond funds, fixed deposits, provident funds',
  gold: 'Often moves apart from shares',
  cash: 'For the next months of spending, so that you needn’t sell after a fall',
};
/**
 * FIRE, a part of the Retirement page.
 * @param tabs the buttons that switch between its parts
 */
export function Fire({ tabs }: { tabs: ReactNode }) {
  const d = useData(),
    cur = d.settings.baseCurrency,
    year = new Date().getFullYear(),
    have = savingsOf(d),
    kept = useMemo(() => fireInput(d.settings, usualMonth(d)), [d]),
    // Until something is typed, the form follows what is saved, also when that changes a moment after it opened.
    [typed, setTyped] = useState<Partial<FireInput>>(),
    p = typed ?? kept,
    saved = !typed && !!d.settings.fire;
  const upd = (o: Partial<FireInput>) => setTyped({ ...p, ...o }),
    returns = (a: Asset, v: number) => upd({ returns: { ...p.returns!, [a]: v } }),
    ev = p.events ?? [];
  // Typing stays quick: the result follows a moment later.
  const later = useDeferredValue(p),
    full = useMemo(() => complete(later, year), [later]),
    r = useMemo(() => full && fire(full, full.savings ?? have, year), [full, have]);
  // The same target the Budgets page would make.
  const target = d.budgets.find(b => b.kind === 'saving' && b.period === 'month' && !b.accountId),
    aim = (amount: number) =>
      put('budgets', {
        ...(target ?? { id: uid(), kind: 'saving', period: 'month', rollover: false, startDate: today() }),
        amount,
      }).then(() => toast('Target saved. Budgets shows how far you are each month.'), fail);
  const m = (v: number) => about(v, cur),
    ready = !!complete(p, year);
  return (
    <Page title="Retirement">
      {tabs}
      {r && full ? (
        <>
          <Card>
            {r.years === 0 ? (
              <>
                <p className="muted">To stop working now, you need</p>
                <p className="hero">{m(r.enough)}</p>
                <p>
                  {r.start >= r.enough
                    ? 'You have it.'
                    : `You have ${m(r.start)} that counts, so ${m(r.enough - r.start)} is missing.`}
                </p>
              </>
            ) : !Number.isFinite(r.monthly) ? (
              <p>No monthly amount is enough for this plan. A big expense may come too soon.</p>
            ) : (
              <>
                <p className="muted">To stop working at {full.stopAge}, save each month</p>
                <p className="hero">{m(r.monthly)}</p>
                <p>
                  {r.monthly === 0
                    ? 'What you have is enough already, if you leave it to grow.'
                    : `${full.pay > 0 ? `That is ${Math.round((r.monthly / full.pay) * 100)}% of your pay. ` : ''}Raise it whenever your pay goes up.`}
                </p>
                {r.monthly > 0 && (
                  <button onClick={() => void aim(r.monthly)}>
                    {target ? 'Update my monthly saving target' : 'Make it my monthly saving target'}
                  </button>
                )}
                {r.monthly > Math.max(0, r.free) && (
                  <div className="note">
                    <p role="status">
                      {r.free > 0
                        ? `After your spending, ${m(r.free)} a month is left. `
                        : 'You spend all of your pay now, so nothing is left to save. '}
                      {r.free > 0 &&
                        (r.earliest === undefined
                          ? 'Saving all of it is not enough to stop within this plan.'
                          : `Saving all of it, you could stop at ${r.earliest}.`)}
                    </p>
                  </div>
                )}
                {r.monthly <= r.free && r.earliest !== undefined && r.earliest < full.stopAge && (
                  <p className="muted">
                    Saving all of the {m(r.free)} left after your spending, you could stop at {r.earliest}.
                  </p>
                )}
              </>
            )}
            <small>
              The money then lasts until {full.untilAge} in {full.sure} of 100 possible futures, with good and bad
              years. All amounts are in today’s money.
            </small>
          </Card>
          <Card title="Enough to stop">
            <p className="hero">{m(r.enough)}</p>
            <Meter
              goal
              pct={r.enough > 0 ? r.start / r.enough : 1}
              label={`${Math.floor(r.enough > 0 ? Math.max(0, r.start / r.enough) * 100 : 100)}% saved`}
            />
            <small>
              {Math.floor(r.enough > 0 ? Math.max(0, r.start / r.enough) * 100 : 100)}% saved so far
              {full.later > 0 && `. It is ${Math.round(r.enough / (12 * full.later))} years of spending`}
            </small>
            <ul className="rows">
              {r.years > 0 && (
                <li>
                  <div>
                    <span>
                      In the money of {year + r.years}
                      <small>Prices {full.inflationPct}% higher each year</small>
                    </span>
                    <b className="num">{m(r.enoughThen)}</b>
                  </div>
                </li>
              )}
              <li>
                <div>
                  <span>
                    Kept for emergencies
                    <small>
                      {count(full.fundMonths, 'month')} of spending, not counted above
                      {r.fundMissing > 0 && `. ${m(r.fundMissing)} is missing: save that first`}
                    </small>
                  </span>
                  <b className="num">{m(r.fund)}</b>
                </div>
              </li>
              {r.years > 0 && r.start > 0 && (
                <li>
                  <div>
                    <span>
                      If you save nothing more<small>The money lasts in</small>
                    </span>
                    <b className="num">{r.chanceWithNothing} of 100 futures</b>
                  </div>
                </li>
              )}
              {r.others.map(o => (
                <li key={o.age}>
                  <div>
                    <span>
                      Stopping at {o.age}
                      <small>save each month</small>
                    </span>
                    <b className="num">{Number.isFinite(o.monthly) ? m(o.monthly) : 'not possible'}</b>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="How it could go">
            <LineChart
              title="Savings by age, in today’s money"
              cur={cur}
              height={240}
              labels={r.path.map(x => `Age ${x.age}`)}
              series={[
                {
                  name: 'Middle of all futures',
                  values: r.path.map(x => x.middle),
                  color: 'var(--series-1)',
                  area: true,
                },
                { name: 'Bad luck, 1 in 10', values: r.path.map(x => x.poor), color: 'var(--series-2)' },
              ]}
              mark={r.years > 0 ? { i: r.years, text: `Stop at ${full.stopAge}` } : undefined}
            />
            <small>If you save the amount above and raise it with your pay.</small>
          </Card>
          <Spread i={full} years={r.years} monthly={Number.isFinite(r.monthly) ? r.monthly : 0} />
        </>
      ) : (
        <Card>
          <p>Fill in your year of birth, pay and spending. ExFin then works out how much to save each month.</p>
        </Card>
      )}
      <Card title="Your numbers">
        <form
          className="stack"
          onSubmit={async e => {
            e.preventDefault();
            const i = complete(p, year);
            if (!i) return;
            try {
              const plan = d.settings.plan;
              await update('settings', 'main', { fire: i, ...(plan && { plan: sharedWith(plan, i) }) });
              setTyped(t => (t === typed ? undefined : t)); // unless typing went on meanwhile
              toast('Plan saved.');
            } catch (x) {
              fail(x);
            }
          }}
        >
          <div className="grid3">
            <div className="field">
              <span>Year of birth</span>
              <Num label="Year of birth" value={p.birthYear} onChange={v => upd({ birthYear: Math.round(v) })} />
            </div>
            <div className="field">
              <span>Stop working at age</span>
              <Num label="Stop working at age" value={p.stopAge} onChange={v => upd({ stopAge: Math.round(v) })} />
            </div>
            <div className="field">
              <span>Money has to last until age</span>
              <Num
                label="Money has to last until age"
                value={p.untilAge}
                onChange={v => upd({ untilAge: Math.round(v) })}
              />
            </div>
            <Field label="Pay each month, after tax">
              <Amount cur={cur} value={p.pay} onChange={pay => upd({ pay })} />
            </Field>
            <Field label="Spending each month now">
              <Amount cur={cur} value={p.spend} onChange={spend => upd({ spend })} />
            </Field>
            <Field label="Spending each month after work" hint="In today’s prices. Empty means the same as now.">
              <Amount cur={cur} value={p.later} onChange={v => upd({ later: v })} />
            </Field>
            <Field
              label="Savings today"
              hint={`Empty uses your accounts, without a home and vehicles: ${fmt(have, cur)}.`}
            >
              <Amount signed cur={cur} value={p.savings} onChange={savings => upd({ savings })} />
            </Field>
            <Field
              label="Pension or rent each month"
              hint="After work, in today’s prices. It is taken to rise with them."
            >
              <Amount cur={cur} value={p.pension} onChange={pension => upd({ pension })} />
            </Field>
            <div className="field">
              <span>Pension starts at age</span>
              <Num
                label="Pension starts at age"
                value={p.pensionAge}
                onChange={v => upd({ pensionAge: v ? Math.round(v) : undefined })}
              />
              <small>Empty means when you stop.</small>
            </div>
          </div>
          <div className="field">
            <span>How sure do you want to be?</span>
            <Seg
              label="How sure do you want to be?"
              value={String(p.sure)}
              options={[
                ['50', 'Half'],
                ['75', '3 in 4'],
                ['90', '9 in 10'],
              ]}
              onChange={v => upd({ sure: Number(v) })}
            />
            <small>In how many possible futures the money has to last. More certainty means saving more.</small>
          </div>
          <div className="field">
            <span>How much can your savings go up and down?</span>
            <Seg<FireStyle>
              label="How much can your savings go up and down?"
              value={p.style ?? 'balanced'}
              options={[
                ['careful', 'Little'],
                ['balanced', 'Some'],
                ['growth', 'A lot'],
              ]}
              onChange={style => upd({ style })}
            />
            <small>Changes the example of how to spread your savings.</small>
          </div>
          <div className="field">
            <span>Big expenses on the way (in today’s money)</span>
            {ev.map((x, k) => {
              const put = (o: object) => upd({ events: ev.map((y, n) => (n === k ? { ...y, ...o } : y)) });
              return (
                <div className="row" key={k}>
                  <input
                    className="grow"
                    aria-label="What"
                    placeholder="House, education"
                    value={x.name}
                    onChange={e => put({ name: e.target.value })}
                  />
                  <Num label="Year" value={x.year} onChange={v => put({ year: v })} />
                  <Amount
                    aria-label="Cost"
                    cur={cur}
                    value={x.amount || undefined}
                    onChange={v => put({ amount: v ?? 0 })}
                  />
                  <button
                    type="button"
                    className="icon"
                    aria-label="Remove"
                    onClick={() => upd({ events: ev.filter((_, n) => n !== k) })}
                  >
                    <Icon n="x" size={16} />
                  </button>
                </div>
              );
            })}
            <button type="button" onClick={() => upd({ events: [...ev, { name: '', year: year + 5, amount: 0 }] })}>
              Add an expense
            </button>
          </div>
          <details>
            <summary>What ExFin assumes</summary>
            <p className="muted">
              Nobody knows these. They are guesses for the long run, a year, to start from. Change them to what you
              believe, and see how much the answer moves.
            </p>
            <div className="grid3">
              {(
                [
                  ['Prices rise', 'inflationPct'],
                  ['Your pay rises', 'raisePct'],
                  ['Costs of funds', 'costPct'],
                  ['Tax on what savings earn', 'taxPct'],
                ] as const
              ).map(([l, k]) => (
                <div className="field" key={k}>
                  <span>{l}</span>
                  <Num label={l} suffix="%" value={p[k]} onChange={v => upd({ [k]: v })} />
                </div>
              ))}
              {ASSETS.map(a => (
                <div className="field" key={a}>
                  <span>{NAMES[a]} earn</span>
                  <Num label={`${NAMES[a]} earn`} suffix="%" value={p.returns?.[a]} onChange={v => returns(a, v)} />
                </div>
              ))}
              <div className="field">
                <span>Months of spending for emergencies</span>
                <Num
                  label="Months of spending for emergencies"
                  value={p.fundMonths}
                  onChange={v => upd({ fundMonths: Math.max(0, v) })}
                />
              </div>
            </div>
          </details>
          <div className="actions">
            <button className="primary" disabled={!ready || saved}>
              {saved ? 'Saved' : 'Save plan'}
            </button>
          </div>
        </form>
      </Card>
      <Card title="How this is worked out">
        <ul className="plain">
          <li>
            ExFin plays your plan through 1,000 possible futures. In each, shares, bonds and gold have their own good
            and bad years.
          </li>
          <li>It takes prices, costs of funds and tax off the returns, and lets your saving rise with your pay.</li>
          <li>
            Not in it: inflation that changes, falls that last for years, new tax rules, illness, or losing your job.
          </li>
          <li>Look at it again once a year, and after every big change.</li>
        </ul>
        <small>This is a calculation from your own numbers, not financial advice.</small>
      </Card>
    </Page>
  );
}
/** An example of how to spread the savings, now and later, next to what there is. */
function Spread({ i, years, monthly }: { i: FireInput; years: number; monthly: number }) {
  const d = useData(),
    cur = d.settings.baseCurrency,
    now = mixAt(i.style, years),
    then = mixAt(i.style, 0),
    late = mixAt(i.style, -10);
  const total = d.holdings.reduce((a, h) => a + valueOf(d, h), 0),
    kinds: Record<Asset, string[]> = { shares: ['stock', 'fund'], bonds: ['bond'], gold: [], cash: ['cash'] },
    held = (a: Asset) =>
      d.holdings.filter(h => kinds[a].includes(h.kind)).reduce((sum, h) => sum + valueOf(d, h), 0) / total;
  return (
    <Card title="How to spread it: an example">
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Kind</th>
              <th scope="col">{years ? 'Now' : 'Today'}</th>
              {years > 0 && <th scope="col">At {i.stopAge}</th>}
              <th scope="col">At {i.stopAge + 10}</th>
              {monthly > 0 && years > 0 && <th scope="col">Each month</th>}
            </tr>
          </thead>
          <tbody>
            {ASSETS.map(a => (
              <tr key={a}>
                <th scope="row">{NAMES[a]}</th>
                <td>{now[a]}%</td>
                {years > 0 && <td>{then[a]}%</td>}
                <td>{late[a]}%</td>
                {monthly > 0 && years > 0 && <td>{about((monthly * now[a]) / 100, cur)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="plain">
        {ASSETS.map(a => (
          <li key={a}>
            <b>{NAMES[a]}:</b> {ABOUT[a]}
            {total > 0 && kinds[a].length > 0 && `. ${Math.round(held(a) * 100)}% of your holdings now`}.
          </li>
        ))}
      </ul>
      <p className="muted">
        More in shares while you can wait out a fall, less when you need the money soon. Move a little each year, not
        all at once. Don’t put much into one company, or into the one you work for.
      </p>
      <button
        onClick={() =>
          void update('settings', 'main', { mix: asHoldings(now) }).then(
            () => toast('Saved. The Investments page shows how far you are from it.'),
            fail,
          )
        }
      >
        Use as the mix I aim for
      </button>
      <small> On the Investments page, shares count as Fund or ETF, and gold as Other.</small>
    </Card>
  );
}
