/**
 * Choosing who paid and who owes what.
 * @module
 */
import { ensurePerson } from '../data/actions';
import { useRef, useState } from 'react';
import { ME, type Group, type ID, type SplitItem, type SplitMode } from '../lib/types';
import { computeSplit, distribute, fillRest, type SplitResult } from '../lib/split';
import { fmt, rescale } from '../lib/money';
import { Amount, fail, Icon, keepFocus, personName, Seg, useData } from './common';

/** What has been entered so far. It may not add up yet. */
export interface SplitState {
  groupId?: ID;
  people: ID[];
  mode: SplitMode;
  inputs: Record<ID, number>;
  /**
   * For Amounts and Percent: the shares typed since this way was chosen. The others follow from them, in proportion to
   * `inputs`. Undefined value: the box was emptied a moment ago. Missing altogether: a saved bill nobody has touched.
   */
  typed?: Record<ID, number | undefined>;
  items: SplitItem[];
  /** One payer pays everything. Of several, the first without an amount of their own pays what the others leave. */
  payers: ID[];
  /** The amounts that were typed. Undefined: the box was emptied a moment ago. */
  paid: Record<ID, number | undefined>;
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
  exact: 'Type what someone owes. The rest is shared by those you have not typed an amount for.',
  percent: 'Type someone’s percentage. The rest is shared by those you have not typed one for.',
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
    paid: Object.fromEntries(Object.entries(s.paid).map(([k, v]) => [k, rescale(v, from, to)])),
    // With `typed`, the inputs are only proportions, which rounding would spoil.
    inputs: (s.mode === 'exact' && !s.typed) || s.mode === 'adjust' ? each(s.inputs) : s.inputs,
    typed:
      s.mode === 'exact' && s.typed
        ? Object.fromEntries(Object.entries(s.typed).map(([k, v]) => [k, rescale(v, from, to)]))
        : s.typed,
    items: s.items.map(i => ({ ...i, amount: rescale(i.amount, from, to) })),
  };
};
/** What stands beside each person: typed, or filled in from what the typed ones leave. */
export function splitInputs(s: SplitState, total: number): Record<ID, number> {
  if (!s.typed) return s.inputs;
  if (s.mode === 'exact') return fillRest(total, s.people, s.typed, s.inputs);
  if (s.mode !== 'percent') return s.inputs;
  // In thousandths only when someone typed those: 33.33 reads better than 33.333.
  const typed = Object.entries(s.typed),
    unit = typed.some(([, v]) => v && Math.abs(v * 100 - Math.round(v * 100)) > 1e-6) ? 1000 : 100,
    whole = fillRest(
      100 * unit,
      s.people,
      Object.fromEntries(typed.map(([p, v]) => [p, v && Math.round(v * unit)])),
      s.inputs,
    );
  return Object.fromEntries(s.people.map(p => [p, s.typed![p] ?? whole[p] / unit]));
}
/** Each person's share from what has been entered. */
export const resolveSplit = (s: SplitState, total: number): SplitResult =>
  computeSplit(total, s.mode, s.people, splitInputs(s, total), s.items);
/**
 * What each person paid, from what has been entered.
 * @returns also what is still missing, or too much
 */
export function resolvePayers(
  s: SplitState,
  total: number,
): { payers: Record<ID, number>; error?: string; left: number } {
  if (s.payers.length === 1) return { payers: { [s.payers[0]]: total }, left: 0 };
  const typed = s.payers.reduce((a, p) => a + (s.paid[p] ?? 0), 0),
    rest = s.payers.find(p => !(p in s.paid)),
    payers = Object.fromEntries(
      s.payers.map(p => [p, p === rest ? Math.max(0, total - typed) : (s.paid[p] ?? 0)] as const),
    ),
    left = total - Object.values(payers).reduce((a, b) => a + b, 0);
  return {
    payers,
    left,
    error: left
      ? 'What each person paid must add up to the bill.'
      : Object.values(payers).some(v => !v)
        ? 'Enter what each person paid.'
        : undefined,
  };
}
/**
 * Finds or adds a person by name. With `groups`, a group can be chosen too, for everyone in it at once.
 */
