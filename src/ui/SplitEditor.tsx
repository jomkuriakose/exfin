/**
 * Choosing who paid and who owes what.
 * @module
 */
import { ensurePerson } from '../data/actions';
import { useRef, useState } from 'react';
import { ME, type ID, type SplitItem, type SplitMode } from '../lib/types';
import { computeSplit, type SplitResult } from '../lib/split';
import { fmt, rescale } from '../lib/money';
import { Amount, fail, Icon, keepFocus, personName, Seg, useData } from './common';

/** What has been entered so far. It may not add up yet. */
export interface SplitState {
  groupId?: ID;
  people: ID[];
  mode: SplitMode;
  inputs: Record<ID, number>;
  items: SplitItem[];
  /** One payer pays everything; several payers each have an amount. */
  payers: ID[];
  paid: Record<ID, number>;
}
/** A split with only you in it. */
export const newSplit = (): SplitState => ({
  people: [ME],
  mode: 'equal',
  inputs: {},
  items: [],
  payers: [ME],
  paid: {},
});
/** The ways to split, with their names on screen. */
export const MODES: [SplitMode, string][] = [
  ['equal', 'Equally'],
  ['exact', 'Amounts'],
  ['percent', 'Percent'],
  ['shares', 'Shares'],
  ['adjust', 'Adjust'],
  ['items', 'By item'],
];
const HINT: Record<SplitMode, string> = {
  equal: 'Everyone here pays the same.',
  exact: 'Type what each person owes.',
  percent: 'Type each person’s percentage.',
  shares: 'Give each person a number of shares, such as 2 for a couple.',
  adjust: 'Split equally, then add or take off an amount for someone.',
  items: 'List the items and who had them. Tax, tip or a discount is shared in proportion.',
};
/** Every typed amount in the split, carried over to a currency with different decimals. */
export const rescaleSplit = (s: SplitState, from: string, to: string): SplitState => {
  const each = (o: Record<ID, number>) =>
    Object.fromEntries(Object.entries(o).map(([k, v]) => [k, rescale(v, from, to)]));
  return {
    ...s,
    paid: each(s.paid),
    inputs: s.mode === 'exact' || s.mode === 'adjust' ? each(s.inputs) : s.inputs,
    items: s.items.map(i => ({ ...i, amount: rescale(i.amount, from, to) })),
  };
};
/** Each person's share from what has been entered. */
export const resolveSplit = (s: SplitState, total: number): SplitResult =>
  computeSplit(total, s.mode, s.people, s.inputs, s.items);
/**
 * What each person paid, from what has been entered.
 * @returns also what is still missing, or too much
 */
