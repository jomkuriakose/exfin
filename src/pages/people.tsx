/**
 * The people and others you share bills with: what each owes, what you owe them, and sharing with their own ExFin.
 * @module
 */
import { useMemo, useState } from 'react';
import { ME, type Person } from '../lib/types';
import { activitiesOf, jointOf, peopleWith } from '../lib/joint';
import { fmt } from '../lib/money';
import { owedTotals, personBalances, personDebts, type ByCurrency, type Debt } from '../lib/ledger';
import { Card, Empty, fail, Field, go, Icon, namesOf, Page, Sheet, shareText, useData, useRoute } from '../ui/common';
import { remove, update, useStore } from '../data/store';
import { ensurePerson } from '../data/actions';
import { useAct } from '../ui/act';
import { TxList } from '../ui/TxList';
import { Connection } from '../ui/Friends';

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
/** The People page. */
export function PeoplePage() {
  const d = useData(),
    { id } = useRoute(),
    [add, setAdd] = useState(false),
    bal = useMemo(() => personBalances(d.transactions, d.groups), [d]),
    // A joint group owes and is owed like a person.
    everyone: Person[] = [
      ...[...jointOf(d.groups).values()].map(g => ({ id: g.id, name: g.name, joint: true as const })),
      ...d.people,
    ].sort((a, b) => a.name.localeCompare(b.name)),
    { owed, owe } = owedTotals(bal, d.settings),
    cur = d.settings.baseCurrency;
  const p = d.people.find(x => x.id === id);
  if (p) return <PersonDetail p={p} by={bal[p.id] ?? {}} />;
  const some = (x: Person, yes: (v: number) => boolean) => Object.values(bal[x.id] ?? {}).some(yes),
    open = (v: number) => v !== 0;
  return (
    <Page
      title="People"
      actions={
        <>
          <button onClick={() => go('join')}>Enter an invitation</button>
          <button className="primary" onClick={() => setAdd(true)}>
            Add person
          </button>
        </>
      }
    >
      {!d.people.length && (
        <Card>
          <Empty text="Add anyone you share costs with: a friend, a landlord, a shop or a company. They don’t need an account. Here you see what each of them owes you, and what you owe them." />
        </Card>
      )}
      {(owed > 0 || owe > 0) && (
        <div className="tiles">
          <div className="tile">
            <span>Owed to you in all</span>
            <b>{fmt(owed, cur)}</b>
          </div>
          <div className="tile">
            <span>You owe in all</span>
            <b>{fmt(owe, cur)}</b>
          </div>
        </div>
      )}
      <PeopleList title="They owe you" people={everyone.filter(x => some(x, v => v > 0))} bal={bal} side={1} />
      <PeopleList title="You owe them" people={everyone.filter(x => some(x, v => v < 0))} bal={bal} side={-1} />
      <PeopleList title="Settled up" people={d.people.filter(x => !x.archived && !some(x, open))} bal={bal} />
      {d.people.some(x => x.archived) && (
        <details className="card">
          <summary>Archived</summary>
          <ul className="rows">
            {d.people
              .filter(x => x.archived)
              .map(x => (
                <li key={x.id}>
                  <button onClick={() => go(`people/${x.id}`)}>
                    <span>{x.name}</span>
                  </button>
                </li>
              ))}
          </ul>
        </details>
      )}
      {add && <PersonForm onClose={() => setAdd(false)} />}
    </Page>
  );
}
/**
 * Some of the people, with what is open between you.
 * @param side 1 shows only what they owe you, -1 only what you owe them: with two currencies, someone can be in both lists
 */
function PeopleList({
  title,
  people,
  bal,
  side,
}: {
  title: string;
  people: Person[];
  bal: Record<string, ByCurrency>;
  side?: 1 | -1;
}) {
  const { links, groups } = useStore();
  if (!people.length) return null;
  const joint = jointOf(groups),
    state = (x: Person) =>
      x.joint
        ? 'Joint group'
        : x.link
          ? 'Shares with you'
          : links.some(l => l.person === x.id && l.secret)
            ? 'Invited'
            : null;
  return (
    <Card title={title}>
      <ul className="rows">
        {people.map(x => (
          <li key={x.id}>
            <button onClick={() => go(`${joint.has(x.id) ? 'shared' : 'people'}/${x.id}`)}>
              <span>
                {x.name}
                {state(x) && <small>{state(x)}</small>}
              </span>
              <Bal by={Object.fromEntries(Object.entries(bal[x.id] ?? {}).filter(([, v]) => !side || v * side > 0))} />
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
function PersonDetail({ p, by }: { p: Person; by: Record<string, number> }) {
  const d = useData(),
    act = useAct(),
    [edit, setEdit] = useState(false),
    open = Object.entries(by).filter(([, v]) => v);
  const debts = (personDebts(d.transactions, d.groups)[p.id] ?? []).filter(x => x.amount),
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
            <button className="danger" onClick={() => remove('people', p.id).then(() => go('people'), fail)}>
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
      <button className="link back" onClick={() => go('people')}>
        <Icon n="left" size={16} /> People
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
      {p.joint ? (
        <Card title="Joint group">
          <p>
            {p.name} is a joint group of people you share bills with. In a bill they count as one. What they divide
            among themselves is not visible to you.
          </p>
          {activitiesOf(d.groups, p.id).map(g => (
            <p key={g.id}>
              In {g.name} it takes part for {namesOf(d, peopleWith(g, p.id))}.
            </p>
          ))}
        </Card>
      ) : (
        <Connection p={p} />
      )}
      {txs.length > 0 && (
        <Card title="Bills and payments">
          <TxList txs={txs} />
        </Card>
      )}
      {edit && <PersonForm p={p} onClose={() => setEdit(false)} />}
    </Page>
  );
}
/** Adds or edits a person. */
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
        <Field label="Name" hint="Anyone you share costs with: a friend, a landlord, a shop or a company.">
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
