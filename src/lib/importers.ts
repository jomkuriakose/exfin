/**
 * Reads bank statements (CSV, OFX, QFX, QIF) and writes CSV. Works on text only: files are read by the import page.
 * @module
 */
import { accountDelta } from './ledger';
import { parseAmount } from './money';
import type { Tx } from './types';
import { iso } from './dates';

/** One line of a statement. The amount is in the currency's smallest unit; negative is money out. */
export interface Row {
  date: string;
  amount: number;
  description: string;
  memo?: string;
  category?: string;
  ref?: string;
}
/** Splits CSV into cells. Finds the separator itself, and understands quotes with separators and line breaks inside. */
export function parseCSV(text: string): string[][] {
  text = text.replace(/^﻿/, '');
  const head = text.split('\n').slice(0, 5).join('\n');
  const delim = [',', ';', '\t', '|'].map(c => [c, head.split(c).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [],
    cell = '',
    q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += c;
    } else if (c === '"' && !cell.trim()) {
      q = true;
      cell = '';
    } else if (c === delim) {
      row.push(cell.trim());
      cell = '';
    } else if (c === '\n') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else if (c !== '\r') cell += c;
  }
  if (cell || row.length) {
    row.push(cell.trim());
    rows.push(row);
  }
  return rows.filter(r => r.some(Boolean));
}
/** Whether 03/04 is the third of April or the fourth of March. */
export type DateOrder = 'dmy' | 'mdy';
const MON = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const build = (y: number, m: number, d: number) => {
  if (y < 100) y += 2000;
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? iso(dt) : '';
};
/**
 * Reads a date in any usual form.
 * @param s the text from the statement
 * @param order which comes first when only the numbers are given
 * @returns the day, or empty if it is not a real date
 */
