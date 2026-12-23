/**
 * Navigation, the first screen, automatic backup and the update notice.
 * @module
 */
import { useEffect, useMemo, useState } from 'react';
import type { Tx } from './lib/types';
import { CURRENCIES } from './lib/money';
import { cleanReceipts, postDue } from './data/actions';
import { change, DEFAULT_SETTINGS, getData, local, refresh, uid, useStore } from './data/store';
import * as drive from './backup/drive';
import { NeedWords } from './backup/file';
import { count, DataCtx, fail, Field, go, Icon, Page, toast, Toasts, useRoute, IOS } from './ui/common';
import { ActCtx } from './ui/TxList';
import { BulkForm, TxForm, type TxPreset } from './ui/TxForm';
import { startSync, syncNow, useSync } from './sync/engine';
import { network, setNetwork } from './data/network';
import { showsAll, showsPage } from './lib/features';
import { useUpdate } from './ui/update';
import { Offline, signInWithGoogle, whoAmI } from './sync/api';
import { AccountPage, Fetching } from './pages/account';
import { JoinPage } from './ui/Friends';
import { secretIn } from './sync/share';
import { AboutPage } from './pages/about';
import { AdminPage } from './pages/admin';
import { Accounts } from './pages/accounts';
import { BackupPage } from './pages/backup';
import { Budgets } from './pages/budgets';
import { HelpPage } from './pages/help';
import { Forecast } from './pages/forecast';
import { GstPage } from './pages/gst';
import { Home } from './pages/home';
import { ImportPage } from './pages/import';
import { Insights } from './pages/insights';
import { Investments } from './pages/investments';
import { PrivacyPage } from './pages/privacy';
import { RecurringPage } from './pages/recurring';
import { Retirement } from './pages/retirement';
import { Rules } from './pages/rules';
import { SecurityPage } from './pages/security';
import { SettingsPage } from './pages/settings';
import { SharedPage } from './pages/shared';
import { Tags } from './pages/tags';
import { Transactions } from './pages/transactions';

