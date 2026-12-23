/**
 * FIRE: financial independence, retire early. How much to save each month to stop working at a chosen age, and how
 * to spread it.
 *
 * Everything is in today's money, so inflation is taken off every return. One steady return would be wrong half of the
 * time: a few bad years just after stopping can empty savings that would have lasted on average. So the plan is played
 * through {@link RUNS} possible futures, with good and bad years, and has to hold in as many of them as the person asks.
 *
 * What it leaves out: inflation itself changing, crashes that take years to pass, changes in tax law.
 * @module
 */
import type { FireInput, FireStyle, HoldingKind, Plan, PlanEvent, Settings } from './types';

/** How many futures are tried. They are the same ones each time, so the answer changes only when the plan does. */
export const RUNS = 1000;
/** What money can be put in. */
export type Asset = 'shares' | 'bonds' | 'gold' | 'cash';
/** The kinds, in the order they are shown. */
export const ASSETS: readonly Asset[] = ['shares', 'bonds', 'gold', 'cash'];
/** How much a year's return usually differs from the average, in percent. Rounded from long histories. */
const SWING: Record<Asset, number> = { shares: 18, bonds: 6, gold: 16, cash: 0 };
/** Percent in each kind, adding up to 100. */
export type Mix = Record<Asset, number>;
/** The part in shares: 20 years or more before stopping, on the day, and from 10 years after. */
const SHARES: Record<FireStyle, [number, number, number]> = {
  careful: [60, 35, 30],
  balanced: [80, 50, 40],
  growth: [90, 60, 50],
};
/**
 * An example of how to spread savings: more in shares while there is time to wait out a fall, less near the end.
 * @param left years until stopping. Negative afterwards
 */
export function mixAt(style: FireStyle, left: number): Mix {
  const [far, stop, late] = SHARES[style],
    shares = Math.round(
      left >= 0 ? stop + ((far - stop) * Math.min(left, 20)) / 20 : stop + ((late - stop) * Math.min(-left, 10)) / 10,
    ),
    cash = left >= 5 ? 0 : Math.round(5 - Math.max(0, left)),
    gold = 5;
  return { shares, bonds: 100 - shares - cash - gold, gold, cash };
}
/** The mix in the kinds of the Investments page. Gold has none of its own there. */
export const asHoldings = (m: Mix): Partial<Record<HoldingKind, number>> => ({
  fund: m.shares,
  bond: m.bonds,
  other: m.gold,
  cash: m.cash,
});
/** Numbers to start from. Guesses for the long run, for the person to change: nobody knows them. */
const START = {
  INR: { inflationPct: 6, raisePct: 8, returns: { shares: 11, bonds: 7, gold: 8, cash: 5 }, taxPct: 12.5 },
  other: { inflationPct: 3, raisePct: 3, returns: { shares: 7.5, bonds: 4, gold: 4, cash: 2.5 }, taxPct: 15 },
};
/**
 * What the page starts with: what was saved before, else what is known from the retirement plan and the last months.
 * Where both plans ask the same, the retirement plan counts, so that the two pages never disagree.
 * @param month usual income and spending in a month
 */
export function fireInput(s: Settings, month: { income: number; expense: number }): Partial<FireInput> {
  const p = s.plan,
    shared = p && {
      birthYear: p.birthYear,
      stopAge: p.retireAge,
      untilAge: p.lifeExpectancy,
      inflationPct: p.inflationPct,
      events: p.events,
    };
  if (s.fire) return { ...s.fire, ...shared };
  const base = s.baseCurrency === 'INR' ? START.INR : START.other;
  return {
    stopAge: 50,
    untilAge: 90,
    ...base,
    costPct: 0.5,
    fundMonths: 6,
    style: 'balanced',
    sure: 75,
    pay: p ? Math.round((p.income * (1 - p.taxPct / 100)) / 12) : month.income || undefined,
    spend: p ? Math.round(p.expense / 12) : month.expense || undefined,
    later: p ? Math.round((p.retireExpense ?? p.expense) / 12) : undefined,
    events: [],
    ...shared,
  };
}
/** The retirement plan with what both pages ask for taken over from here. */
export const sharedWith = (p: Plan, i: FireInput): Plan => ({
  ...p,
  birthYear: i.birthYear,
  retireAge: i.stopAge,
  lifeExpectancy: i.untilAge,
  inflationPct: i.inflationPct,
  events: i.events,
});
/** The plan if everything needed is there and makes sense, else null. */
export function complete(i: Partial<FireInput>, year = new Date().getFullYear()): FireInput | null {
  const age = year - (i.birthYear ?? NaN);
  const ok =
    age >= 0 &&
    i.untilAge! <= 120 &&
    i.untilAge! > age &&
    i.stopAge! < i.untilAge! &&
    i.pay! >= 0 &&
    i.spend! >= 0 &&
    [i.inflationPct, i.raisePct, i.costPct, i.taxPct, i.fundMonths].every(x => Number.isFinite(x)) &&
    i.inflationPct! > -50 &&
    i.raisePct! > -50 &&
    i.taxPct! >= 0 &&
    i.taxPct! <= 100 &&
    ASSETS.every(a => Number.isFinite(i.returns?.[a]) && i.returns![a] > -50 && i.returns![a] <= 100);
  return ok ? ({ ...i, later: i.later ?? i.spend } as FireInput) : null;
}

