/**
 * The switch for notifications on this device.
 * @module
 */
import { useState } from 'react';
import { useStore } from '../data/store';
import { able, tryNews, turnOffNews, turnOnNews } from '../sync/push';
import { Card, fail } from './common';

/** Turns notifications on and off, for someone who is signed in. */
export function News() {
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
    <Card title="While ExFin is closed">
      <p>
        {can === 'install'
          ? 'On iPhone and iPad, only the installed app can show notifications. In Safari, tap Share, then Add to Home Screen, and turn them on there.'
          : can === 'no'
            ? 'This browser can’t show notifications.'
            : can === 'blocked'
              ? 'Notifications from ExFin are blocked in this browser or phone. Allow them in its settings, then come back.'
              : on
                ? 'On for this device. You hear when a friend adds or changes a bill you share, and when a reminder is due.'
                : 'Hear when a friend adds or changes a bill you share, and when a reminder is due.'}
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