/** Pages with their own button in the phone's bottom bar. More lists all the others. */
const TABS = ['home', 'transactions', 'shared'];
const NAV: [string, string, string][] = [
  ['home', 'Home', 'home'],
  ['transactions', 'Transactions', 'list'],
  ['accounts', 'Accounts', 'card'],
  ['shared', 'Shared', 'people'],
  ['budgets', 'Budgets', 'budget'],
  ['insights', 'Insights', 'chart'],
  ['recurring', 'Repeating', 'repeat'],
  ['forecast', 'Forecast', 'trend'],
  ['investments', 'Investments', 'coins'],
  ['retirement', 'Retirement', 'target'],
  ['gst', 'GST', 'budget'],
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
    [due, setDue] = useState(false);
  const [install, setInstall] = useState<any>(null),
    update = useUpdate();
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
    const onShow = () => {
      if (document.visibilityState === 'visible') {
        void refresh().then(postDue).then(check).catch(fail);
      }
    };
    const t = setTimeout(check, signIn?.next ? 15_000 : 3000),
      iv = setInterval(check, 10 * 60_000);
    document.addEventListener('visibilitychange', onShow);
    return () => {
      removeEventListener('beforeinstallprompt', before);
      clearTimeout(t);
      clearInterval(iv);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, []);
  useEffect(startSync, []);
  // An invitation link: keep what it holds, and take it out of the address and the browser's history.
  useEffect(() => {
    const secret = page === 'join' && id && secretIn(id);
    if (page === 'join' && id)
      void (secret ? local.set('invite', secret) : Promise.resolve())
        .catch(fail)
        .then(() => location.replace(`${location.pathname}#/join`));
  }, [page, id]);
  const theme = data.settings.theme;
  useEffect(() => {
    if (!theme || theme === 'auto') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
  }, [theme]);
  const colours = data.settings.colours;
  useEffect(() => {
    document.documentElement.dataset.colours = colours ?? 'green';
  }, [colours]);
  useEffect(() => {
    scrollTo(0, 0);
  }, [page, id]);
  if (!data.ready)
    return (
      <>
        {data.device.account || (data.device.expired && data.device.wordsSaved) ? (
          <Fetching />
        ) : page === 'account' ? (
          <main className="welcome">
            <AccountPage />
          </main>
        ) : page === 'about' || page === 'privacy' || page === 'help' ? (
          <main className="welcome wide">
            {page === 'about' ? <AboutPage /> : page === 'help' ? <HelpPage /> : <PrivacyPage />}
            <a className="button" href="#/home">
              Back
            </a>
          </main>
        ) : (
          <Welcome />
        )}
        <Toasts />
      </>
    );
  const key = `${page}/${id ?? ''}?${query}`,
    menu = NAV.filter(([k]) => showsPage(data.settings, k));
  const body = {
    home: <Home />,
    transactions: <Transactions key={key} />,
    accounts: <Accounts key={key} />,
    shared: <SharedPage key={key} />,
    budgets: <Budgets />,
    gst: <GstPage />,
    admin: <AdminPage />,
    insights: <Insights key={key} />,
    recurring: <RecurringPage />,
    forecast: <Forecast />,
    investments: <Investments />,
    retirement: <Retirement />,
    rules: <Rules key={key} />,
    tags: <Tags />,
    import: <ImportPage />,
    backup: <BackupPage />,
    security: <SecurityPage />,
    account: <AccountPage />,
    about: <AboutPage />,
    help: <HelpPage />,
    privacy: <PrivacyPage />,
    join: <JoinPage />,
    settings: (
      <SettingsPage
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
        {!showsAll(data.settings) && (
          <div className="row wrap">
            <span className="muted">Forecast, investments, retirement and rules are hidden.</span>
            <button onClick={() => go('settings')}>Show everything</button>
          </div>
        )}
      </Page>
    ),
  }[page] ?? <Home />;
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
            <img src="./icon.svg" alt="" width="28" height="28" />
            ExFin
          </p>
          <button className="primary" onClick={() => act.add()}>
            <Icon n="plus" size={18} /> Add transaction
          </button>
          {menu.map(([k, l, i]) => (
            <a key={k} href={`#/${k}`} aria-current={page === k ? 'page' : undefined}>
              <Icon n={i} />
              {l}
            </a>
          ))}
        </nav>
        <main id="main" tabIndex={-1}>
          {update.ready && (
            <div className="banner">
              <span>A new version of ExFin is ready.</span>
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
          {body}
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
        {form && <TxForm tx={form.tx} preset={form.preset} onClose={() => setForm(null)} />}
        {bulk && <BulkForm onClose={() => setBulk(false)} />}
        <Toasts />
      </ActCtx.Provider>
    </DataCtx.Provider>
  );
}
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
  const guess = (() => {
    const r = new Intl.Locale(navigator.language).region;
    return (
      (
        {
          US: 'USD',
          GB: 'GBP',
          IN: 'INR',
          AU: 'AUD',
          CA: 'CAD',
          SG: 'SGD',
          AE: 'AED',
          JP: 'JPY',
          CH: 'CHF',
          NZ: 'NZD',
          DE: 'EUR',
          FR: 'EUR',
          ES: 'EUR',
          IT: 'EUR',
          NL: 'EUR',
          IE: 'EUR',
        } as Record<string, string>
      )[r ?? ''] ?? 'USD'
    );
  })();
  const [cur, setCur] = useState(guess),
    [tags, setTags] = useState(true),
    [all, setAll] = useState(false);
  const [login, setLogin] = useState(false),
    invited = !!useStore().device.invite;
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
      go(to === 'home' && getData().device.invite ? 'join' : to);
    } catch (e) {
      fail(e);
    }
  };
  return (
    <main className="welcome first">
      <section className="hero-card pitch">
        <p className="brand">
          <img src="./icon.svg" alt="" width="40" height="40" />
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
            <select value={cur} onChange={e => setCur(e.target.value)}>
              {CURRENCIES.map(c => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <label className="check">
            <input type="checkbox" checked={tags} onChange={e => setTags(e.target.checked)} /> Start with common tags,
            such as Food and Rent
          </label>
          <label className="check">
            <input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} /> Show everything, also
            investments, forecast and retirement
          </label>
          <div className="actions">
            <button className="primary">Start</button>
            <button type="button" onClick={() => void start('backup')}>
              Restore a backup
            </button>
          </div>
        </form>
        {login && (
          <div className="row wrap">
            <span>Already use ExFin on another device?</span>
            <button onClick={signInWithGoogle}>Sign in with Google</button>
          </div>
        )}
      </div>
    </main>
  );
}
