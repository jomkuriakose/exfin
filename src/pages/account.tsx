import { useEffect, useState } from 'react';
import { useStore } from '../data/store';
import { lockState } from '../data/vault';
import { Offline, signInWithGoogle, whoAmI, type Me } from '../sync/api';
import {
  createAccount,
  deleteAccount,
  devices,
  joinWithWords,
  rejoin,
  signOut,
  signOutDevice,
  type Device,
} from '../sync/account';
import { syncNow, useSync } from '../sync/engine';
import { Card, Confirm, count, fail, Field, go, Page, toast, useRoute } from '../ui/common';
import { WordsSheet } from '../ui/Words';

const PROBLEM: Record<string, string> = {
  denied: 'Google sign-in was cancelled.',
  expired: 'That sign-in took too long or was opened in another browser. Try again.',
  google: 'Google did not confirm the sign-in. Try again.',
  full: 'This ExFin is not taking new accounts.',
};
const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60_000);
  return m < 2
    ? 'just now'
    : m < 60
      ? `${m} minutes ago`
      : new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
};

export function AccountPage() {
  const d = useStore(),
    sync = useSync(),
    problem = new URLSearchParams(useRoute().query).get('problem'),
    on = !!d.device.account;
  const [me, setMe] = useState<Me | null>(null),
    [err, setErr] = useState(''),
    [busy, setBusy] = useState(false),
    [needKey, setNeedKey] = useState(false);
  const look = async () => {
    setErr('');
    try {
      const m = await whoAmI();
      // Back from Google on a device that already holds the key: nothing more to ask.
      if (m.user && m.account && !on) setNeedKey(!(await rejoin(m)));
      setMe(m);
    } catch (e) {
      setErr(
        e instanceof Offline ? 'You are offline, or ExFin’s server can’t be reached. Try again.' : (e as Error).message,
      );
    }
  };
  useEffect(() => void look(), [on]);
  const task = async (f: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await f();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  if (on) return <SignedIn />;
  return (
    <Page title="Account">
      {problem && PROBLEM[problem] && (
        <p className="err" role="alert">
          {PROBLEM[problem]}
        </p>
      )}
      {err ? (
        <Card title="Sign in">
          <p role="alert">{err}</p>
          <div className="row">
            <button onClick={() => void look()}>Try again</button>
          </div>
        </Card>
      ) : !me ? (
        <p>Checking…</p>
      ) : !me.ready ? (
        <Card title="Sign in">
          <p>Login is not set up at this address. ExFin works without it, with everything kept on this device.</p>
        </Card>
      ) : !me.user ? (
        <Card title="Sign in">
          <p>
            Sign in on each of your devices to keep them in step. Everything is encrypted on this device before it is
            sent, so ExFin’s server and Google can’t read it.
          </p>
          <p>To add another device you also need your 12 recovery words. Google alone can’t unlock your data.</p>
          <div className="row">
            <button className="primary" onClick={signInWithGoogle}>
              Sign in with Google
            </button>
          </div>
          <small>You can also go on using ExFin without an account.</small>
        </Card>
      ) : me.account && needKey ? (
        <Join me={me} />
      ) : !me.account ? (
        <NewAccount me={me} busy={busy} create={() => task(() => createAccount(me))} />
      ) : (
        <p>{sync.is === 'working' ? 'Starting…' : 'Checking…'}</p>
      )}
    </Page>
  );
}
function NewAccount({ me, busy, create }: { me: Me; busy: boolean; create: () => void }) {
  const d = useStore(),
    [words, setWords] = useState(false);
  return (
    <Card title="Turn on your account">
      <p>{me.email ? `Signed in as ${me.email}.` : 'You are signed in.'} This account is new.</p>
      {!d.ready ? (
        <>
          <p>
            Set up ExFin on this device first. If you expected to find your data, you may have used another Google
            account.
          </p>
          <div className="row wrap">
            <button className="primary" onClick={() => go('home')}>
              Set up ExFin
            </button>
            <button onClick={signInWithGoogle}>Use another Google account</button>
          </div>
        </>
      ) : (
        <>
          <p>
            An encrypted copy of what is on this device goes to your account.
            {!d.device.wordsSaved && ' First, save your 12 recovery words. You need them to add another device.'}
          </p>
          <div className="row">
            <button
              className="primary"
              disabled={busy}
              onClick={() => (d.device.wordsSaved ? create() : setWords(true))}
            >
              {busy ? 'Turning on…' : d.device.wordsSaved ? 'Turn on' : 'Save words and turn on'}
            </button>
          </div>
        </>
      )}
      {words && <WordsSheet onClose={() => setWords(false)} onDone={create} />}
    </Card>
  );
}
function Join({ me }: { me: Me }) {
  const d = useStore(),
    has = d.transactions.length > 0 || d.accounts.length > 0;
  const [typed, setTyped] = useState(''),
    [keep, setKeep] = useState<'' | 'add' | 'drop'>(has ? '' : 'drop'),
    [err, setErr] = useState(''),
    [busy, setBusy] = useState(false),
    [locked, setLocked] = useState(false),
    [lost, setLost] = useState(false);
  useEffect(() => void lockState().then(l => setLocked(l.on)), []);
  return (
    <>
      <Card title="Add this device">
        <p>
          {me.email ? `Signed in as ${me.email}.` : 'You are signed in.'} Enter your recovery words to unlock your data
          here.
        </p>
        {locked && (
          <p className="err" role="alert">
            App lock is on. Turn it off on the Security page first. You can turn it on again straight afterwards.
          </p>
        )}
        <form
          className="stack"
          onSubmit={async e => {
            e.preventDefault();
            setBusy(true);
            setErr('');
            try {
              await joinWithWords(me, typed, keep === 'add');
              location.hash = '/home';
              location.reload();
            } catch (x) {
              setErr((x as Error).message);
              setBusy(false);
            }
          }}
        >
          <Field label="Your 12 recovery words" error={err}>
            <textarea
              rows={3}
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              value={typed}
              onChange={e => setTyped(e.target.value)}
            />
          </Field>
          {has && (
            <Field
              label={`This device already has ${count(d.transactions.length, 'transaction')} and ${count(d.accounts.length, 'account')}`}
              hint={
                keep === 'drop'
                  ? 'What is on this device now is deleted and can’t be brought back. Make a backup first if you might need it.'
                  : keep === 'add'
                    ? 'If you entered the same things on both devices, they will appear twice.'
                    : undefined
              }
            >
              <select value={keep} onChange={e => setKeep(e.target.value as typeof keep)}>
                <option value="">Choose what to do with them</option>
                <option value="add">Add them to my account</option>
                <option value="drop">Delete them and use my account</option>
              </select>
            </Field>
          )}
          <div className="actions">
            <button
              className={keep === 'drop' && has ? 'danger' : 'primary'}
              disabled={!typed || !keep || busy || locked}
            >
              {busy ? 'Opening…' : 'Add this device'}
            </button>
            <button
              type="button"
              onClick={() =>
                void signOut()
                  .then(() => location.reload())
                  .catch(fail)
              }
            >
              Cancel
            </button>
          </div>
        </form>
      </Card>
      <Card title="Lost your words?">
        <p>
          If another of your devices is signed in, open Security there and choose Make new words. If not, the data in
          this account can’t be opened by anyone, and you can only start again.
        </p>
        <div className="row">
          <button className="danger" onClick={() => setLost(true)}>
            Delete this account
          </button>
        </div>
      </Card>
      {lost && <DeleteAccount onClose={() => setLost(false)} done={() => location.reload()} />}
    </>
  );
}
function DeleteAccount({ onClose, done }: { onClose: () => void; done: () => void }) {
  const [again, setAgain] = useState(false);
  return again ? (
    <Confirm
      title="Sign in again first"
      text="To delete the account, ExFin needs a sign-in from the last 10 minutes. Afterwards, come back here and delete it."
      label="Sign in with Google"
      onClose={onClose}
      onYes={async () => signInWithGoogle()}
    />
  ) : (
    <Confirm
      title="Delete your account?"
      text="This deletes the encrypted copy on ExFin’s server and signs out every device. It can’t be undone. Data already on your devices stays there, and so do your backups. Friends you share bills with keep their copies."
      label="Delete account"
      onClose={onClose}
      onYes={async () => {
        try {
          await deleteAccount();
        } catch (e) {
          if ((e as { status?: number }).status !== 428) throw e;
          setAgain(true);
          return;
        }
        toast('Account deleted. Your data is still on this device.');
        done();
      }}
    />
  );
}
function SignedIn() {
  const d = useStore(),
    s = useSync(),
    [list, setList] = useState<Device[] | null>(null),
    [out, setOut] = useState<Device | null>(null),
    [del, setDel] = useState(false);
  const load = () => devices().then(setList, () => setList(null));
  useEffect(() => void load(), [s.at]);
  return (
    <Page title="Account">
      {d.device.invite && (
        <div className="banner">
          <span>You have an invitation to share bills.</span>
          <button onClick={() => go('join')}>Open</button>
        </div>
      )}
      <Card title="Signed in">
        <p>{d.device.email ? `Google account: ${d.device.email}` : 'Signed in with Google.'}</p>
        <p role="status">
          {s.is === 'working'
            ? 'Syncing…'
            : s.is === 'offline'
              ? `Offline. ${s.waiting ? `${count(s.waiting, 'change')} will be sent when you are back online.` : 'ExFin will sync when you are back online.'}`
              : s.is === 'failed'
                ? `Sync did not finish: ${s.error}`
                : s.at
                  ? `Up to date, ${ago(s.at)}.`
                  : 'Not synced yet.'}
        </p>
        <div className="row wrap">
          <button disabled={s.is === 'working'} onClick={() => void syncNow()}>
            Sync now
          </button>
          <button
            onClick={() => void signOut().then(() => toast('Signed out. Your data is still on this device.'), fail)}
          >
            Sign out
          </button>
        </div>
      </Card>
      {list && (
        <Card title="Your devices">
          <ul className="rows">
            {list.map(x => (
              <li key={x.id}>
                <div>
                  <span>
                    {x.name}
                    <small>{x.here ? 'This device' : `Last used ${ago(x.seen)}`}</small>
                  </span>
                  {!x.here && <button onClick={() => setOut(x)}>Sign out</button>}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card title="Delete account">
        <p>Deletes the encrypted copy on ExFin’s server. Data on your devices stays.</p>
        <div className="row">
          <button className="danger" onClick={() => setDel(true)}>
            Delete account
          </button>
        </div>
      </Card>
      {out && (
        <Confirm
          title={`Sign out ${out.name}?`}
          text="It stops getting your changes, but keeps the data it has now. If it was lost or stolen, also sign it out in your Google account’s security settings. Otherwise it could sign back in to ExFin."
          label="Sign out"
          onClose={() => setOut(null)}
          onYes={async () => {
            await signOutDevice(out.id);
            await load();
          }}
        />
      )}
      {del && <DeleteAccount onClose={() => setDel(false)} done={() => setDel(false)} />}
    </Page>
  );
}
/** A new device, between joining and the first full sync. */
export function Fetching() {
  const s = useSync();
  return (
    <main className="welcome">
      <img src="./icon.svg" alt="" width="64" height="64" />
      <h1>Getting your data</h1>
      {s.is === 'offline' || s.is === 'failed' || s.is === 'out' ? (
        <>
          <p role="alert">{s.error ?? 'This device is signed out.'}</p>
          <div className="row wrap">
            <button className="primary" onClick={() => void syncNow()}>
              Try again
            </button>
            {s.is === 'out' && <button onClick={signInWithGoogle}>Sign in with Google</button>}
          </div>
        </>
      ) : (
        <p role="status">This takes a moment the first time.</p>
      )}
    </main>
  );
}
