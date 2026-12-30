/**
 * Navigation, the first screen, automatic backup and the update notice.
 * @module
 */
import { useEffect, useMemo, useState } from 'react';
import type { Tx } from './lib/types';
import { TOUR } from './lib/links';
import { CURRENCIES } from './lib/money';
import { cleanReceipts, postDue } from './data/actions';
import { change, DEFAULT_SETTINGS, getData, local, refresh, uid, useStore } from './data/store';
import * as drive from './backup/drive';
import { NeedWords } from './backup/file';
import { backupToFolder, folderBackupDue, FolderNotAllowed } from './backup/folder';
import {
  count,
  DataCtx,
  fail,
  Field,
  go,
  Icon,
  Logo,
  Page,
  Splash,
  toast,
  Toasts,
  useRoute,
  IOS,
  Moved,
} from './ui/common';
import { ActCtx } from './ui/act';
import { loadAgain, useScreens } from './ui/screens';
import { MenuSearch } from './ui/MenuSearch';
import { ToTop } from './ui/ToTop';
import type { TxPreset } from './ui/TxForm';
import { watchAccess } from './sync/access';
import { homeCloses, steadyLinks } from './ui/history';
import { startSync, syncNow, useSync } from './sync/engine';
import { NotesButton } from './ui/Notes';
import { firstChoice, keepChoice, type First } from './data/first';
import { network, setNetwork } from './data/network';
import { showsAll, showsPage } from './lib/features';
import { useUpdate } from './ui/update';
import { Offline, signInWithGoogle, whoAmI } from './sync/api';
import { secretIn } from './sync/share';
import { wear } from './ui/look';

/** Pages with their own button in the phone's bottom bar. More lists all the others. */
const TABS = ['home', 'transactions', 'shared'];
const NAV: [string, string, string][] = [
  ['home', 'Home', 'home'],
  ['transactions', 'Transactions', 'list'],
  ['accounts', 'Accounts', 'card'],
  ['shared', 'Shared', 'people'],
  ['people', 'People', 'contacts'],
  ['notices', 'Notifications', 'bell'],
  ['budgets', 'Budgets', 'budget'],
  ['insights', 'Insights', 'chart'],
  ['recurring', 'Repeating', 'repeat'],
  ['forecast', 'Forecast', 'trend'],
  ['investments', 'Investments', 'coins'],
  ['retirement', 'Retirement', 'target'],
  ['gst', 'GST', 'budget'],
  ['tax', 'Tax', 'file'],
  ['rules', 'Rules', 'bolt'],
  ['tags', 'Tags', 'tag'],
  ['import', 'Import and export', 'file'],
  ['backup', 'Backup', 'cloud'],
  ['security', 'Security', 'lock'],
  ['account', 'Account', 'user'],
  ['settings', 'Settings', 'gear'],
  ['help', 'Help', 'help'],
  ['privacy', 'Your data', 'lock'],
  ['about', 'About', 'coins'],
];

/**
 * The app, once the storage is open.
 * @param signIn the answer from Google, if this start is the way back from there
 */
