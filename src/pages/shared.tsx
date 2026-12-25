/**
 * Shared bills, groups and activities. The people in them have a page of their own (people.tsx).
 * @module
 */
import { DateBox } from '../ui/DateBox';
import { useMemo, useState } from 'react';
import { ME, type Group, type ID, type Trip } from '../lib/types';
import { fmtDate, today } from '../lib/dates';
import { breakdown } from '../lib/planning';
import { tripDates, tripPage, tripReport, tripSpent } from '../lib/trip';
import { Bars, ColumnChart, Meter } from '../ui/charts';
import { tripPdf } from '../ui/tripPdf';
import { fmt } from '../lib/money';
import { tagIcon } from '../lib/tagicons';
import { groupNets, tagPath } from '../lib/ledger';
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
  Moved,
  Page,
  personName,
  Sheet,
  shareFile,
  shareText,
  useData,
  useRoute,
  Wait,
} from '../ui/common';
import { PersonPicker } from '../ui/SplitEditor';
import { put, update, remove, uid } from '../data/store';
import { useAct } from '../ui/act';
import { TxList } from '../ui/TxList';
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
function GroupList({ title, groups }: { title: string; groups: Group[] }) {
  const d = useData();
  if (!groups.length) return null;
  return (
    <Card title={title}>
      <ul className="rows">
        {groups.map(x => {
          const nets = groupNets(d.transactions, x.id);
          return (
            <li key={x.id}>
              <button onClick={() => go(`shared/${x.id}`)}>
                <span>
                  {x.name}
                  <small>
                    {[x.trip && tripDates(x.trip), `${x.memberIds.length + 1} people`].filter(Boolean).join(', ')}
                  </small>
                </span>
                <Net by={Object.fromEntries(Object.entries(nets).map(([c, n]) => [c, n[ME] ?? 0]))} />
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
const Net = ({ by }: { by: Record<string, number> }) => {
  const e = Object.entries(by).filter(([, v]) => v);
  return e.length ? (
    <span className="bal">
      {e.map(([c, v]) => (
        <span key={c}>
          <small>{v > 0 ? 'you are owed' : 'you owe'}</small>{' '}
          <b className={`num ${v > 0 ? 'pos' : 'neg'}`}>{fmt(Math.abs(v), c)}</b>
        </span>
      ))}
    </span>
  ) : (
    <small>settled up</small>
  );
};
function GroupDetail({ g }: { g: Group }) {
  const d = useData(),
    act = useAct(),
    [edit, setEdit] = useState(false),
    [del, setDel] = useState(false),
    [leave, setLeave] = useState(false),
    open = !!g.share?.s,
    seen = d.people.filter(p => p.link && g.memberIds.includes(p.id)),
    nets = groupNets(d.transactions, g.id);
  const txs = d.transactions.filter(t => t.shared?.groupId === g.id),
    plans = Object.entries(nets).flatMap(([c, n]) => simplify(n).map(s => ({ ...s, c })));
  const used = txs.length > 0 || d.recurring.some(r => r.template.shared?.groupId === g.id);
  const total = (c: string) =>
    txs.filter(t => t.type === 'shared' && t.currency === c).reduce((a, t) => a + t.amount, 0);
  const summary = () =>
    `${g.name}\n${Object.keys(nets)
      .map(c => `Total spent: ${fmt(total(c), c)}`)
      .join(
        '\n',
      )}\n\n${plans.length ? plans.map(p => `${p.from === ME ? 'I' : personName(d, p.from)} ${p.from === ME ? 'pay' : 'pays'} ${p.to === ME ? 'me' : personName(d, p.to)} ${fmt(p.amount, p.c)}`).join('\n') : 'Everyone is settled up.'}`;
  return (
    <Page
      title={g.name}
      actions={
        <>
          <button onClick={() => void shareText(g.name, summary())}>
            <Icon n="share" size={16} /> Share summary
          </button>
          <button onClick={() => setEdit(true)}>Edit</button>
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
      <Card
        title="Who pays whom"
        aside={
          <button className="primary" onClick={() => act.add({ type: 'shared', groupId: g.id })}>
            Add bill
          </button>
        }
      >
        {plans.length ? (
          <ul className="rows">
            {plans.map((p, i) => (
              <li key={i}>
                <div>
                  <span>
                    {personName(d, p.from)} {p.from === ME ? 'pay' : 'pays'} {p.to === ME ? 'you' : personName(d, p.to)}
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
                          groupId: g.id,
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
          <p className="muted">Everyone is settled up.</p>
        )}
        {plans.length > 0 && <small>Debts are combined into as few payments as possible.</small>}
      </Card>
      {Object.entries(nets).map(([c, n]) => (
        <Card
          key={c}
          title={`Balances${Object.keys(nets).length > 1 ? ` in ${c}` : ''}`}
          aside={<span className="muted">{fmt(total(c), c)} spent together</span>}
        >
          <ul className="rows">
            {Object.entries(n).map(([p, v]) => (
              <li key={p}>
                <div>
                  <span>{personName(d, p)}</span>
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
          <TxList txs={txs} />
        </Card>
      ) : (
        <Empty text={g.trip ? 'No bills for this activity yet.' : 'No bills in this group yet.'} />
      )}
      {txs.length > 0 && <Outside g={g} />}
      {leave && (
        <Confirm
          title={`Leave ${g.name}?`}
          text="You keep a copy of the bills as they are now. Changes no longer reach you, and yours no longer reach the others."
          label="Leave group"
          onClose={() => setLeave(false)}
          onYes={async () => {
            await leaveGroup(g.share!.s);
            await syncNow();
          }}
        />
      )}
      {edit && <GroupForm g={g} onClose={() => setEdit(false)} />}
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
function GroupForm({ g, trip, onClose }: { g?: Group; trip?: boolean; onClose: () => void }) {
  const d = useData(),
    [t, setT] = useState<Trip | undefined>(g?.trip ?? (trip ? { currency: d.settings.baseCurrency } : undefined)),
    word = t ? 'activity' : 'group',
    wrong = !!t?.from && !!t.to && t.to < t.from,
    [name, setName] = useState(g?.name ?? ''),
    [ids, setIds] = useState<ID[]>(g?.memberIds ?? []),
    [newId] = useState(uid);
  return (
    <Sheet title={`${g ? 'Edit' : 'Add'} ${word}`} onClose={onClose}>
      <form
        onSubmit={async e => {
          e.preventDefault();
          if (!name.trim() || !ids.length || wrong) return;
          const id = g?.id ?? newId;
          try {
            await put('groups', { ...g, id, name: name.trim(), memberIds: ids, trip: t });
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
            placeholder={t ? 'Goa trip, birthday or course' : 'Flatmates'}
          />
        </Field>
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
            <span className="chip on">You</span>
            {ids.map(i => (
              <button
                type="button"
                className="chip on"
                key={i}
                onClick={() => setIds(ids.filter(x => x !== i))}
                aria-label={`Remove ${personName(d, i)}`}
              >
                {personName(d, i)} <Icon n="x" size={12} />
              </button>
            ))}
          </div>
          <PersonPicker
            exclude={[ME, ...ids]}
            label={d.groups.some(x => !x.archived && x.id !== g?.id) ? 'Add a person or a whole group' : 'Add a person'}
            onPick={i => setIds([...ids, i])}
            groups={d.groups.filter(x => !x.archived && x.id !== g?.id)}
            onGroup={x => setIds([...new Set([...ids, ...x.memberIds])])}
          />
        </div>
        {ids.some(i => !g?.memberIds.includes(i) && d.people.find(p => p.id === i)?.link) && (
          <p className="note">People who share with you will see every bill in this group, earlier ones too.</p>
        )}
        {g?.memberIds.some(i => !ids.includes(i) && d.people.find(p => p.id === i)?.user) && (
          <p className="note">Anyone you remove keeps the bills they have already seen, but gets no later changes.</p>
        )}
        <div className="actions">
          <button className="primary" disabled={!name.trim() || !ids.length}>
            {`${g ? 'Save' : 'Add'} ${word}`}
          </button>
          {!t && g && (
            <button type="button" onClick={() => setT({ currency: d.settings.baseCurrency })}>
              Make it an activity
            </button>
          )}
        </div>
      </form>
    </Sheet>
  );
}
