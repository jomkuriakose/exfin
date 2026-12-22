/**
 * The retirement plan.
 * @module
 */
import { useState } from 'react';
import { type Plan } from '../lib/types';
import { fmt } from '../lib/money';
import { balances, toBase } from '../lib/ledger';
import { project } from '../lib/planning';
import { fire, WITHDRAW } from '../lib/fire';
import { Amount, Card, fail, Field, Icon, Page, toast, useData } from '../ui/common';
import { LineChart, Meter } from '../ui/charts';
import { Num } from '../ui/SplitEditor';
import { update } from '../data/store';

/** When work becomes a choice. */
function FireCard({
  p,
  savings,
  cur,
  change,
}: {
  p: Plan;
  savings: number;
  cur: string;
  change: (pct: number) => void;
}) {
  const f = fire(p, savings),
    at = (age?: number) => (age === undefined ? 'not within your plan' : `at age ${age}`),
    rate = p.withdrawPct ?? WITHDRAW;
  return (
    <Card title="Financial independence (FIRE)">
      <p className="muted">{f.age === undefined ? 'With this plan you do not reach' : `At age ${f.age} you reach`}</p>
      <p className="hero">{fmt(f.target, cur)}</p>
      <p className="muted">enough to live from without working, in today’s money</p>
      <Meter pct={Math.min(1, f.progress)} label={`${Math.floor(f.progress * 100)}% of the target saved`} />
      <small>{Math.floor(Math.min(1, f.progress) * 100)}% saved so far</small>
      <ul className="rows">
        <li>
          <div>
            <span>
              Spending 30% less after work <small>{fmt(f.lean.target, cur)} is enough</small>
            </span>
            <b>{at(f.lean.age)}</b>
          </div>
        </li>
        <li>
          <div>
            <span>
              Spending half as much again <small>{fmt(f.fat.target, cur)} is enough</small>
            </span>
            <b>{at(f.fat.age)}</b>
          </div>
        </li>
        <li>
          <div>
            <span>
              Saving another tenth of your income{' '}
              <small>
                {f.saving >= 0
                  ? `You save ${fmt(f.saving, cur)} a year now`
                  : `You spend ${fmt(-f.saving, cur)} a year more than you earn`}
              </small>
            </span>
            <b>{at(f.faster)}</b>
          </div>
        </li>
        <li>
          <div>
            <span>
              Saving nothing more from today{' '}
              <small>
                {savings >= f.coast
                  ? `Your savings alone would grow to the target by age ${p.retireAge}`
                  : `Possible once you have this much today, to stop at ${p.retireAge}`}
              </small>
            </span>
            <b className="num">{fmt(f.coast, cur)}</b>
          </div>
        </li>
      </ul>
      <div className="field">
        <span>Part of your savings you live from each year</span>
        <Num
          label="Part of savings used each year"
          suffix="%"
          value={rate}
          onChange={v => v > 0 && v <= 100 && change(v)}
        />
        <small>
          4% comes from studies of the United States over 30 years. For a longer time, or higher inflation, people often
          choose 3% to 3.5%.
        </small>
      </div>
      <small>Steady returns are assumed. This is a calculation, not financial advice.</small>
    </Card>
  );
}
/** The Retirement page. */
export function Retirement() {
  const d = useData(),
    cur = d.settings.baseCurrency,
    bal = balances(d),
    year = new Date().getFullYear();
  const savings = d.accounts
    .filter(a => !['house', 'vehicle'].includes(a.type))
    .reduce((a, x) => a + toBase(bal[x.id], x.currency, d.settings), 0);
  const [p, set] = useState<Partial<Plan>>(
      d.settings.plan ?? { retireAge: 65, lifeExpectancy: 95, returnPct: 6, inflationPct: 3, taxPct: 20, events: [] },
    ),
    [saved, setSaved] = useState(!!d.settings.plan);
  const age = year - (p.birthYear ?? 0),
    ready =
      !!p.birthYear &&
      age > 0 &&
      age < 110 &&
      p.income !== undefined &&
      p.expense !== undefined &&
      p.lifeExpectancy! > age &&
      p.lifeExpectancy! <= 120;
  const full = ready ? ({ ...p, retireExpense: p.retireExpense ?? p.expense } as Plan) : null,
    r = full && project(full, p.startSavings ?? savings);
  const upd = (o: Partial<Plan>) => {
      set({ ...p, ...o });
      setSaved(false);
    },
    ev = p.events ?? [],
    retIdx = r?.points.findIndex(x => x.age === p.retireAge) ?? -1;
  return (
    <Page title="Retirement">
      {r && (
        <Card>
          <p className="muted">{r.runsOut ? 'Savings run out at age' : 'Savings last beyond age'}</p>
          <p className="hero">{r.runsOut ?? p.lifeExpectancy}</p>
          <p className="muted">
            {r.atRetirement !== undefined
              ? `About ${fmt(r.atRetirement, cur)} when you stop working at ${p.retireAge}, in today’s money.`
              : 'In today’s money.'}
          </p>
          <LineChart
            title="Projected savings by age, in today’s money"
            cur={cur}
            height={240}
            labels={r.points.map(x => `Age ${x.age}`)}
            series={[{ name: 'Savings', values: r.points.map(x => x.value), color: 'var(--accent)', area: true }]}
            mark={retIdx > 0 ? { i: retIdx, text: `Retire at ${p.retireAge}` } : undefined}
          />
          <small>A simple projection with steady returns, not financial advice. Real markets vary.</small>
        </Card>
      )}
      {full && (
        <FireCard p={full} savings={p.startSavings ?? savings} cur={cur} change={withdrawPct => upd({ withdrawPct })} />
      )}
      <Card title="Your plan">
        <form
          onSubmit={async e => {
            e.preventDefault();
            if (!full) return;
            try {
              await update('settings', 'main', { plan: full });
              setSaved(true);
              toast('Plan saved.');
            } catch (x) {
              fail(x);
            }
          }}
        >
          <div className="grid3">
            <div className="field">
              <span>Year of birth</span>
              <Num label="Year of birth" value={p.birthYear} onChange={birthYear => upd({ birthYear })} />
            </div>
            <div className="field">
              <span>Retire at age</span>
              <Num label="Retire at age" value={p.retireAge} onChange={v => upd({ retireAge: Math.round(v) })} />
            </div>
            <div className="field">
              <span>Plan until age</span>
              <Num
                label="Plan until age"
                value={p.lifeExpectancy}
                onChange={v => upd({ lifeExpectancy: Math.round(v) })}
              />
            </div>
            <Field label="Yearly income before tax">
              <Amount cur={cur} value={p.income} onChange={income => upd({ income })} />
            </Field>
            <Field label="Yearly spending now">
              <Amount cur={cur} value={p.expense} onChange={expense => upd({ expense })} />
            </Field>
            <Field label="Yearly spending, retired" hint="Empty means the same as now.">
              <Amount cur={cur} value={p.retireExpense} onChange={retireExpense => upd({ retireExpense })} />
            </Field>
            <div className="field">
              <span>Tax on income</span>
              <Num label="Tax" suffix="%" value={p.taxPct} onChange={taxPct => upd({ taxPct })} />
            </div>
            <div className="field">
              <span>Yearly return</span>
              <Num label="Return" suffix="%" value={p.returnPct} onChange={returnPct => upd({ returnPct })} />
            </div>
            <div className="field">
              <span>Inflation</span>
              <Num
                label="Inflation"
                suffix="%"
                value={p.inflationPct}
                onChange={inflationPct => upd({ inflationPct })}
              />
            </div>
            <Field label="Savings today" hint={`Empty uses your accounts: ${fmt(savings, cur)}.`}>
              <Amount signed cur={cur} value={p.startSavings} onChange={startSavings => upd({ startSavings })} />
            </Field>
          </div>
          <div className="field">
            <span>Big expenses on the way (in today’s money)</span>
            {ev.map((x, i) => (
              <div className="row" key={i}>
                <input
                  className="grow"
                  aria-label="What"
                  placeholder="House, education"
                  value={x.name}
                  onChange={e => upd({ events: ev.map((y, k) => (k === i ? { ...y, name: e.target.value } : y)) })}
                />
                <Num
                  label="Year"
                  value={x.year}
                  onChange={v => upd({ events: ev.map((y, k) => (k === i ? { ...y, year: v } : y)) })}
                />
                <Amount
                  aria-label="Cost"
                  cur={cur}
                  value={x.amount || undefined}
                  onChange={v => upd({ events: ev.map((y, k) => (k === i ? { ...y, amount: v ?? 0 } : y)) })}
                />
                <button
                  type="button"
                  className="icon"
                  aria-label="Remove"
                  onClick={() => upd({ events: ev.filter((_, k) => k !== i) })}
                >
                  <Icon n="x" size={16} />
                </button>
              </div>
            ))}
            <button type="button" onClick={() => upd({ events: [...ev, { name: '', year: year + 5, amount: 0 }] })}>
              Add an expense
            </button>
          </div>
          <div className="actions">
            <button className="primary" disabled={!ready || saved}>
              {saved ? 'Saved' : 'Save plan'}
            </button>
          </div>
        </form>
      </Card>
    </Page>
  );
}
