/**
 * Records for GST, India's goods and services tax. Amounts in ExFin include the tax, as on a bill. This keeps the
 * figures together for a return; it does not file one, and does not know which purchases the law lets you claim.
 * @module
 */
import { toBase } from './ledger';
import type { Range } from './dates';
import type { Data, Tx } from './types';

/** What a transaction can carry about GST. */
export interface Gst {
  /** In percent. */
  rate: number;
  /** Between two states: one tax, IGST, in place of CGST and SGST in halves. */
  inter?: boolean;
  /** For purchases: to be set against the tax on sales (input tax credit). */
  claim?: boolean;
  /** The other side's GST number. */
  gstin?: string;
  invoice?: string;
}
/** Rates offered while typing. Any other can be typed. */
export const RATES = [0, 3, 5, 12, 18, 28, 40];
/** Kinds of transaction that can carry GST. */
export const canGst = (t: Tx['type']) => t === 'expense' || t === 'income' || t === 'refund';
/** The tax inside an amount. */
export const taxIn = (amount: number, rate: number) => Math.round((amount * rate) / (100 + rate));
/** The tax in halves for the state and the country. The two always add up. */
export const halves = (tax: number): [number, number] => [Math.floor(tax / 2), tax - Math.floor(tax / 2)];

const SIGNS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
/** Whether a GST number is written correctly, its check letter included. It may still belong to nobody. */
export function goodGstin(s: string): boolean {
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(s)) return false;
  const sum = [...s.slice(0, 14)].reduce((a, c, i) => {
    const n = SIGNS.indexOf(c) * (i % 2 ? 2 : 1);
    return a + Math.floor(n / 36) + (n % 36);
  }, 0);
  return s[14] === SIGNS[(36 - (sum % 36)) % 36];
}
/** One transaction in the GST list, in the main currency. Money given back counts as negative. */
export interface GstLine {
  tx: Tx;
  /** Tax you took from customers, or tax you paid. */
  side: 'sale' | 'purchase';
  taxable: number;
  tax: number;
  cgst: number;
  sgst: number;
  igst: number;
}
/** All transactions with GST in a period, oldest first. */
export const gstLines = (d: Data, r: Range): GstLine[] =>
  d.transactions
    .filter(t => t.gst && canGst(t.type) && t.date >= r.from && t.date <= r.to)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt)
    .map(tx => {
      const all = toBase(tx.amount, tx.currency, d.settings) * (tx.type === 'refund' ? -1 : 1),
        tax = taxIn(all, tx.gst!.rate),
        [cgst, sgst] = tx.gst!.inter ? [0, 0] : halves(tax);
      return {
        tx,
        side: tx.type === 'income' ? 'sale' : 'purchase',
        taxable: all - tax,
        tax,
        cgst,
        sgst,
        igst: tx.gst!.inter ? tax : 0,
      };
    });
/** Totals for a period. `due`: tax on sales less what is claimed on purchases. Negative: more was paid than taken. */
export function gstTotals(lines: GstLine[]) {
  const sum = (l: GstLine[], k: 'taxable' | 'tax' | 'cgst' | 'sgst' | 'igst') => l.reduce((a, x) => a + x[k], 0),
    side = (l: GstLine[]) => ({
      taxable: sum(l, 'taxable'),
      tax: sum(l, 'tax'),
      cgst: sum(l, 'cgst'),
      sgst: sum(l, 'sgst'),
      igst: sum(l, 'igst'),
      rates: [...new Set(l.map(x => x.tx.gst!.rate))]
        .sort((a, b) => a - b)
        .map(rate => {
          const of = l.filter(x => x.tx.gst!.rate === rate);
          return { rate, taxable: sum(of, 'taxable'), tax: sum(of, 'tax') };
        }),
    });
  const sales = side(lines.filter(x => x.side === 'sale')),
    claimed = side(lines.filter(x => x.side === 'purchase' && x.tx.gst!.claim)),
    other = side(lines.filter(x => x.side === 'purchase' && !x.tx.gst!.claim));
  return { sales, claimed, other, due: sales.tax - claimed.tax };
}
/**
 * A month, a quarter, or a financial year from April to March.
 * @param off how many periods later, or earlier if negative
 */
export function gstPeriod(kind: 'month' | 'quarter' | 'year', date: string, off = 0): Range {
  const [y, m] = date.split('-').map(Number),
    length = { month: 1, quarter: 3, year: 12 }[kind],
    sinceApril = (m + 8) % 12, // April is 0
    first = y * 12 + (m - 1) - (sinceApril % length) + off * length,
    day = (n: number, d: number) => {
      const x = new Date(Date.UTC(Math.floor(n / 12), n % 12, d));
      return x.toISOString().slice(0, 10);
    };
  return { from: day(first, 1), to: day(first + length, 0) };
}
