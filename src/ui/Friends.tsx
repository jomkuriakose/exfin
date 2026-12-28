/**
 * Everything on screen about sharing bills with friends who use ExFin.
 * @module
 */
import { useEffect, useMemo, useState } from 'react';
import { bringBack, deletedBills, mirrorOf, useVersion, whoIs } from '../data/shared';
import { local, useStore } from '../data/store';
import {
  acceptInvite,
  cancelInvite,
  invite,
  inviteLink,
  readInvite,
  secretIn,
  stopSharing,
  type Invitation,
} from '../sync/share';
import { syncNow } from '../sync/engine';
import type { BillContent, Link } from '../lib/sharing';
import { holderOf, isBill, isIn, jointOf, repeatsIn, unsaid } from '../lib/joint';
import type { Person, Tx } from '../lib/types';
import { fmt } from '../lib/money';
import { fmtDate } from '../lib/dates';
import { Card, Confirm, count, fail, Field, go, Icon, Page, Sheet, shareText, toast, useData, Wait } from './common';

const day = (t: number) =>
  new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const isAddress = (s?: string) => !!s && /^\S+@\S+\.\S+$/.test(s.trim());
const sendLink = (link: Link, p: Person) =>
  shareText(
    'ExFin invitation',
    `Let’s share our bills in ExFin. Open this link and sign in with ${link.email}:\n${inviteLink(link.secret!)}`,
    'Invitation copied. Send it to your friend.',
  );

