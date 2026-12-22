/**
 * The person's choices, and erasing this device.
 * @module
 */
import { signOut } from '../sync/account';
import { useState } from 'react';
import { type Settings } from '../lib/types';
import { COLOURS, type ColourSet } from '../lib/colours';
import { CURRENCIES, rescale } from '../lib/money';
import { fmtDate } from '../lib/dates';
import { missingRates } from '../lib/ledger';
import * as drive from '../backup/drive';
import { Amount, Card, Confirm, count, fail, Field, Icon, Page, Seg, toast } from '../ui/common';
import { startOver } from '../ui/history';
import { Num } from '../ui/SplitEditor';
import { network, setNetwork, type Network } from '../data/network';
import { showsAll } from '../lib/features';
import { syncNow, useSync } from '../sync/engine';
import { VERSION, type Update } from '../ui/update';
import { change, DEFAULT_SETTINGS, useStore } from '../data/store';

/** The Settings page. */
export function SettingsPage({ install, update }: { install: (() => void) | null; update: Update }) {
  const d = useStore(),
    s = d.settings,
    cur = s.baseCurrency,
    [wipe, setWipe] = useState(false),
    set = (o: Partial<Settings>) =>
      change(w => void w.put('settings', { ...DEFAULT_SETTINGS, ...w.get('settings', 'main'), ...o })).catch(fail),
    [base, setBase] = useState<string | null>(null);
  const others = [...new Set([...missingRates(d), ...Object.keys(s.rates)])].filter(c => c !== cur),
    [add, setAdd] = useState(''),
    standalone = matchMedia('(display-mode: standalone)').matches,
    ios = /iPhone|iPad/.test(navigator.userAgent);
  return (
    <Page title="Settings">
      {!standalone && (
        <Card title="Install ExFin">
          <p>
            {install ? (
              'Add ExFin to your home screen or dock. It opens in its own window and works offline.'
            ) : ios ? (
              <>
                In Safari, open the menu beside the address, tap Share, then Add to Home Screen (it may be under View
                More).{' '}
                {d.transactions.length || d.accounts.length ? (
                  <>
                    <b>The installed app starts empty.</b> To bring your data across, download a backup first, then
                    restore it in the app.
                  </>
                ) : (
                  'Do this before adding your accounts: the installed app keeps its own data, separate from Safari.'
                )}
              </>
            ) : (
              'In your browser’s menu, choose Install app or Add to Home screen.'
            )}
          </p>
          {install && (
            <button className="primary" onClick={install}>
              Install
            </button>
          )}
          {ios && (d.transactions.length || d.accounts.length) ? (
            <div className="row">
              <a className="button" href="#/backup">
                Go to Backup
              </a>
            </div>
          ) : null}
        </Card>
      )}
      <Card title="Currency">
        <Field label="Main currency" hint="Totals, budgets and reports use this.">
          <select
            value={cur}
            onChange={e =>
              d.budgets.length || s.plan || s.bigTx || s.lowBalance
                ? setBase(e.target.value)
                : void set({ baseCurrency: e.target.value, rates: {} })
            }
          >
            {CURRENCIES.map(c => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        {others.map(c => (
          <div className="row" key={c}>
            <span className="grow">1 {c} is worth</span>
            <Num
              label={`${c} rate`}
              suffix={cur}
              value={s.rates[c] || undefined}
              onChange={v => v > 0 && void set({ rates: { ...s.rates, [c]: v } })}
            />
            <button
              className="icon"
              aria-label={`Remove ${c}`}
              disabled={missingRates({ ...d, settings: { ...s, rates: {} } }).includes(c)}
              onClick={() => {
                const { [c]: _, ...rates } = s.rates;
                void set({ rates });
              }}
            >
              <Icon n="x" size={16} />
            </button>
          </div>
        ))}
        <div className="row">
          <select aria-label="Currency to add" value={add} onChange={e => setAdd(e.target.value)}>
            <option value="">Add another currency</option>
            {CURRENCIES.filter(c => c !== cur && !others.includes(c)).map(c => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <button
            disabled={!add}
            onClick={() => {
              void set({ rates: { ...s.rates, [add]: 0 } });
              setAdd('');
            }}
          >
            Add
          </button>
        </div>
      </Card>
      <Card title="Calendar">
        <div className="grid2">
          <Field label="Week starts on">
            <select value={s.weekStart} onChange={e => void set({ weekStart: Number(e.target.value) })}>
              {[0, 1, 6].map(n => (
                <option key={n} value={n}>
                  {['Sunday', 'Monday', '', '', '', '', 'Saturday'][n]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Month starts on day" hint="Use your payday if you budget from it.">
            <select value={s.monthStart} onChange={e => void set({ monthStart: Number(e.target.value) })}>
              {Array.from({ length: 28 }, (_, i) => (
                <option key={i}>{i + 1}</option>
              ))}
            </select>
          </Field>
        </div>
      </Card>
      <Card title="Alerts">
        <div className="grid2">
          <Field label="Account balance below">
            <Amount
              cur={cur}
              value={s.lowBalance || undefined}
              onChange={v => void set({ lowBalance: v ?? 0 })}
              placeholder="0"
            />
          </Field>
          <Field label="Single expense above" hint="Empty turns this off.">
            <Amount cur={cur} value={s.bigTx || undefined} onChange={v => void set({ bigTx: v ?? 0 })} />
          </Field>
        </div>
        <small>Alerts appear on Home. Budget and repeating alerts are always on.</small>
      </Card>
      <Card title="How much ExFin shows">
        <Seg
          label="How much ExFin shows"
          value={showsAll(s) ? 'all' : 'basic'}
          options={[
            ['basic', 'Basic'],
            ['all', 'Everything'],
          ]}
          onChange={view => void set({ view })}
        />
        <small>
          Basic leaves out forecast, investments, retirement and rules. Nothing is deleted, and you can switch at any
          time.
        </small>
      </Card>
      <Card title="GST">
        <label className="check">
          <input type="checkbox" checked={!!s.gst} onChange={e => void set({ gst: e.target.checked })} /> Keep GST
          records
        </label>
        <small>
          For businesses in India. Adds GST fields to incomes and expenses, and a page with the totals for each month,
          quarter or financial year.
        </small>
      </Card>
      <NetworkCard />
      <VersionCard update={update} />
      <Card title="Appearance">
        <Field label="Theme">
          <select value={s.theme} onChange={e => void set({ theme: e.target.value as Settings['theme'] })}>
            <option value="auto">Same as device</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </Field>
        <fieldset className="colours">
          <legend>Colours</legend>
          {(Object.keys(COLOURS) as ColourSet[]).map(k => (
            <label key={k}>
              <input
                type="radio"
                name="colours"
                checked={(s.colours ?? 'green') === k}
                onChange={() => void set({ colours: k })}
              />
              <span className="swatch" aria-hidden="true">
                <i style={{ background: COLOURS[k].main.hex }} />
                <i style={{ background: COLOURS[k].beside.hex }} />
              </span>
              {COLOURS[k].label}
            </label>
          ))}
        </fieldset>
        <div className="row">
          <a className="button" href="#/about">
            About ExFin and its colours
          </a>
        </div>
      </Card>
      <Card title="Erase everything">
        <p>
          Deletes all ExFin data on this device, disconnects Google Drive and turns off automatic backup. Backups
          already in Google Drive are not touched.
        </p>
        <button className="danger" onClick={() => setWipe(true)}>
          Erase this device
        </button>
      </Card>
      {base && (
        <Confirm
          title={`Switch to ${base}?`}
          text={`Budgets, alert levels and your retirement plan were typed in ${cur}. Their numbers stay the same but will mean ${base}, and exchange rates need entering again.`}
          label={`Switch to ${base}`}
          onClose={() => setBase(null)}
          onYes={() =>
            change(w => {
              const r = <T extends number | undefined>(n: T) => rescale(n, cur, base),
                p = s.plan;
              w.edit('budgets', b => {
                b.amount = r(b.amount);
              });
              w.put('settings', {
                ...s,
                baseCurrency: base,
                rates: {},
                bigTx: r(s.bigTx),
                lowBalance: r(s.lowBalance),
                plan: p && {
                  ...p,
                  income: r(p.income),
                  expense: r(p.expense),
                  retireExpense: r(p.retireExpense),
                  startSavings: r(p.startSavings),
                  events: p.events.map(e => ({ ...e, amount: r(e.amount) })),
                },
              });
            })
          }
        />
      )}
      {wipe && (
        <Confirm
          title="Erase everything?"
          text={`This deletes ${count(d.transactions.length, 'transaction')} and ${count(d.accounts.length, 'account')} from this device. ${d.device.account ? 'Your account and your other devices are not touched, but changes not yet synced are lost.' : 'It can’t be undone unless you have a backup.'}`}
          label="Erase everything"
          onClose={() => setWipe(false)}
          onYes={async () => {
            await signOut().catch(() => {});
            await drive.eraseDevice();
            await startOver('home');
          }}
        />
      )}
    </Page>
  );
}
/** When this device uses the internet, and how to move between offline and online. */
function NetworkCard() {
  const d = useStore(),
    s = useSync(),
    now = network(),
    on = !!d.device.account;
  return (
    <Card title="Internet and sync">
      <Field label="On this device">
        <select
          value={now}
          onChange={e =>
            void setNetwork(e.target.value as Network)
              .then(() => (e.target.value === 'manual' ? undefined : syncNow()))
              .catch(fail)
          }
        >
          <option value="auto">Sync by itself</option>
          <option value="manual">Sync only when I press Sync now</option>
          <option value="offline">Work offline</option>
        </select>
      </Field>
      <p>
        {now === 'offline'
          ? `ExFin sends and fetches nothing: no sync, no Google Drive backup. ${on ? 'What you change is kept here and sent when you go online again.' : ''}`
          : now === 'manual'
            ? 'Changes stay on this device until you press Sync now on the Account page. Google Drive backups follow their own schedule.'
            : on
              ? 'Changes are sent within seconds, and changes from your other devices are fetched every minute while ExFin is open.'
              : 'You use ExFin without an account, so your data is only on this device.'}
      </p>
      {on && s.waiting > 0 && <p role="status">{count(s.waiting, 'change')} not sent yet.</p>}
      <details>
        <summary>Moving between offline and online</summary>
        <ul className="plain">
          <li>
            <b>From this device to an account:</b> sign in on the Account page. What is here is encrypted and sent.
          </li>
          <li>
            <b>From an account back to this device only:</b> sign out on the Account page. Your data stays here. To
            remove the copy on the server too, choose Delete account.
          </li>
          <li>
            <b>Changed on two devices while offline:</b> the later change to a transaction wins. For a bill shared with
            a friend, ExFin combines both changes, and asks you if they contradict each other.
          </li>
        </ul>
      </details>
    </Card>
  );
}
/** Which version this is, and looking for a newer one. */
function VersionCard({ update }: { update: Update }) {
  const [busy, setBusy] = useState(false);
  return (
    <Card title="Version">
      <p>
        ExFin {VERSION.name}, from {fmtDate(VERSION.date, { day: 'numeric', month: 'long', year: 'numeric' })}
      </p>
      <p>
        ExFin loads a new version in the background and starts it only when you agree. Your data is kept apart from the
        program, so an update doesn’t touch it. To be extra safe, make a backup first.
      </p>
      <div className="row wrap">
        {update.ready ? (
          <button className="primary" onClick={update.apply}>
            Update now
          </button>
        ) : (
          update.check && (
            <button
              disabled={busy}
              onClick={() => {
                setBusy(true);
                update.check!()
                  .then(found => toast(found ? 'A new version is ready.' : 'You have the latest version.'))
                  .catch(fail)
                  .finally(() => setBusy(false));
              }}
            >
              {busy ? 'Looking…' : 'Look for a new version'}
            </button>
          )
        )}
        <a className="button" href="#/backup">
          Make a backup
        </a>
      </div>
    </Card>
  );
}
