/**
 * The person's choices, and erasing this device.
 * @module
 */
import { signOut } from '../sync/account';
import { useState } from 'react';
import { type Settings } from '../lib/types';
import { CURRENCIES, rescale } from '../lib/money';
import { missingRates } from '../lib/ledger';
import * as drive from '../backup/drive';
import { Amount, Card, Confirm, count, fail, Field, Icon, Page } from '../ui/common';
import { Num } from '../ui/SplitEditor';
import { change, DEFAULT_SETTINGS, useStore } from '../data/store';

/** The Settings page. */
export function SettingsPage({ install }: { install: (() => void) | null }) {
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
      <Card title="Appearance">
        <Field label="Theme">
          <select value={s.theme} onChange={e => void set({ theme: e.target.value as Settings['theme'] })}>
            <option value="auto">Same as device</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </Field>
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
            location.hash = '/home';
            location.reload();
          }}
        />
      )}
    </Page>
  );
}