export default function App({ signIn }: { signIn: { next?: string; error?: string } | null }) {
  const data = useStore(),
    { page, id, query } = useRoute();
  const [form, setForm] = useState<{ tx?: Tx; preset?: TxPreset } | null>(null),
    words = !!data.device.wordsSaved,
    [bulk, setBulk] = useState(false),
    [due, setDue] = useState(false),
    [folderDue, setFolderDue] = useState<'no' | 'ask' | 'failed'>('no');
  const [install, setInstall] = useState<any>(null),
    update = useUpdate(),
    screens = useScreens(),
    S = screens === 'failed' ? null : screens,
    loading = screens === 'failed' ? <NotLoaded /> : <Splash />;
  const act = useMemo(
    () => ({
      add: (preset?: TxPreset) => setForm({ preset }),
      edit: (tx: Tx) => setForm({ tx }),
      bulk: () => setBulk(true),
    }),
    [],
  );

  useEffect(() => {
    const before = (e: Event) => {
      e.preventDefault();
      setInstall(e);
    };
    addEventListener('beforeinstallprompt', before);
    void navigator.storage?.persist?.();
    postDue().catch(fail);
    cleanReceipts().catch(() => {});
    if (signIn?.error) toast(signIn.error, { bad: true });
    if (signIn?.next)
      drive
        .account()
        .then(e => drive.setLink({ email: e }))
        .catch(() => {})
        .then(async () => {
          // The first backup is made straight away, if there is something to back up and words to open it with.
          const first = !getData().drive?.last && !!(await local.get('wordsSaved')) && getData().ready;
          if (signIn.next === 'backup' || first) {
            await drive.backupNow();
            toast('Backed up to Google Drive.');
          } else toast('Google Drive connected.');
        })
        .catch(fail);
    const check = async () => {
      if (network() === 'offline' || !(await drive.backupDueNow())) return setDue(false);
      if (!navigator.onLine) return setDue(true);
      try {
        if (!(await drive.token())) return setDue(true);
        await drive.backupNow();
        setDue(false);
      } catch (e) {
        setDue(true);
        if (!(e instanceof drive.SignInNeeded || e instanceof NeedWords || e instanceof Offline)) fail(e);
      }
    };
    // Apart from Google Drive: it needs no internet, and one failing must not hold up the other.
    const checkFolder = async () => {
      if (!(await folderBackupDue())) return setFolderDue('no');
      try {
        await backupToFolder(false);
        setFolderDue('no');
      } catch (e) {
        setFolderDue(e instanceof FolderNotAllowed ? 'ask' : 'failed');
      }
    };
    const onShow = () => {
      if (document.visibilityState === 'visible') {
        void refresh()
          .then(() => postDue())
          .then(check)
          .catch(fail);
        void checkFolder().catch(() => {});
      }
    };
    const both = () => {
      void check();
      void checkFolder().catch(() => {});
    };
    const t = setTimeout(both, signIn?.next ? 15_000 : 3000),
      iv = setInterval(both, 10 * 60_000);
    document.addEventListener('visibilitychange', onShow);
    return () => {
      removeEventListener('beforeinstallprompt', before);
      clearTimeout(t);
      clearInterval(iv);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, []);
  useEffect(startSync, []);
  useEffect(steadyLinks, []);
  useEffect(homeCloses, []);
  useEffect(watchAccess, []);
  // While someone is using ExFin, the notification itself is not shown, so say it here.
  useEffect(() => {
    const say = (e: MessageEvent) => {
      if (e.data?.go) return go(e.data.go);
      if (!document.hasFocus()) return;
      if (e.data === 'news') toast('There is something new in the bills you share.');
      if (e.data === 'reminder') toast('You have a reminder. See Notifications.');
    };
    navigator.serviceWorker?.addEventListener('message', say);
    return () => navigator.serviceWorker?.removeEventListener('message', say);
  }, []);
  // An invitation link: keep what it holds, and take it out of the address and the browser's history.
  useEffect(() => {
    const secret = page === 'join' && id && secretIn(id);
    if (page === 'join' && id)
      void (secret ? local.set('invite', secret) : Promise.resolve())
        .catch(fail)
        .then(() => location.replace(`${location.pathname}#/join`));
  }, [page, id]);
  const { theme = 'auto', colours, design = 'exfin' } = data.settings;
  useEffect(() => {
    // Until the screens have arrived, the look of the last time stays.
    if (S) wear({ theme, design, own: !colours, vars: { ...S.rolesFor({ design, colours }) } });
  }, [S, theme, colours, design]);
  // Ctrl or Command and K: find a page, an action or a transaction.
  const [find, setFind] = useState(false),
    ready = data.ready;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!ready || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      if (!document.querySelector('dialog[open]')) setFind(true);
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [ready]);
  useEffect(() => {
    scrollTo(0, 0);
  }, [page, id]);
  if (!data.ready)
    return (
      <>
        {data.device.account || (data.device.expired && data.device.wordsSaved) ? (
          S ? (
            <S.Fetching />
          ) : (
            loading
          )
        ) : page === 'account' ? (
          <main className="welcome">{S ? <S.AccountPage /> : loading}</main>
        ) : page === 'about' || page === 'privacy' || page === 'help' ? (
          <main className="welcome wide">
            {!S ? loading : page === 'about' ? <S.AboutPage /> : page === 'help' ? <S.HelpPage /> : <S.PrivacyPage />}
            <a className="button" href="#/home">
              Back
            </a>
          </main>
        ) : (
          <Welcome />
        )}
        <ToTop />
        <Toasts />
      </>
    );
  const key = `${page}/${id ?? ''}?${query}`,
    menu = NAV.filter(([k]) => showsPage(data.settings, k));
  const body =
    S &&
    ({
      home: <S.Home />,
      transactions: <S.Transactions key={key} />,
      accounts: <S.Accounts key={key} />,
      shared: <S.SharedPage key={key} />,
      people: <S.PeoplePage key={key} />,
      budgets: <S.Budgets />,
      gst: <S.GstPage />,
      tax: <S.TaxPage />,
      admin: <S.AdminPage />,
      insights: <S.Insights key={key} />,
      recurring: <S.RecurringPage />,
      forecast: <S.Forecast />,
      investments: <S.Investments />,
      retirement: <S.Retirement />,
      fire: <Moved to="retirement/fire" />, // its address before it became a part of Retirement
      rules: <S.Rules key={key} />,
      tags: <S.Tags />,
      import: <S.ImportPage />,
      backup: <S.BackupPage />,
      security: <S.SecurityPage />,
      account: <S.AccountPage />,
      about: <S.AboutPage />,
      help: <S.HelpPage />,
      privacy: <S.PrivacyPage />,
      look: <S.LookPage />,
      join: <S.JoinPage />,
      notices: <S.NoticesPage key={key} />,
      settings: (
        <S.SettingsPage
          update={update}
          install={
            install &&
            (() => {
              install.prompt();
              setInstall(null);
            })
          }
        />
      ),
      more: (
        <Page title="More">
          <MenuSearch menu={menu}>
            <div className="morelist">
              {menu
                .filter(([k]) => !TABS.includes(k))
                .map(([k, l, i]) => (
                  <button key={k} onClick={() => go(k)}>
                    <Icon n={i} />
                    {l}
                  </button>
                ))}
            </div>
          </MenuSearch>
          {!showsAll(data.settings) && (
            <div className="row wrap">
              <span className="muted">Forecast, investments, retirement and rules are hidden.</span>
              <button onClick={() => go('settings')}>Show everything</button>
            </div>
          )}
        </Page>
      ),
    }[page] ?? <S.Home />);
  const inMore = !['home', 'transactions', 'shared'].includes(page);
  return (
    <DataCtx.Provider value={data}>
      <ActCtx.Provider value={act}>
        <a
          className="skip"
          href="#main"
          onClick={e => {
            e.preventDefault();
            document.getElementById('main')!.focus();
          }}
        >
          Skip to content
        </a>
        <nav className="side" aria-label="Main">
          <p className="brand">
            <Logo size={28} />
            ExFin
          </p>
          <button className="primary" onClick={() => act.add()}>
            <Icon n="plus" size={18} /> Add transaction
          </button>
          <MenuSearch menu={menu}>
            {menu.map(([k, l, i]) => (
              <a key={k} href={`#/${k}`} aria-current={page === k ? 'page' : undefined}>
                <Icon n={i} />
                {l}
              </a>
            ))}
          </MenuSearch>
        </nav>
        <main id="main" tabIndex={-1}>
          {update.ready && (
            <div className="banner">
              <span>A new version of ExFin is ready.</span>
              <NotesButton update={update} />
              <button onClick={update.apply}>Update</button>
            </div>
          )}
          {data.device.account && page === 'home' && <OfflineNote />}
          {data.unreadable > 0 && (
            <div className="banner">
              <span>
                {data.unreadable === 1 ? '1 saved record' : `${data.unreadable} saved records`} can’t be read, so totals
                may be wrong. Restore your latest backup.
              </span>
              <button onClick={() => go('backup')}>Backup</button>
            </div>
          )}
          {!words && data.transactions.length > 0 && page !== 'security' && page !== 'backup' && (
            <div className="banner">
              <span>Save your recovery words so ExFin can back up your data.</span>
              <button onClick={() => go('security')}>Set up</button>
            </div>
          )}
          {data.device.asks > 0 && data.device.account && page !== 'admin' && (
            <div className="banner">
              <span>
                {data.device.asks === 1 ? 'Someone asks' : `${data.device.asks} people ask`} for an account on your
                server.
              </span>
              <button onClick={() => go('admin')}>Look</button>
            </div>
          )}
          {data.device.asked === 'yes' && !data.device.account && page !== 'account' && (
            <div className="banner">
              <span>You were approved. You can now move everything on this device online.</span>
              <button onClick={() => go('account')}>Move it online</button>
              <button className="link" onClick={() => void local.del('asked')}>
                Not now
              </button>
            </div>
          )}
          {data.device.invite && page !== 'join' && page !== 'account' && (
            <div className="banner">
              <span>You have an invitation to share bills.</span>
              <button onClick={() => go('join')}>Open</button>
            </div>
          )}
          {data.device.expired && page !== 'account' && (
            <div className="banner">
              <span>This device is signed out, so it is no longer in step with your others.</span>
              <button onClick={() => go('account')}>Sign in</button>
              <button className="link" onClick={() => void local.del('expired')}>
                Stay signed out
              </button>
            </div>
          )}
          {data.device.account && words && !data.drive && page !== 'backup' && (
            <div className="banner">
              <span>Keep an encrypted backup in your Google Drive too? Connect once, for all your devices.</span>
              <button onClick={() => drive.signIn('connect').catch(fail)}>Connect</button>
              <button className="link" onClick={() => void drive.setLink({ on: false })}>
                Not now
              </button>
            </div>
          )}
          {due && words && page !== 'backup' && (
            <div className="banner">
              <span>
                {drive.ended(data) ? 'Google Drive backups have stopped.' : 'Your Google Drive backup is due.'}
              </span>
              <button
                onClick={() =>
                  void drive
                    .backupNow()
                    .then(() => {
                      setDue(false);
                      toast('Backed up to Google Drive.');
                    })
                    .catch(e => {
                      if (e instanceof drive.SignInNeeded) return drive.signIn('backup');
                      throw e;
                    })
                    .catch(fail)
                }
              >
                {drive.ended(data) ? 'Connect again' : 'Back up'}
              </button>
              <button className="link" onClick={() => setDue(false)}>
                Later
              </button>
            </div>
          )}
          {folderDue !== 'no' && data.device.folder && words && page !== 'backup' && (
            <div className="banner">
              <span>
                {folderDue === 'ask'
                  ? 'A backup to your folder is due. The browser needs your OK first.'
                  : 'The backup to your folder did not work.'}
              </span>
              <button
                onClick={() =>
                  folderDue === 'failed'
                    ? go('backup')
                    : void backupToFolder(true)
                        .then(() => {
                          setFolderDue('no');
                          toast('Backed up to your folder.');
                        })
                        .catch(fail)
                }
              >
                {folderDue === 'ask' ? 'Back up' : 'Backup'}
              </button>
              <button className="link" onClick={() => setFolderDue('no')}>
                Later
              </button>
            </div>
          )}
          {body ?? loading}
        </main>
        <nav className="tabs" aria-label="Main">
          {(
            [
              ['home', 'Home', 'home'],
              ['transactions', 'History', 'list'],
            ] as const
          ).map(([k, l, i]) => (
            <a key={k} href={`#/${k}`} aria-current={page === k ? 'page' : undefined}>
              <Icon n={i} />
              {l}
            </a>
          ))}
          <button className="fab" aria-label="Add transaction" onClick={() => act.add()}>
            <Icon n="plus" size={26} />
          </button>
          <a href="#/shared" aria-current={page === 'shared' ? 'page' : undefined}>
            <Icon n="people" />
            Shared
          </a>
          <a href="#/more" aria-current={inMore ? 'page' : undefined}>
            <Icon n="more" />
            More
          </a>
        </nav>
        {S && <S.Watch />}
        {S && form && <S.TxForm tx={form.tx} preset={form.preset} onClose={() => setForm(null)} />}
        {S && find && (
          <S.Finder pages={menu} current={design} onAdd={type => act.add({ type })} onClose={() => setFind(false)} />
        )}
        {S && bulk && <S.BulkForm onClose={() => setBulk(false)} />}
        <ToTop />
        <Toasts />
      </ActCtx.Provider>
    </DataCtx.Provider>
  );
}
/** The connection dropped between the first screen and the others. */
const NotLoaded = () => (
  <div className="empty" role="alert">
    <p>ExFin could not load completely. Check your connection. Your data is not affected.</p>
    <button onClick={() => void loadAgain()}>Try again</button>
  </div>
);
/** On Home: this device is not in step with the others now, and what is waiting. */
function OfflineNote() {
  const s = useSync(),
    chosen = useStore().device.network === 'offline';
  if (!chosen && s.is !== 'offline') return null;
  return (
    <p className="offline" role="status">
      <Icon n="cloud" size={18} />
      <span>
        {chosen ? 'You are working offline.' : 'No connection.'}{' '}
        {s.waiting > 0 ? `${count(s.waiting, 'change')} will be sent later.` : 'Everything still works.'}
      </span>
      {chosen && (
        <button className="link" onClick={() => void setNetwork('auto').then(syncNow).catch(fail)}>
          Go online
        </button>
      )}
    </p>
  );
}
const STARTER: [string, string[]][] = [
  ['Food', ['Groceries', 'Eating out']],
  ['Home', ['Rent', 'Utilities']],
  ['Transport', []],
  ['Shopping', []],
  ['Health', []],
  ['Fun', []],
  ['Travel', []],
  ['Salary', []],
];
function Welcome() {
  const [{ cur, tags, all }, setFirst] = useState(firstChoice),
    choose = (c: Partial<First>) => {
      const now = { cur, tags, all, ...c };
      setFirst(now);
      keepChoice(now);
    };
  const [login, setLogin] = useState(false),
    { invite, asked } = useStore().device,
    invited = !!invite;
  useEffect(
    () =>
      void whoAmI().then(
        m => setLogin(m.ready),
        () => {},
      ),
    [],
  );
  const start = async (to: string) => {
    try {
      await change(w => {
        w.put('settings', { ...DEFAULT_SETTINGS, baseCurrency: cur, view: all ? 'all' : 'basic' });
        if (tags && to !== 'backup')
          for (const [name, kids] of STARTER) {
            const id = uid();
            w.put('tags', { id, name });
            for (const k of kids) w.put('tags', { id: uid(), name: k, parentId: id });
          }
      });
      keepChoice(null);
      go(to === 'home' && getData().device.invite ? 'join' : to);
      scrollTo(0, 0); // Home has the address of this screen, so nothing else does it
    } catch (e) {
      fail(e);
    }
  };
  return (
    <main className="welcome first">
      <section className="hero-card pitch">
        <p className="brand">
          <Logo size={40} />
          ExFin
        </p>
        <h1>Your money, in one private place.</h1>
        <ul>
          <li>
            <Icon n="card" />
            Accounts, budgets, investments and plans together
          </li>
          <li>
            <Icon n="people" />
            Bills split with friends, and who owes whom
          </li>
          <li>
            <Icon n="lock" />
            Encrypted on this device, and so is every backup
          </li>
          <li>
            <Icon n="cloud" />
            Works without internet
          </li>
        </ul>
        <a href="#/about">About ExFin</a>
        <a href="#/help">How it works</a>
        <a href="#/privacy">Where your data is kept</a>
        <a href={TOUR} target="_blank" rel="noopener">
          See what ExFin can do, on its website
        </a>
      </section>
      <div className="setup">
        <h2>Set up in a moment</h2>
        {invited && (
          <p role="status">A friend invited you to share bills. Set up ExFin first; the invitation waits for you.</p>
        )}
        {IOS && !matchMedia('(display-mode: standalone)').matches && (
          <p>
            <b>On iPhone and iPad, install ExFin first.</b> Open the menu beside the address, tap Share, then Add to
            Home Screen. The installed app keeps its own data, separate from Safari.
          </p>
        )}
        <form
          className="card"
          onSubmit={e => {
            e.preventDefault();
            void start('home');
          }}
        >
          <Field label="Main currency">
            <select value={cur} onChange={e => choose({ cur: e.target.value })}>
              {CURRENCIES.map(c => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <label className="check">
            <input type="checkbox" checked={tags} onChange={e => choose({ tags: e.target.checked })} /> Start with
            common tags, such as Food and Rent
          </label>
          <label className="check">
            <input type="checkbox" checked={all} onChange={e => choose({ all: e.target.checked })} /> Show everything,
            also investments, forecast and retirement
          </label>
          <div className="actions">
            <button className="primary">Start</button>
            <button type="button" onClick={() => void start('backup')}>
              Restore a backup
            </button>
          </div>
        </form>
        {asked ? (
          <p role="status">
            {asked === 'waiting'
              ? 'Your request for an account is with the administrator. You can start offline meanwhile.'
              : asked === 'refused'
                ? 'Your request for an account was not approved. You can use ExFin offline.'
                : 'You were approved. Set up ExFin first, then move it online on the Account page.'}{' '}
            <a href="#/account">Account</a>
          </p>
        ) : (
          login && (
            <div className="row wrap">
              <span>Already use ExFin on another device?</span>
              <button onClick={signInWithGoogle}>Sign in with Google</button>
            </div>
          )
        )}
      </div>
    </main>
  );
}
