/**
 * Checks records that come from outside this device's own forms, such as a backup file.
 * One bad record can break totals or a whole page, so a record is either right or left out.
 * @module
 */
import { isColours } from '../lib/colours';
import { isFreq } from '../lib/dates';
import { DESIGNS } from '../lib/designs';
import { goodPart, goodPlans, goodSides, goodTrip } from '../lib/sharing';
const TX = ['expense', 'income', 'refund', 'transfer', 'investment', 'shared', 'loan', 'settlement'];
const PERIOD = ['week', 'month', 'year'],
  KIND = ['expense', 'income', 'saving', 'invest'];

type Rec = Record<string, unknown>;
const obj = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === 'string';
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const int = (v: unknown): v is number => Number.isSafeInteger(v);
const list = (v: unknown, ok: (x: any) => boolean) => Array.isArray(v) && v.every(ok);
/** Missing is fine; present must be right. */
const opt = (v: unknown, ok: (x: unknown) => boolean) => v === undefined || v === null || ok(v);
const currency = (v: unknown) => str(v) && /^[A-Z]{3}$/.test(v);
/** Whether this is a day that exists. */
export const realDate = (v: unknown) => {
  const m = str(v) && /^(\d{4})-(\d\d)-(\d\d)$/.exec(v);
  if (!m) return false;
  const d = new Date(0);
  d.setUTCFullYear(+m[1], +m[2] - 1, +m[3]);
  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
};
/** Amounts per person: whole, not negative, and adding up to the bill. */
const parts = (v: unknown, total: number) =>
  obj(v) &&
  Object.values(v).every(x => int(x) && x >= 0) &&
  Object.values(v).reduce((a: number, x) => a + (x as number), 0) === total;
const shared = (s: unknown, total: number) =>
  obj(s) &&
  parts(s.payers, total) &&
  parts(s.shares, total) &&
  opt(s.groupId, str) &&
  [s.accounts, s.categories].every(x => opt(x, v => obj(v) && Object.values(v).every(str))) &&
  opt(s.arrives, currency) &&
  opt(s.inputs, v => obj(v) && Object.values(v).every(num)) &&
  opt(s.items, v => list(v, i => obj(i) && str(i.name) && num(i.amount) && list(i.people, str)));
const percent = (v: unknown) => num(v) && v >= 0 && v <= 100;
const gst = (v: unknown) =>
  obj(v) &&
  percent(v.rate) &&
  opt(v.inter, x => typeof x === 'boolean') &&
  opt(v.claim, x => typeof x === 'boolean') &&
  opt(v.gstin, str) &&
  opt(v.invoice, str);
