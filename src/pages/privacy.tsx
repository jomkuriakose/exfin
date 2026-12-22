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
            In the browser’s own storage, encrypted. Only this browser on this device can open it. App lock adds a
            passphrase.
          </Place>
          <Place
            name="ExFin’s server"
            state={
              on ? (sync.at ? `A copy, last in step ${day(sync.at)}` : 'A copy') : 'Nothing: you are not signed in'
            }
          >
            An encrypted copy, so that your other devices get it. The key never goes there, so nobody who runs or breaks
            into the server can read it.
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
            Encrypted backups in a hidden folder that only ExFin can open. Google can’t read them. They open with your
            12 recovery words.
          </Place>
          <Place
            name="Friends’ devices"
            state={
              friends
                ? `Bills shared with ${count(friends, 'friend')} in ExFin`
                : 'Nothing: you share with nobody in ExFin'
            }
          >
            Only the bills and groups you share with them, never your accounts, tags, notes or receipts.
          </Place>
          <Place name="Files you saved yourself" state="ExFin can’t see these">
            Spreadsheet files, trip copies and GST exports can be read by anyone who has them.
          </Place>
        </ul>
      </Card>
      <Card title="What the server knows about you">
        <ul className="plain">
          <li>A random account number, and scrambled forms of your Google ID and email address.</li>
          <li>When each device signed in and was last used. Sign-ins are forgotten after 180 days.</li>
          <li>How many records and receipts you have and their rough size, but not what is in them.</li>
          <li>Which other accounts you share bills with, but not who they are.</li>
        </ul>
        <p>
          It does not keep your name, email address, amounts, accounts, or anything you type. There is no advertising,
          no tracking and nothing is sold. One cookie keeps you signed in. Your internet address is used for a minute to
          stop misuse and is not stored by ExFin. The company that hosts the server may keep its own technical logs.
        </p>
      </Card>
      <Card title="Your choices">
        <ul className="plain">
          <li>
            <a href="#/import">See and take it all:</a> save every transaction as a file that spreadsheets open.
          </li>
          <li>Correct it: you can change or delete everything in ExFin at any time, yourself.</li>
          <li>
            <a href="#/account">Delete the server’s copy:</a> Delete account removes it at once.
          </li>
          <li>
            <a href="#/backup">End Google Drive access:</a> Disconnect. To delete the backups too, open Google Drive’s
            settings on the web, then Manage apps, ExFin, Delete hidden app data.
          </li>
          <li>
            <a href="#/settings">Delete it here:</a> Erase this device.
          </li>
          <li>Use ExFin without an account. Then nothing leaves this device.</li>
        </ul>
        <small>
          Privacy laws such as India’s Digital Personal Data Protection Act and the European GDPR give you rights to
          see, correct, move and delete your data. These buttons do that without having to ask anyone.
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
