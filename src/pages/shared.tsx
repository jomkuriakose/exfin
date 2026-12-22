/**
 * Shared bills, people and groups.
 * @module
 */
import { useMemo, useState } from 'react';
import { ME, type Group, type ID, type Person } from '../lib/types';
import { fmt } from '../lib/money';
import { groupNets, personBalances, personDebts, type Debt } from '../lib/ledger';
import { simplify } from '../lib/split';
import {
  Card,
  Confirm,
  Empty,
  fail,
  Field,
  go,
  Icon,
  Page,
  personName,
  Sheet,
  shareText,
  useData,
  useRoute,
} from '../ui/common';
import { PersonPicker } from '../ui/SplitEditor';
import { put, update, remove, uid } from '../data/store';
import { ensurePerson } from '../data/actions';
import { TxList, useAct } from '../ui/TxList';
import { Connection, Deleted } from '../ui/Friends';
import { leaveGroup } from '../sync/share';
import { syncNow } from '../sync/engine';

const Bal = ({ by }: { by: Record<string, number> }) => {
  const e = Object.entries(by).filter(([, v]) => v);
  return e.length ? (
    <span className="bal">
      {e.map(([c, v]) => (
        <span key={c}>
          <small>{v > 0 ? 'owes you' : 'you owe'}</small>{' '}
          <b className={`num ${v > 0 ? 'pos' : 'neg'}`}>{fmt(Math.abs(v), c)}</b>
        </span>
      ))}
    </span>
  ) : (
    <small>settled up</small>
  );
};
/** The Shared page. */
export function SharedPage() {
  const d = useData(),
    act = useAct(),
    { id } = useRoute(),
    bal = useMemo(() => personBalances(d.transactions), [d]);
  const [group, setGroup] = useState<Group | 'new' | null>(null),
    [person, setPerson] = useState<'new' | null>(null);
  const g = d.groups.find(x => x.id === id),
    p = d.people.find(x => x.id === id);
  if (g) return <GroupDetail g={g} />;
  if (p) return <PersonDetail p={p} by={bal[p.id] ?? {}} />;
  return (
    <Page
      title="Shared"
      actions={
        <>
          <button onClick={() => go('join')}>Enter an invitation</button>
          <button onClick={() => setPerson('new')}>Add person</button>
          <button onClick={() => setGroup('new')}>Add group</button>
          <button className="primary" onClick={() => act.add({ type: 'shared' })}>
            Split a bill
          </button>
        </>
      }
    >
      {!d.people.length && (
        <Card>
          <Empty
            text="Split rent, trips or dinners with anyone. They don’t need an account: add a name, and ExFin keeps track of who owes what. You can invite them later, so they see the bills too."
            action={
              <button className="primary" onClick={() => act.add({ type: 'shared' })}>
                Split a bill
              </button>
            }
          />
        </Card>
      )}
      {d.groups.some(x => !x.archived) && (
        <Card title="Groups">
          <ul className="rows">
            {d.groups
              .filter(x => !x.archived)
              .map(x => {
                const nets = groupNets(d.transactions, x.id);
                return (
                  <li key={x.id}>
                    <button onClick={() => go(`shared/${x.id}`)}>
                      <span>
                        {x.name}
                        <small>{x.memberIds.length + 1} people</small>
                      </span>
                      <Net by={Object.fromEntries(Object.entries(nets).map(([c, n]) => [c, n[ME] ?? 0]))} />
                    </button>
                  </li>
                );
              })}
          </ul>
        </Card>
      )}
      {d.people.length > 0 && (
        <Card title="People">
          <ul className="rows">
            {d.people
              .filter(x => !x.archived || Object.values(bal[x.id] ?? {}).some(Boolean))
              .map(x => (
                <li key={x.id}>
                  <button onClick={() => go(`shared/${x.id}`)}>
                    <span>
                      {x.name}
                      {x.link && <small>Shares with you</small>}
                    </span>
                    <Bal by={bal[x.id] ?? {}} />
                  </button>
                </li>
              ))}
          </ul>
        </Card>
      )}
      {(d.groups.some(x => x.archived) || d.people.some(x => x.archived)) && (
        <details className="card">
          <summary>Archived</summary>
          <ul className="rows">
            {[...d.groups, ...d.people]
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
      {group && <GroupForm g={group === 'new' ? undefined : group} onClose={() => setGroup(null)} />}
      {person && <PersonForm onClose={() => setPerson(null)} />}
    </Page>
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
        <Card title="Activity">
          <TxList txs={txs} />
        </Card>
      ) : (
        <Empty text="No bills in this group yet." />
      )}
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
          label="Delete group"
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
function PersonDetail({ p, by }: { p: Person; by: Record<string, number> }) {
  const d = useData(),
    act = useAct(),
    [edit, setEdit] = useState(false),
    open = Object.entries(by).filter(([, v]) => v);
  const debts = (personDebts(d.transactions)[p.id] ?? []).filter(x => x.amount),
    where = (x: Debt) => (x.groupId ? (d.groups.find(g => g.id === x.groupId)?.name ?? 'Group') : 'Other bills');
  const txs = d.transactions.filter(t => t.shared && (p.id in t.shared.payers || p.id in t.shared.shares));
  const text = () =>
    open.length
      ? open
          .map(([c, v]) =>
            v > 0 ? `Hi ${p.name}, you owe me ${fmt(v, c)}.` : `Hi ${p.name}, I owe you ${fmt(-v, c)}.`,
          )
          .join(' ') +
        '\n\n' +
        debts.map(x => `${where(x)}: ${fmt(x.amount, x.currency, { sign: true })}`).join('\n')
      : `Hi ${p.name}, we’re settled up.`;
  const unused =
    !txs.length &&
    !d.groups.some(g => g.memberIds.includes(p.id)) &&
    !d.recurring.some(r => r.template.shared && (p.id in r.template.shared.payers || p.id in r.template.shared.shares));
  return (
    <Page
      title={p.name}
      actions={
        <>
          <button onClick={() => void shareText(`Balance with ${p.name}`, text())}>
            <Icon n="share" size={16} /> {open.some(([, v]) => v > 0) ? 'Send reminder' : 'Share summary'}
          </button>
          <button onClick={() => setEdit(true)}>Edit</button>
          {unused && !p.link ? (
            <button className="danger" onClick={() => remove('people', p.id).then(() => go('shared'), fail)}>
              Delete
            </button>
          ) : (
            <button onClick={() => update('people', p.id, { archived: !p.archived })}>
              {p.archived ? 'Restore' : 'Archive'}
            </button>
          )}
        </>
      }
    >
      <button className="link back" onClick={() => go('shared')}>
        <Icon n="left" size={16} /> Shared
      </button>
      <Card aside={<button onClick={() => act.add({ type: 'shared', to: p.id })}>Split a bill</button>} title="Balance">
        {open.map(([c, v]) => (
          <p key={c}>
            <small>{v > 0 ? `${p.name} owes you` : `You owe ${p.name}`}</small>
            <br />
            <b className="hero">{fmt(Math.abs(v), c)}</b>
          </p>
        ))}
        {debts.length ? (
          <ul className="rows">
            {debts.map((x, i) => (
              <li key={i}>
                <div>
                  <span>
                    {where(x)}
                    <small>
                      {x.amount > 0 ? 'owes you' : 'you owe'} {fmt(Math.abs(x.amount), x.currency)}
                    </small>
                  </span>
                  <button
                    className="primary"
                    onClick={() =>
                      act.add({
                        type: 'settlement',
                        from: x.amount > 0 ? p.id : ME,
                        to: x.amount > 0 ? ME : p.id,
                        amount: Math.abs(x.amount),
                        currency: x.currency,
                        groupId: x.groupId,
                      })
                    }
                  >
                    Settle up
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">You’re settled up.</p>
        )}
      </Card>
      <Connection p={p} />
      {txs.length > 0 && (
        <Card title="Activity">
          <TxList txs={txs} />
        </Card>
      )}
      {edit && <PersonForm p={p} onClose={() => setEdit(false)} />}
    </Page>
  );
}
function PersonForm({ p, onClose }: { p?: Person; onClose: () => void }) {
  const [name, setName] = useState(p?.name ?? ''),
    [contact, setContact] = useState(p?.contact ?? '');
  return (
    <Sheet title={p ? 'Edit person' : 'Add person'} onClose={onClose}>
      <form
        onSubmit={async e => {
          e.preventDefault();
          if (!name.trim()) return;
          try {
            const id = p?.id ?? (await ensurePerson(name));
            await update('people', id, { name: name.trim(), contact: contact.trim() || undefined });
            onClose();
          } catch (x) {
            fail(x);
          }
        }}
      >
        <Field label="Name">
          <input data-focus required value={name} onChange={e => setName(e.target.value)} />
        </Field>
        <Field label="Phone or email (optional)" hint="For your reference. ExFin never contacts anyone.">
          <input value={contact} onChange={e => setContact(e.target.value)} />
        </Field>
        <div className="actions">
          <button className="primary">{p ? 'Save person' : 'Add person'}</button>
        </div>
      </form>
    </Sheet>
  );
}
function GroupForm({ g, onClose }: { g?: Group; onClose: () => void }) {
  const d = useData(),
    [name, setName] = useState(g?.name ?? ''),
    [ids, setIds] = useState<ID[]>(g?.memberIds ?? []);
  return (
    <Sheet title={g ? 'Edit group' : 'Add group'} onClose={onClose}>
      <form
        onSubmit={async e => {
          e.preventDefault();
          if (!name.trim() || !ids.length) return;
          const id = g?.id ?? uid();
          try {
            await put('groups', { ...g, id, name: name.trim(), memberIds: ids });
            onClose();
            go(`shared/${id}`);
          } catch (x) {
            fail(x);
          }
        }}
      >
        <Field label="Group name">
          <input
            data-focus
            required
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder="Flatmates, Summer trip"
          />
        </Field>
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
          <PersonPicker exclude={[ME, ...ids]} label="Add a person" onPick={i => setIds([...ids, i])} />
        </div>
        {ids.some(i => !g?.memberIds.includes(i) && d.people.find(p => p.id === i)?.link) && (
          <p className="note">People who share with you will see every bill in this group, earlier ones too.</p>
        )}
        {g?.memberIds.some(i => !ids.includes(i) && d.people.find(p => p.id === i)?.user) && (
          <p className="note">Anyone you remove keeps the bills they have already seen, but gets no later changes.</p>
        )}
        <div className="actions">
          <button className="primary" disabled={!name.trim() || !ids.length}>
            {g ? 'Save group' : 'Add group'}
          </button>
        </div>
      </form>
    </Sheet>
  );
}
