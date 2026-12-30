/**
 * Shared bills, groups and activities. The people in them have a page of their own (people.tsx).
 * @module
 */
import { DateBox } from '../ui/DateBox';
import { useMemo, useState } from 'react';
import { ME, type Account, type Data, type Group, type Holding, type ID, type Trip, type Tx } from '../lib/types';
import { fmtDate, periodLabel, periodRange, today } from '../lib/dates';
import { showsPage } from '../lib/features';
import { gainOf, holdingsIn } from '../lib/invest';
import {
  activitiesOf,
  divide,
  equalParts,
  everyoneIn,
  followed,
  groupCost,
  headsOf,
  isIn,
  joinAs,
  jointOf,
  leaveAs,
  namedIn,
  membersOf,
  paidFor,
  partsOf,
  peopleWith,
  repeatsIn,
  sideOf,
  sidesOf,
  type JointGroup,
} from '../lib/joint';
import { breakdown, jointBudgets, monthlyTrend, nextDate } from '../lib/planning';
import { repeatingCosts } from '../lib/reports';
import { tripDates, tripPage, tripReport, tripSpent } from '../lib/trip';
import { BudgetForm, JointRows, type Editing } from '../ui/Budget';
import { Bars, ColumnChart, Meter } from '../ui/charts';
import { tripPdf } from '../ui/tripPdf';
import { fmt } from '../lib/money';
import { tagIcon } from '../lib/tagicons';
import {
  accountsIn,
  balances,
  groupNets,
  inRange,
  isLiquid,
  LIABILITY,
  outsideDebts,
  putIn,
  sumLines,
  tagPath,
  toBase,
} from '../lib/ledger';
import { simplify } from '../lib/split';
import {
  Amount,
  Card,
  Confirm,
  Empty,
  fail,
  Field,
  go,
  Icon,
  Money,
  Moved,
  namesOf,
  Page,
  personName,
  Seg,
  Sheet,
  shareFile,
  shareText,
  Stepper,
  useData,
  useRoute,
  Wait,
} from '../ui/common';
import { Num, PersonPicker } from '../ui/SplitEditor';
import { change, update, remove, uid } from '../data/store';
import { dropRepeats } from '../data/actions';
import { useAct } from '../ui/act';
import { Gain, HoldingForm, HoldingRows, investsIn, PricesForm } from '../ui/Holdings';
import { DueRows, dueOf, RepeatRows } from '../ui/Repeat';
import { ACCOUNT_TYPES, monthName, TxList } from '../ui/TxList';
import { Deleted } from '../ui/Friends';
import { leaveGroup } from '../sync/share';
import { syncNow } from '../sync/engine';

/** The Shared page: groups, activities, and every bill with someone else in it. */
export function SharedPage() {
  const d = useData(),
    act = useAct(),
    { id } = useRoute(),
    [form, setForm] = useState<'group' | 'trip' | null>(null),
    bills = useMemo(() => d.transactions.filter(t => t.shared), [d]);
  const g = d.groups.find(x => x.id === id);
  if (g) return <GroupDetail g={g} />;
  // People had their page here before. Links and bookmarks from then still work.
  if (d.people.some(x => x.id === id)) return <Moved to={`people/${id}`} />;
  const split = (
    <button className="primary" onClick={() => act.add({ type: 'shared' })}>
      Split a bill
    </button>
  );
  return (
    <Page
      title="Shared"
      actions={
        <>
          <button onClick={() => setForm('group')}>Add group</button>
          <button onClick={() => setForm('trip')}>Add activity</button>
          {split}
        </>
      }
    >
      {d.people.length > 0 && (
        <p>
          <a className="button" href="#/people">
            See what each person owes
          </a>
        </p>
      )}
      <GroupList title="Activities" groups={d.groups.filter(x => x.trip && !x.archived)} />
      <GroupList title="Groups" groups={d.groups.filter(x => !x.trip && !x.archived)} />
      {bills.length > 0 ? (
        <Card title="Shared transactions">
          <TxList txs={bills} />
        </Card>
      ) : (
        <Card>
          <Empty
            text="Split rent, trips or dinners with anyone. They don’t need an account: add a name, and ExFin keeps track of who owes what. You can invite them later, so they see the bills too."
            action={split}
          />
        </Card>
      )}
      {d.groups.some(x => x.archived) && (
        <details className="card">
          <summary>Archived</summary>
          <ul className="rows">
            {d.groups
              .filter(x => x.archived)
              .map(x => (
                <li key={x.id}>
                  <button onClick={() => go(`shared/${x.id}`)}>
                    <span>{x.name}</span>
                  </button>
                </li>
              ))}
          </ul>
        </details>
      )}
      <Deleted />
      {form && <GroupForm trip={form === 'trip'} onClose={() => setForm(null)} />}
    </Page>
  );
}
/**
 * A group's bills and payments. For a joint group, also those with people from outside it, and those of an activity that
 * one of its people paid for others.
 */
