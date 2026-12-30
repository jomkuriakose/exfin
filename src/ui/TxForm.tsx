/**
 * Adding and changing transactions, one at a time or several at once.
 * @module
 */
import { useId, useMemo, useState } from 'react';
import { canGst, goodGstin, RATES, taxIn, type Gst } from '../lib/gst';
import { showsType } from '../lib/features';
import { DateBox } from './DateBox';
import { ReceiptField } from './Receipt';
import { ME, type Freq, type ID, type Recurring, type Shared, type Tx, type TxStatus, type TxType } from '../lib/types';
import { convert, CURRENCIES, fmt, rescale } from '../lib/money';
import { today } from '../lib/dates';
import { HowOften } from './HowOften';
import { applyRules } from '../lib/rules';
import { receipt } from '../data/actions';
import { categoryLike } from '../lib/categories';
import { activitiesOf, groupFor, groupOf, isBill, jointOf, membersOf, unsaid, withCategory } from '../lib/joint';
import { isLiquid } from '../lib/ledger';
import { billOut, idOut, repeatOut } from '../lib/sharing';
import { SharedNote } from './Friends';
import { change, getData, put, remove, uid } from '../data/store';
import { recurringTx } from '../lib/planning';
import {
  AccountSelect,
  Amount,
  fail,
  Field,
  go,
  Icon,
  personName,
  Seg,
  Sheet,
  TagPicker,
  toast,
  useCurrencyChange,
  useData,
} from './common';
import {
  ALONE,
  forGroup,
  newSplit,
  PersonPicker,
  rescaleSplit,
  resolvePayers,
  resolveSplit,
  splitInputs,
  SplitEditor,
  splitGroup,
  splitIn,
  type SplitState,
} from './SplitEditor';

const MAIN: [TxType, string][] = [
  ['expense', 'Expense'],
  ['income', 'Income'],
  ['transfer', 'Transfer'],
  ['shared', 'Shared bill'],
];
const EXTRA: [TxType, string][] = [
  ['refund', 'Refund'],
  ['settlement', 'Settle up'],
  ['loan', 'Loan'],
  ['investment', 'Investment'],
];
/** The names of the kinds of transaction. */
export const TYPE_LABEL = Object.fromEntries([...MAIN, ...EXTRA]) as Record<TxType, string>;
/** What to fill in when the form opens. */
export interface TxPreset {
  type?: TxType;
  accountId?: ID;
  toAccountId?: ID;
  date?: string;
  groupId?: ID;
  from?: ID;
  to?: ID;
  amount?: number;
  currency?: string;
  /** Repeats, this often. */
  freq?: Freq;
}

const splitOf = (s: Shared): SplitState => ({
  groupId: s.groupId,
  people: Object.keys(s.shares),
  mode: s.mode,
  inputs: s.inputs ?? s.shares,
  items: s.items ?? [],
  payers: Object.keys(s.payers).filter(p => s.payers[p] > 0 || Object.keys(s.payers).length === 1),
  paid: s.payers,
});

/** One line of a divided amount. `typed`: its amount was entered, not filled in by ExFin. */
type Part = { amount?: number; typed?: boolean };
type TagLine = Part & { tagId: ID };
/** A part of the money from one account. Empty: an account outside ExFin. */
type AccountLine = Part & { accountId: ID };
/** The amounts of the lines. The first without an amount of its own gets what the others leave over. */
const amounts = (lines: Part[], total: number) => {
  const rest = lines.findIndex(t => !t.typed),
    used = lines.reduce((a, t) => a + (t.typed ? (t.amount ?? 0) : 0), 0);
  return lines.map(({ amount, typed }, i) => (typed ? (amount ?? 0) : i === rest ? Math.max(0, total - used) : 0));
};
const fillRest = (lines: TagLine[], total: number) => {
  const a = amounts(lines, total);
  return lines.map(({ tagId }, i) => ({ tagId, amount: a[i] }));
};