/* ---------- Good and bad years ---------- */
let luck: Float64Array | undefined;
const YEARS = 121;
/** One number for each future, year and kind that swings. Around 0, mostly between -2 and 2. Always the same. */
function dice(): Float64Array {
  if (luck) return luck;
  let seed = 20261223;
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  luck = new Float64Array(RUNS * YEARS * 3);
  for (let i = 0; i < luck.length; i++) luck[i] = Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  return luck;
}

/** The year-by-year numbers that are the same in every future. */
interface Course {
  /** Years until stopping, and until the end. */
  n: number;
  years: number;
  start: number;
  /** Out of the savings each year: spending after work, less any pension, and big expenses. */
  out: number[];
  /** What saving 1 a month comes to each year, in today's money. It rises with the salary. */
  add: number[];
  odds: Odds[];
  /** What is left of a return after tax, and how prices rise in a year. */
  keep: number;
  prices: number;
}
function course(i: FireInput, start: number, stopAge: number, year: number, swings: boolean): Course {
  const age = year - i.birthYear,
    n = Math.max(0, stopAge - age),
    years = i.untilAge - age,
    raise = (1 + i.raisePct / 100) / (1 + i.inflationPct / 100),
    each = Array.from({ length: years }, (_, t) => t),
    once = (t: number) => i.events.filter((e: PlanEvent) => e.year === year + t).reduce((a, e) => a + e.amount, 0);
  return {
    n,
    years,
    start,
    out: each.map(t => {
      const pension = i.pension && age + t >= (i.pensionAge ?? stopAge) ? i.pension : 0;
      return once(t) + (t < n ? 0 : 12 * Math.max(0, i.later - pension));
    }),
    add: each.map(t => (t < n ? 12 * raise ** t : 0)),
    odds: each.map(t => odds(i, mixAt(i.style, n - t), swings)),
    keep: 1 - i.taxPct / 100,
    prices: 1 + i.inflationPct / 100,
  };
}
/** What decides a year's return, worked out once for all futures: the average, and how much each kind swings it. */
type Odds = [average: number, shares: number, bonds: number, gold: number];
function odds(i: FireInput, mix: Mix, swings: boolean): Odds {
  const part = (a: Asset) => (swings ? (mix[a] / 100) * (SWING[a] / 100) : 0);
  // What people type is growth over many years. The average of single years is higher when they swing.
  const average = ASSETS.reduce(
    (sum, a) => sum + (mix[a] / 100) * (i.returns[a] / 100) + (part(a) * SWING[a]) / 200,
    0,
  );
  return [average - i.costPct / 100, part('shares'), part('bonds'), part('gold')];
}
/** The return of one year after costs, tax and inflation, as a factor such as 1.03. */
function factor(c: Course, run: number, t: number): number {
  const z = dice(),
    at = (run * YEARS + t) * 3,
    o = c.odds[t];
  let r = o[0] + o[1] * z[at] + o[2] * z[at + 1] + o[3] * z[at + 2];
  if (r > 0) r *= c.keep;
  return Math.max(0.02, 1 + r) / c.prices;
}
/**
 * What each future asks for. Savings follow from the start and from what is added, and both only ever add up. So the
 * amount that is just enough can be worked out directly, without trying.
 * @returns the least to save each month, and the least to have on the day of stopping
 */
