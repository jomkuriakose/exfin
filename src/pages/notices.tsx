/**
 * Everything ExFin has to tell: what friends changed, reminders, my own changes, and what is new in ExFin.
 * @module
 */
import { useEffect, useState } from 'react';
import { fmtDate, iso } from '../lib/dates';
import { isNews, type Notice, type NoticeKind } from '../lib/notices';
import { REMIND } from '../lib/reminders';
import type { Remind } from '../lib/types';
import { change, getData, local, update, useStore } from '../data/store';
import { Card, Empty, fail, Field, go, Icon, Page, Seg, useRoute } from '../ui/common';
import { News } from '../ui/News';

type Show = 'all' | 'friend' | 'remind' | 'mine' | 'app';
const SHOWS: [Show, string, NoticeKind[]][] = [
  ['all', 'All', ['friend', 'mine', 'repeat', 'pay', 'budget', 'app']],
  ['friend', 'Friends', ['friend']],
  ['remind', 'Reminders', ['pay', 'budget', 'repeat']],
  ['mine', 'My changes', ['mine']],
  ['app', 'ExFin', ['app']],
];
const ICON: Record<NoticeKind, string> = {
  friend: 'people',
  mine: 'user',
  repeat: 'repeat',
  pay: 'calendar',
  budget: 'budget',
  app: 'bolt',
};
const EMPTY: Record<Show, string> = {
  all: 'Nothing yet. Changes to transactions, reminders and news about ExFin appear here.',
  friend: 'Nothing yet. When a friend adds or changes a bill you share, it appears here.',
  remind: 'No reminders yet. They come from your repeating payments, budgets and targets.',
  mine: 'Nothing yet. What you add, change or delete on this device appears here.',
  app: '',
};

/** The Notifications page. */
export function NoticesPage() {
  const d = useStore(),
    asked = useRoute().query.get('show'),
    [show, setShow] = useState<Show>(SHOWS.find(([k]) => k === asked)?.[0] ?? 'all'),
    [most, setMost] = useState(60),
    // What was new when the page was opened stays marked while it is open.
    [since] = useState<number>(() => getData().device.noticesSeen ?? 0);
  const latest = d.notices[0]?.at ?? 0;
  useEffect(() => {
    if (latest > (getData().device.noticesSeen ?? 0)) void local.set('noticesSeen', latest).catch(fail);
  }, [latest]);
  const kinds = SHOWS.find(([k]) => k === show)![2],
    list = d.notices.filter(n => kinds.includes(n.kind)),
    days = new Map<string, Notice[]>();
  for (const n of list.slice(0, most)) {
    const day = iso(new Date(n.at));
    days.set(day, [...(days.get(day) ?? []), n]);
  }
  return (
    <Page
      title="Notifications"
      actions={
        d.notices.length > 0 && (
          <button
            onClick={() =>
              void change(w => {
                for (const n of w.all('notices'))
                  // A reminder stays, out of sight, so that it is not told again.
                  n.kind === 'pay' || n.kind === 'budget'
                    ? w.put('notices', { ...n, hidden: true })
                    : w.remove('notices', n.id);
              }).catch(fail)
            }
          >
            Clear all
          </button>
        )
      }
    >
      <Seg label="Show" value={show} options={SHOWS.map(([k, l]) => [k, l])} onChange={setShow} />
      {show === 'app' ? (
        <Releases />
      ) : list.length ? (
        <Card>
          {[...days].map(([day, items]) => (
            <section key={day} className="notices">
              <h2>{fmtDate(day, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
              <ul>
                {items.map(n => (
                  <Line key={n.id} n={n} fresh={isNews(n) && n.at > since} />
                ))}
              </ul>
            </section>
          ))}
          {list.length > most && (
            <button onClick={() => setMost(most + 100)}>Show more ({list.length - most} left)</button>
          )}
        </Card>
      ) : (
        <Empty text={EMPTY[show]} />
      )}
      <Reminders />
      {d.device.account ? (
        <News />
      ) : (
        <p className="muted">
          Notifications while ExFin is closed need an account.{' '}
          <button className="link" onClick={() => go('account')}>
            Sign in
          </button>
        </p>
      )}
    </Page>
  );
}
function Line({ n, fresh }: { n: Notice; fresh: boolean }) {
  const inside = (
    <>
      <Icon n={ICON[n.kind]} size={20} />
      <span>
        <b>{n.text}</b>
        {n.more?.map((m, i) => (
          <small key={i}>{m}</small>
        ))}
      </span>
      <small className="when">
        {fresh && <i>New</i>}
        {new Date(n.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
      </small>
    </>
  );
  return (
    <li className={fresh ? 'fresh' : undefined}>
      {n.to ? <button onClick={() => go(n.to!)}>{inside}</button> : <div>{inside}</div>}
    </li>
  );
}
/** What came with each version. */
const Releases = () =>
  __RELEASES__.map(r => (
    <Card key={r.id} title={r.name}>
      <ul className="points">
        {r.points.map((p, i) => (
          <li key={i}>{p}</li>
        ))}
      </ul>
    </Card>
  ));
/** When to be reminded, on all of the person's devices. */
function Reminders() {
  const w = { ...REMIND, ...useStore().settings.remind },
    set = (p: Partial<Remind>) => void update('settings', 'main', { remind: { ...w, ...p } }).catch(fail);
  return (
    <Card title="Reminders">
      <div className="grid2">
        <Field label="Remind me of payments" hint="The ones on the Repeating page.">
          <select value={w.pay} onChange={e => set({ pay: Number(e.target.value) })}>
            <option value={-1}>Never</option>
            <option value={0}>On the day</option>
            <option value={1}>1 day before</option>
            {[2, 3, 5, 7, 14].map(n => (
              <option key={n} value={n}>
                {n} days before
              </option>
            ))}
          </select>
        </Field>
        <Field label="At">
          <select value={w.hour} onChange={e => set({ hour: Number(e.target.value) })}>
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>
                {new Date(2023, 0, 1, h).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <label className="check">
        <input type="checkbox" checked={w.budgets} onChange={e => set({ budgets: e.target.checked })} /> Remind me of
        budgets and targets
      </label>
      <small>
        When 80% of a budget is used, when it is passed, and when a target is not reached shortly before its time is up.
      </small>
    </Card>
  );
}
