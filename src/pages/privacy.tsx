/**
 * Where the person's data is, who can read it, and how to take it away. Also open before ExFin is set up.
 * @module
 */
import { type ReactNode, useEffect, useState } from 'react';
import { fmtDate, iso } from '../lib/dates';
import { useStore } from '../data/store';
import { whoAmI, type Me } from '../sync/api';
import { useSync } from '../sync/engine';
import { Card, count, Page } from '../ui/common';

const size = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1e6).toFixed(1)} MB`);
const day = (t: number) => fmtDate(iso(new Date(t)));
/** One place that may hold data. */
function Place({ name, state, children }: { name: string; state: string; children: ReactNode }) {
  return (
    <li>
      <div className="place">
        <b>{name}</b>
        <span className="muted">{state}</span>
        <p>{children}</p>
      </div>
    </li>
  );
}
/** Something the person can do alone, and the page for it. */
function Choice({ name, to, label, children }: { name: string; to: string; label: string; children: ReactNode }) {
  return (
    <li>
      <div className="place">
        <b>{name}</b>
        <a className="button" href={`#/${to}`}>
          {label}
        </a>
        <p>{children}</p>
      </div>
    </li>
  );
}
/** The Privacy page. */
export function PrivacyPage() {
  const d = useStore(),
    sync = useSync(),
    [me, setMe] = useState<Me | null>(null),
    [used, setUsed] = useState<number>();
  useEffect(() => {
    void whoAmI().then(setMe, () => {});
    void navigator.storage?.estimate?.().then(e => setUsed(e.usage));
  }, []);
  const on = !!d.device.account,
    friends = d.people.filter(p => p.user).length,
    drive = d.drive?.on ? d.drive : undefined,
    last = drive?.last?.at;
  return (
    <Page title="Your data">
      <Card title="Where your data is">
        <ul className="places">
          <Place
            name="This device"
            state={
              d.ready
                ? `${count(d.transactions.length, 'transaction')}${used ? `, ${size(used)} with the app itself` : ''}`
                : 'Nothing yet'
            }
          >
            In this browser’s own storage, encrypted. App lock adds a passphrase. Your design and colours are not
            encrypted: the lock screen needs them.
          </Place>
          <Place
            name="ExFin’s server"
            state={
              on ? (sync.at ? `A copy, last in step ${day(sync.at)}` : 'A copy') : 'Nothing: you are not signed in'
            }
          >
            An encrypted copy for your other devices. The key never goes there, so nobody who runs or breaks into the
            server can read it.
          </Place>
          <Place
            name="Your Google Drive"
            state={
              drive
                ? last
                  ? `Backups, the last on ${day(last)}`
                  : 'Connected, no backup yet'
                : 'Nothing: not connected'
            }
          >
            Encrypted backups in a hidden folder. Google can’t read them. They open with your 12 recovery words.
          </Place>
          <Place
            name="Friends’ devices"
            state={
              friends
                ? `Bills shared with ${count(friends, 'friend')} in ExFin`
                : 'Nothing: you share with nobody in ExFin'
            }
          >
            Only the bills and groups you share with them, never your own accounts, tags, notes or receipts. Everyone in
            a joint group sees all that the group pays and shares, its joint accounts and investments, its categories
            and budgets, and what it pays again and again.
          </Place>
          <Place name="Files you saved yourself" state="ExFin can’t see these">
            Anyone who has them can read spreadsheet files, copies of groups and activities, and GST exports.
          </Place>
        </ul>
      </Card>
      <Card
        title="What the server knows about you"
        more={
          <p>
            One cookie keeps you signed in. Your internet address is used for a minute to stop misuse, and ExFin does
            not store it. The company that hosts the server may keep its own technical logs.
          </p>
        }
      >
        <ul className="plain">
          <li>A random account number, and scrambled forms of your Google ID and email address.</li>
          <li>
            While you wait for approval: your Google address, encrypted. Whoever runs the server sees it to decide. It
            is deleted after the answer.
          </li>
          <li>When each device signed in and was last used. Sign-ins are forgotten after 180 days.</li>
          <li>How many records and receipts you have, and their rough size.</li>
          <li>Which other accounts you share bills with, but not who they are.</li>
          <li>
            With notifications on: an address for each device from the company that made its browser, and the times of
            your reminders, but not what they are about. That company learns only when ExFin has news.
          </li>
        </ul>
        <p>
          <b>Never:</b> your name, amounts, accounts, or anything you type. There is no advertising, no tracking, and
          nothing is sold.
        </p>
      </Card>
      <Card title="Your choices">
        <ul className="places">
          <Choice name="See it all and take it with you" to="import" label="Import and export">
            Save every transaction as a spreadsheet file. You can change or delete everything in ExFin itself.
          </Choice>
          <Choice name="Delete the server’s copy" to="account" label="Account">
            Delete account removes it at once.
          </Choice>
          <Choice name="End Google Drive access" to="backup" label="Backup">
            Choose Disconnect. To delete the backups too, open Google Drive’s settings on the web, then Manage apps,
            ExFin, Delete hidden app data.
          </Choice>
          <Choice name="Delete what is on this device" to="settings" label="Settings">
            Choose Erase this device.
          </Choice>
        </ul>
        <p>You can also use ExFin without an account. Then nothing leaves this device.</p>
        <small>
          Laws such as India’s Digital Personal Data Protection Act and the European GDPR give you these rights. You
          don’t have to ask anyone.
        </small>
      </Card>
      <Card title="Who runs this server">
        <p>
          {me?.operator ??
            (me && !me.ready
              ? 'This address has no server part. Nothing is sent anywhere, except to Google Drive if you connect it.'
              : 'Whoever gave you this address. They have not left contact details here.')}
        </p>
      </Card>
    </Page>
  );
}