/** On a person's page: whether they see your bills together, and how to change that. */
export function Connection({ p }: { p: Person }) {
  const d = useStore(),
    open = d.links.find(l => l.person === p.id && l.secret),
    [ask, setAsk] = useState(false),
    [stop, setStop] = useState(false);
  return (
    <Card title="Sharing">
      {p.link ? (
        <>
          <p>
            {p.name} can see, edit and delete the bills you are both in, and everything in groups you share
            {[...jointOf(d.groups).values()].some(g => g.memberIds.includes(p.id)) &&
              ', joint accounts, investments, budgets and repeating payments too'}
            . Your own accounts, tags, notes and receipts stay private.
          </p>
          {!d.spaces.some(s => s.users.includes(p.user!)) && (
            <p role="status">No shared bills yet. Theirs appear here once {p.name} opens ExFin.</p>
          )}
          <div className="row">
            <button onClick={() => setStop(true)}>Stop sharing</button>
          </div>
        </>
      ) : open ? (
        <>
          <p>
            Invitation for {open.email}, open until {day(open.until!)}. Send them the link yourself: ExFin sends no
            email.
          </p>
          {open.asksFirst !== undefined && (
            <p>
              {open.asksFirst
                ? 'If they are new to ExFin, the administrator of this server has to approve their account first.'
                : 'You run this server, so they can start at once, without your approval.'}
            </p>
          )}
          <div className="row wrap">
            <button className="primary" onClick={() => void sendLink(open, p)}>
              Send the link
            </button>
            <button onClick={() => void cancelInvite(open.id).then(() => toast('Invitation cancelled.'), fail)}>
              Cancel invitation
            </button>
          </div>
        </>
      ) : d.device.account ? (
        <>
          <p>Invite {p.name} to see and edit the bills you share, on their own device.</p>
          <div className="row">
            <button className="primary" onClick={() => setAsk(true)}>
              Invite {p.name}
            </button>
          </div>
        </>
      ) : (
        <>
          <p>To let {p.name} see and edit the bills you share, sign in first.</p>
          <div className="row">
            <button onClick={() => go('account')}>Go to Account</button>
          </div>
        </>
      )}
      {ask && <InviteSheet p={p} onClose={() => setAsk(false)} />}
      {stop && (
        <Confirm
          title={`Stop sharing with ${p.name}?`}
          text={`You both keep the bills you have now, as separate copies that no longer follow each other. Groups you are both in stay shared until one of you leaves.`}
          label="Stop sharing"
          onClose={() => setStop(false)}
          onYes={async () => {
            await stopSharing(p.link!);
            await syncNow();
          }}
        />
      )}
    </Card>
  );
}
function InviteSheet({ p, onClose }: { p: Person; onClose: () => void }) {
  const d = useData(),
    [email, setEmail] = useState(isAddress(p.contact) ? p.contact! : ''),
    [name, setName] = useState(d.settings.name ?? ''),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState('');
  const groups = d.groups.filter(g => g.memberIds.includes(p.id)),
    bills = d.transactions.filter(
      t =>
        t.shared &&
        (t.shared.groupId
          ? groups.some(g => g.id === t.shared!.groupId)
          : p.id in t.shared.payers || p.id in t.shared.shares || groups.some(g => g.joint && isIn(t, g.id))),
    );
  return (
    <Sheet title={`Invite ${p.name}`} onClose={onClose}>
      <form
        onSubmit={async e => {
          e.preventDefault();
          setBusy(true);
          setErr('');
          try {
            await invite(p.id, email, name.trim());
            onClose();
            toast('Invitation ready. Now send the link.');
          } catch (x) {
            setErr((x as Error).message);
            setBusy(false);
          }
        }}
      >
        <Field
          label="Their email"
          hint="The one they will sign in to Google with. ExFin’s server keeps only a scrambled form of it."
          error={err}
        >
          <input data-focus type="email" required value={email} onChange={e => setEmail(e.target.value)} />
        </Field>
        <Field label="Your name, as friends see it">
          <input required maxLength={100} value={name} onChange={e => setName(e.target.value)} />
        </Field>
        <div className="note">
          <b>What {p.name} will see</b>
          <p>
            {bills.length
              ? `${count(bills.length, 'earlier bill')}, and all new ones you are both in.`
              : 'All new bills you are both in.'}
            {groups.length > 0 && ` Everything in ${groups.map(g => g.name).join(', ')}.`} That means date, description,
            amounts, who is in the bill and how it was split.
          </p>
          {bills.length > 0 && (
            <details>
              <summary>Show the earlier bills</summary>
              <ul>
                {bills.slice(0, 200).map(t => (
                  <li key={t.id}>
                    {fmtDate(t.date)}: {t.description || 'No description'}, {fmt(t.amount, t.currency)}
                  </li>
                ))}
              </ul>
              {bills.length > 200 && <p>And {bills.length - 200} more.</p>}
            </details>
          )}
          {d.accounts.some(a => groups.some(g => g.joint && g.id === a.groupId)) && (
            <p>
              The joint accounts of{' '}
              {groups
                .filter(g => g.joint && d.accounts.some(a => a.groupId === g.id))
                .map(g => g.name)
                .join(', ')}{' '}
              too, with their balance,{' '}
              {d.holdings.some(h => groups.some(g => g.id === holderOf(h, d)?.id)) &&
                'what they hold and what was paid for it, '}
              and all that goes through them.
            </p>
          )}
          {groups.some(g => d.recurring.some(r => repeatsIn(r, [g]))) && (
            <p>
              The repeating payments of{' '}
              {groups
                .filter(g => d.recurring.some(r => repeatsIn(r, [g])))
                .map(g => g.name)
                .join(', ')}{' '}
              too.
            </p>
          )}
          {groups.some(g => g.joint?.categories?.length || g.joint?.budgets?.length) && (
            <p>
              The categories and budgets of{' '}
              {groups
                .filter(g => g.joint?.categories?.length || g.joint?.budgets?.length)
                .map(g => g.name)
                .join(', ')}{' '}
              too.
            </p>
          )}
          <p>Never your own accounts, tags, notes, links or receipts.</p>
        </div>
        <div className="actions">
          <button className="primary" disabled={busy || !name.trim() || !email}>
            {busy ? <Wait>Making the link…</Wait> : 'Make invitation'}
          </button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Sheet>
  );
}

