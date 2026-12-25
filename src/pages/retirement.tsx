/**
 * Retirement: how long your savings last, and FIRE, what to save each month (fire.tsx).
 * @module
 */
import { useState, type ReactNode } from 'react';
import { type Plan } from '../lib/types';
import { fmt } from '../lib/money';
import { savingsOf } from '../lib/ledger';
import { project } from '../lib/planning';
import { Amount, Card, fail, Field, go, Icon, Page, Seg, toast, useData, useRoute } from '../ui/common';
import { LineChart } from '../ui/charts';
import { Num } from '../ui/SplitEditor';
import { update } from '../data/store';
import { Fire } from './fire';

/** The Retirement page, with its two parts. */
export function Retirement() {
  const part = useRoute().id === 'fire' ? 'fire' : 'plan',
    tabs = (
      <Seg
        label="Part of Retirement"
        value={part}
        options={[
          ['plan', 'Plan'],
          ['fire', 'FIRE'],
        ]}
        onChange={v => go(v === 'fire' ? 'retirement/fire' : 'retirement')}
      />
    );
  return part === 'fire' ? <Fire tabs={tabs} /> : <PlanPart tabs={tabs} />;
}
/** A plan to begin with. */
const FIRST: Partial<Plan> = {
  retireAge: 65,
  lifeExpectancy: 95,
  returnPct: 6,
  inflationPct: 3,
  taxPct: 20,
  events: [],
};
function PlanPart({ tabs }: { tabs: ReactNode }) {
  const d = useData(),
    cur = d.settings.baseCurrency,
    year = new Date().getFullYear();
  const savings = savingsOf(d);
  // Until something is typed, the form follows what is saved, also when that changes a moment after it opened.
  const [typed, setTyped] = useState<Partial<Plan>>(),
    p = typed ?? d.settings.plan ?? FIRST,
    saved = !typed && !!d.settings.plan;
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
  const upd = (o: Partial<Plan>) => setTyped({ ...p, ...o }),
    ev = p.events ?? [],
    retIdx = r?.points.findIndex(x => x.age === p.retireAge) ?? -1;
  return (
    <Page title="Retirement">
      {tabs}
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
      <Card title="Your plan">
        <form
          className="stack"
          onSubmit={async e => {
            e.preventDefault();
            if (!full) return;
            try {
              await update('settings', 'main', { plan: full });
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
