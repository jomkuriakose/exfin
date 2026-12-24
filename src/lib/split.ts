/**
 * Splits a bill so that the parts always add up to it, and works out who should pay whom.
 * @module
 */
import type { ID, SplitItem, SplitMode } from './types';

/** Split an integer total by weights so the parts add up to it exactly (largest remainder). */
export function distribute(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!weights.length || sum <= 0) return weights.map(() => 0);
  const sign = total < 0 ? -1 : 1,
    abs = Math.abs(total);
  const raw = weights.map(w => (abs * w) / sum),
    out = raw.map(Math.floor);
  let left = abs - out.reduce((a, b) => a + b, 0);
  const order = raw
    .map((r, i) => [r - out[i], i] as const)
    .filter(([, i]) => weights[i] > 0)
    .sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; left > 0; k++, left--) out[order[k % order.length][1]]++;
  return out.map(v => v * sign || 0);
}
/**
 * Gives everyone without a typed value a part of what the typed ones leave, so that all of it is shared out.
 * A typed value is never changed, also when they add up to too much: the others then get 0.
 * @param total whole number to share out
 * @param weights how the rest is divided, such as the amounts from before. Equally when there are none.
 */
export function fillRest(
  total: number,
  people: ID[],
  typed: Record<ID, number | undefined>,
  weights: Record<ID, number> = {},
): Record<ID, number> {
  const free = people.filter(p => !(p in typed)),
    rest = total - people.reduce((a, p) => a + (typed[p] ?? 0), 0),
    w = free.map(p => Math.max(0, weights[p] || 0)),
    parts = distribute(Math.max(0, rest), w.some(x => x > 0) ? w : free.map(() => 1));
  return Object.fromEntries(people.map(p => [p, p in typed ? (typed[p] ?? 0) : parts[free.indexOf(p)]]));
}
/** Each person's share, and what is wrong with the entries, if anything. */
export interface SplitResult {
  shares: Record<ID, number>;
  error?: string;
  /** minor units or percent still to assign */ left?: number;
}

/**
 * inputs meaning by mode: exact = minor units; percent = percent; shares = weight; adjust = +/- minor units.
 */
export function computeSplit(
  total: number,
  mode: SplitMode,
  people: ID[],
  inputs: Record<ID, number> = {},
  items: SplitItem[] = [],
): SplitResult {
  const val = (p: ID) => inputs[p] || 0;
  const zip = (parts: number[]) => Object.fromEntries(people.map((p, i) => [p, parts[i]]));
  const none = zip(people.map(() => 0));
  if (!people.length) return { shares: {}, error: 'Choose at least one person.' };
  if (mode === 'equal')
    return {
      shares: zip(
        distribute(
          total,
          people.map(() => 1),
        ),
      ),
    };
  if (mode !== 'adjust' && mode !== 'items' && people.some(p => val(p) < 0))
    return { shares: none, error: 'Shares can’t be negative.' };
  if (mode === 'exact') {
    const left = total - people.reduce((a, p) => a + val(p), 0);
    return {
      shares: zip(people.map(val)),
      left,
      error: left
        ? left > 0
          ? 'Some of the bill is not assigned yet.'
          : 'The shares add up to more than the bill.'
        : undefined,
    };
  }
  if (mode === 'percent') {
    const left = Math.round((100 - people.reduce((a, p) => a + val(p), 0)) * 1000) / 1000;
    if (left)
      return {
        shares: zip(people.map(p => Math.round((total * val(p)) / 100))),
        left,
        error: 'Percentages must add up to 100.',
      };
    return { shares: zip(distribute(total, people.map(val))), left: 0 };
  }
  if (mode === 'shares') {
    if (!people.some(p => val(p) > 0)) return { shares: none, error: 'Give at least one person a share.' };
    return { shares: zip(distribute(total, people.map(val))) };
  }
  if (mode === 'adjust') {
    const rest = total - people.reduce((a, p) => a + val(p), 0);
    const parts = distribute(
      rest,
      people.map(() => 1),
    ).map((v, i) => v + val(people[i]));
    return {
      shares: zip(parts),
      error: parts.some(v => v < 0) ? 'An adjustment makes someone’s share negative.' : undefined,
    };
  }
  const used = items.filter(i => i.amount);
  if (!used.length) return { shares: none, error: 'Add the items on the bill.' };
  const sub: Record<ID, number> = { ...none };
  for (const it of used) {
    const who = it.people.filter(p => people.includes(p));
    if (!who.length) return { shares: none, error: `Choose who had “${it.name || 'this item'}”.` };
    distribute(
      it.amount,
      who.map(() => 1),
    ).forEach((v, i) => {
      sub[who[i]] += v;
    });
  }
  // Whatever is left after the items is tax, tip or a discount: shared in proportion to what each had.
  const left = total - used.reduce((a, i) => a + i.amount, 0);
  if (people.some(p => sub[p] < 0) || !people.some(p => sub[p] > 0))
    return { shares: none, error: 'Item amounts must be positive.' };
  const extra = distribute(
    left,
    people.map(p => sub[p]),
  );
  return { shares: zip(people.map((p, i) => sub[p] + extra[i])), left };
}

/** Fewest-hops settlement plan: largest debtor pays largest creditor until everyone is even. Ties go by ID, so everyone gets the same plan. */
export function simplify(net: Record<ID, number>): { from: ID; to: ID; amount: number }[] {
  const biggest = (a: { id: ID; v: number }, b: { id: ID; v: number }) => b.v - a.v || (a.id < b.id ? -1 : 1);
  const pos = Object.entries(net)
    .filter(([, v]) => v > 0)
    .map(([id, v]) => ({ id, v }));
  const neg = Object.entries(net)
    .filter(([, v]) => v < 0)
    .map(([id, v]) => ({ id, v: -v }));
  const out: { from: ID; to: ID; amount: number }[] = [];
  while (pos.length && neg.length) {
    pos.sort(biggest);
    neg.sort(biggest);
    const amount = Math.min(pos[0].v, neg[0].v);
    out.push({ from: neg[0].id, to: pos[0].id, amount });
    if (!(pos[0].v -= amount)) pos.shift();
    if (!(neg[0].v -= amount)) neg.shift();
  }
  return out;
}
