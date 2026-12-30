/**
 * An activity (`trip` in the code), or any other group, as one report: who paid, who owes, what each day cost. Also written as a page that
 * people without ExFin can open.
 * @module
 */
import { fmtDate } from './dates';
import { isBill, jointOf, sideOf, sidesOf } from './joint';
import { groupNets } from './ledger';
import { convert, fmt } from './money';
import { simplify } from './split';
import { ME, type Data, type Group, type ID, type Settings, type Tx } from './types';

/** What one person paid and used, in one currency. `back` is what they paid others back, less what they got back. */
export interface PersonLine {
  name: string;
  paid: number;
  share: number;
  back: number;
  /** Positive: gets this much. Negative: still has to pay it. */
  balance: number;
}
/** The part of a report in one currency. */
export interface CurrencyPart {
  cur: string;
  total: number;
  people: PersonLine[];
  days: { date: string; amount: number }[];
  /** Missing for a joint group that keeps no debts. */
  pay?: { from: string; to: string; amount: number }[];
}
/** Everything in the report. Nothing private is in it: no accounts, tags, notes or receipts. */
export interface Report {
  title: string;
  from?: string;
  to?: string;
  people: string[];
  parts: CurrencyPart[];
  bills: { date: string; what: string; amount: number; cur: string; by: string; between: string }[];
  made: string;
}
const add = (o: Record<string, number>, k: string, v: number) => (o[k] = (o[k] ?? 0) + v);
/**
 * Collects a group's bills into a report. A joint group that takes part in an activity as one is one line in it.
 * @param myName what to call the person using ExFin
 * @param made the day the report is made
 */
export function tripReport(
  d: Pick<Data, 'transactions' | 'people' | 'groups'>,
  g: Group,
  myName: string,
  made: string,
): Report {
  const name = (id: ID) =>
      id === ME ? myName : ((jointOf(d.groups).get(id) ?? d.people.find(p => p.id === id))?.name ?? 'Someone'),
    names = (o: Record<ID, number>) =>
      Object.keys(o)
        .filter(p => o[p])
        .map(name)
        .join(', ');
  const txs = d.transactions
      .filter(t => t.shared?.groupId === g.id && isBill(t))
      .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt),
    nets = groupNets(txs, g.id, d.groups);
  return {
    title: g.name,
    from: g.trip?.from,
    to: g.trip?.to,
    people: sidesOf(g).map(name),
    parts: Object.entries(nets).map(([cur, net]) => {
      const paid: Record<ID, number> = {},
        share: Record<ID, number> = {},
        days: Record<string, number> = {},
        bills = txs.filter(t => t.currency === cur && t.type === 'shared');
      for (const t of bills) {
        for (const [p, v] of Object.entries(t.shared!.payers)) add(paid, sideOf(g, p), v);
        for (const [p, v] of Object.entries(t.shared!.shares)) add(share, sideOf(g, p), v);
        add(days, t.date, t.amount);
      }
      return {
        cur,
        total: bills.reduce((a, t) => a + t.amount, 0),
        people: Object.entries(net).map(([p, balance]) => ({
          name: name(p),
          paid: paid[p] ?? 0,
          share: share[p] ?? 0,
          back: balance - (paid[p] ?? 0) + (share[p] ?? 0),
          balance,
        })),
        days: Object.entries(days).map(([date, amount]) => ({ date, amount })),
        pay: (g.joint?.noDebts ? undefined : simplify(net))?.map(x => ({
          from: name(x.from),
          to: name(x.to),
          amount: x.amount,
        })),
      };
    }),
    bills: txs.map(t => ({
      date: t.date,
      what: t.description || (t.type === 'shared' ? 'Bill' : t.type === 'loan' ? 'Loan' : 'Payment'),
      amount: t.amount,
      cur: t.currency,
      by: names(t.shared!.payers),
      between: names(t.shared!.shares),
    })),
    made,
  };
}
/** A day with its year, as the copy may be read much later. */
export const fullDate = (s: string) => fmtDate(s, { day: 'numeric', month: 'short', year: 'numeric' });
/** The dates of an activity in words, or nothing if it has none. */
export const tripDates = ({ from, to }: { from?: string; to?: string }, write = fmtDate as (s: string) => string) =>
  from && to
    ? from === to
      ? write(from)
      : `${write(from)} to ${write(to)}`
    : from
      ? `From ${write(from)}`
      : to
        ? `Until ${write(to)}`
        : '';
/**
 * What an activity has cost the whole group, in the currency of its budget.
 * @returns the total, and the currencies left out because there is no exchange rate
 */