/** What can go through a joint account besides bills. */
const THROUGH: TxType[] = ['income', 'refund', 'transfer', 'investment'];
/** The form for one transaction, or for a repeating one. */
export function TxForm({
  tx,
  recurring,
  preset = {},
  onClose,
}: {
  tx?: Tx;
  recurring?: Recurring;
  preset?: TxPreset;
  onClose: () => void;
}) {
  const d = useData(),
    src = tx ?? recurring?.template;
  const live = d.accounts.filter(a => !a.archived),
    groupAt = (id?: ID) => groupOf(id ? d.accounts.find(a => a.id === id) : undefined, d.groups),
    own = (id: ID) => !groupAt(id);
  // Opened from a joint account: the group pays, and for itself.
  const starts = !src && (preset.type ?? 'expense') === 'expense' ? groupAt(preset.accountId) : undefined;
  const [type, setType] = useState<TxType>(src?.type ?? (starts ? 'shared' : (preset.type ?? 'expense')));
  const [amount, setAmount] = useState<number | undefined>(src?.amount ?? preset.amount);
  // None at first: a wrong account is easy to miss. A transfer needs accounts, so it starts with two.
  // `filled`: this one was not chosen by the person, and goes when they change to something else.
  const [filled, setFilled] = useState(!src && !preset.accountId && preset.type === 'transfer');
  const [accountId, setAccount] = useState<ID | undefined>(() =>
    src
      ? src.accountId
      : starts
        ? undefined
        : (preset.accountId ?? (filled ? live.find(a => a.id !== preset.toAccountId && own(a.id))?.id : undefined)),
  );
  // The accounts of joint groups that pay or get something in a bill. Empty: none. Missing: not said yet.
  const [jointIds, setJointIds] = useState<Record<ID, ID | ''>>(
    src?.shared?.accounts ?? (starts ? { [starts.id]: preset.accountId! } : {}),
  );
  const [fromLines, setFromLines] = useState<AccountLine[] | undefined>(
    src?.accountSplits?.map(x => ({ ...x, typed: true })),
  );
  const [toAccountId, setTo] = useState<ID | undefined>(
    () =>
      src?.toAccountId ??
      preset.toAccountId ??
      live.find(a => a.id !== (accountId ?? live[0]?.id) && (!groupAt(accountId) || own(a.id)))?.id,
  );
  const [toAmount, setToAmount] = useState<number | undefined>(src?.toAmount);
  const [looseCur, setLooseCur] = useState(src?.currency ?? preset.currency ?? d.settings.baseCurrency);
  const [description, setDescription] = useState(src?.description ?? '');
  const [date, setDate] = useState(tx?.date ?? recurring?.startDate ?? preset.date ?? today());
  const [tags, setTags] = useState<ID[]>(src?.tags ?? []);
  const [tagLines, setTagLines] = useState<TagLine[] | undefined>(src?.tagSplits?.map(t => ({ ...t, typed: true })));
  // What it was for, as each joint group in it sees it. Empty: nothing. Missing: not chosen here.
  const [categories, setCategories] = useState<Record<ID, ID | ''>>(src?.shared?.categories ?? {});
  const [status, setStatus] = useState<TxStatus>(src?.status ?? 'cleared');
  const [memo, setMemo] = useState(src?.memo ?? ''),
    [url, setUrl] = useState(src?.url ?? '');
  const [action, setAction] = useState(src?.action ?? 'buy');
  const [gst, setGst] = useState<Gst | undefined>(src?.gst);
  const [file, setFile] = useState<File | null>(null),
    [attachmentId, setAttachment] = useState(src?.attachmentId),
    [reading, setReading] = useState(false); // a chosen receipt
  const [freq, setFreq] = useState<Freq | ''>(recurring?.freq ?? preset.freq ?? ''),
    [until, setUntil] = useState(recurring?.until ?? ''),
    [autoAdd, setAuto] = useState(recurring?.autoAdd ?? true);
  const [split, setSplit] = useState<SplitState>(() => {
    if (src?.shared) {
      const s = splitOf(src.shared);
      // All of it is for a joint group: then its share follows the amount, whichever way it was divided before.
      return s.people.length === 1 && jointOf(d.groups).has(s.people[0]) ? { ...s, ...ALONE } : s;
    }
    if (starts) return { ...forGroup(starts.id), payers: [starts.id] };
    const g = d.groups.find(x => x.id === preset.groupId);
    return {
      ...newSplit(),
      people: preset.type === 'shared' && preset.to ? [ME, preset.to] : [ME],
      ...(g && splitIn(g)),
    };
  });
  const joint = jointOf(d.groups),
    groups = [...joint.values()].filter(g => !g.archived),
    iou = type === 'loan' || type === 'settlement';
  const [from, setFrom] = useState<ID | undefined>(
    src?.shared && src.type !== 'shared' ? Object.keys(src.shared.payers)[0] : (preset.from ?? ME),
  );
  const [to, setToPerson] = useState<ID | undefined>(
    src?.shared && src.type !== 'shared' ? Object.keys(src.shared.shares)[0] : preset.to,
  );
  // Who put money into a joint account or took it out, where no account of theirs is given. Empty: not said.
  const [member, setMember] = useState<ID | ''>(
    src?.type === 'transfer'
      ? (Object.keys({ ...src.shared?.payers, ...src.shared?.shares }).find(p => p !== src.shared!.groupId) ?? '')
      : ME,
  );
  // What the form started from, in case a friend changes the bill while it is open.
  const [share] = useState(
    () =>
      tx?.share?.s &&
      tx.shared && { ...tx.share, was: tx.share.was ?? billOut(tx, idOut(getData().device.user, d.people)) },
  );
  // The same for a payment of a joint group: someone's ExFin may add one of them meanwhile.
  const [repeatShare] = useState(
    () =>
      recurring?.share?.s && {
        ...recurring.share,
        was: recurring.share.was ?? repeatOut(recurring, idOut(getData().device.user, d.people)),
      },
  );
  /** Choosing an account in another currency would change the bill for everyone. */
  const currencyOf = (id: ID) => d.accounts.find(a => a.id === id)?.currency,
    sameMoney = share ? (id: ID) => currencyOf(id) === tx!.currency : undefined;
  const [tried, setTried] = useState(false),
    [more, setMore] = useState(!!(memo || url || attachmentId || gst || status !== 'cleared')),
    [busy, setBusy] = useState(false);

  const usesAccount = type === 'shared' ? split.payers.includes(ME) : iou ? from === ME || to === ME : true;
  const account = usesAccount ? d.accounts.find(a => a.id === accountId) : undefined,
    toAccount = d.accounts.find(a => a.id === toAccountId);
  /** The joint groups whose money moves. Only those I am in: what others have is not known here. */
  const paying = (type === 'shared' ? split.payers : iou ? [from, to] : []).filter((p): p is ID => joint.has(p ?? '')),
    /** What the group pays comes out of its account, so it is filled in: the one used last, or the only one. */
    usual = (g: ID) => {
      if (src && !(tx && unsaid(tx, d))) return undefined;
      const all = live.filter(a => a.groupId === g && isLiquid(a) && a.currency === (account?.currency ?? looseCur)),
        last = d.transactions.find(t => all.some(a => a.id === t.shared?.accounts?.[g]));
      return (last?.shared!.accounts![g] ?? all[0]?.id) as ID | undefined;
    },
    jointId = (g: ID) => (g in jointIds ? jointIds[g] || undefined : usual(g)),
    jointAccount = paying.map(g => d.accounts.find(a => a.id === jointId(g))).find(Boolean),
    /** One payer with accounts I can see: one field is enough, and choosing in it also says who paid. */
    hasAccounts = (g: ID) => !!jointId(g) || live.some(a => a.groupId === g),
    onePayer = type === 'shared' && split.payers.length === 1 && (usesAccount || paying.some(hasAccounts)),
    billGroup = splitGroup(split, d.groups),
    /** Whether a joint group can be in a bill of this group: in its own, and in an activity that it takes part in. */
    fits = (g: ID, group: ID) => joint.has(group) || activitiesOf(d.groups, g).some(a => a.id === group);
  const source = type === 'transfer' && !account ? toAccount : (account ?? jointAccount);
  const cur = source?.currency ?? looseCur,
    total = amount ?? 0;
  const cross = type === 'transfer' && account && toAccount && account.currency !== toAccount.currency;
  const suggested = cross
    ? convert(total, account.currency, toAccount.currency, d.settings.baseCurrency, d.settings.rates)
    : null;
  useCurrencyChange(cur, (a, b) => {
    setAmount(v => rescale(v, a, b));
    setSplit(s => rescaleSplit(s, a, b));
    setTagLines(t => t?.map(x => ({ ...x, amount: rescale(x.amount, a, b) })));
    setFromLines(t => t?.map(x => ({ ...x, amount: rescale(x.amount, a, b) })));
  });
  useCurrencyChange(toAccount?.currency ?? cur, (a, b) => setToAmount(v => rescale(v, a, b)));
  const tagged = type !== 'transfer' && !iou;
  const tagSplits = tagLines && fillRest(tagLines, total),
    restLine = tagLines?.findIndex(t => !t.typed) ?? -1;
  const setLine = (i: number, c: Partial<TagLine>) =>
    setTagLines(l => l?.map((x, k) => (k === i ? { ...x, ...c } : x)));
  const stopSplit = (l: TagLine[]) => {
    setTags([...new Set(l.map(t => t.tagId))].filter(Boolean));
    setTagLines(undefined);
  };
  /** What goes through my own accounts: of a shared bill, only what I paid myself. */
  const mine = type === 'shared' ? (resolvePayers(split, total).payers[ME] ?? 0) : total,
    canSplit = usesAccount && type !== 'transfer' && type !== 'investment' && !groupAt(accountId),
    lines = canSplit ? fromLines : undefined,
    parts = lines && amounts(lines, mine),
    chosen = lines?.map(x => x.accountId).filter(Boolean) ?? [];
  const changeLines = (l: AccountLine[]) => {
    const first = l.find(x => x.accountId)?.accountId;
    setAccount(first);
    setFromLines(l.length > 1 ? l : undefined);
  };
  const splitLeft = tagSplits ? total - tagSplits.reduce((a, t) => a + t.amount, 0) : 0;

  const errors = {
    amount: !amount ? 'Enter an amount.' : '',
    date: !date ? 'Choose a date.' : '',
    transfer:
      type !== 'transfer'
        ? ''
        : !accountId && !toAccountId
          ? 'Choose at least one account.'
          : accountId === toAccountId
            ? 'Choose two different accounts.'
            : groupAt(accountId) && groupAt(toAccountId) && groupAt(accountId) !== groupAt(toAccountId)
              ? 'Money can’t go straight from one joint group to another. Add two transfers, with an account of yours in between.'
              : cross && !(toAmount ?? suggested)
                ? `Enter how much arrived in ${toAccount.currency}.`
                : '',
    accounts: !parts
      ? ''
      : parts.reduce((a, v) => a + v, 0) !== mine
        ? 'The amounts must add up to what you paid or got.'
        : !chosen.length
          ? 'Choose an account.'
          : new Set(chosen).size < chosen.length
            ? 'Choose a different account for each line.'
            : parts.some(v => !v)
              ? 'Enter an amount for each account.'
              : '',
    split:
      type === 'shared'
        ? (resolvePayers(split, total).error ??
          resolveSplit(split, total).error ??
          // What a joint group pays for itself is no mistake: everyone in it sees it.
          (split.people.length === 1 && split.payers[0] === split.people[0] && !joint.has(split.people[0])
            ? 'Add someone to split with.'
            : ''))
        : '',
    iou: iou ? (!from || !to ? 'Choose both people.' : from === to ? 'Choose two different people.' : '') : '',
    tags:
      tagSplits && tagged
        ? splitLeft
          ? 'Tag amounts must add up to the total.'
          : tagSplits.some(t => !t.tagId)
            ? 'Choose a tag for each line.'
            : ''
        : '',
    url: url && !/^https?:\/\//i.test(url) ? 'Links start with https://' : '',
  };
  const ok = Object.values(errors).every(e => !e);

  /** What a joint group called the last payment with this description, or its category with the name of my tag. */
  const usualCategory = useMemo(() => {
    const text = description.trim().toLowerCase();
    return (g: ID) => {
      const last =
        text &&
        d.transactions.find(t => t.shared?.categories?.[g] && t.description.trim().toLowerCase() === text)?.shared!
          .categories![g];
      return joint.get(g)!.joint.categories?.some(c => c.id === last)
        ? last
        : categoryLike(tags, joint.get(g)!, d.tags);
    };
  }, [d, joint, description, tags]);
  const categoryAt = (g: ID) => {
    const id = g in categories || src ? categories[g] : usualCategory(g);
    // Someone may have deleted it since.
    return joint.get(g)?.joint.categories?.some(c => c.id === id) ? id : undefined;
  };
  const suggestTags = () => {
    if (tags.length || tagSplits || !description.trim() || !tagged) return;
    const base: Tx = {
      id: '',
      type,
      date,
      amount: total,
      currency: cur,
      accountId,
      description,
      tags: [],
      status,
      createdAt: 0,
    };
    const byRule = applyRules(
      base,
      d.rules.map(r => ({ ...r, actions: r.actions.filter(a => a.kind === 'addTags') })),
      d.accounts,
      d.settings,
    ).tags;
    const last = d.transactions.find(
      t => t.tags.length && t.description.trim().toLowerCase() === description.trim().toLowerCase(),
    );
    const next = byRule.length ? byRule : (last?.tags ?? []);
    if (next.length) setTags(next.filter(id => d.tags.some(t => t.id === id)));
  };
  const save = async () => {
    setTried(true);
    if (!ok || busy || reading) {
      if (errors.url) setMore(true);
      return;
    }
    setBusy(true);
    try {
      const bytes = await file?.arrayBuffer(); // read first: a change must not wait for anything
      let att = attachmentId;
      const said = paying.flatMap(g => (jointId(g) ? [[g, jointId(g)!] as const] : [])),
        // Not said stays not said, unless something was chosen here.
        asBefore = !!src && !src.shared?.accounts && !said.length && !paying.some(g => g in jointIds),
        accounts = paying.length && !asBefore ? Object.fromEntries(said) : undefined,
        was = src?.shared?.categories,
        sorted = {
          // Of a group that I am not in, nothing is known here, and it stays.
          ...Object.fromEntries(Object.entries(was ?? {}).filter(([g]) => !joint.has(g))),
          ...Object.fromEntries(spending.flatMap(g => (categoryAt(g) ? [[g, categoryAt(g)!]] : []))),
        },
        // Empty says that there is none any more. Without any, the bill looks as it always did.
        kinds = Object.keys(sorted).length || was ? { categories: sorted } : {};
      const shared: Shared | undefined =
        type === 'shared'
          ? {
              payers: resolvePayers(split, total).payers,
              shares: resolveSplit(split, total).shares,
              mode: split.mode,
              inputs: splitInputs(split, total),
              items: split.mode === 'items' ? split.items : undefined,
              groupId: billGroup,
              accounts,
              ...kinds,
            }
          : iou
            ? {
                payers: { [from!]: total },
                shares: { [to!]: total },
                mode: 'exact',
                groupId: groupFor([from!, to!], split.groupId, d.groups),
                accounts,
              }
            : through && type === 'transfer' && member && !(accountId && toAccountId)
              ? {
                  payers: { [groupAt(toAccountId) ? member : through.id]: total },
                  shares: { [groupAt(toAccountId) ? through.id : member]: total },
                  mode: 'equal',
                  groupId: through.id,
                }
              : through && type !== 'transfer'
                ? {
                    payers: { [through.id]: total },
                    shares: { [through.id]: total },
                    mode: 'equal',
                    groupId: through.id,
                    ...kinds,
                  }
                : undefined;
      await change(w => {
        if (file && bytes) {
          att = uid();
          w.put('attachments', { id: att, name: file.name, mime: file.type });
          w.putFile(receipt(att), new Uint8Array(bytes));
        }
        const body: Omit<Tx, 'id' | 'date' | 'createdAt'> = {
          type,
          amount: total,
          currency: cur,
          accountId: account?.id,
          accountSplits: lines?.map((x, i) => ({ accountId: x.accountId, amount: parts![i] })),
          description: description.trim(),
          status,
          shared,
          tags: tagged ? (tagSplits ? [...new Set(tagSplits.map(t => t.tagId))] : tags) : [],
          tagSplits: tagged ? tagSplits : undefined,
          memo: memo.trim() || undefined,
          url: url || undefined,
          attachmentId: att,
          gst: canGst(type) && gst ? { ...gst, claim: (type !== 'income' && gst.claim) || undefined } : undefined,
          recurringId: tx?.recurringId,
          importKey: tx?.importKey,
          ...(type === 'transfer' && { toAccountId, toAmount: cross ? (toAmount ?? suggested!) : total }),
          ...(type === 'investment' && { action }),
        };
        if (recurring) {
          const done = (w.get('recurring', recurring.id) ?? recurring).doneThrough;
          w.put('recurring', {
            ...recurring,
            template: { ...body, recurringId: undefined },
            freq: freq || recurring.freq,
            startDate: date,
            until: until || undefined,
            autoAdd,
            doneThrough: date > (done ?? '') ? undefined : done,
            ...(repeatShare && { share: repeatShare }),
          });
          return;
        }
        if (tx && share && isBill(tx) && through) {
          // A bill that turns out to be a transfer, say. For the others that is another thing, not another version of it.
          w.remove('transactions', tx.id);
          w.put('transactions', { ...body, id: uid(), date, createdAt: tx.createdAt });
          return;
        }
        if (tx) {
          w.put('transactions', {
            ...body,
            id: tx.id,
            date,
            createdAt: tx.createdAt,
            ...(share && { share }),
          });
          return;
        }
        if (!freq) {
          w.put('transactions', { ...body, id: uid(), date, createdAt: Date.now() });
          return;
        }
        const r: Recurring = { id: uid(), template: body, freq, startDate: date, until: until || undefined, autoAdd };
        if (date <= today()) {
          r.doneThrough = date;
          w.put('transactions', recurringTx(r, date));
        }
        w.put('recurring', r);
      });
      toast(tx || recurring ? 'Changes saved.' : 'Transaction added.');
      onClose();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const del = async () => {
    await remove('transactions', tx!.id);
    onClose();
    toast('Transaction deleted.', { action: { label: 'Undo', run: () => void put('transactions', tx!) } });
  };
  const pickType = (t: TxType) => {
    const g = groupAt(accountId),
      through = THROUGH.includes(t),
      // The account of the group that pays stays chosen, also where it stands in another field.
      kept = through && onePayer && paying.length ? jointId(paying[0]) : undefined;
    if (g && (t === 'expense' || t === 'shared')) return payFrom(g.id, accountId!);
    setType(t);
    if (kept) {
      setAccount(kept);
      if (toAccountId === kept || groupAt(toAccountId)) setTo(live.find(a => own(a.id))?.id);
      return setFilled(false);
    }
    const fill = t === 'transfer' && !accountId;
    if (fill) setAccount(live.find(a => a.id !== toAccountId && own(a.id))?.id);
    // Debts are mine alone.
    else if ((g && !through) || (filled && t !== 'transfer')) setAccount(undefined);
    setFilled(fill || (filled && t === 'transfer'));
  };
  /** A joint group pays from an account of its own: for itself, or for whoever shares the bill already. */
  const payFrom = (g: ID, id: ID) => {
    setAccount(undefined);
    setFromLines(undefined);
    setFilled(false);
    setJointIds(o => ({ ...o, [g]: id }));
    setSplit(s => ({ ...(type === 'shared' ? s : forGroup(g)), payers: [g], paid: {} }));
    setType('shared');
  };
  /** Whom all of it is for: me or a joint group. Nothing when it is divided, or without a joint group. */
  const one = type === 'expense' ? ME : type === 'shared' && split.people.length === 1 ? split.people[0] : undefined,
    asked = groups.length > 0 && one && (one === ME || joint.has(one)) ? one : undefined;
  /** An expense for a joint group is a shared bill, which everyone in the group sees. */
  const payFor = (id: ID) => {
    if (id === ME && (type === 'expense' || split.payers.every(p => p === ME))) return pickType('expense');
    setSplit(s =>
      type === 'expense'
        ? forGroup(id)
        : // A bill of an activity stays in it.
          { ...s, ...ALONE, people: [id], groupId: d.groups.find(g => g.id === s.groupId && g.sides)?.id },
    );
    pickType('shared');
  };
  /** Choosing an account also says who paid: I did, or the joint group it belongs to. */
  const pickSource = (id?: ID) => {
    const g = groupAt(id),
      was = split.payers[0];
    // With several payers, each has a field of their own, and choosing in mine changes nobody else's.
    if (type === 'expense' || onePayer) {
      if (g) return payFrom(g.id, id!);
      if (type === 'shared' && joint.has(was)) {
        if (!id) return setJointIds(o => ({ ...o, [was]: '' }));
        setSplit(s => ({ ...s, payers: [ME], paid: {} }));
      }
    }
    setAccount(id);
  };
  /** The joint group whose account an income, a refund, a transfer or an investment goes through. */
  const through = THROUGH.includes(type)
    ? ((type === 'transfer' ? groupAt(toAccountId) : undefined) ?? groupAt(accountId))
    : undefined;
  /** The joint groups that this is a payment, an income or a refund of. Each can say what it was for. What they buy or
   * sell as an investment is none of these. */
  const spending =
    type === 'shared'
      ? groups
          .map(g => g.id)
          .concat(Object.keys(src?.shared?.categories ?? {}).filter(g => joint.get(g)?.archived))
          .filter(g => split.people.includes(g) || (billGroup === g && split.people.length > 1))
      : through && type !== 'transfer' && (type !== 'investment' || action === 'dividend')
        ? [through.id]
        : [];
  /** The joint group that a loan or a payment stays in, whatever else is chosen. */
  const billOfJoint = groupFor(
    [from, to].filter((p): p is ID => !!p),
    undefined,
    d.groups,
  );
  /** The joint group that a repeating payment belongs to, as far as it is entered. */
  const repeats = joint.get(
      (type === 'shared'
        ? billGroup
        : iou
          ? groupFor(
              [from, to].filter((p): p is ID => !!p),
              split.groupId,
              d.groups,
            )
          : through?.id) ?? '',
    ),
    // With someone from outside in it, it stays mine.
    mixed = type === 'shared' && !repeats ? [...split.people, ...split.payers].find(p => joint.has(p)) : undefined;
  /**
   * Where a loan or a payment can belong. With a joint group and someone from outside it, that is an activity the group
   * takes part in. Between the group and its people, it is the group's.
   */
  const places = !iou
    ? []
    : [from, to].some(p => joint.has(p ?? ''))
      ? billOfJoint
        ? []
        : d.groups.filter(g => [from, to].every(p => !joint.has(p ?? '') || (!g.joint && fits(p!, g.id))))
      : d.groups;
  const e = (k: keyof typeof errors) => (tried ? errors[k] || undefined : undefined);

  return (
    <Sheet
      title={recurring ? 'Edit repeating transaction' : tx ? 'Edit transaction' : 'Add transaction'}
      onClose={onClose}
    >
      <form
        onSubmit={ev => {
          ev.preventDefault();
          void save();
        }}
        noValidate
      >
        {tx?.share?.s && <SharedNote tx={tx} onClose={onClose} />}
        <Seg label="Type" value={type} options={MAIN} onChange={pickType} />
        <div className="row wrap">
          {EXTRA.filter(([v]) => showsType(d.settings, v, src?.type ?? preset.type)).map(([v, l]) => (
            <button
              type="button"
              key={v}
              aria-pressed={type === v}
              className={type === v ? 'chip on' : 'chip'}
              onClick={() => pickType(v)}
            >
              {l}
            </button>
          ))}
        </div>
        <div className="row top">
          <Field label="Amount" error={e('amount')}>
            <Amount className="big" cur={cur} value={amount} onChange={setAmount} placeholder="0" />
          </Field>
          {source ? (
            <span className="cur">{cur}</span>
          ) : (
            <Field label="Currency">
              <select value={looseCur} onChange={x => setLooseCur(x.target.value)}>
                {[...new Set([looseCur, ...CURRENCIES])].map(c => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
          )}
        </div>
        <Field label="Description">
          <input
            value={description}
            onChange={x => setDescription(x.target.value)}
            onBlur={suggestTags}
            list="descs"
            autoComplete="off"
          />
        </Field>
        <datalist id="descs">
          {[...new Set(d.transactions.slice(0, 400).map(t => t.description))]
            .filter(Boolean)
            .slice(0, 80)
            .map(x => (
              <option key={x} value={x} />
            ))}
        </datalist>
        {asked && (
          <div className="field" role="group" aria-label="For">
            <span>For</span>
            <div className="row wrap">
              {[ME, ...groups.map(g => g.id)].map(id => (
                <button
                  type="button"
                  key={id}
                  className={id === asked ? 'chip on' : 'chip'}
                  aria-pressed={id === asked}
                  onClick={() => payFor(id)}
                >
                  {personName(d, id)}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="grid2">
          {type === 'transfer' ? (
            <>
              <Field label="From">
                <AccountSelect
                  value={accountId}
                  onChange={id => (setAccount(id), setFilled(false))}
                  none="Outside ExFin"
                />
              </Field>
              <Field label="To" error={e('transfer')}>
                <AccountSelect value={toAccountId} onChange={setTo} none="Outside ExFin" />
              </Field>
            </>
          ) : (
            (usesAccount || onePayer) &&
            !lines && (
              <Field
                label={
                  type === 'income' ||
                  type === 'refund' ||
                  (iou && to === ME) ||
                  (type === 'investment' && action !== 'buy')
                    ? 'Into account'
                    : 'From account'
                }
              >
                <AccountSelect
                  value={onePayer && paying.length ? jointId(paying[0]) : accountId}
                  onChange={pickSource}
                  none="No account"
                  filter={id =>
                    (!sameMoney || sameMoney(id)) &&
                    (own(id) ||
                      (!iou &&
                        // In a bill of a simple group, or one that several paid, a joint group is chosen by name.
                        (type !== 'shared' || (onePayer && (!billGroup || fits(groupAt(id)!.id, billGroup))))))
                  }
                />
              </Field>
            )
          )}
          {!onePayer &&
            paying.filter(hasAccounts).map(g => (
              <Field key={g} label={`Account of ${personName(d, g)}`}>
                <AccountSelect
                  value={jointId(g)}
                  onChange={id => setJointIds(o => ({ ...o, [g]: id ?? '' }))}
                  none="No account"
                  filter={id => groupAt(id)?.id === g && (sameMoney ?? (x => !account || currencyOf(x) === cur))(id)}
                />
              </Field>
            ))}
          {through && type === 'transfer' && !(accountId && toAccountId) && (
            <Field label={groupAt(toAccountId) ? 'Put in by' : 'Taken out by'}>
              <select value={member} onChange={x => setMember(x.target.value)}>
                {membersOf(through).map(p => (
                  <option key={p} value={p}>
                    {personName(d, p)}
                  </option>
                ))}
                <option value="">Not said</option>
              </select>
            </Field>
          )}
          <Field label={recurring ? 'First date' : 'Date'} error={e('date')}>
            <DateBox value={date} onChange={setDate} />
          </Field>
          {cross && (
            <Field label={`Arrives as (${toAccount.currency})`}>
              <Amount cur={toAccount.currency} value={toAmount ?? suggested ?? undefined} onChange={setToAmount} />
            </Field>
          )}
          {type === 'investment' && (
            <Field
              label="Action"
              hint={
                action === 'dividend'
                  ? 'Counts as income.'
                  : `Does not count as spending. Update the holding ${through ? `on the page of ${through.name}` : 'on the Investments page'}.`
              }
            >
              <select value={action} onChange={x => setAction(x.target.value as typeof action)}>
                <option value="buy">Buy</option>
                <option value="sell">Sell</option>
                <option value="dividend">Dividend</option>
              </select>
            </Field>
          )}
        </div>
        {lines && (
          <AccountLines
            lines={lines}
            parts={parts!}
            total={mine}
            cur={cur}
            error={e('accounts')}
            filter={id => own(id) && (sameMoney ?? (x => !account || currencyOf(x) === cur))(id)}
            onChange={changeLines}
          />
        )}
        {canSplit && !lines && live.filter(a => a.currency === cur && own(a.id)).length > 1 && (
          <button
            type="button"
            className="link"
            onClick={() => setFromLines([{ accountId: account?.id ?? '' }, { accountId: '' }])}
          >
            Split across several accounts
          </button>
        )}
        {(type === 'shared' || iou) && usesAccount && (
          <small>Only you can see which accounts you used. The others see how much you paid, not from where.</small>
        )}
        {through && (
          <small>
            Everyone in {through.name} sees this.
            {type === 'transfer'
              ? accountId &&
                toAccountId &&
                !(groupAt(accountId) && groupAt(toAccountId)) &&
                ' Not which account of yours.'
              : ` ${
                  type === 'refund'
                    ? 'It is money back for the group'
                    : type === 'income' || action === 'dividend'
                      ? 'It is an income of the group'
                      : `The group ${action === 'sell' ? 'sells' : 'buys'} it`
                }, and your part counts as yours.`}
          </small>
        )}
        {type === 'shared' && <SplitEditor s={split} set={setSplit} total={total} cur={cur} showErrors={tried} />}
        {type === 'shared' && tried && errors.split === 'Add someone to split with.' && (
          <small className="err" role="alert">
            {errors.split}
          </small>
        )}
        {iou && (
          <div className="grid2">
            <PersonField label={type === 'loan' ? 'Lent by' : 'Paid by'} value={from} set={setFrom} other={to} />
            <PersonField
              label={type === 'loan' ? 'Borrowed by' : 'Paid to'}
              value={to}
              set={setToPerson}
              other={from}
            />
            {e('iou') && (
              <small className="err" role="alert">
                {errors.iou}
              </small>
            )}
            {places.length > 0 && (
              <Field label="Group">
                <select
                  value={split.groupId ?? ''}
                  onChange={x => setSplit({ ...split, groupId: x.target.value || undefined })}
                >
                  <option value="">No group</option>
                  {places.map(g => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </div>
        )}
        {spending.map(g => (
          <div key={g}>
            <TagPicker
              single
              of={g}
              label={`Category of ${personName(d, g)}`}
              value={categoryAt(g) ? [categoryAt(g)!] : []}
              onChange={([id]) => setCategories(c => ({ ...c, [g]: id ?? '' }))}
            />
            <small>Everyone in {personName(d, g)} sees the category.</small>
          </div>
        ))}
        {tagged &&
          (tagSplits ? (
            <div className="field">
              <span>Split across tags</span>
              {tagSplits.map((t, i) => (
                <div className="tagline" key={i}>
                  <TagPicker
                    single
                    label={`Tag ${i + 1}`}
                    value={t.tagId ? [t.tagId] : []}
                    onChange={v => setLine(i, { tagId: v[0] ?? '' })}
                  />
                  <Amount
                    aria-label={`Tag ${i + 1} amount`}
                    cur={cur}
                    value={tagLines![i].typed ? tagLines![i].amount : i === restLine ? t.amount : undefined}
                    placeholder="0"
                    onChange={v => setLine(i, { amount: v, typed: true })}
                    onBlur={() => tagLines![i].amount === undefined && setLine(i, { typed: false })}
                  />
                  <button
                    type="button"
                    className="icon"
                    aria-label={`Remove line ${i + 1}`}
                    onClick={() => {
                      const l = tagLines!.filter((_, k) => k !== i);
                      if (l.length > 1) setTagLines(l);
                      else stopSplit(l);
                    }}
                  >
                    <Icon n="x" size={16} />
                  </button>
                </div>
              ))}
              <div className="row wrap">
                <button type="button" onClick={() => setTagLines([...tagLines!, { tagId: '' }])}>
                  Add tag
                </button>
                <button type="button" onClick={() => stopSplit(tagLines!)}>
                  Don’t split
                </button>
                {splitLeft !== 0 && (
                  <small>{splitLeft > 0 ? `${fmt(splitLeft, cur)} left` : `${fmt(-splitLeft, cur)} too much`}</small>
                )}
              </div>
              {e('tags') && (
                <small className="err" role="alert">
                  {errors.tags}
                </small>
              )}
            </div>
          ) : (
            <>
              <TagPicker value={tags} onChange={setTags} label={spending.length ? 'Your own tags' : 'Tags'} />
              {spending.length > 0 && <small>Only you see these. Without any, the category counts as your tag.</small>}
              <button
                type="button"
                className="link"
                onClick={() =>
                  setTagLines(Array.from({ length: Math.max(2, tags.length) }, (_, i) => ({ tagId: tags[i] ?? '' })))
                }
              >
                Split across several tags
              </button>
            </>
          ))}
        {!tx && (
          <div className="grid2">
            <HowOften value={freq} never={!recurring} onChange={setFreq} />
            {freq && (
              <Field label="Until (optional)">
                <DateBox optional min={date} value={until} onChange={setUntil} />
              </Field>
            )}
          </div>
        )}
        {!tx && freq && (
          <label className="check">
            <input type="checkbox" checked={autoAdd} onChange={x => setAuto(x.target.checked)} /> Add automatically on
            the due date
          </label>
        )}
        {!tx && freq && (repeats || mixed) && (
          <small>
            {repeats
              ? `Everyone in ${repeats.name} sees it, and can change or stop it.${autoAdd ? ' Whoever opens ExFin first, each payment is added once.' : ''}`
              : `Someone from outside ${personName(d, mixed!)} is in it, so it is yours. The others see each payment once your ExFin has added it.`}
          </small>
        )}
        <button type="button" className="link" aria-expanded={more} onClick={() => setMore(!more)}>
          {more ? 'Fewer details' : 'More details'}
        </button>
        {more && (
          <>
            <div className="grid2">
              <Field label="Status">
                <select value={status} onChange={x => setStatus(x.target.value as TxStatus)}>
                  <option value="cleared">Cleared</option>
                  <option value="pending">Pending</option>
                  <option value="reconciled">Reconciled</option>
                </select>
              </Field>
              <Field label="Link" error={e('url')}>
                <input type="url" value={url} onChange={x => setUrl(x.target.value)} placeholder="https://" />
              </Field>
            </div>
            <Field label="Note">
              <textarea rows={2} value={memo} onChange={x => setMemo(x.target.value)} />
            </Field>
            {(d.settings.gst || gst) && canGst(type) && (
              <GstFields gst={gst} set={setGst} sale={type === 'income'} total={total} cur={cur} />
            )}
            <ReceiptField
              saved={attachmentId}
              file={file}
              reading={reading}
              onReading={setReading}
              onFile={setFile}
              onRemove={() => setAttachment(undefined)}
            />
          </>
        )}
        <div className="actions sticky">
          <button className="primary" disabled={busy || reading}>
            {tx || recurring ? 'Save changes' : 'Add transaction'}
          </button>
          {tx && (
            <button
              type="button"
              onClick={() => {
                onClose();
                go('rules?from=' + encodeURIComponent(description));
              }}
            >
              Make a rule
            </button>
          )}
          {tx && (
            <button type="button" className="danger" onClick={() => void del()}>
              Delete
            </button>
          )}
        </div>
      </form>
    </Sheet>
  );
}
/** The part of the form where the money comes from, or goes to, several accounts. */
function AccountLines({
  lines,
  parts,
  total,
  cur,
  error,
  filter,
  onChange,
}: {
  lines: AccountLine[];
  parts: number[];
  total: number;
  cur: string;
  error?: string;
  filter: (id: ID) => boolean;
  onChange: (l: AccountLine[]) => void;
}) {
  const left = total - parts.reduce((a, b) => a + b, 0),
    rest = lines.findIndex(x => !x.typed),
    set = (i: number, c: Partial<AccountLine>) => onChange(lines.map((x, k) => (k === i ? { ...x, ...c } : x)));
  return (
    <div className="field">
      <span>Split across accounts</span>
      {lines.map((x, i) => (
        <div className="tagline" key={i}>
          <AccountSelect
            label={`Account ${i + 1}`}
            value={x.accountId || undefined}
            none="No account"
            filter={filter}
            onChange={v => set(i, { accountId: v ?? '' })}
          />
          <Amount
            aria-label={`Account ${i + 1} amount`}
            cur={cur}
            value={x.typed ? x.amount : i === rest ? parts[i] : undefined}
            placeholder="0"
            onChange={v => set(i, { amount: v, typed: true })}
            onBlur={() => x.typed && x.amount === undefined && set(i, { typed: false })}
          />
          <button
            type="button"
            className="icon"
            aria-label={`Remove account ${i + 1}`}
            onClick={() => onChange(lines.filter((_, k) => k !== i))}
          >
            <Icon n="x" size={16} />
          </button>
        </div>
      ))}
      <div className="row wrap">
        <button type="button" onClick={() => onChange([...lines, { accountId: '' }])}>
          Add account
        </button>
        <button type="button" onClick={() => onChange([lines.find(x => x.accountId) ?? lines[0]])}>
          Use one account
        </button>
        {left !== 0 && <small>{left > 0 ? `${fmt(left, cur)} left` : `${fmt(-left, cur)} too much`}</small>}
      </div>
      {error && (
        <small className="err" role="alert">
          {error}
        </small>
      )}
    </div>
  );
}
/** The GST in the amount, and what a return asks for besides. */
function GstFields({
  gst,
  set,
  sale,
  total,
  cur,
}: {
  gst?: Gst;
  set: (g?: Gst) => void;
  sale: boolean;
  total: number;
  cur: string;
}) {
  const tax = gst ? taxIn(total, gst.rate) : 0,
    list = useId();
  return (
    <fieldset className="gst">
      <legend>GST</legend>
      <div className="grid2">
        <Field
          label="Rate in percent"
          hint={gst ? `${fmt(tax, cur)} GST, ${fmt(total - tax, cur)} without` : 'Empty: no GST'}
        >
          <input
            inputMode="decimal"
            list={list}
            defaultValue={gst?.rate}
            onChange={e => {
              const t = e.target.value.trim().replace(',', '.'),
                rate = Number(t);
              set(t && rate >= 0 && rate <= 100 ? { claim: !sale || undefined, ...gst, rate } : undefined);
            }}
          />
        </Field>
        <datalist id={list}>
          {RATES.map(r => (
            <option key={r} value={r} />
          ))}
        </datalist>
        {gst && (
          <Field label="Invoice number">
            <input
              value={gst.invoice ?? ''}
              maxLength={40}
              onChange={e => set({ ...gst, invoice: e.target.value || undefined })}
            />
          </Field>
        )}
      </div>
      {gst && (
        <>
          <Field
            label={sale ? 'Customer’s GST number (optional)' : 'Seller’s GST number (optional)'}
            error={
              gst.gstin && !goodGstin(gst.gstin)
                ? 'This is not a complete, correct GST number. You can still save.'
                : undefined
            }
          >
            <input
              value={gst.gstin ?? ''}
              maxLength={15}
              autoCapitalize="characters"
              autoComplete="off"
              onChange={e => set({ ...gst, gstin: e.target.value.toUpperCase().replace(/\s/g, '') || undefined })}
            />
          </Field>
          <label className="check">
            <input
              type="checkbox"
              checked={!!gst.inter}
              onChange={e => set({ ...gst, inter: e.target.checked || undefined })}
            />{' '}
            Between two states (IGST)
          </label>
          {!sale && (
            <label className="check">
              <input
                type="checkbox"
                checked={!!gst.claim}
                onChange={e => set({ ...gst, claim: e.target.checked || undefined })}
              />{' '}
              Business purchase whose GST I claim
            </label>
          )}
        </>
      )}
    </fieldset>
  );
}
function PersonField({ label, value, set, other }: { label: string; value?: ID; set: (id?: ID) => void; other?: ID }) {
  const d = useData();
  return (
    <div className="field">
      <span>{label}</span>
      {value ? (
        <button
          type="button"
          className="chip on"
          onClick={() => set(undefined)}
          aria-label={`Change ${personName(d, value)}`}
        >
          {personName(d, value)} <Icon n="x" size={12} />
        </button>
      ) : (
        <PersonPicker label={label} exclude={other ? [other] : []} onPick={set} joint />
      )}
    </div>
  );
}
/** Quick entry of several simple rows at once. */
export function BulkForm({ onClose }: { onClose: () => void }) {
  const d = useData(),
    blank = () => ({
      id: uid(),
      description: '',
      amount: undefined as number | undefined,
      income: false,
      date: today(),
      tags: [] as ID[],
    });
  const [rows, setRows] = useState(() => Array.from({ length: 4 }, blank)),
    [accountId, setAccount] = useState<ID | undefined>();
  const account = d.accounts.find(a => a.id === accountId),
    common = groupOf(account, d.groups),
    cur = account?.currency ?? d.settings.baseCurrency,
    good = rows.filter(r => r.amount && r.date),
    // Of a joint group's account, each row has one of the group's categories instead of my tags.
    fits = (id: ID) => d.tags.find(t => t.id === id)?.groupId === common?.id;
  useCurrencyChange(cur, (a, b) => setRows(rs => rs.map(r => ({ ...r, amount: rescale(r.amount, a, b) }))));
  const set = (i: number, o: Partial<ReturnType<typeof blank>>) =>
    setRows(rows.map((r, k) => (k === i ? { ...r, ...o } : r)));
  const save = async () => {
    try {
      await put(
        'transactions',
        ...good.map((r, i) => {
          const kinds = r.tags.filter(fits),
            t: Tx = {
              id: r.id,
              type: r.income ? 'income' : 'expense',
              date: r.date,
              amount: r.amount!,
              currency: cur,
              accountId,
              description: r.description.trim(),
              tags: common ? [] : kinds,
              status: 'cleared',
              createdAt: Date.now() + i,
            };
          return common ? withCategory(t, common.id, kinds[0]) : t;
        }),
      );
      toast(good.length === 1 ? '1 transaction added.' : `${good.length} transactions added.`);
      onClose();
    } catch (e) {
      fail(e);
    }
  };
  return (
    <Sheet wide title="Add several transactions" onClose={onClose}>
      <form
        onSubmit={e => {
          e.preventDefault();
          void save();
        }}
      >
        <Field
          label="Account"
          hint={common && `Everyone in ${common.name} sees these. They are payments and incomes of the group.`}
        >
          <AccountSelect value={accountId} onChange={setAccount} none="No account" />
        </Field>
        {rows.map((r, i) => (
          <div className="bulk" key={i}>
            <input
              aria-label={`Description ${i + 1}`}
              placeholder="Description"
              value={r.description}
              onChange={e => set(i, { description: e.target.value })}
            />
            <Amount
              aria-label={`Amount ${i + 1}`}
              placeholder="0"
              cur={cur}
              value={r.amount}
              onChange={amount => set(i, { amount })}
            />
            <select
              aria-label={`Type ${i + 1}`}
              value={r.income ? 'i' : 'e'}
              onChange={e => set(i, { income: e.target.value === 'i' })}
            >
              <option value="e">Expense</option>
              <option value="i">Income</option>
            </select>
            <DateBox aria-label={`Date ${i + 1}`} value={r.date} onChange={v => set(i, { date: v })} />
            <TagPicker
              value={r.tags.filter(fits)}
              onChange={tags => set(i, { tags })}
              label={`${common ? 'Category' : 'Tags'} ${i + 1}`}
              of={common?.id}
              single={!!common}
            />
          </div>
        ))}
        <button type="button" onClick={() => setRows([...rows, blank()])}>
          Add row
        </button>
        <div className="actions sticky">
          <button className="primary" disabled={!good.length}>
            {good.length ? `Add ${good.length}` : 'Add'}
          </button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Sheet>
  );
}
