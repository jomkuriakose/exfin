/**
 * Signing in, joining an account, and the list of devices.
 * @module
 */
import { network } from '../data/network';
import { useEffect, useState } from 'react';
import { getData, useStore } from '../data/store';
import { lockState } from '../data/vault';
import { Offline, signInWithGoogle, whoAmI, type Me } from '../sync/api';
import {
  createAccount,
  deleteAccount,
  devices,
  logins,
  joinWithWords,
  rejoin,
  signOut,
  signOutDevice,
  wasMine,
  type Device,
  type Login,
} from '../sync/account';
import { signIn as connectDrive } from '../backup/drive';
import { syncNow, useSync } from '../sync/engine';
import { changeAccountKey } from '../sync/newkey';
import { able, tryNews, turnOffNews, turnOnNews } from '../sync/push';
import { Card, Confirm, count, fail, Field, go, Logo, Page, Sheet, toast, useRoute } from '../ui/common';
import { startOver } from '../ui/history';
import { WordsSheet } from '../ui/Words';

const PROBLEM: Record<string, string> = {
  denied: 'Google sign-in was cancelled.',
  expired: 'That sign-in took too long or was opened in another browser. Try again.',
  google: 'Google did not confirm the sign-in. Try again.',
  full: 'This ExFin is not taking new accounts.',
};
const when = (t: number) =>
  new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60_000);
  return m < 2 ? 'just now' : m < 60 ? `${m} minutes ago` : when(t);
};

