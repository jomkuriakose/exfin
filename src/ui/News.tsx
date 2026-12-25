/**
 * The switch for notifications on this device.
 * @module
 */
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../data/store';
import { able, renewNews, tryNews, turnOffNews, turnOnNews, watchAble } from '../sync/push';
import { Card, fail, Wait } from './common';

/**
 * Turns notifications on and off, for someone who is signed in.
 * @param waiting they have asked for an account, and wait for the answer
 */
export function News({ waiting }: { waiting?: boolean }) {
  const on = !!useStore().device.news,
    [can, setCan] = useState(able),
    [busy, setBusy] = useState(false),
    wanted = useRef(false); // pressed, but the browser did not allow it yet
  const run = (f: () => Promise<unknown>) => {
    setBusy(true);
    void f()
      .catch(fail)
      .finally(() => {
        setBusy(false);
        setCan(able());
      });
  };
  const now = useRef({ on, busy });
  now.current = { on, busy };
  useEffect(() => {
    let was = able();
    return watchAble(() => {
      const is = able(),
        allowed = is === 'yes' && Notification.permission === 'granted',
        { on, busy } = now.current;
      setCan(is);
      // Allowed in the browser's settings after all: finish what was asked for, or repair what the browser had stopped.
      if (allowed && !busy && !on && wanted.current) run(turnOn);
      else if (allowed && !busy && on && was === 'blocked') run(renewNews);
      was = is;
    });
  }, []);
  const turnOn = async () => {
    wanted.current = true;
    await turnOnNews();
    wanted.current = false;
  };
  return (
    <Card
      title={waiting ? 'Hear the answer' : 'While ExFin is closed'}
      more={
        <p>
          The company that made your browser delivers the notifications. It learns only that ExFin has news for this
          device.
        </p>
      }
    >
      <p>
        {can === 'install'
          ? 'On iPhone and iPad this needs the installed app. In Safari, tap Share, then Add to Home Screen, and turn them on there.'
          : can === 'no'
            ? 'This browser can’t show notifications.'
            : can === 'blocked'
              ? 'Notifications from ExFin are blocked. Allow them in the settings of your browser or phone, then come back.'
              : on
                ? waiting
                  ? 'On for this device. You hear when your request is answered.'
                  : 'On for this device. You get news in shared bills, and your reminders.'
                : waiting
                  ? 'Get a notification when your request is answered.'
                  : 'Get news in shared bills, and your reminders.'}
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
              <button disabled={busy} onClick={() => run(turnOn)}>
                {busy ? <Wait>Turning on…</Wait> : 'Turn on notifications'}
              </button>
            )}
          </div>
          <small>They never say who or how much.</small>
          {on && /Mac/.test(navigator.userAgent) && navigator.maxTouchPoints < 2 && (
            <details>
              <summary>Nothing appears on your Mac?</summary>
              <ul className="plain">
                <li>
                  Press <b>Show an example</b>. If you see nothing, open System Settings, Notifications, choose your
                  browser (or ExFin, if you installed it) and allow them.
                </li>
                <li>Check that Focus, such as Do Not Disturb, is off.</li>
                <li>Chrome, Brave and Edge get notifications only while they are running.</li>
              </ul>
            </details>
          )}
        </>
      )}
    </Card>
  );
}
