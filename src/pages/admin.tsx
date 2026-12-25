/**
 * For whoever runs the server. Shows figures only: the server knows no names, addresses or amounts.
 * @module
 */
import { useEffect, useState } from 'react';
import { fmtDate } from '../lib/dates';
import { api } from '../sync/api';
import { syncNow } from '../sync/engine';
import { Card, Confirm, count, fail, Field, Page, toast } from '../ui/common';
import { Meter } from '../ui/charts';

interface Account {
  id: string;
  created: number;
  seen: number | null;
  entries: number;
  devices: number;
  files: number;
  blocked: boolean;
  access?: 'waiting' | 'refused';
  me: boolean;
}
interface Overview {
  closed?: string;
  full: boolean;
  /** New people don't have to ask. */
  open: boolean;
  asking: { id: string; created: number; who: string | null }[];
  accounts: number;
  most: number;
  week: number;
  month: number;
  entries: number;
  shared: number;
  spaces: number;
  files: number;
  size?: number;
  list: Account[];
}
/** What the free plan of Cloudflare D1 holds in one database. */
const DATABASE = 500e6;
const mb = (n: number) => (n < 1e5 ? `${Math.ceil(n / 1000)} KB` : `${(n / 1e6).toFixed(1)} MB`);
const day = (t: number) =>
  fmtDate(new Date(t).toISOString().slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' });

/** The admin page. The server checks who may see it. */
export function AdminPage() {
  const [d, setD] = useState<Overview | null>(null),
    [err, setErr] = useState(''),
    [text, setText] = useState(''),
    [close, setClose] = useState(false),
    [pause, setPause] = useState<Account | null>(null),
    [gone, setGone] = useState<Account | null>(null);
  const load = () =>
    api<Overview>('GET', '/admin').then(
      r => (setD(r), setErr('')),
      e => setErr((e as { status?: number }).status === 404 ? 'This page is for whoever runs this server.' : e.message),
    );
  useEffect(() => void load(), []);
  if (!d)
    return (
      <Page title="This server">
        <p role="status">{err || 'Loading…'}</p>
      </Page>
    );
  const save = async (closed: string | null, full: boolean, done: string, open = d.open) => {
    try {
      await api('PUT', '/admin', { closed, full, open });
      toast(done);
      await load();
    } catch (e) {
      fail(e);
    }
  };
  const block = async (a: Account, blocked: boolean) => {
    await api('PUT', '/admin/account', { id: a.id, blocked: blocked ? 1 : 0 });
    toast(blocked ? 'Account paused.' : 'Account works again.');
    await load();
  };
  const answer = async (id: string, yes: boolean) => {
    try {
      await api('POST', '/admin/access', { id, yes });
      toast(yes ? 'Approved. They get a notification if they turned it on.' : 'Not approved. ExFin tells them.');
      await load();
      void syncNow();
    } catch (e) {
      fail(e);
    }
  };
  const remove = async (a: Account) => {
    await api('POST', '/admin/remove', { id: a.id });
    toast('Account removed.');
    await load();
  };
  const figure = (name: string, value: string, note?: string) => (
    <li>
      <div>
        <span>
          {name}
          {note && <small>{note}</small>}
        </span>
        <b className="num">{value}</b>
      </div>
    </li>
  );
  return (
    <Page title="This server">
      {d.asking.length > 0 && (
        <Card title="Asking for an account">
          <ul className="rows">
            {d.asking.map(a => (
              <li key={a.id}>
                <div>
                  <span>
                    {a.who ?? 'Google did not confirm their address'}
                    <small>
                      {a.id.slice(0, 8)}, asked {day(a.created)}
                    </small>
                  </span>
                  <span className="row">
                    <button className="primary" onClick={() => void answer(a.id, true)}>
                      Approve
                    </button>
                    <button onClick={() => void answer(a.id, false)}>Reject</button>
                  </span>
                </div>
              </li>
            ))}
          </ul>
          <small>
            After your answer the server deletes the address. You can approve someone later whom you rejected.
          </small>
        </Card>
      )}
      <Card title="Maintenance">
        <p role="status">
          {d.closed === undefined
            ? 'The server is open.'
            : 'The server is closed. Nobody can sync, sign in or share, except you. ExFin goes on working on each device, and changes are sent when you open it again.'}
        </p>
        {d.closed === undefined ? (
          <form
            onSubmit={e => {
              e.preventDefault();
              setClose(true);
            }}
          >
            <Field label="Message for everyone (optional)">
              <input value={text} maxLength={300} placeholder="Back at 6 pm" onChange={e => setText(e.target.value)} />
            </Field>
            <div className="actions">
              <button className="danger">Close the server</button>
            </div>
          </form>
        ) : (
          <>
            {d.closed && <p>Your message: {d.closed}</p>}
            <div className="row">
              <button className="primary" onClick={() => void save(null, d.full, 'The server is open.')}>
                Open the server
              </button>
            </div>
          </>
        )}
        <label className="check">
          <input
            type="checkbox"
            checked={!d.full}
            onChange={e =>
              void save(
                d.closed ?? null,
                !e.target.checked,
                e.target.checked ? 'New accounts are welcome.' : 'No new accounts.',
              )
            }
          />{' '}
          Let new people create accounts
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={!d.open}
            onChange={e =>
              void save(
                d.closed ?? null,
                d.full,
                e.target.checked ? 'New people have to ask you first.' : 'New people can start at once.',
                !e.target.checked,
              )
            }
          />{' '}
          New people have to be approved by me first
        </label>
        {!d.open && (
          <small>
            Not those you invite yourself: invite someone on <a href="#/people">People</a>, and they can start at once
            with that address. People whom others invite still have to be approved.
          </small>
        )}
      </Card>
      <Card title="Use">
        <ul className="rows">
          {figure('Accounts', `${d.accounts} of ${d.most}`)}
          {figure('Used in the last 7 days', String(d.week))}
          {figure('Used in the last 30 days', String(d.month))}
          {figure('Encrypted records', (d.entries + d.shared).toLocaleString(), `${count(d.spaces, 'shared space')}`)}
          {figure('Receipts', mb(d.files))}
          {d.size !== undefined && figure('Database', mb(d.size), `of ${mb(DATABASE)} on Cloudflare’s free plan`)}
        </ul>
        {d.size !== undefined && (
          <Meter
            pct={d.size / DATABASE}
            label={`${Math.round((d.size / DATABASE) * 100)}% of the free plan’s database`}
          />
        )}
        <small>
          Requests and bandwidth are in Cloudflare’s dashboard, under Workers & Pages, exfin, Metrics. The free plan
          allows 100,000 requests a day to the server part.
        </small>
      </Card>
      <Card title="Accounts">
        <ul className="rows">
          {d.list.map(a => (
            <li key={a.id}>
              <div>
                <span>
                  {a.id.slice(0, 8)}
                  {a.me && ' (you)'}
                  {a.blocked && ' (paused)'}
                  {a.access && ' (rejected)'}
                  <small>
                    {count(a.entries, 'encrypted record')}, {mb(a.files)} of receipts, {count(a.devices, 'device')},
                    since {day(a.created)}
                    {a.seen !== null && `, last used ${day(a.seen)}`}
                  </small>
                </span>
                {!a.me && (
                  <span className="row">
                    {a.access ? (
                      <button onClick={() => void answer(a.id, true)}>Approve</button>
                    ) : (
                      <button onClick={() => (a.blocked ? void block(a, false).catch(fail) : setPause(a))}>
                        {a.blocked ? 'Resume' : 'Pause'}
                      </button>
                    )}
                    {(a.blocked || a.access) && (
                      <button className="danger" onClick={() => setGone(a)}>
                        Remove
                      </button>
                    )}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
        <small>
          The server does not know who these people are: it deletes an address as soon as you have answered. Someone who
          asks for help finds their account number on their Account page. To remove an account, pause it first.
        </small>
      </Card>
      {close && (
        <Confirm
          title="Close the server?"
          text="Syncing, signing in and sharing stop for everyone but you until you open it again. ExFin goes on working on each device, and nothing is lost."
          label="Close the server"
          onClose={() => setClose(false)}
          onYes={() => save(text.trim(), d.full, 'The server is closed.')}
        />
      )}
      {gone && (
        <Confirm
          title={`Remove account ${gone.id.slice(0, 8)}?`}
          text={`This deletes what the server has of it: ${count(gone.entries, 'encrypted record')}, its receipts, sign-ins and connections with friends. It can’t be undone. What is on the person’s own devices and in their Google Drive stays, and they can ask again as someone new.`}
          label="Remove account"
          onClose={() => setGone(null)}
          onYes={() => remove(gone)}
        />
      )}
      {pause && (
        <Confirm
          title={`Pause account ${pause.id.slice(0, 8)}?`}
          text="It can no longer sync or share. Nothing is deleted, the person keeps everything on their devices, and you can undo this."
          label="Pause account"
          onClose={() => setPause(null)}
          onYes={() => block(pause, true)}
        />
      )}
    </Page>
  );
}