export function PersonPicker({
  exclude,
  onPick,
  label,
  groups = [],
  onGroup,
}: {
  exclude: ID[];
  onPick: (id: ID) => void;
  label: string;
  groups?: Group[];
  onGroup?: (g: Group) => void;
}) {
  const d = useData(),
    [q, setQ] = useState(''),
    [open, setOpen] = useState(false);
  const opts = [{ id: ME, name: 'You' }, ...d.people.filter(p => !p.archived)].filter(
    p => !exclude.includes(p.id) && p.name.toLowerCase().includes(q.trim().toLowerCase()),
  );
  // A group whose people are all there already has nothing to add.
  const teams = groups.filter(
    g => g.memberIds.some(p => !exclude.includes(p)) && g.name.toLowerCase().includes(q.trim().toLowerCase()),
  );
  const exact = [...d.people.map(p => p.name), ...groups.map(g => g.name), 'You', 'Me'].some(
    n => n.toLowerCase() === q.trim().toLowerCase(),
  );
  const now = useRef(onPick);
  now.current = onPick; // the latest, because adding a new person takes a moment
  const pick = (id: ID) => {
    now.current(id);
    setQ('');
    setOpen(false);
  };
  const pickTeam = (g: Group) => {
    onGroup?.(g);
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
            const named = teams.find(g => g.name.toLowerCase() === q.trim().toLowerCase());
            if (named) pickTeam(named);
            else if (opts.length) pick(opts[0].id);
            else if (teams.length) pickTeam(teams[0]);
            else if (!exact) void create();
          }
          if (e.key === 'Escape' && open) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
          }
        }}
      />
      {open && (opts.length > 0 || teams.length > 0 || (q.trim() && !exact)) && (
        <div className="pop" onMouseDown={keepFocus}>
          {opts.map(o => (
            <button type="button" key={o.id} onClick={() => pick(o.id)}>
              {o.name}
            </button>
          ))}
          {teams.map(g => (
            <button type="button" key={g.id} onClick={() => pickTeam(g)}>
              Everyone in {g.name}
              <small>{g.memberIds.map(p => personName(d, p)).join(', ')}</small>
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
    inputs = splitInputs(s, total),
    fills = s.mode === 'exact' || s.mode === 'percent',
    pay = resolvePayers(s, total);
  const groups = d.groups.filter(g => !g.archived || g.id === s.groupId);
  const chooseGroup = (id: ID) => {
    const g = d.groups.find(x => x.id === id);
    set({
      ...s,
      groupId: g?.id,
      people: g ? [ME, ...g.memberIds] : s.people,
      inputs: g ? {} : s.inputs,
      typed: g ? {} : s.typed,
      items: g ? [] : s.items,
    });
  };
  const remove = (p: ID) => {
    const { [p]: _, ...inputs } = s.inputs,
      { [p]: __, ...typed } = s.typed ?? {};
    set({
      ...s,
      typed: s.typed && typed,
      people: s.people.filter(x => x !== p),
      inputs,
      items: s.items.map(i => ({ ...i, people: i.people.filter(x => x !== p) })),
    });
  };
  const alsoPaid = (p: ID) => set({ ...s, payers: [...s.payers, p], paid: s.payers.length > 1 ? s.paid : {} });
  const input = (p: ID, v: number | undefined) =>
    set(fills ? { ...s, typed: { ...s.typed, [p]: v } } : { ...s, inputs: { ...s.inputs, [p]: v ?? 0 } });
  /** A box left empty is filled in again. */
  const leave = (p: ID, text: string) => {
    if (!fills || text.trim() || !s.typed || !(p in s.typed)) return;
    const { [p]: _, ...typed } = s.typed;
    set({ ...s, typed });
  };
  const add = (id: ID) => {
    const inputs = { ...s.inputs },
      had = s.people.map(p => inputs[p] || 0);
    if (s.mode === 'shares') inputs[id] = 1;
    // Someone new gets as much of the rest as the others do on average.
    else if (fills && s.typed) inputs[id] = had.reduce((a, b) => a + b, 0) / (had.length || 1);
    set({ ...s, people: [...s.people, id], inputs });
  };
  const item = (i: number, o: Partial<SplitItem>) =>
    set({ ...s, items: s.items.map((x, k) => (k === i ? { ...x, ...o } : x)) });
  const changeMode = (mode: SplitMode) => {
    if (mode === s.mode) return;
    // Start from the current split, so switching modes means adjusting rather than retyping.
    let inputs: Record<ID, number> = {},
      items = s.items;
    // From an equal split nothing is needed: without proportions, everyone gets the same.
    if (mode === 'exact' && s.mode !== 'equal')
      inputs = s.mode === 'shares' || s.mode === 'percent' ? splitInputs(s, total) : res.shares;
    if (mode === 'shares') inputs = Object.fromEntries(s.people.map(p => [p, 1]));
    if (mode === 'items' && !items.length) items = [{ name: '', amount: 0, people: [...s.people] }];
    set({ ...s, mode, inputs, items, typed: {} });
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
                value={p in s.paid ? s.paid[p] : pay.payers[p] || undefined}
                placeholder="0"
                onChange={v => set({ ...s, paid: { ...s.paid, [p]: v } })}
                onBlur={() => {
                  if (!(p in s.paid) || s.paid[p] !== undefined) return;
                  const { [p]: _, ...paid } = s.paid;
                  set({ ...s, paid });
                }}
              />
            ) : (
              <span className="num">{fmt(total, cur)}</span>
            )}
            {s.payers.length > 1 && (
              <button
                type="button"
                className="icon"
                aria-label={`Remove ${personName(d, p)} as payer`}
                onClick={() => {
                  const { [p]: _, ...paid } = s.paid;
                  set({ ...s, payers: s.payers.filter(x => x !== p), paid });
                }}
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
                <button type="button" className="chip" onClick={() => set({ ...s, payers: [p], paid: {} })}>
                  {personName(d, p)} paid
                </button>
                <button
                  type="button"
                  className="chip"
                  onClick={() => alsoPaid(p)}
                  aria-label={`${personName(d, p)} also paid`}
                >
                  + also paid
                </button>
              </span>
            ))}
        </div>
        {s.payers.length > 1 && (
          <div className="row wrap">
            <button
              type="button"
              className="link"
              onClick={() => {
                const parts = distribute(
                  total,
                  s.payers.map(() => 1),
                );
                set({ ...s, paid: Object.fromEntries(s.payers.map((p, i) => [p, parts[i]])) });
              }}
            >
              Everyone paid the same
            </button>
          </div>
        )}
        <details className="also">
          <summary>Someone outside the split paid</summary>
          <PersonPicker exclude={[...s.payers, ...s.people]} label="Add who paid" onPick={alsoPaid} />
        </details>
        {s.payers.length > 1 && pay.left !== 0 && (
          <small>
            {fmt(Math.abs(pay.left), cur)} {pay.left > 0 ? 'still to account for' : 'too much'}
          </small>
        )}
      </div>
      <div className="field">
        <span>Split between</span>
        <PersonPicker exclude={s.people} label="Add a person" onPick={add} />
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
                value={fills && s.typed && p in s.typed ? s.typed[p] : inputs[p]}
                onChange={v => input(p, v)}
                onBlur={e => leave(p, e.target.value)}
              />
            ) : (
              (s.mode === 'percent' || s.mode === 'shares') && (
                <Num
                  label={`${personName(d, p)} ${s.mode}`}
                  value={inputs[p]}
                  onChange={v => input(p, v)}
                  onBlur={e => leave(p, e.target.value)}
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
