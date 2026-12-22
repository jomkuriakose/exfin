/**
 * FIRE: financial independence, retire early. How much would be enough to live from, and when that could be reached.
 * Everything in today's money.
 * @module
 */
import type { Plan } from './types';

/** The part of the savings to live from each year, unless the person chooses another. In percent. */
export const WITHDRAW = 4;
/** One way of living after work, with what it takes. */
export interface Fire {
  /** Enough to live from: yearly spending divided by the part that may be used each year. */
  target: number;
  /** The age at which savings reach it. Undefined when they don't within the plan. */
  age?: number;
}
/** The whole picture. */
export interface FirePlan extends Fire {
  /** How far the savings are, 1 is there. */
  progress: number;
  /** What is saved each year now. Negative: more is spent than earned. */
  saving: number;
  /** With this much today and nothing added, the savings would reach the target at the planned age. */
  coast: number;
  lean: Fire;
  fat: Fire;
  /** The age if a tenth of the income after tax were saved on top. */
  faster?: number;
}
/** Growth after inflation, as a part of one. */
const real = (p: Plan) => (1 + p.returnPct / 100) / (1 + p.inflationPct / 100) - 1;
function reach(p: Plan, savings: number, target: number, saving: number, year: number): number | undefined {
  let v = savings;
  for (let age = year - p.birthYear, y = year; age <= p.lifeExpectancy; age++, y++) {
    if (v >= target) return age;
    v = v * (1 + (v > 0 ? real(p) : 0)) + saving - p.events.filter(e => e.year === y).reduce((a, e) => a + e.amount, 0);
  }
}
/**
 * Works out the target and the ages from the plan.
 * @param p the retirement plan
 * @param savings what there is now
 * @param year this year
 */
export function fire(p: Plan, savings: number, year = new Date().getFullYear()): FirePlan {
  const net = p.income * (1 - p.taxPct / 100),
    saving = Math.round(net - p.expense),
    part = (p.withdrawPct ?? WITHDRAW) / 100,
    way = (share: number): Fire => {
      const target = Math.round((p.retireExpense * share) / part);
      return { target, age: reach(p, savings, target, saving, year) };
    },
    full = way(1),
    left = Math.max(0, p.retireAge - (year - p.birthYear));
  return {
    ...full,
    progress: full.target > 0 ? Math.max(0, savings) / full.target : 1,
    saving,
    coast: Math.round(full.target / (1 + real(p)) ** left),
    lean: way(0.7),
    fat: way(1.5),
    faster: reach(p, savings, full.target, saving + net / 10, year),
  };
}