export function parseDate(s: string, order: DateOrder): string {
  s = s.trim();
  let m = s.match(/^(\d{4})[-/.]?(\d{2})[-/.]?(\d{2})(?!\d{3,}$)/);
  if (m) return build(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[\s\-/.]*([A-Za-z]{3})[a-z]*[\s\-/.,]*(\d{2,4})/);
  if (m) return build(+m[3], MON.indexOf(m[2].toLowerCase()) + 1, +m[1]);
  m = s.match(/^([A-Za-z]{3})[a-z]*\s+(\d{1,2}),?\s+(\d{4})/);
  if (m) return build(+m[3], MON.indexOf(m[1].toLowerCase()) + 1, +m[2]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.' ]+(\d{2,4})/);
  if (m) return order === 'dmy' ? build(+m[3], +m[2], +m[1]) : build(+m[3], +m[1], +m[2]);
  return '';
}
/** 'dmy' / 'mdy' when the values prove it, otherwise null (ask the user). */
export function detectOrder(values: string[]): DateOrder | null {
  for (const v of values) {
    const m = v.trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.' ]/);
    if (m) {
      if (+m[1] > 12) return 'dmy';
      if (+m[2] > 12) return 'mdy';
    }
  }
  return null;
}
/** Which column holds what. -1 means there is none. */
export interface Mapping {
  date: number;
  description: number;
  amount: number;
  debit: number;
  credit: number;
  memo: number;
  category: number;
}
/**
 * Guesses the columns from their names.
 * @param h the first row
 * @returns the guess, which the person can change
 */
export function guessMapping(h: string[]): Mapping {
  const find = (...res: RegExp[]) => {
    for (const r of res) {
      const i = h.findIndex(x => r.test(x));
      if (i >= 0) return i;
    }
    return -1;
  };
  const debit = find(/debit|withdraw|paid out|money out/i),
    credit = find(/credit(?! card)|deposit|paid in|money in/i);
  return {
    date: find(/^(transaction |posting |value )?date/i, /date|datum|fecha|^data/i),
    description: find(
      /descr|narrat|payee|merchant|particular|details/i,
      /beschreib|verwendung|omschrijv|libell|concept|causale/i,
      /name|reference/i,
    ),
    amount: debit >= 0 && credit >= 0 ? -1 : find(/^amount/i, /amount|value$|betrag|bedrag|montant|import[eo]/i),
    debit,
    credit,
    memo: find(/memo|note/i),
    category: find(/categor|tag/i),
  };
}
/**
 * Turns rows of a CSV file into statement lines.
 * @param flip for banks that show money out as positive
 * @returns the lines, and how many could not be read
 */
export function mapRows(
  rows: string[][],
  m: Mapping,
  order: DateOrder,
  currency: string,
  flip: boolean,
): { rows: Row[]; skipped: number } {
  const out: Row[] = [];
  let skipped = 0;
  for (const r of rows) {
    const date = parseDate(r[m.date] ?? '', order);
    const num = (i: number) => {
      const n = i >= 0 ? parseAmount(r[i] ?? '', currency) : NaN;
      return Number.isNaN(n) ? 0 : n;
    };
    let amount = m.amount >= 0 ? num(m.amount) : Math.abs(num(m.credit)) - Math.abs(num(m.debit));
    if (flip) amount = -amount;
    if (!date || !amount) {
      skipped++;
      continue;
    }
    out.push({
      date,
      amount,
      description: r[m.description] ?? '',
      memo: r[m.memo] || undefined,
      category: r[m.category] || undefined,
    });
  }
  return { rows: out, skipped };
}
const unescape = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, '&');
/** Reads OFX and QFX, the format banks offer for accounting programs. */
export function parseOFX(text: string, currency: string): Row[] {
  return text
    .split(/<STMTTRN>/i)
    .slice(1)
    .flatMap(b => {
      const get = (t: string) => unescape(b.match(new RegExp(`<${t}>([^<\\r\\n]*)`, 'i'))?.[1].trim() ?? '');
      const date = parseDate(get('DTPOSTED').slice(0, 8), 'mdy'),
        amount = parseAmount(get('TRNAMT'), currency);
      return date && amount
        ? [
            {
              date,
              amount,
              description: get('NAME') || get('PAYEE') || get('MEMO'),
              memo: get('MEMO') || undefined,
              ref: get('FITID') || undefined,
            },
          ]
        : [];
    });
}
/** Reads QIF, an older format. */
export function parseQIF(text: string, currency: string, order: DateOrder): Row[] {
  return text.split(/^\^/m).flatMap(b => {
    const get = (c: string) =>
      b
        .split(/\r?\n/)
        .find(l => l.startsWith(c) && !l.startsWith('!'))
        ?.slice(1)
        .trim() ?? '';
    const date = parseDate(get('D').replace(/\s+/g, ''), order),
      amount = parseAmount(get('T') || get('U'), currency);
    return date && amount
      ? [
          {
            date,
            amount,
            description: get('P') || get('M'),
            memo: get('M') || undefined,
            category: get('L').replace(/^\[.*\]$/, '') || undefined,
          },
        ]
      : [];
  });
}
/** Stable keys so re-importing an overlapping statement skips what is already there. */
export function importKeys(rows: Row[], accountId: string): string[] {
  const seen: Record<string, number> = {};
  return rows.map(r => {
    const k = `${accountId}|${r.ref ? `id:${r.ref}` : `${r.date}|${r.amount}|${r.description.toLowerCase()}`}`;
    seen[k] = (seen[k] ?? 0) + 1;
    return `${k}#${seen[k]}`;
  });
}
/**
 * Rows that are in a joint account already, because someone else imported or typed them: the same day and the same
 * amount. One such transaction stands for one row only.
 * @param keys the keys of the rows. Those I imported myself are known by them, and left out here
 * @returns the places of the rows
 */
export function alreadyThere(rows: Row[], keys: string[], txs: Tx[], accountId: string): number[] {
  const left = new Map<string, number>(),
    mine = new Set(txs.map(t => t.importKey));
  for (const t of txs) {
    const v = t.importKey ? 0 : accountDelta(t, accountId);
    if (v) left.set(`${t.date}|${v}`, (left.get(`${t.date}|${v}`) ?? 0) + 1);
  }
  return rows.flatMap((r, i) => {
    const k = `${r.date}|${r.amount}`,
      n = mine.has(keys[i]) ? 0 : (left.get(k) ?? 0);
    if (n) left.set(k, n - 1);
    return n ? [i] : [];
  });
}
/** Writes CSV. Text that a spreadsheet would run as a formula is made harmless. */
export const toCSV = (rows: (string | number | undefined)[][]) =>
  rows
    .map(r =>
      r
        .map(v => {
          let s = String(v ?? '');
          if (typeof v === 'string' && /^[=+\-@\t]/.test(s)) s = `'${s}`; // stop spreadsheets running text as a formula
          return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        })
        .join(','),
    )
    .join('\r\n');