function needs(c: Course, swings: boolean): { monthly: Float64Array; enough: Float64Array } {
  const runs = swings ? RUNS : 1,
    monthly = new Float64Array(runs),
    enough = new Float64Array(runs);
  for (let run = 0; run < runs; run++) {
    let have = c.start, // with nothing added
      added = 0, // what saving 1 a month has become
      spent = 0, // since stopping, starting from nothing
      grown = 1; // what 1 on the day of stopping has become
    for (let t = 0; t < c.years; t++) {
      const f = factor(c, run, t),
        half = Math.sqrt(f); // money comes and goes through the year
      have = have * f - c.out[t] * half;
      added = added * f + c.add[t] * half;
      if (t >= c.n) {
        spent = spent * f - c.out[t] * half;
        grown *= f;
        enough[run] = Math.max(enough[run], -spent / grown);
      }
      // Someone who starts with debts pays them off on the way.
      if (have < 0 && (t >= c.n || c.start >= 0))
        monthly[run] = Math.max(monthly[run], added > 0 ? -have / added : Infinity);
    }
  }
  return { monthly: monthly.sort(), enough: enough.sort() };
}
/** The value that this many percent of the futures stay within. */
const within = (sorted: Float64Array, sure: number) =>
  sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((sorted.length * sure) / 100) - 1))];

/** The answer. Amounts are in today's money unless they say otherwise. */
export interface FireResult {
  age: number;
  /** Years until stopping. */
  years: number;
  /** To save each month now, and to raise with the salary. Infinity when no amount is enough. */
  monthly: number;
  /** What is left of the pay each month now. */
  free: number;
  /** In how many of 100 futures the money lasts, when everything left is saved, and when nothing is. */
  chance: number;
  chanceWithNothing: number;
  /** To have on the day of stopping. */
  enough: number;
  /** The same in the money of that year. */
  enoughThen: number;
  /** Savings that count: without the part kept for emergencies. */
  start: number;
  /** Kept for emergencies, and how much of it is still missing. */
  fund: number;
  fundMissing: number;
  /** The youngest age at which stopping works when everything left is saved. Undefined when none does. */
  earliest?: number;
  /** What it takes to stop at other ages. */
  others: { age: number; monthly: number }[];
  /** Savings at each age when the monthly amount is saved: the middle future, and one that only 1 in 10 are worse than. */
  path: { age: number; middle: number; poor: number }[];
}
/**
 * Works out the plan.
 * @param savings all savings today
 * @param swings false for a world where every year is average. For tests, and to see how much luck matters
 */
export function fire(i: FireInput, savings: number, year = new Date().getFullYear(), swings = true): FireResult {
  const age = year - i.birthYear,
    fund = Math.round(i.fundMonths * i.spend),
    start = savings > 0 ? Math.max(0, savings - fund) : savings,
    at = (stop: number) => {
      const c = course(i, start, stop, year, swings);
      return { c, ...needs(c, swings) };
    },
    chance = (sorted: Float64Array, amount: number) =>
      Math.round((sorted.filter(x => x <= amount + 0.5).length / sorted.length) * 100),
    main = at(i.stopAge),
    monthly = Math.ceil(within(main.monthly, i.sure)),
    enough = Math.round(within(main.enough, i.sure)),
    free = i.pay - i.spend;
  // Working longer never asks for more, so halving finds the age.
  const works = (stop: number) => within(at(stop).monthly, i.sure) <= Math.max(0, free) + 0.5;
  let lo = age,
    hi = i.untilAge - 1;
  const possible = works(hi);
  while (possible && lo < hi) {
    const mid = (lo + hi) >> 1;
    if (works(mid)) hi = mid;
    else lo = mid + 1;
  }
  const path: FireResult['path'] = [{ age, middle: start, poor: start }],
    save = Number.isFinite(monthly) ? monthly : Math.max(0, free),
    values = new Float64Array(main.monthly.length).fill(start);
  for (let t = 0; t < main.c.years; t++) {
    for (let run = 0; run < values.length; run++) {
      const f = factor(main.c, run, t),
        v = values[run];
      // Empty stays empty.
      if (t < main.c.n || v > 0) values[run] = v * f + (save * main.c.add[t] - main.c.out[t]) * Math.sqrt(f);
    }
    const s = values.slice().sort();
    path.push({
      age: age + t + 1,
      middle: Math.max(0, Math.round(within(s, 50))),
      poor: Math.max(0, Math.round(within(s, 10))),
    });
  }
  return {
    age,
    years: main.c.n,
    monthly,
    free,
    chance: chance(main.monthly, Math.max(0, free)),
    chanceWithNothing: chance(main.monthly, 0),
    enough,
    enoughThen: Math.round(enough * (1 + i.inflationPct / 100) ** main.c.n),
    start,
    fund,
    fundMissing: Math.max(0, fund - Math.max(0, savings)),
    earliest: possible ? lo : undefined,
    others: [-10, -5, 5, 10]
      .map(x => i.stopAge + x)
      .filter(a => a > age && a < i.untilAge)
      .map(a => ({ age: a, monthly: Math.ceil(within(at(a).monthly, i.sure)) })),
    path,
  };
}