/** The Account page. */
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
        e instanceof Offline && network() !== 'offline'
          ? 'You are offline, or ExFin’s server can’t be reached. Try again.'
          : (e as Error).message,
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
          {me.closed !== undefined && <Closed text={me.closed} />}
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
        <NewAccount
          me={me}
          busy={busy}
          create={() =>
            task(async () => {
              await createAccount(me);
              // One sign-in should be enough to have backups too. Google asks separately, so it can be refused.
              if (!getData().drive) await connectDrive('connect');
            })
          }
        />
      ) : (
        <p>{sync.is === 'working' ? 'Starting…' : 'Checking…'}</p>
      )}
    </Page>
  );
}
/** The server is closed for a while. */
const Closed = ({ text }: { text: string }) => (
  <p className="err" role="status">
    ExFin’s server is being worked on, so signing in and syncing have to wait. {text} Everything on this device works as
    usual.
  </p>
);
const HOW = {
  out: 'signed out',
  removed: 'signed out from another device',
  key: 'signed out when the key was changed',
  again: 'signed in again later',
};
/** Notifications on this device. */
function News() {
  const on = !!useStore().device.news,
    [can, setCan] = useState(able),
    [busy, setBusy] = useState(false);
  const run = (f: () => Promise<unknown>) => {
    setBusy(true);
    void f()
      .catch(fail)
      .finally(() => {
        setBusy(false);
        setCan(able());
      });
  };
  return (
    <Card title="Notifications">
      <p>
        {can === 'install'
          ? 'On iPhone and iPad, only the installed app can show notifications. In Safari, tap Share, then Add to Home Screen, and turn them on there.'
          : can === 'no'
            ? 'This browser can’t show notifications.'
            : can === 'blocked'
              ? 'Notifications from ExFin are blocked in this browser or phone. Allow them in its settings, then come back.'
              : on
                ? 'On for this device. You hear when a friend adds or changes a bill you share, also while ExFin is closed.'
                : 'Hear when a friend adds or changes a bill you share, also while ExFin is closed.'}
      </p>
      {can === 'yes' && (
        <>
          <div className="row wrap">
            {on ? (
              <>
                <button disabled={busy} onClick={() => run(tryNews)}>
                  Show an example
                </button>
                <button disabled={busy} onClick={() => run(turnOffNews)}>
                  Turn off notifications
                </button>
              </>
            ) : (
              <button disabled={busy} onClick={() => run(turnOnNews)}>
                {busy ? 'Turning on…' : 'Turn on notifications'}
              </button>
            )}
          </div>
          <small>
            They never say who or how much. The company that made your browser delivers them, and learns only that ExFin
            has news for this device.
          </small>
        </>
      )}
    </Card>
  );
}
/** Who signed in to the account, and when. */
function LoginHistory() {
  const [list, setList] = useState<Login[] | null>(null),
    [err, setErr] = useState('');
  const strange = list?.some(l => !l.joined);
  return (
    <Card title="Sign-in history">
      {!list ? (
        <>
          <p>Every sign-in to your account in the last 180 days.</p>
          {err && (
            <p className="err" role="alert">
              {err}
            </p>
          )}
          <div className="row">
            <button onClick={() => void logins().then(setList, e => setErr((e as Error).message))}>Show</button>
          </div>
        </>
      ) : (
        <>
          <ul className="rows">
            {list.map(l => (
              <li key={l.id}>
                <div>
                  <span>
                    {l.joined ? l.name : 'Signed in with Google only'}
                    <small>
                      {when(l.at)}
                      {l.here
                        ? ', this device'
                        : l.how
                          ? `, ${HOW[l.how]}`
                          : l.seen
                            ? `, last used ${ago(l.seen)}`
                            : ', ended'}
                    </small>
                    {!l.joined && !l.here && (
                      <small className="neg">Did not enter your recovery words, so could not read anything</small>
                    )}
                  </span>
                </div>
              </li>
            ))}
          </ul>
          <small>
            {strange
              ? 'If a sign-in was not you, change your Google password. If someone may also know your recovery words, choose I lost a device above.'
              : 'Not you? Choose I lost a device above, and change your Google password.'}{' '}
            Device names are encrypted, and ExFin does not record places or addresses.
          </small>
        </>
      )}
    </Card>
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
            account. If you have a backup, choose Set up ExFin, then Restore a backup.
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
          {!d.drive && (
            <p>
              Google then asks whether ExFin may keep an encrypted backup in your Drive. You can allow or cancel it, and
              your other devices follow.
            </p>
          )}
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
    [lost, setLost] = useState(false),
    [mine, setMine] = useState(false);
  useEffect(() => {
    void lockState().then(l => setLocked(l.on));
    void wasMine(me).then(setMine);
  }, []);
  return (
    <>
      <Card title={mine ? 'The key was changed' : 'Add this device'}>
        <p>
          {me.email ? `Signed in as ${me.email}.` : 'You are signed in.'}{' '}
          {mine
            ? 'A device was reported lost, so your account has a new key and new recovery words. Enter the new words. What you changed here in the meantime is kept.'
            : 'Enter your recovery words to unlock your data here.'}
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
              await startOver('home');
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
          {has && !mine && (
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
              className={keep === 'drop' && has && !mine ? 'danger' : 'primary'}
              disabled={!typed || (!keep && !mine) || busy || locked}
            >
              {busy ? 'Opening…' : mine ? 'Continue' : 'Add this device'}
            </button>
            <button
              type="button"
              onClick={() =>
                void signOut()
                  .then(() => startOver())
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
      {lost && <DeleteAccount onClose={() => setLost(false)} done={() => startOver()} />}
    </>
  );
}
function DeleteAccount({ onClose, done }: { onClose: () => void; done: () => unknown }) {
  const [again, setAgain] = useState(false);
  return again ? (
    <Confirm
      title="Sign in again first"
      text="To delete the account, ExFin needs a sign-in from the last 10 minutes. Afterwards, come back here and delete it."
      label="Sign in with Google"
      onClose={onClose}
      onYes={signInWithGoogle}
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
        await done();
      }}
    />
  );
}
/** New keys for everything, so that what a lost or stolen device knows is of no further use. */
function LostDevice({ onClose }: { onClose: () => void }) {
  const [at, setAt] = useState<'explain' | 'google' | 'words'>('explain'),
    [err, setErr] = useState(''),
    [busy, setBusy] = useState(false);
  const next = async () => {
    setBusy(true);
    setErr('');
    try {
      if ((await lockState()).on)
        setErr('App lock is on. Turn it off on the Security page first. You can turn it on again straight afterwards.');
      else setAt((await whoAmI()).fresh ? 'words' : 'google');
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  };
  if (at === 'words')
    return (
      <WordsSheet
        replace
        use={changeAccountKey}
        onClose={onClose}
        onDone={() => {
          void startOver('account?changed=1');
        }}
      />
    );
  if (at === 'google')
    return (
      <Confirm
        title="Sign in again first"
        text="To change the key, ExFin needs a sign-in from the last few minutes. Afterwards, come back here and choose I lost a device again."
        label="Sign in with Google"
        onClose={onClose}
        onYes={signInWithGoogle}
      />
    );
  return (
    <Sheet title="I lost a device" onClose={onClose}>
      <p>ExFin makes a new key for your account, so the lost device can’t open anything from now on.</p>
      <ul>
        <li>You get 12 new recovery words. Have paper ready.</li>
        <li>All your other devices are signed out. Enter the new words on each one you still have.</li>
        <li>Google Drive backup stops, so the lost device can’t reach it. Connect it again afterwards.</li>
        <li>Bills you share with friends get new keys too. Your friends don’t have to do anything.</li>
      </ul>
      <p>
        <b>It can’t erase the lost device.</b> What is on it stays there, protected only by app lock and the device’s
        own lock. Also sign that device out in your Google account’s security settings.
      </p>
      {err && (
        <p className="err" role="alert">
          {err}
        </p>
      )}
      <div className="actions">
        <button className="primary" data-focus disabled={busy} onClick={() => void next()}>
          {busy ? 'Checking…' : 'Continue'}
        </button>
        <button onClick={onClose}>Cancel</button>
      </div>
    </Sheet>
  );
}
function SignedIn() {
  const d = useStore(),
    s = useSync(),
    [asked, setAsked] = useState(false), // from the press on, before the sync itself has begun
    busy = asked || s.is === 'working',
    [list, setList] = useState<Device[] | null>(null),
    [me, setMe] = useState<Me | null>(null),
    [out, setOut] = useState<Device | null>(null),
    [lost, setLost] = useState(false),
    changed = new URLSearchParams(useRoute().query).has('changed'),
    [del, setDel] = useState(false);
  const load = () => devices().then(setList, () => setList(null));
  useEffect(() => void whoAmI().then(setMe, () => {}), []);
  useEffect(() => void load(), [s.at]);
  return (
    <Page title="Account">
      {d.device.invite && (
        <div className="banner">
          <span>You have an invitation to share bills.</span>
          <button onClick={() => go('join')}>Open</button>
        </div>
      )}
      {changed && (
        <Card title="Your key was changed">
          <p>
            Keep this page open until it says Up to date below. Then enter the new words on your other devices, and turn
            app lock on again if you use it.
          </p>
          <p>
            Backups you made before still open with your earlier words. If someone may have those, make a new backup and
            delete the earlier ones.
          </p>
          <div className="row">
            <button onClick={() => go('backup')}>Go to Backup</button>
          </div>
        </Card>
      )}
      <Card title="Signed in">
        <p>{d.device.email ? `Google account: ${d.device.email}` : 'Signed in with Google.'}</p>
        <p role="status">
          {busy
            ? 'Syncing…'
            : s.is === 'offline'
              ? `${network() === 'offline' ? 'Working offline, as you chose.' : 'Offline.'} ${s.waiting ? `${count(s.waiting, 'change')} will be sent when you are back online.` : 'ExFin will sync when you are back online.'}`
              : s.is === 'failed'
                ? `Sync did not finish: ${s.error}`
                : s.waiting
                  ? `${count(s.waiting, 'change')} not sent yet.`
                  : s.at
                    ? `Up to date, ${ago(s.at)}.`
                    : 'Not synced yet.'}
        </p>
        <div className="row wrap">
          <button
            disabled={busy}
            onClick={() => {
              setAsked(true);
              void syncNow().finally(() => setAsked(false));
            }}
          >
            Sync now
          </button>
          {s.signIn && (
            <button className="primary" onClick={signInWithGoogle}>
              Sign in with Google
            </button>
          )}
          <button onClick={() => go('settings')}>Sync settings</button>
          <button
            onClick={() => void signOut().then(() => toast('Signed out. Your data is still on this device.'), fail)}
          >
            Sign out
          </button>
        </div>
        {/* It comes a moment later than the rest, so it is below the buttons: they must not move while someone presses one. */}
        {me?.user && <small>Account number {me.user.slice(0, 8)}, in case whoever runs this server asks for it</small>}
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
          <div className="row">
            <button onClick={() => setLost(true)}>I lost a device</button>
          </div>
        </Card>
      )}
      <News />
      {list && <LoginHistory />}
      {me?.admin && (
        <Card title="This server">
          <p>You run this ExFin server. See how much it is used, or close it while you work on it.</p>
          <div className="row">
            <button onClick={() => go('admin')}>Manage the server</button>
          </div>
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
          text="It stops getting your changes, but keeps the data it has now. If it was lost or stolen, choose I lost a device instead: signing out alone does not stop it from signing back in."
          label="Sign out"
          onClose={() => setOut(null)}
          onYes={async () => {
            await signOutDevice(out.id);
            await load();
          }}
        />
      )}
      {lost && <LostDevice onClose={() => setLost(false)} />}
      {del && <DeleteAccount onClose={() => setDel(false)} done={() => setDel(false)} />}
    </Page>
  );
}
/** A new device, between joining and the first full sync. */
export function Fetching() {
  const s = useSync();
  return (
    <main className="welcome">
      <Logo size={64} busy={!(s.is === 'offline' || s.is === 'failed' || s.is === 'out')} />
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