function billsOf(g: Group, d: Data): Tx[] {
  if (!g.joint) return d.transactions.filter(t => t.shared?.groupId === g.id);
  const activities = new Map(activitiesOf(d.groups, g.id).map(a => [a.id, a]));
  return d.transactions.filter(t => {
    const a = activities.get(t.shared?.groupId ?? '');
    return (
      isIn(t, g.id) ||
      (!!a && [...Object.keys({ ...t.shared!.payers, ...t.shared!.shares })].some(p => sideOf(a, p) === g.id))
    );
  });
}
function GroupList({ title, groups }: { title: string; groups: Group[] }) {
  const d = useData();
  if (!groups.length) return null;
  return (
    <Card title={title}>
      <ul className="rows">
        {groups.map(x => {
          const nets = x.joint?.noDebts ? undefined : groupNets(d.transactions, x.id, d.groups),
            mine = sideOf(x, ME);
          return (
            <li key={x.id}>
              <button onClick={() => go(`shared/${x.id}`)}>
                <span>
                  {x.name}
                  <small>
                    {[x.trip && tripDates(x.trip), x.joint && 'Joint group', `${everyoneIn(x).length} people`]
                      .filter(Boolean)
                      .join(', ')}
                  </small>
                </span>
                {nets && (
                  <Net
                    by={Object.fromEntries(Object.entries(nets).map(([c, n]) => [c, n[mine] ?? 0]))}
                    who={mine === ME ? undefined : personName(d, mine)}
                  />
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
/** @param who the joint group it is about, instead of you */
const Net = ({ by, who }: { by: Record<string, number>; who?: string }) => {
  const e = Object.entries(by).filter(([, v]) => v);
  return e.length ? (
    <span className="bal">
      {e.map(([c, v]) => (
        <span key={c}>
          <small>{who ? `${who} ${v > 0 ? 'is owed' : 'owes'}` : v > 0 ? 'you are owed' : 'you owe'}</small>{' '}
          <b className={`num ${v > 0 ? 'pos' : 'neg'}`}>{fmt(Math.abs(v), c)}</b>
        </span>
      ))}
    </span>
  ) : (
    <small>settled up</small>
  );
};
/** A payment that settles what is open. */
interface Pay {
  from: ID;
  to: ID;
  amount: number;
  c: string;
  /** Of a joint group's page: it is with someone from outside, and belongs to this activity, or to no group. */
  out?: { activity?: Group };
}
function GroupDetail({ g }: { g: Group }) {
  const d = useData(),
    act = useAct(),
    [edit, setEdit] = useState<{ join?: JointGroup } | null>(null),
    [del, setDel] = useState(false),
    [leave, setLeave] = useState(false),
    open = !!g.share?.s,
    seen = d.people.filter(p => p.link && g.memberIds.includes(p.id)),
    joint = jointOf(d.groups).get(g.id),
    debts = !g.joint?.noDebts,
    txs = useMemo(() => billsOf(g, d), [d, g]),
    nets = groupNets(txs, g.id, d.groups),
    // All that the group spends, whoever paid it.
    whole = useMemo<Data>(() => ({ ...d, scope: { who: 'group', groups: [g.id] } }), [d, g.id]);
  const between = (n: Record<string, Record<ID, number>>) =>
      Object.entries(n).flatMap(([c, x]) => simplify(x).map(s => ({ ...s, c }))),
    outside = !joint
      ? []
      : Object.entries(outsideDebts(txs, joint)).flatMap(([c, all]) =>
          Object.entries(all)
            .filter(([, v]) => v)
            .map(([p, v]) => ({ from: v > 0 ? p : g.id, to: v > 0 ? g.id : p, amount: Math.abs(v), c, out: {} })),
        ),
    activities = joint ? activitiesOf(d.groups, g.id) : [],
    away = activities.flatMap(activity =>
      between(groupNets(txs, activity.id, d.groups))
        .filter(p => p.from === g.id || p.to === g.id)
        .map(p => ({ ...p, out: { activity } })),
    ),
    plans: Pay[] = debts ? [...between(nets), ...outside, ...away] : [];
  const used =
    txs.length > 0 ||
    activities.length > 0 ||
    d.accounts.some(a => a.groupId === g.id) ||
    d.recurring.some(r => isIn(r.template, g.id));
  const curs = [...new Set(txs.filter(t => t.type === 'shared').map(t => t.currency))],
    total = (c: string) =>
      txs
        .filter(t => t.type === 'shared' && t.currency === c)
        .reduce((a, t) => a + (joint ? groupCost(t, joint).all : t.amount), 0);
  const settled = 'Everyone is settled up.',
    summary = () =>
      [
        `${g.name}\n${curs.map(c => `Total spent: ${fmt(total(c), c)}`).join('\n')}`,
        ...(debts
          ? [
              plans.length
                ? plans
                    .map(
                      p =>
                        `${p.from === ME ? 'I pay' : `${personName(d, p.from)} pays`} ${p.to === ME ? 'me' : personName(d, p.to)} ${fmt(p.amount, p.c)}`,
                    )
                    .join('\n')
                : settled,
            ]
          : []),
      ].join('\n\n');
  return (
    <Page
      title={g.name}
      actions={
        <>
          <button onClick={() => void shareText(g.name, summary())}>
            <Icon n="share" size={16} /> Share summary
          </button>
          <button onClick={() => setEdit({})}>Edit</button>
          {open && <button onClick={() => setLeave(true)}>Leave</button>}
          {used || open ? (
            <button onClick={() => update('groups', g.id, { archived: !g.archived }).catch(fail)}>
              {g.archived ? 'Restore' : 'Archive'}
            </button>
          ) : (
            <button className="danger" onClick={() => setDel(true)}>
              Delete
            </button>
          )}
        </>
      }
    >
      <button className="link back" onClick={() => go('shared')}>
        <Icon n="left" size={16} /> Shared
      </button>
      {open && (
        <p className="muted">
          Shared in ExFin{seen.length > 0 && ` with ${seen.map(p => p.name).join(', ')}`}. Everyone in it who uses ExFin
          can edit the group and its bills.
        </p>
      )}
      {g.trip && <TripCard g={g} />}
      {g.trip && <SidesCard g={g} onJoin={join => setEdit({ join })} />}
      {joint && <JointAccounts g={joint} />}
      {joint && <JointHoldings g={joint} d={whole} />}
      {joint && <JointPlans g={joint} />}
      {joint && <JointRepeats g={joint} d={whole} />}
      {joint && <JointCard g={joint} d={whole} txs={txs} />}
      {activities.length > 0 && (
        <Card title="Activities">
          <ul className="rows">
            {activities.map(a => (
              <li key={a.id}>
                <button onClick={() => go(`shared/${a.id}`)}>
                  <span>
                    {a.name}
                    {tripDates(a.trip ?? {}) && <small>{tripDates(a.trip ?? {})}</small>}
                  </span>
                  <span>
                    <small>share of {g.name}</small>{' '}
                    <Money
                      v={sumLines(
                        txs.filter(t => t.shared?.groupId === a.id),
                        'expense',
                        whole,
                      )}
                      cur={d.settings.baseCurrency}
                    />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {debts && (
        <Card
          title="Who pays whom"
          aside={
            !joint && (
              <button className="primary" onClick={() => act.add({ type: 'shared', groupId: g.id })}>
                Add bill
              </button>
            )
          }
        >
          {plans.length ? (
            <ul className="rows">
              {plans.map((p, i) => (
                <li key={i}>
                  <div>
                    <span>
                      {personName(d, p.from)} {p.from === ME ? 'pay' : 'pays'}{' '}
                      {p.to === ME ? 'you' : personName(d, p.to)}
                      {p.out?.activity && <small>{p.out.activity.name}</small>}
                    </span>
                    <span className="row">
                      <b className="num">{fmt(p.amount, p.c)}</b>
                      <button
                        onClick={() =>
                          act.add({
                            type: 'settlement',
                            from: p.from,
                            to: p.to,
                            amount: p.amount,
                            currency: p.c,
                            // Someone from outside is not in the group. The payment is between the two of them, or
                            // belongs to the activity that they are in together.
                            groupId: p.out ? p.out.activity?.id : g.id,
                          })
                        }
                      >
                        Settle
                      </button>
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">{settled}</p>
          )}
          {plans.length > 0 && <small>Debts are combined into as few payments as possible.</small>}
        </Card>
      )}
      {debts &&
        Object.entries(nets).map(([c, n]) => (
          <Card
            key={c}
            title={`Balances${Object.keys(nets).length > 1 ? ` in ${c}` : ''}`}
            aside={<span className="muted">{fmt(total(c), c)} spent together</span>}
          >
            <ul className="rows">
              {Object.entries(n).map(([p, v]) => (
                <li key={p}>
                  <div>
                    <span>
                      {personName(d, p)}
                      {g.sides && peopleWith(g, p).length > 0 && <small>{namesOf(d, peopleWith(g, p))}</small>}
                    </span>
                    <span>
                      <small>{v > 0 ? 'gets back' : v < 0 ? 'owes' : 'settled'}</small>{' '}
                      {v ? <b className={`num ${v > 0 ? 'pos' : 'neg'}`}>{fmt(Math.abs(v), c)}</b> : null}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      {txs.length ? (
        <Card title="Bills and payments">
          <TxList txs={txs} eyes={joint && whole} />
        </Card>
      ) : (
        <Empty text={g.trip ? 'No bills for this activity yet.' : 'No bills in this group yet.'} />
      )}
      {txs.some(t => t.shared!.groupId === g.id) && <Outside g={g} />}
      {leave && (
        <Confirm
          title={`Leave ${g.name}?`}
          text={`You keep a copy of the bills${joint ? ' and joint accounts' : ''} as they are now. Changes no longer reach you, and yours no longer reach the others.${joint ? ' What the group pays again and again goes on for them, and stops for you.' : ''}`}
          label="Leave group"
          onClose={() => setLeave(false)}
          onYes={async () => {
            await leaveGroup(g.share!.s);
            await syncNow();
            await dropRepeats(g.id);
          }}
        />
      )}
      {edit && <GroupForm g={g} join={edit.join} onClose={() => setEdit(null)} />}
      {del && (
        <Confirm
          title={`Delete ${g.name}?`}
          text="It has no bills yet. The people in it stay in ExFin."
          label={g.trip ? 'Delete activity' : 'Delete group'}
          onClose={() => setDel(false)}
          onYes={async () => {
            await remove('groups', g.id);
            go('shared');
          }}
        />
      )}
    </Page>
  );
}
/** Who shares an activity: people, and joint groups that take part as one. Offers it to a joint group of mine. */
function SidesCard({ g, onJoin }: { g: Group; onJoin: (joint: JointGroup) => void }) {
  const d = useData(),
    offer = sideOf(g, ME) === ME ? [...jointOf(d.groups).values()].filter(j => !j.archived) : [],
    sides = sidesOf(g);
  // Without any joint group there is nothing to say here that the balances don't.
  if (!offer.length && !sides.some(s => peopleWith(g, s).length)) return null;
  return (
    <Card title="Who takes part">
      <ul className="rows">
        {sides.map(s => (
          <li key={s}>
            <div>
              <span>
                {personName(d, s)}
                {peopleWith(g, s).length > 0 && <small>{namesOf(d, peopleWith(g, s))}</small>}
              </span>
              {peopleWith(g, s).length > 0 && <small>counts as one</small>}
            </div>
          </li>
        ))}
      </ul>
      {offer.length > 0 && !g.archived && (
        <>
          <p className="muted">
            Is a joint group of yours in it? Then it can take part as one: it pays, shares and settles like one person.
          </p>
          <div className="row wrap">
            {offer.map(j => (
              <button key={j.id} onClick={() => onJoin(j)}>
                Take part as {j.name}
              </button>
            ))}
          </div>
        </>
      )}
    </Card>
  );
}
/** Kinds of account that hold something other than money. */
const OWNS = ['investment', 'house', 'vehicle'];
/** What a joint group has in its accounts, my part of it, and who put how much in. */
function JointAccounts({ g }: { g: JointGroup }) {
  const d = useData(),
    act = useAct(),
    s = d.settings,
    cur = s.baseCurrency,
    bal = useMemo(() => balances(d), [d]),
    list = accountsIn(d, g.id),
    live = list.filter(a => !a.archived),
    main = live.find(isLiquid) ?? live[0],
    total = list.reduce((x, a) => x + toBase(bal[a.id], a.currency, s), 0),
    moves = useMemo(() => putIn(d, g), [d, g]),
    sum = (fits: (a: Account) => boolean) =>
      list.filter(fits).reduce((x, a) => x + toBase(bal[a.id], a.currency, s), 0),
    // What it is made of, where there is more than money in the bank.
    parts: [string, number][] = [
      ['in everyday accounts', sum(a => !OWNS.includes(a.type) && !LIABILITY.includes(a.type))],
      ['in investments', sum(a => a.type === 'investment')],
      ['in house and vehicles', sum(a => a.type === 'house' || a.type === 'vehicle')],
      ['on cards and loans', sum(a => LIABILITY.includes(a.type))],
    ],
    made = parts.filter(([, v]) => v),
    add = () => go(`accounts?new=1&group=${g.id}`);
  if (!list.length)
    return (
      <Card title="Joint accounts">
        <Empty
          text={`Add the bank account, cash or card that ${g.name} pays with. Everyone in the group sees what goes in and out.`}
          action={<button onClick={add}>Add joint account</button>}
        />
      </Card>
    );
  return (
    <Card
      title="Joint accounts"
      aside={
        <button className="link" onClick={add}>
          Add account
        </button>
      }
    >
      <div>
        <p className="hero">{fmt(total, cur)}</p>
        <p className="muted">
          {made.length > 1 ? 'is all that the group has' : 'in the accounts of the group'}. Your part is{' '}
          <b>{fmt(divide(total, g)[ME], cur)}</b>.
        </p>
      </div>
      {made.length > 1 && (
        <ul className="rows">
          {made.map(([what, v]) => (
            <li key={what}>
              <div>
                <span>{what.replace(/^./, c => c.toUpperCase())}</span>
                <Money v={v} cur={cur} />
              </div>
            </li>
          ))}
        </ul>
      )}
      {made.length > 1 && <h3>Accounts</h3>}
      <ul className="rows">
        {list.map(a => (
          <li key={a.id}>
            <button onClick={() => go(`accounts/${a.id}`)}>
              <span>
                {a.name}
                <small>
                  {ACCOUNT_TYPES[a.type]}
                  {a.archived && ', archived'}
                </small>
              </span>
              <Money v={bal[a.id]} cur={a.currency} />
            </button>
          </li>
        ))}
      </ul>
      {live.length > 0 && (
        <div className="row wrap">
          <button onClick={() => act.add({ type: 'transfer', toAccountId: main.id })}>Put money in</button>
          <button onClick={() => act.add({ type: 'transfer', accountId: main.id })}>Take money out</button>
          <button onClick={() => act.add({ type: 'income', accountId: main.id })}>Add income</button>
        </div>
      )}
      {moves.length > 0 && (
        <>
          <h3>Who put money in</h3>
          <ul className="rows">
            {moves.map(x => (
              <li key={x.id}>
                <div>
                  <span>
                    {personName(d, x.id)}
                    {x.out > 0 && (
                      <small>
                        {fmt(x.in, cur)} in, {fmt(x.out, cur)} out
                      </small>
                    )}
                  </span>
                  <Money v={x.in - x.out} cur={cur} />
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
/**
 * What a joint group holds in investments, and what that gained. The same for everyone in it.
 * @param d all data, looked at as the group
 */
function JointHoldings({ g, d }: { g: JointGroup; d: Data }) {
  const cur = d.settings.baseCurrency,
    accounts = investsIn(d, g.id),
    list = holdingsIn(d),
    { total, paid, gain } = gainOf(d, list),
    [form, setForm] = useState<Holding | 'new' | null>(null),
    [prices, setPrices] = useState(false);
  // Hidden in the basic view, like the Investments page, as long as there is nothing in it.
  if (!list.length && !accounts.length && !showsPage(d.settings, 'investments')) return null;
  return (
    <Card title="Investments">
      {list.length > 0 ? (
        <>
          <div>
            <p className="hero">{fmt(total, cur)}</p>
            <Gain gain={gain} paid={paid} cur={cur} />
            <p className="muted">
              Your part is <b>{fmt(divide(total, g)[ME], cur)}</b>.
            </p>
          </div>
          <HoldingRows list={list} named={new Set(list.map(h => h.accountId)).size > 1} onEdit={setForm} />
        </>
      ) : (
        <p className="muted">
          Shares, funds, gold or deposits that {g.name} owns together. Everyone in the group sees what they are worth.
        </p>
      )}
      <div className="row wrap">
        {accounts.length > 0 ? (
          <button onClick={() => setForm('new')}>Add holding</button>
        ) : (
          <button onClick={() => go(`accounts?new=1&type=investment&group=${g.id}`)}>Add investment account</button>
        )}
        {list.length > 0 && <button onClick={() => setPrices(true)}>Update prices</button>}
      </div>
      {prices && <PricesForm list={list} onClose={() => setPrices(false)} />}
      {form && (
        <HoldingForm h={form === 'new' ? undefined : form} accountId={accounts[0]?.id} onClose={() => setForm(null)} />
      )}
    </Card>
  );
}
/** The limits and targets of a joint group, the same for everyone in it. */
function JointPlans({ g }: { g: JointGroup }) {
  const d = useData(),
    list = useMemo(() => jointBudgets(d, g.id), [d, g.id]),
    [form, setForm] = useState<Editing | null>(null),
    add = (target: boolean) => setForm({ target, group: g.id });
  return (
    <Card
      title="Budgets"
      aside={
        <button className="link" onClick={() => go('tags')}>
          Categories
        </button>
      }
    >
      {list.length > 0 ? (
        <JointRows list={list} when={today()} onEdit={setForm} />
      ) : (
        <p className="muted">
          Set a limit for all that {g.name} spends, or for one category such as groceries. Everyone in the group sees
          what is left.
        </p>
      )}
      <div className="row wrap">
        <button onClick={() => add(false)}>Add budget</button>
        <button onClick={() => add(true)}>Add target</button>
      </div>
      {form && <BudgetForm {...form} onClose={() => setForm(null)} />}
    </Card>
  );
}
/**
 * What a joint group pays again and again, the same for everyone in it.
 * @param d all data, looked at as the group
 */
function JointRepeats({ g, d }: { g: JointGroup; d: Data }) {
  const act = useAct(),
    list = useMemo(
      () =>
        d.recurring
          .filter(r => repeatsIn(r, d.groups)?.id === g.id)
          .map(r => ({ r, next: nextDate(r) ?? '9' }))
          .sort((a, b) => a.next.localeCompare(b.next))
          .map(x => x.r),
      [d, g.id],
    ),
    month = useMemo(() => repeatingCosts({ ...d, recurring: list }, 'month').total, [d, list]),
    due = dueOf(list),
    from = d.accounts.find(a => a.groupId === g.id && !a.archived && isLiquid(a));
  return (
    <Card
      title="Repeating payments"
      aside={
        list.length > 0 && (
          <button className="link" onClick={() => go('recurring')}>
            Calendar
          </button>
        )
      }
    >
      {list.length === 0 ? (
        <p className="muted">
          Rent, school fees or a subscription that {g.name} pays again and again. Everyone in the group sees them, and
          ExFin adds each payment once.
        </p>
      ) : (
        month > 0 && (
          <p>
            <b className="num">{fmt(month, d.settings.baseCurrency)}</b> a month on average.
          </p>
        )
      )}
      {due.length > 0 && (
        <>
          <h3>Due now</h3>
          <DueRows due={due} inGroup />
          <h3>All of them</h3>
        </>
      )}
      {list.length > 0 && <RepeatRows list={list} inGroup />}
      <div className="row wrap">
        <button
          onClick={() =>
            act.add({ ...(from ? { accountId: from.id } : { type: 'shared', groupId: g.id }), freq: 'month' })
          }
        >
          Add repeating payment
        </button>
      </div>
    </Card>
  );
}
/**
 * What a joint group spent in a month: my part of it, who paid, and what it went to.
 * @param d all data, looked at as the group
 * @param txs the group's bills and payments
 */
function JointCard({ g, d, txs }: { g: JointGroup; d: Data; txs: Tx[] }) {
  const act = useAct(),
    s = d.settings,
    cur = s.baseCurrency,
    [off, setOff] = useState(0),
    r = periodRange('month', today(), s, off),
    month = txs.filter(t => inRange(t, r)),
    all = sumLines(month, 'expense', d),
    mine = month.reduce((a, t) => a + toBase(groupCost(t, g).mine, t.currency, s), 0),
    slices = breakdown(month, d, 'expense'),
    trend = useMemo(() => monthlyTrend({ ...d, transactions: txs }, 6), [d, txs]);
  const paid: Record<ID, number> = {};
  for (const t of month)
    for (const [p, v] of Object.entries(paidFor(t, g))) paid[p] = (paid[p] ?? 0) + toBase(v, t.currency, s);
  const payers = Object.entries(paid)
    .filter(([, v]) => v)
    .sort((a, b) => b[1] - a[1]);
  return (
    <Card
      title="Spending"
      aside={
        <button className="primary" onClick={() => act.add({ type: 'shared', groupId: g.id })}>
          Add payment
        </button>
      }
    >
      <Stepper label={periodLabel('month', r, s)} onStep={n => setOff(off + n)} />
      <div>
        <p className="hero">{fmt(all, cur)}</p>
        <p className="muted">
          spent by the group. Your part is <b>{fmt(mine, cur)}</b>.
        </p>
      </div>
      {payers.length > 0 && (
        <>
          <h3>Who paid</h3>
          <Bars cur={cur} rows={payers.map(([p, value]) => ({ key: p, name: personName(d, p), value }))} />
        </>
      )}
      {slices.some(x => x.tagId) && (
        <>
          <h3>What it went to</h3>
          <Bars
            cur={cur}
            onPick={k => go(`transactions?${k ? `tag=${k}` : `nocategory=${g.id}`}&from=${r.from}&to=${r.to}`)}
            rows={slices.slice(0, 8).map(x => ({
              key: x.tagId ?? '',
              name: x.tagId ? tagPath(d.tags, x.tagId) : 'No category',
              mark: tagIcon(d.tags, x.tagId),
              value: x.amount,
              pick: true,
            }))}
          />
        </>
      )}
      {trend.some(x => x.expense) && (
        <>
          <h3>Last 6 months</h3>
          <ColumnChart
            title="Spent in each of the last 6 months"
            labels={trend.map(x => monthName(x.date))}
            series={[{ name: 'Spent by the group', values: trend.map(x => x.expense), color: 'var(--series-1)' }]}
            cur={cur}
            height={160}
          />
        </>
      )}
    </Card>
  );
}
/** Dates, budget, what each day cost, and what your own part went to. */
function TripCard({ g }: { g: Group }) {
  const d = useData(),
    s = d.settings,
    t = g.trip!,
    cur = t.currency ?? s.baseCurrency,
    { spent, missing } = tripSpent(d.transactions, g, s),
    bills = d.transactions.filter(x => x.type === 'shared' && x.shared?.groupId === g.id),
    mine = breakdown(bills, d, 'expense'),
    days = [...new Set(bills.map(x => x.date))].sort();
  const perDay = days.map(
      day =>
        tripSpent(
          bills.filter(x => x.date === day),
          g,
          s,
        ).spent,
    ),
    left = (t.budget ?? 0) - spent;
  return (
    <Card title="Activity">
      {tripDates(t) && <p>{tripDates(t)}</p>}
      <p className="hero">{fmt(spent, cur)}</p>
      <p className="muted">
        spent together
        {days.length > 1 && `, ${fmt(Math.round(spent / days.length), cur)} on average for each day with a bill`}
      </p>
      {!!t.budget && (
        <div className="budget-mini">
          <div className="row">
            <span className="grow">Budget {fmt(t.budget, cur)}</span>
            <small>{left >= 0 ? `${fmt(left, cur)} left` : `${fmt(-left, cur)} over`}</small>
          </div>
          <Meter pct={spent / t.budget} label={`Budget: ${fmt(spent, cur)} of ${fmt(t.budget, cur)}`} />
        </div>
      )}
      {missing.length > 0 && (
        <p className="err">
          Bills in {missing.join(', ')} are left out. Add the exchange rate in Settings to count them.
        </p>
      )}
      {days.length > 1 && (
        <ColumnChart
          title="Spent on each day"
          labels={days.map(x => fmtDate(x, { day: 'numeric', month: 'short' }))}
          series={[{ name: 'Spent together', values: perDay, color: 'var(--series-1)' }]}
          cur={cur}
          height={160}
        />
      )}
      {mine.some(x => x.tagId) && (
        <>
          <h3>Your own part, by tag</h3>
          <Bars
            cur={s.baseCurrency}
            rows={mine.slice(0, 6).map(x => ({
              key: x.tagId ?? '',
              name: x.tagId ? tagPath(d.tags, x.tagId) : 'Untagged',
              mark: tagIcon(d.tags, x.tagId),
              value: x.amount,
            }))}
          />
        </>
      )}
    </Card>
  );
}
/** A copy of the bills for people who don't use ExFin. */
function Outside({ g }: { g: Group }) {
  const d = useData(),
    [name, setName] = useState(d.settings.name ?? ''),
    [busy, setBusy] = useState(false),
    file = `${g.name.replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'activity'}-${today()}`;
  const send = async (kind: 'pdf' | 'html') => {
    setBusy(true);
    try {
      const r = tripReport(d, g, name.trim() || 'Me', today());
      await shareFile(
        kind === 'pdf' ? await tripPdf(r) : new Blob([tripPage(r)], { type: 'text/html;charset=utf-8' }),
        `${file}.${kind}`,
      );
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="For people without ExFin">
      <p>
        Send a copy with all bills, everyone’s part and who pays whom. Your accounts, tags, notes and receipts are not
        in it. The copy is <b>not encrypted</b>: anyone who gets the file can read it.
      </p>
      <Field label="Your name in the copy">
        <input value={name} maxLength={60} placeholder="Me" onChange={e => setName(e.target.value)} />
      </Field>
      <div className="row wrap">
        <button disabled={busy} onClick={() => void send('pdf')}>
          <Icon n="file" size={16} /> {busy ? <Wait>Making it…</Wait> : 'As PDF'}
        </button>
        <button disabled={busy} onClick={() => void send('html')}>
          <Icon n="share" size={16} /> As web page
        </button>
      </div>
      <small>The web page is one file that opens in any browser, also without internet.</small>
    </Card>
  );
}
/** @param join a joint group of mine that is about to take part in the activity as one */
function GroupForm({ g, trip, join, onClose }: { g?: Group; trip?: boolean; join?: JointGroup; onClose: () => void }) {
  const d = useData(),
    [t, setT] = useState<Trip | undefined>(g?.trip ?? (trip ? { currency: d.settings.baseCurrency } : undefined)),
    word = t ? 'activity' : 'group',
    wrong = !!t?.from && !!t.to && t.to < t.from,
    [name, setName] = useState(g?.name ?? ''),
    [who, setWho] = useState<Pick<Group, 'memberIds' | 'sides'>>(() => {
      const now = { memberIds: g?.memberIds ?? [], sides: g?.sides };
      return join ? joinAs(now, join) : now;
    }),
    ids = who.memberIds,
    [joint, setJoint] = useState(!!g?.joint),
    [debts, setDebts] = useState(!g?.joint?.noDebts),
    // Everyone's part, as weights: 60 and 40 are the same as 3 and 2.
    [same, setSame] = useState(!g?.joint || equalParts(g)),
    [parts, setParts] = useState<Record<ID, number>>(() => (g?.joint ? Object.fromEntries(partsOf(g)) : {})),
    [newId] = useState(uid);
  const mine = jointOf(d.groups),
    sides = sidesOf(who),
    together = sides.filter(s => peopleWith(who, s).length > 0),
    // Of several joint groups of mine, one can take part: I would be in it twice.
    offer = t && sideOf(who, ME) === ME ? [...mine.values()].filter(j => !j.archived) : [],
    // One that is in bills of the activity can't go: they would name a group that the others don't know.
    stays = (s: ID) =>
      together.includes(s) &&
      d.transactions.some(b => g && b.shared?.groupId === g.id && (s in b.shared.payers || s in b.shared.shares));
  const members = membersOf({ memberIds: ids }),
    sum = members.reduce((a, p) => a + (parts[p] || 0), 0),
    nobody = joint && !same && !(sum > 0);
  /** The parts to save, always in the order they had, so that amounts are rounded as before. */
  const jointNow = () => ({
    categories: g?.joint?.categories,
    budgets: g?.joint?.budgets,
    parts: Object.fromEntries(
      [...new Set([...Object.keys(parts), ...members])]
        .filter(p => members.includes(p))
        .map(p => [p, same ? 1 : parts[p] || 0]),
    ),
    ...(!debts && { noDebts: true as const }),
  });
  return (
    <Sheet title={`${g ? 'Edit' : 'Add'} ${word}`} onClose={onClose}>
      <form
        onSubmit={async e => {
          e.preventDefault();
          if (!name.trim() || !ids.length || wrong || nobody) return;
          const id = g?.id ?? newId,
            // With whoever has come into my joint group since, or left it.
            named = namedIn(d.transactions, id),
            now = together.reduce((x, s) => (mine.has(s) ? joinAs(x, mine.get(s)!, named) : x), who),
            next: Group = {
              ...g,
              id,
              name: name.trim(),
              memberIds: now.memberIds,
              trip: t,
              ...((together.length || g?.sides) && { sides: now.sides }),
              ...(joint && { joint: jointNow() }),
            };
          try {
            await change(w => {
              w.put('groups', next);
              // Who comes into a joint group is in what it takes part in, too.
              if (joint) w.put('groups', ...followed(w.all('groups'), next, w.all('transactions')));
            });
            onClose();
            go(`shared/${id}`);
          } catch (x) {
            fail(x);
          }
        }}
      >
        <Field label={t ? 'Activity name' : 'Group name'}>
          <input
            data-focus
            required
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder={t ? 'Goa trip, birthday or course' : joint ? 'Our family' : 'Flatmates'}
          />
        </Field>
        {!t && !g?.joint && (
          <div className="field">
            <span>Kind of group</span>
            <Seg
              label="Kind of group"
              value={joint ? 'joint' : 'simple'}
              options={[
                ['simple', 'Simple group'],
                ['joint', 'Joint group'],
              ]}
              onChange={k => setJoint(k === 'joint')}
            />
            <small>
              {joint
                ? 'For a family or a couple. The group can pay and share like one more person, and you can see your spending with or without it.'
                : 'Split bills with each other. For flatmates, friends or a trip.'}
            </small>
            {joint && g && <small>Your bills stay as they are. A joint group can’t be made a simple one again.</small>}
          </div>
        )}
        {t && (
          <>
            <div className="grid2">
              <Field label="From (optional)">
                <DateBox optional value={t.from ?? ''} onChange={v => setT({ ...t, from: v || undefined })} />
              </Field>
              <Field label="To (optional)" error={wrong ? 'It ends before it begins.' : undefined}>
                <DateBox optional value={t.to ?? ''} onChange={v => setT({ ...t, to: v || undefined })} />
              </Field>
            </div>
            <Field label="Budget for all of you (optional)">
              <Amount
                cur={t.currency ?? d.settings.baseCurrency}
                value={t.budget}
                onChange={v => setT({ ...t, budget: v })}
              />
            </Field>
          </>
        )}
        <div className="field">
          <span>Members</span>
          <div className="row wrap">
            {sides.map(i =>
              i === ME || stays(i) ? (
                <span className="chip on" key={i}>
                  {personName(d, i)}
                </span>
              ) : (
                <button
                  type="button"
                  className="chip on"
                  key={i}
                  // Whoever was in it before stays, by themselves: only their own name takes someone out of an activity.
                  onClick={() => setWho(leaveAs(who, i, g?.memberIds))}
                  aria-label={`Remove ${personName(d, i)}`}
                >
                  {personName(d, i)} <Icon n="x" size={12} />
                </button>
              ),
            )}
          </div>
          {together.map(s => (
            <small key={s}>
              {personName(d, s)} counts as one: {namesOf(d, peopleWith(who, s))}.
              {stays(s) && ' It is in bills of this activity, so it stays.'}
            </small>
          ))}
          {offer.length > 0 && (
            <>
              <div className="row wrap">
                {offer.map(j => (
                  <button type="button" className="chip" key={j.id} onClick={() => setWho(joinAs(who, j))}>
                    <Icon n="plus" size={14} /> {j.name}
                  </button>
                ))}
              </div>
              <small>A joint group takes part as one: it pays, shares and settles like one person.</small>
            </>
          )}
          <PersonPicker
            exclude={[ME, ...ids, ...d.people.filter(p => p.joint).map(p => p.id)]}
            label={d.groups.some(x => !x.archived && x.id !== g?.id) ? 'Add a person or a whole group' : 'Add a person'}
            onPick={i => setWho({ ...who, memberIds: [...ids, i] })}
            groups={d.groups.filter(x => !x.archived && x.id !== g?.id)}
            onGroup={x =>
              // From an activity, families come as they were in it.
              setWho({
                memberIds: [...new Set([...ids, ...(t ? x.memberIds : everyoneIn(x).filter(p => p !== ME))])],
                sides: t && x.sides ? { ...who.sides, of: { ...x.sides.of, ...who.sides?.of } } : who.sides,
              })
            }
          />
        </div>
        {t && together.some(s => headsOf(who, s) > 1) && (
          <div className="field">
            <label className="check">
              <input
                type="checkbox"
                checked={!!who.sides!.heads}
                onChange={e => setWho({ ...who, sides: { ...who.sides!, heads: e.target.checked || undefined } })}
              />{' '}
              Split by the number of people
            </label>
            <small>
              {who.sides!.heads
                ? `Of a new bill, ${sides.map(s => `${personName(d, s)} ${s === ME ? 'get' : 'gets'} ${headsOf(who, s)}`).join(', ')} of ${everyoneIn(who).length} shares.`
                : 'A new bill is split equally between the names above. A group counts as one.'}
            </small>
          </div>
        )}
        {t && together.some(s => mine.has(s) && sideOf(g, ME) !== s) && (
          <p className="note">
            The others in this activity see the name of your group and who is in it. Its accounts, budgets and other
            bills stay with the group.
          </p>
        )}
        {joint && (
          <>
            <div className="field">
              <label className="check">
                <input
                  type="checkbox"
                  checked={same}
                  onChange={e => {
                    setSame(e.target.checked);
                    // Starts from equal parts in percent, which are easy to change to 60 and 40.
                    if (!e.target.checked)
                      setParts(Object.fromEntries(members.map(p => [p, Math.round(100 / members.length)])));
                  }}
                />{' '}
                Everyone has the same part
              </label>
              {!same &&
                members.map(p => (
                  <div className="split-row" key={p}>
                    <span className="grow">{personName(d, p)}</span>
                    <Num
                      label={`${personName(d, p)}: part`}
                      value={parts[p]}
                      onChange={v => setParts({ ...parts, [p]: Math.min(1e6, Math.max(0, v)) })}
                    />
                    <span className="num share">
                      {sum > 0 ? `${Math.round(((parts[p] || 0) / sum) * 1000) / 10}%` : ''}
                    </span>
                  </div>
                ))}
              {nobody && (
                <small className="err" role="alert">
                  Give at least one person a part.
                </small>
              )}
              <small>
                How much of what the group spends counts as each person’s own spending. It counts for earlier payments
                of the group too.
              </small>
            </div>
            <div className="field">
              <label className="check">
                <input type="checkbox" checked={debts} onChange={e => setDebts(e.target.checked)} /> Keep track of who
                owes whom
              </label>
              <small>
                {debts
                  ? 'If you pay something for the group, it owes you that amount until you settle up.'
                  : 'Whoever pays for the group is not owed anything for it.'}
              </small>
            </div>
          </>
        )}
        {joint
          ? ids.some(i => (!g?.joint || !g.memberIds.includes(i)) && d.people.find(p => p.id === i)?.link) && (
              <p className="note">
                People in the group who share with you will see everything it pays and shares, its accounts, its budgets
                and what repeats. Earlier payments and bills with others too.
              </p>
            )
          : ids.some(i => !g?.memberIds.includes(i) && d.people.find(p => p.id === i)?.link) && (
              <p className="note">People who share with you will see every bill in this group, earlier ones too.</p>
            )}
        {g?.memberIds.some(i => !ids.includes(i) && d.people.find(p => p.id === i)?.user) && (
          <p className="note">Anyone you remove keeps the bills they have already seen, but gets no later changes.</p>
        )}
        <div className="actions">
          <button className="primary" disabled={!name.trim() || !ids.length || nobody}>
            {`${g ? 'Save' : 'Add'} ${word}`}
          </button>
          {!t && g && !joint && (
            <button type="button" onClick={() => setT({ currency: d.settings.baseCurrency })}>
              Make it an activity
            </button>
          )}
        </div>
      </form>
    </Sheet>
  );
}