const bill = (t: unknown): boolean =>
  obj(t) &&
  TX.includes(t.type as string) &&
  int(t.amount) &&
  currency(t.currency) &&
  str(t.description) &&
  list(t.tags, str) &&
  opt(t.tagSplits, v => list(v, x => obj(x) && str(x.tagId) && int(x.amount))) &&
  opt(t.accountSplits, v => list(v, x => obj(x) && str(x.accountId) && int(x.amount) && (x.amount as number) >= 0)) &&
  opt(t.toAmount, int) &&
  opt(t.memo, str) &&
  opt(t.accountId, str) &&
  opt(t.toAccountId, str) &&
  opt(t.attachmentId, str) &&
  opt(t.gst, gst) &&
  opt(t.url, v => str(v) && (!v || /^https?:\/\//i.test(v))) &&
  (['shared', 'loan', 'settlement'].includes(t.type as string)
    ? shared(t.shared, t.amount as number)
    : opt(t.shared, v => shared(v, t.amount as number)));

const RECORD: Record<string, (r: Rec) => boolean> = {
  accounts: r =>
    str(r.name) &&
    str(r.type) &&
    currency(r.currency) &&
    int(r.openingBalance) &&
    opt(r.creditLimit, num) &&
    opt(r.apy, num) &&
    opt(r.lowAlert, num) &&
    opt(r.groupId, str),
  transactions: r => bill(r) && realDate(r.date),
  people: r => str(r.name) && opt(r.contact, str) && opt(r.joint, v => v === true),
  groups: r =>
    str(r.name) &&
    list(r.memberIds, str) &&
    opt(r.trip, t => goodTrip(t, realDate)) &&
    opt(
      r.joint,
      // Unlike in what friends send, one of the parts is that of "me".
      j =>
        obj(j) &&
        opt(j.parts, v => obj(v) && Object.values(v).every(goodPart)) &&
        opt(j.noDebts, v => v === true) &&
        goodPlans(j, realDate),
    ) &&
    opt(r.sides, s => goodSides(s, str)),
  tags: r => str(r.name) && opt(r.parentId, str) && opt(r.icon, v => str(v) && v.length <= 32),
  budgets: r =>
    KIND.includes(r.kind as string) &&
    PERIOD.includes(r.period as string) &&
    num(r.amount) &&
    realDate(r.startDate) &&
    opt(r.tagId, str) &&
    opt(r.accountId, str),
  recurring: r =>
    bill(r.template) &&
    isFreq(r.freq) &&
    realDate(r.startDate) &&
    opt(r.until, realDate) &&
    opt(r.doneThrough, realDate),
  rules: r =>
    list(r.filters, f => obj(f) && str(f.field) && str(f.op) && str(f.value)) &&
    list(r.actions, a => obj(a) && str(a.kind) && str(a.value)),
  holdings: r =>
    str(r.accountId) &&
    str(r.symbol) &&
    num(r.quantity) &&
    num(r.price) &&
    num(r.cost) &&
    opt(r.bought, realDate) &&
    opt(r.priced, realDate),
  attachments: r => str(r.name) && str(r.mime) && str(r.data),
};
const PLAN = [
  'birthYear',
  'retireAge',
  'lifeExpectancy',
  'income',
  'expense',
  'retireExpense',
  'returnPct',
  'inflationPct',
  'taxPct',
];
const FIRE = [
  'birthYear',
  'stopAge',
  'untilAge',
  'pay',
  'spend',
  'later',
  'raisePct',
  'inflationPct',
  'costPct',
  'taxPct',
];
const SETTING: Record<string, (v: unknown) => boolean> = {
  id: v => v === 'main',
  name: str,
  baseCurrency: currency,
  rates: v => obj(v) && Object.entries(v).every(([c, n]) => currency(c) && num(n) && n >= 0),
  grouping: v => v === 'indian' || v === 'thousands',
  weekStart: v => int(v) && v >= 0 && v <= 6,
  monthStart: v => int(v) && v >= 1 && v <= 28,
  theme: v => ['auto', 'light', 'dark'].includes(v as string),
  gst: v => typeof v === 'boolean',
  taxStart: v => str(v) && realDate(`2025-${v}`),
  mix: v => obj(v) && Object.values(v).every(percent),
  view: v => v === 'basic' || v === 'all',
  colours: isColours,
  design: v => (DESIGNS as readonly unknown[]).includes(v),
  remind: v =>
    obj(v) &&
    int(v.pay) &&
    (v.pay as number) >= -1 &&
    (v.pay as number) <= 30 &&
    typeof v.budgets === 'boolean' &&
    int(v.hour) &&
    (v.hour as number) >= 0 &&
    (v.hour as number) <= 23,
  bigTx: num,
  lowBalance: num,
  plan: v =>
    obj(v) &&
    PLAN.every(k => num(v[k])) &&
    (v.lifeExpectancy as number) <= 200 &&
    opt(v.startSavings, num) &&
    opt(v.withdrawPct, x => num(x) && x > 0 && x <= 100) &&
    list(v.events, e => obj(e) && str(e.name) && num(e.year) && num(e.amount)),
  fire: v =>
    obj(v) &&
    FIRE.every(k => num(v[k])) &&
    (v.untilAge as number) <= 120 &&
    obj(v.returns) &&
    ['shares', 'bonds', 'gold', 'cash'].every(k => num((v.returns as Record<string, unknown>)[k])) &&
    num(v.fundMonths) &&
    [v.savings, v.pension, v.pensionAge].every(x => opt(x, num)) &&
    ['careful', 'balanced', 'growth'].includes(v.style as string) &&
    percent(v.sure) &&
    list(v.events, e => obj(e) && str(e.name) && num(e.year) && num(e.amount)),
};
/** Removes records that are not right and says how many. Settings lose only the wrong fields, so defaults take over. */
export function clean(tables: Record<string, any[]>): { tables: Record<string, any[]>; skipped: number } {
  const out: Record<string, any[]> = {};
  let skipped = 0;
  for (const [t, rows] of Object.entries(tables)) {
    if (t === 'settings') {
      out[t] = rows.filter(obj).map(r =>
        Object.fromEntries(
          Object.entries(r).filter(([k, v]) => {
            const good = !!SETTING[k]?.(v);
            if (!good && v !== undefined && v !== null) skipped++;
            return good;
          }),
        ),
      );
      continue;
    }
    const ok = RECORD[t];
    if (!ok) continue; // a table this version does not know
    out[t] = rows.filter(r => {
      const good = obj(r) && str(r.id) && ok(r);
      if (!good) skipped++;
      return good;
    });
  }
  return { tables: out, skipped };
}
