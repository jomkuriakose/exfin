/**
 * Rules that fill in transactions: which ones they match and what they change.
 * @module
 */
import type { Account, Rule, RuleFilter, Settings, Tx, TxStatus, TxType } from './types';
import { accountsOf } from './ledger';
import { convert, parseAmount } from './money';

/** The comparisons on offer for each field, with their names on screen. */
export const OPS: Record<string, [string, string][]> = {
  description: [
    ['contains', 'contains'],
    ['phrase', 'contains phrase'],
    ['starts', 'starts with'],
    ['equals', 'equals'],
    ['wildcard', 'matches wildcard (*)'],
  ],
  amount: [
    ['eq', 'equals'],
    ['gt', 'is more than'],
    ['lt', 'is less than'],
  ],
  date: [
    ['after', 'is after'],
    ['before', 'is before'],
  ],
  account: [['is', 'is']],
  type: [['is', 'is']],
};
const esc = (s: string) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
/** `*` stands for anything. A plain scan, because a regular expression with many `*` can take minutes on long text. */
export function wildcard(s: string, pattern: string): boolean {
  const bits = pattern.split('*'),
    first = bits.shift()!,
    last = bits.pop();
  if (last === undefined) return s === first;
  if (s.length < first.length + last.length || !s.startsWith(first) || !s.endsWith(last)) return false;
  let at = first.length;
  const end = s.length - last.length;
  for (const b of bits) {
    const i = s.indexOf(b, at);
    if (i < 0 || i + b.length > end) return false;
    at = i + b.length;
  }
  return true;
}
/** Whether a transaction meets one condition of a rule. */
export function matches(tx: Tx, f: RuleFilter): boolean {
  if (f.field === 'description') {
    const s = tx.description.toLowerCase().trim(),
      q = f.value.toLowerCase().trim();
    if (!q) return false;
    switch (f.op) {
      case 'contains':
        return q.split(/\s+/).every(w => s.includes(w));
      case 'phrase':
        return new RegExp(`(^|[^\\p{L}\\p{N}])${esc(q).replace(/\*/g, '\\*')}($|[^\\p{L}\\p{N}])`, 'u').test(s);
      case 'starts':
        return s.startsWith(q);
      case 'equals':
        return s === q;
      default:
        return wildcard(s, q);
    }
  }
  if (f.field === 'amount') {
    const n = parseAmount(f.value, tx.currency);
    return f.op === 'eq' ? tx.amount === n : f.op === 'gt' ? tx.amount > n : tx.amount < n;
  }
  if (f.field === 'date') return !!f.value && (f.op === 'after' ? tx.date > f.value : tx.date < f.value);
  if (f.field === 'account') return accountsOf(tx).includes(f.value);
  return tx.type === f.value;
}
/** Returns a changed copy, or the same object when no rule applies. */
export function applyRules(tx: Tx, rules: Rule[], accounts: Account[], s: Settings): Tx {
  let out = tx;
  const simple = (t: Tx) => ['expense', 'income', 'refund'].includes(t.type);
  for (const r of [...rules].sort((a, b) => a.order - b.order)) {
    if (!r.filters.length || !r.filters.every(f => matches(out, f))) continue;
    for (const a of r.actions) {
      if (!a.value) continue;
      if (a.kind === 'addTags') {
        if (!out.tagSplits?.length) out = { ...out, tags: [...new Set([...out.tags, ...a.value.split(',')])] };
      } else if (a.kind === 'setDescription') out = { ...out, description: a.value };
      else if (a.kind === 'removeWords') {
        const words = a.value.toLowerCase().split(/\s+/);
        out = {
          ...out,
          description: out.description
            .split(/\s+/)
            .filter(w => !words.includes(w.toLowerCase()))
            .join(' '),
        };
      } else if (a.kind === 'setStatus') out = { ...out, status: a.value as TxStatus };
      else if (a.kind === 'setType') {
        if (simple(out)) out = { ...out, type: a.value as TxType };
      } else {
        const other = accounts.find(x => x.id === a.value),
          own = accounts.find(x => x.id === out.accountId);
        if (!simple(out) || !other || !own || other.id === own.id) continue;
        // Two joint groups can't see each other's accounts, so nothing moves from one straight to the other.
        if (other.groupId && own.groupId && other.groupId !== own.groupId) continue;
        const conv = convert(out.amount, out.currency, other.currency, s.baseCurrency, s.rates);
        if (conv == null) continue;
        out =
          a.kind === 'setTo'
            ? {
                ...out,
                type: 'transfer',
                toAccountId: other.id,
                toAmount: conv,
                tagSplits: undefined,
                accountSplits: undefined,
              }
            : {
                ...out,
                type: 'transfer',
                accountId: other.id,
                toAccountId: own.id,
                amount: conv,
                toAmount: out.amount,
                currency: other.currency,
                tagSplits: undefined,
                accountSplits: undefined,
              };
      }
    }
  }
  return out;
}
