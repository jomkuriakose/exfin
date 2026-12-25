/**
 * What someone sees who asked for an account: waiting for the answer, or that it was no.
 * @module
 */
import { useState } from 'react';
import { useStore } from '../data/store';
import { signInWithGoogle, type Me } from '../sync/api';
import { takeBack } from '../sync/access';
import { Card, fail, go, toast, Wait } from '../ui/common';
import { News } from '../ui/News';

/**
 * In place of the account, while there is none.
 * @param again looks again who is signed in
 */
export function Access({ me, again }: { me: Me; again: () => void }) {
  const ready = useStore().ready,
    [busy, setBusy] = useState(false),
    on = ready ? 'Continue offline' : 'Set up ExFin offline',
    as = me.email ? `Signed in as ${me.email}. ` : '';
  if (me.access === 'refused')
    return (
      <Card title="Your request was not approved">
        <p role="status">{as}Whoever runs this server did not give you an account.</p>
        <p>
          ExFin works fully on this device without one, encrypted backups included. Only sync and sharing need an
          account.
        </p>
        <div className="row wrap">
          <button className="primary" onClick={() => go('home')}>
            {on}
          </button>
          <button onClick={signInWithGoogle}>Use another Google account</button>
        </div>
      </Card>
    );
  return (
    <>
      <Card title="Waiting for approval">
        <p role="status">{as}Your request is with the administrator of this server.</p>
        <p>
          You don’t have to wait: use ExFin offline now, and move everything online later. ExFin tells you when you are
          approved.
        </p>
        <div className="row wrap">
          <button className="primary" onClick={() => go('home')}>
            {on}
          </button>
          <button
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void takeBack()
                .then(() => (toast('Your request was taken back.'), again()), fail)
                .finally(() => setBusy(false));
            }}
          >
            {busy ? <Wait>Take back my request</Wait> : 'Take back my request'}
          </button>
        </div>
        <small>The administrator sees your Google address. The server deletes it after the answer.</small>
      </Card>
      <News waiting />
    </>
  );
}