export function resolvePayers(
  s: SplitState,
  total: number,
): { payers: Record<ID, number>; error?: string; left: number } {
  if (s.payers.length === 1) return { payers: { [s.payers[0]]: total }, left: 0 };
  const payers = Object.fromEntries(s.payers.map(p => [p, s.paid[p] ?? 0])),
    left = total - Object.values(payers).reduce((a, b) => a + b, 0);
  return { payers, left, error: left ? 'What each person paid must add up to the bill.' : undefined };
}
/** Finds or adds a person by name. */
export function PersonPicker({ exclude, onPick, label }: { exclude: ID[]; onPick: (id: ID) => void; label: string }) {
  const d = useData(),
    [q, setQ] = useState(''),
    [open, setOpen] = useState(false);
  const opts = [{ id: ME, name: 'You' }, ...d.people.filter(p => !p.archived)].filter(
    p => !exclude.includes(p.id) && p.name.toLowerCase().includes(q.trim().toLowerCase()),
  );
  const exact = [...d.people.map(p => p.name), 'You', 'Me'].some(n => n.toLowerCase() === q.trim().toLowerCase());
  const now = useRef(onPick);
  now.current = onPick; // the latest, because adding a new person takes a moment
  const pick = (id: ID) => {
    now.current(id);
    setQ('');
    setOpen(false);
  };
  const create = () => ensurePerson(q).then(pick, fail);
  return (
    <div
      className="tagbox"
      onBlur={e => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <input
        aria-label={label}
        placeholder={label}
        value={q}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={e => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onKeyDown={e => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (!q.trim()) return;
            if (opts.length) pick(opts[0].id);
            else if (!exact) void create();
          }
          if (e.key === 'Escape' && open) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
          }
        }}
      />
      {open && (opts.length > 0 || (q.trim() && !exact)) && (
        <div className="pop" onMouseDown={keepFocus}>
          {opts.map(o => (
            <button type="button" key={o.id} onClick={() => pick(o.id)}>
              {o.name}
            </button>
          ))}
          {q.trim() && !exact && (
            <button type="button" onClick={() => void create()}>
              Add “{q.trim()}”
            </button>
          )}
        </div>
      )}
    </div>
  );
}
/** The part of the form where a bill is split. */
export function SplitEditor({
  s,
  set,
  total,
  cur,
  showErrors,
}: {
  s: SplitState;
  set: (s: SplitState) => void;
  total: number;
  cur: string;
  showErrors: boolean;
}) {
  const d = useData(),
    res = resolveSplit(s, total),
    pay = resolvePayers(s, total);
  const groups = d.groups.filter(g => !g.archived || g.id === s.groupId);
  const chooseGroup = (id: ID) => {
    const g = d.groups.find(x => x.id === id);
    set({
      ...s,
      groupId: g?.id,
      people: g ? [ME, ...g.memberIds] : s.people,
      inputs: g ? {} : s.inputs,
      items: g ? [] : s.items,
    });
  };
  const remove = (p: ID) => {
    const { [p]: _, ...inputs } = s.inputs;
    set({
      ...s,
      people: s.people.filter(x => x !== p),
      inputs,
      items: s.items.map(i => ({ ...i, people: i.people.filter(x => x !== p) })),
    });
  };
  const input = (p: ID, v: number | undefined) => set({ ...s, inputs: { ...s.inputs, [p]: v ?? 0 } });
  const item = (i: number, o: Partial<SplitItem>) =>
    set({ ...s, items: s.items.map((x, k) => (k === i ? { ...x, ...o } : x)) });
  const changeMode = (mode: SplitMode) => {
    // Start from the current split, so switching modes means adjusting rather than retyping.
    let inputs: Record<ID, number> = {},
      items = s.items;
    if (mode === 'exact') inputs = computeSplit(total, s.mode, s.people, s.inputs, s.items).shares;
    if (mode === 'percent') {
      const n = s.people.length,
        each = Math.floor(10000 / n) / 100;
      inputs = Object.fromEntries(
        s.people.map((p, i) => [p, i ? each : Math.round((100 - each * (n - 1)) * 100) / 100]),
      );
    }
    if (mode === 'shares') inputs = Object.fromEntries(s.people.map(p => [p, 1]));
    if (mode === 'items' && !items.length) items = [{ name: '', amount: 0, people: [...s.people] }];
    set({ ...s, mode, inputs, items });
  };
  const bad = showErrors ? (pay.error ?? res.error) : undefined;
  return (
    <fieldset className="split">
      <legend>Split this bill</legend>
      {groups.length > 0 && (
        <label className="field">
          <span>Group</span>
          <select value={s.groupId ?? ''} onChange={e => chooseGroup(e.target.value)}>
            <option value="">No group</option>
            {groups.map(g => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="field">
        <span>Paid by</span>
        {s.payers.map(p => (
          <div className="split-row" key={p}>
            <span className="grow">{personName(d, p)}</span>
            {s.payers.length > 1 ? (
              <Amount
                aria-label={`${personName(d, p)} paid`}
                cur={cur}
                value={s.paid[p]}
                onChange={v => set({ ...s, paid: { ...s.paid, [p]: v ?? 0 } })}
              />
            ) : (
              <span className="num">{fmt(total, cur)}</span>
            )}
            {s.payers.length > 1 && (
              <button
                type="button"
                className="icon"
                aria-label={`Remove ${personName(d, p)} as payer`}
                onClick={() => set({ ...s, payers: s.payers.filter(x => x !== p) })}
              >
                <Icon n="x" size={16} />
              </button>
            )}
          </div>
        ))}
        <div className="row wrap">
          {s.people
            .filter(p => !s.payers.includes(p))
            .map(p => (
              <span key={p} className="row tight">
                <button type="button" className="chip" onClick={() => set({ ...s, payers: [p] })}>
                  {personName(d, p)} paid
                </button>
                <button
                  type="button"
                  className="chip"
                  onClick={() =>
                    set({
                      ...s,
                      payers: [...s.payers, p],
                      paid: s.payers.length === 1 ? { [s.payers[0]]: total } : s.paid,
                    })
                  }
                  aria-label={`${personName(d, p)} also paid`}
                >
                  + also paid
                </button>
              </span>
            ))}
        </div>
        {s.payers.length > 1 && pay.left !== 0 && (
          <small>
            {fmt(Math.abs(pay.left), cur)} {pay.left > 0 ? 'still to account for' : 'too much'}
          </small>
        )}
      </div>
      <div className="field">
        <span>Split between</span>
        <PersonPicker
          exclude={s.people}
          label="Add a person"
          onPick={id =>
            set({ ...s, people: [...s.people, id], inputs: s.mode === 'shares' ? { ...s.inputs, [id]: 1 } : s.inputs })
          }
        />
      </div>
      <Seg label="How to split" value={s.mode} options={MODES} onChange={changeMode} />
      <small>{HINT[s.mode]}</small>
      {s.mode === 'items' && (
        <div className="items">
          {s.items.map((it, i) => (
            <div className="item" key={i}>
              <div className="row">
                <input
                  aria-label="Item"
                  className="grow"
                  placeholder="Item"
                  value={it.name}
                  onChange={e => item(i, { name: e.target.value })}
                />
                <Amount
                  aria-label="Item amount"
                  cur={cur}
                  value={it.amount || undefined}
                  onChange={v => item(i, { amount: v ?? 0 })}
                />
                <button
                  type="button"
                  className="icon"
                  aria-label="Remove item"
                  onClick={() => set({ ...s, items: s.items.filter((_, k) => k !== i) })}
                >
                  <Icon n="x" size={16} />
                </button>
              </div>
              <div className="row wrap">
                {s.people.map(p => (
                  <button
                    type="button"
                    key={p}
                    aria-pressed={it.people.includes(p)}
                    className={it.people.includes(p) ? 'chip on' : 'chip'}
                    onClick={() =>
                      item(i, { people: it.people.includes(p) ? it.people.filter(x => x !== p) : [...it.people, p] })
                    }
                  >
                    {personName(d, p)}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <button
            type="button"
            onClick={() => set({ ...s, items: [...s.items, { name: '', amount: 0, people: [...s.people] }] })}
          >
            <Icon n="plus" size={16} /> Add item
          </button>
        </div>
      )}
      <div>
        {s.people.map(p => (
          <div className="split-row" key={p}>
            <span className="grow">{personName(d, p)}</span>
            {s.mode === 'exact' || s.mode === 'adjust' ? (
              <Amount
                aria-label={`${personName(d, p)} amount`}
                signed={s.mode === 'adjust'}
                cur={cur}
                value={s.inputs[p]}
                onChange={v => input(p, v)}
              />
            ) : (
              (s.mode === 'percent' || s.mode === 'shares') && (
                <Num
                  label={`${personName(d, p)} ${s.mode}`}
                  value={s.inputs[p]}
                  onChange={v => input(p, v)}
                  suffix={s.mode === 'percent' ? '%' : '×'}
                />
              )
            )}
            {s.mode !== 'exact' && <span className="num share">{fmt(res.shares[p] ?? 0, cur)}</span>}
            <button type="button" className="icon" aria-label={`Remove ${personName(d, p)}`} onClick={() => remove(p)}>
              <Icon n="x" size={16} />
            </button>
          </div>
        ))}
      </div>
      {res.left !== undefined && res.left !== 0 && (
        <small aria-live="polite">
          {s.mode === 'percent'
            ? `${Math.abs(res.left)}% ${res.left > 0 ? 'left' : 'too much'}`
            : s.mode === 'items'
              ? `${fmt(res.left, cur)} ${res.left > 0 ? 'of tax, tip and extras' : 'discount'} shared in proportion`
              : `${fmt(Math.abs(res.left), cur)} ${res.left > 0 ? 'left to assign' : 'too much'}`}
        </small>
      )}
      {bad && (
        <small className="err" role="alert">
          {bad}
        </small>
      )}
    </fieldset>
  );
}
/** A number field that also accepts a comma as the decimal sign. */
export function Num({
  value,
  onChange,
  label,
  suffix,
  ...rest
}: { value?: number; onChange: (v: number) => void; label: string; suffix?: string } & Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange'
>) {
  const [t, setT] = useState(value == null ? '' : String(value)),
    [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    if (Number(t.replace(',', '.')) !== value) setT(value == null ? '' : String(value));
  }
  return (
    <span className="suffix">
      <input
        {...rest}
        className="amount"
        aria-label={label}
        inputMode="decimal"
        value={t}
        onChange={e => {
          setT(e.target.value);
          const n = Number(e.target.value.replace(',', '.'));
          if (Number.isFinite(n)) {
            setLast(n);
            onChange(n);
          }
        }}
      />
      {suffix}
    </span>
  );
}