/** Opened from a friend's link, or to paste one: an installed iPhone app cannot open links itself. */
export function JoinPage() {
  const d = useStore(),
    secret = d.device.invite as string | undefined;
  const [typed, setTyped] = useState(''),
    [i, setI] = useState<Invitation | null>(null),
    [err, setErr] = useState('');
  useEffect(() => {
    setI(null);
    setErr('');
    if (secret && d.device.account) readInvite(secret).then(setI, e => setErr((e as Error).message));
  }, [secret, d.device.account]);
  const drop = () => void local.del('invite').then(() => go('people'));
  return (
    <Page title="Invitation">
      {!secret ? (
        <Card title="Enter an invitation">
          <form
            className="stack"
            onSubmit={e => {
              e.preventDefault();
              const s = secretIn(typed);
              if (s) void local.set('invite', s);
              else setErr('That is not an ExFin invitation link. Copy the whole link from the message.');
            }}
          >
            <Field label="Paste the link your friend sent" error={err}>
              <input value={typed} autoComplete="off" onChange={e => setTyped(e.target.value)} />
            </Field>
            <div className="actions">
              <button className="primary" disabled={!typed}>
                Continue
              </button>
            </div>
          </form>
        </Card>
      ) : !d.device.account ? (
        <Card title="A friend wants to share bills with you">
          <p>Sign in first, with the email address they invited. Your invitation waits here.</p>
          <div className="actions">
            <button className="primary" onClick={() => go('account')}>
              Go to sign-in
            </button>
            <button onClick={drop}>Discard invitation</button>
          </div>
        </Card>
      ) : err ? (
        <Card title="This invitation can’t be used">
          <p role="alert">{err}</p>
          <div className="actions">
            <button
              onClick={() =>
                void readInvite(secret).then(
                  x => (setErr(''), setI(x)),
                  e => setErr((e as Error).message),
                )
              }
            >
              Try again
            </button>
            <button onClick={drop}>Discard invitation</button>
          </div>
        </Card>
      ) : i ? (
        <Accept i={i} onDrop={drop} />
      ) : (
        <p role="status">
          <Wait>Opening the invitation…</Wait>
        </p>
      )}
    </Page>
  );
}
function Accept({ i, onDrop }: { i: Invitation; onDrop: () => void }) {
  const d = useData(),
    free = d.people.filter(p => !p.link && !p.joint),
    [who, setWho] = useState(
      (free.find(p => p.user === i.user) ?? free.find(p => p.name.trim().toLowerCase() === i.name.trim().toLowerCase()))
        ?.id ?? '',
    ),
    [name, setName] = useState(d.settings.name ?? ''),
    [busy, setBusy] = useState(false);
  return (
    <Card title={`${i.name} wants to share bills with you`}>
      <form
        className="stack"
        onSubmit={async e => {
          e.preventDefault();
          setBusy(true);
          try {
            await acceptInvite(i, who || undefined, name.trim());
            await syncNow();
            toast(`You now share bills with ${i.name}. Theirs appear by themselves once ${i.name} has ExFin open.`);
            go('people');
          } catch (x) {
            fail(x);
            setBusy(false);
          }
        }}
      >
        <p>
          You both see the bills you are both in, and can edit or delete them. Your own accounts, tags, notes and
          receipts stay private.
        </p>
        {free.length > 0 && (
          <Field
            label={`Is ${i.name} already in your list?`}
            hint={
              who
                ? 'Bills you already have with them will be shared too. If you both recorded the same bill, it will count twice: delete one.'
                : undefined
            }
          >
            <select value={who} onChange={e => setWho(e.target.value)}>
              <option value="">No, add them</option>
              {free.map(p => (
                <option key={p.id} value={p.id}>
                  Yes, {p.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Your name, as friends see it">
          <input required maxLength={100} value={name} onChange={e => setName(e.target.value)} />
        </Field>
        <div className="actions">
          <button className="primary" disabled={busy || !name.trim()}>
            {busy ? <Wait>Connecting…</Wait> : 'Accept'}
          </button>
          <button type="button" onClick={onDrop}>
            Discard invitation
          </button>
        </div>
      </form>
    </Card>
  );
}

/** At the top of a shared bill's form. */
export function SharedNote({ tx, onClose }: { tx: Tx; onClose: () => void }) {
  const m = useMemo(() => mirrorOf(tx), [tx]),
    mine = tx.clash as BillContent | undefined;
  if (!m) return null;
  const by = whoIs(m.by);
  const use = (c: BillContent) =>
    void useVersion(tx.id, c).then(() => {
      toast('Version restored.');
      onClose();
    }, fail);
  return (
    <div className="note">
      {mine && (
        <>
          <p role="alert">
            You and {by === 'You' ? 'a friend' : by} both changed the amounts. The other change was saved first. Yours
            was {fmt(mine.amount, mine.currency)}. Save to keep the other one.
          </p>
          <div className="row">
            <button type="button" onClick={() => use(mine)}>
              Use mine
            </button>
          </div>
        </>
      )}
      {tx.check === 'account' && <p role="alert">Choose the account this money went through, then save.</p>}
      {tx.check === 'changed' && (
        <p role="alert">{by} changed this after you reconciled it. Check it against your account, then save.</p>
      )}
      <p>
        Shared. {m.h.length ? 'Last changed' : 'Added'} by {by === 'You' ? 'you' : by}, {day(m.at)}. Your tags, note
        {isBill(tx) && !tx.shared?.accounts ? ', account' : ', an account of your own'} and receipt are visible only to
        you.
      </p>
      {m.h.length > 0 && (
        <details>
          <summary>Earlier versions</summary>
          <ul className="rows">
            {m.h.map((v, n) => (
              <li key={n}>
                <div>
                  <span>
                    {v.c.description || 'No description'}, {fmt(v.c.amount, v.c.currency)}
                    <small>
                      {whoIs(v.by)}, {day(v.at)}
                    </small>
                  </span>
                  <button type="button" onClick={() => use(v.c)}>
                    Restore
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
/** Shared bills that need a look from you. */
export function ToCheck({ edit }: { edit: (t: Tx) => void }) {
  const d = useData(),
    list = d.transactions.filter(t => t.check || t.clash || unsaid(t, d));
  if (!list.length) return null;
  return (
    <Card title="Shared bills to check">
      <ul className="rows">
        {list.slice(0, 8).map(t => (
          <li key={t.id}>
            <button onClick={() => edit(t)}>
              <span>
                {t.description || 'Shared bill'}
                <small>
                  {t.clash
                    ? 'You both changed the amounts'
                    : t.check === 'account'
                      ? 'Which account was it?'
                      : t.check === 'changed'
                        ? 'Changed after you reconciled it'
                        : `Which account of ${unsaid(t, d)?.name} was it?`}
                </small>
              </span>
              <span className="num">{fmt(t.amount, t.currency)}</span>
            </button>
          </li>
        ))}
      </ul>
      {list.length > 8 && <small>And {list.length - 8} more.</small>}
    </Card>
  );
}
/** Shared bills deleted in the last 30 days, with a way to bring them back. */
export function Deleted() {
  const d = useStore(),
    list = useMemo(deletedBills, [d]);
  if (!list.length) return null;
  return (
    <details className="card">
      <summary>Deleted shared bills</summary>
      <p>Deleted in the last 30 days. Bringing one back returns it to everyone in it.</p>
      <ul className="rows">
        {list.slice(0, 50).map(m => (
          <li key={m.id}>
            <div>
              <span>
                {m.c.description || 'No description'}, {fmt(m.c.amount, m.c.currency)}
                <small>
                  {whoIs(m.by)}, {day(m.at)}
                </small>
              </span>
              <button onClick={() => void bringBack(m).then(() => toast('Bill brought back.'), fail)}>
                <Icon n="repeat" size={16} /> Bring back
              </button>
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
}