export function tripSpent(txs: Tx[], g: Group, s: Settings): { spent: number; missing: string[] } {
  const missing = new Set<string>();
  let spent = 0;
  for (const t of txs)
    if (t.type === 'shared' && t.shared?.groupId === g.id) {
      const v = convert(t.amount, t.currency, g.trip?.currency ?? s.baseCurrency, s.baseCurrency, s.rates);
      if (v === null) missing.add(t.currency);
      else spent += v;
    }
  return { spent, missing: [...missing] };
}

/* ---------- As a page ---------- */
const safe = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const table = (head: string[], rows: string[][], numbers: number) => {
  const cell = (tag: string) => (c: string, i: number, all: string[]) =>
    `<${tag}${i >= all.length - numbers ? ' class="n"' : ''}>${safe(c)}</${tag}>`;
  return `<div class="t"><table><thead><tr>${head.map(cell('th')).join('')}</tr></thead><tbody>${rows
    .map(r => `<tr>${r.map(cell('td')).join('')}</tr>`)
    .join('')}</tbody></table></div>`;
};
/** The columns and rows of the table with everyone's part. "Paid back" is there only if anyone has. */
export function peopleTable(p: CurrencyPart): { head: string[]; rows: string[][] } {
  const back = p.people.some(x => x.back),
    m = (v: number) => fmt(v, p.cur);
  return {
    head: ['', 'Paid', 'Share', ...(p.pay ? [...(back ? ['Paid back'] : []), 'Balance'] : [])],
    rows: p.people.map(x => [
      x.name,
      m(x.paid),
      m(x.share),
      ...(p.pay
        ? [
            ...(back ? [m(x.back)] : []),
            x.balance ? `${x.balance > 0 ? 'gets' : 'pays'} ${m(Math.abs(x.balance))}` : 'settled',
          ]
        : []),
    ]),
  };
}
/**
 * The report as one web page, complete in itself: no scripts, nothing fetched. Any browser opens it, offline too.
 */
export function tripPage(r: Report): string {
  const dates = tripDates(r, fullDate),
    parts = r.parts
      .map(p => {
        const t = peopleTable(p);
        return `<section><h2>${r.parts.length > 1 ? safe(p.cur) : 'Everyone’s part'}</h2><p class="big">${safe(fmt(p.total, p.cur))} <small>spent together</small></p>${table(t.head, t.rows, t.head.length - 1)}${
          !p.pay
            ? ''
            : `<h3>Who pays whom</h3>${
                p.pay.length
                  ? `<ul>${p.pay.map(x => `<li>${safe(x.from)} pays ${safe(x.to)} <b>${safe(fmt(x.amount, p.cur))}</b></li>`).join('')}</ul>`
                  : '<p>Everyone is settled up.</p>'
              }`
        }</section>`;
      })
      .join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${safe(r.title)}</title>
<style>
:root{color-scheme:light}body{margin:0;background:#f4f6f5;color:#17201d;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
header{background:#004f46;color:#fff;padding:32px 20px}header>*,main{max-width:760px;margin:0 auto}h1{font-size:1.8rem;line-height:1.2;overflow-wrap:anywhere}
main{padding:20px;display:grid;gap:16px}section{background:#fff;border:1px solid #dfe5e2;border-radius:12px;padding:18px;min-width:0}
h2{margin:0 0 8px;font-size:1.1rem}h3{margin:18px 0 6px;font-size:.95rem}.big{font-size:1.7rem;font-weight:650;margin:0 0 10px}small{font-size:.85rem;font-weight:400;color:#5a6762}
.t{overflow-x:auto}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:8px 10px 8px 0;border-top:1px solid #dfe5e2;vertical-align:top}th{border:0;font-size:.85rem;color:#5a6762}.n{text-align:right;white-space:nowrap}ul{margin:0;padding-left:20px}
@media(max-width:560px){table{font-size:.85rem}th,td{padding-right:7px}}
</style></head><body><header><h1>${safe(r.title)}</h1><p>${safe([dates, r.people.join(', ')].filter(Boolean).join(' · '))}</p></header><main>${parts}<section><h2>All bills</h2>${
    r.bills.length
      ? table(
          ['Date', 'What', 'Paid by', 'For', 'Amount'],
          r.bills.map(b => [fmtDate(b.date), b.what, b.by, b.between, fmt(b.amount, b.cur)]),
          1,
        )
      : '<p>No bills yet.</p>'
  }</section><small>Made with ExFin on ${safe(fullDate(r.made))}. This page does not change when the bills do.</small></main></body></html>`;
}
